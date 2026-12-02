const bcrypt = require('bcrypt')
const crypto = require('crypto')
const jwt = require('jsonwebtoken')
const { prisma } = require('../lib/prisma')
const { signAccessToken, signRefreshToken } = require('../middleware/auth')
const { notify } = require('../services/notificationService')
const { logAction } = require('../services/auditService')
const { genererPatientRef } = require('../services/referenceService')
const env = require('../config/env')
const { motDePasseCorrespond } = require('../lib/motDePasse')
const { estAdresseFictive } = require('../lib/mailer')

// Les codes a usage unique (connexion, verification d'adresse, signature du
// consentement, changement d'adresse) s'ecrivaient en clair dans les logs, a
// cote de l'adresse, y compris en production. Quiconque lisait les logs pouvait
// passer la double authentification d'un compte dont il avait le mot de passe,
// ou valider a la place d'un patient la signature qui prouve son consentement.
// En developpement, sans serveur de courriel, c'est le seul moyen de lire le
// code : on le garde la, et nulle part ailleurs.
function journaliserCodeEnDeveloppement(etiquette, destinataire, code) {
  if (env.nodeEnv === 'production') return
  console.log(`[${etiquette}] Code for ${destinataire}: ${code}`)
}

const ROLES_REQUIRING_2FA = new Set(['SPECIALISTE', 'MEDECIN_LOCAL', 'TRADIPRATICIEN', 'COORDINATEUR', 'ADMIN', 'MINSANTE'])

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex')
}

function serializeUser(user) {
  return {
    id: user.id,
    email: user.email,
    // Adresse d'import (`.invalid`) : le compte n'a en réalité aucun courriel.
    // L'écran du profil dit « aucune adresse » au lieu d'afficher un identifiant
    // technique que le praticien croirait être le sien.
    sansEmail: estAdresseFictive(user.email),
    fullName: user.fullName,
    role: user.role,
    phone: user.phone,
    avatarUrl: user.avatarUrl,
    emailVerified: user.emailVerified,
    patientRef: user.patient?.patientRef,
    dob: user.patient?.dob,
    nationality: user.patient?.nationality,
    country: user.patient?.country,
    city: user.patient?.city,
    preferredLanguage: user.patient?.preferredLanguage,
    identityVerified: user.patient?.identityVerified,
    identityDocumentSubmitted: !!user.patient?.identityDocumentKey,
    identityRejectedReason: user.patient?.identityRejectedReason,
    specialite: user.specialiste?.specialite ?? user.medecinLocal?.specialite,
    disponible: user.specialiste?.disponible,
    etablissement: user.medecinLocal?.etablissement ?? user.specialiste?.etablissement,
    ville: user.medecinLocal?.ville ?? user.patient?.city,
    numeroOrdre: user.medecinLocal?.numeroOrdre,
    typePratique: user.medecinLocal?.typePratique,
    // CDC §16 : EN_VERIFICATION | VALIDE | SUSPENDU | EXPIRE | REVOQUE.
    // Le front s'en sert pour afficher l'état de l'habilitation et, le cas
    // échéant, le motif d'un refus ou d'une suspension.
    verificationStatus: user.specialiste?.verificationStatus ?? user.medecinLocal?.verificationStatus,
    verificationMotif: user.specialiste?.verificationMotif ?? user.medecinLocal?.verificationMotif,
    habilitationExpireLe: user.specialiste?.habilitationExpireLe ?? user.medecinLocal?.habilitationExpireLe,
  }
}

// Le limiteur de debit ne compte que par IP : un attaquant reparti sur plusieurs
// adresses garde autant d'essais qu'il veut sur un meme code a 6 chiffres. Le
// compteur vit donc sur le challenge lui-meme.
// Repondre « cet e-mail existe deja » transforme le formulaire d'inscription en
// oracle : un bot teste une liste d'adresses et apprend lesquelles ont un compte
// IMSOP — une information medicale en soi. La reponse est donc rigoureusement
// identique dans les deux cas, et le titulaire d'un compte existant est prevenu
// par e-mail. La session n'est plus delivree ici : le client se connecte ensuite
// avec les identifiants qu'il vient de saisir, ce qui ne reussit que si le
// compte vient reellement d'etre cree (ou si le mot de passe fourni est le bon).
const REPONSE_INSCRIPTION = {
  message: "Si cette adresse n'est pas déjà utilisée, votre compte a été créé. Consultez vos e-mails pour le code de vérification.",
}

async function repondreInscription(res, utilisateurExistant) {
  if (utilisateurExistant) {
    await notify(utilisateurExistant.id, utilisateurExistant.email, 'INSCRIPTION_EXISTANTE', {
      name: utilisateurExistant.fullName,
    })
  }
  return res.status(202).json(REPONSE_INSCRIPTION)
}

const MAX_TENTATIVES_CODE = 5

// Retourne le challenge seulement si le code est bon. Sinon incremente le
// compteur, et brule le challenge une fois le quota epuise : l'utilisateur doit
// alors recommencer depuis le debut, ce qui reinitialise aussi l'envoi du code.
async function consommerChallenge(challenge, code) {
  if (!challenge) return { erreur: 'invalide' }

  if (challenge.attempts >= MAX_TENTATIVES_CODE) {
    await prisma.twoFactorChallenge.update({
      where: { id: challenge.id },
      data: { consumedAt: new Date() },
    })
    return { erreur: 'epuise' }
  }

  if (challenge.codeHash !== hashToken(code)) {
    await prisma.twoFactorChallenge.update({
      where: { id: challenge.id },
      data: { attempts: { increment: 1 } },
    })
    return { erreur: 'invalide' }
  }

  await prisma.twoFactorChallenge.update({
    where: { id: challenge.id },
    data: { consumedAt: new Date() },
  })
  return { ok: true }
}

async function sendEmailVerificationCode(user) {
  const code = crypto.randomInt(100000, 999999).toString()
  const codeHash = hashToken(code)

  await prisma.twoFactorChallenge.create({
    data: {
      userId: user.id,
      purpose: 'EMAIL_VERIFICATION',
      codeHash,
      expiresAt: new Date(Date.now() + 15 * 60 * 1000),
    },
  })

  journaliserCodeEnDeveloppement('EMAIL_VERIFICATION', user.email, code)

  // notify() records the notification then hands the SMTP round-trip off to the
  // background, so awaiting it does not slow registration down.
  await notify(user.id, user.email, 'VERIFICATION_EMAIL', { name: user.fullName, code })
}

// Signature du consentement : le nom tape dans le formulaire ne prouve rien
// a lui seul, n'importe qui ayant acces a la session ouverte peut le saisir.
// Un code envoye a l'adresse du compte rattache la signature au titulaire de
// cette adresse, juste avant l'engagement financier.
const PURPOSE_CONSENTEMENT = 'CONSENTEMENT_SIGNATURE'

// Seuls les roles qui peuvent demander un second avis signent un consentement.
const ROLES_DEMANDEURS = new Set(['PATIENT', 'MEDECIN_LOCAL'])

async function envoyerCodeConsentement(req, res) {
  if (!ROLES_DEMANDEURS.has(req.userRole)) {
    return res.status(403).json({ message: 'Ce rôle ne signe pas de consentement de demande' })
  }

  const user = await prisma.user.findUnique({ where: { id: req.userId } })
  if (!user || !user.active) return res.status(403).json({ message: 'Ce compte a été désactivé' })

  // Un code encore valable est invalide d'office : sinon deux codes vivent en
  // parallele et celui qui a fui reste utilisable jusqu'a son expiration.
  await prisma.twoFactorChallenge.updateMany({
    where: { userId: user.id, purpose: PURPOSE_CONSENTEMENT, consumedAt: null },
    data: { consumedAt: new Date() },
  })

  const code = crypto.randomInt(100000, 999999).toString()
  await prisma.twoFactorChallenge.create({
    data: {
      userId: user.id,
      purpose: PURPOSE_CONSENTEMENT,
      codeHash: hashToken(code),
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    },
  })

  await notify(user.id, user.email, 'CONSENTEMENT_OTP', { name: user.fullName, code })
  journaliserCodeEnDeveloppement('CONSENTEMENT', user.email, code)

  // L'adresse n'est renvoyee que partiellement : l'ecran doit pouvoir dire ou
  // le code est parti sans etaler l'adresse complete a l'ecran.
  const [locale, domaine] = user.email.split('@')
  const indice = `${locale.slice(0, 2)}${'*'.repeat(Math.max(1, locale.length - 2))}@${domaine}`

  res.json({ message: 'Un code de confirmation vient de vous être envoyé par e-mail', email: indice })
}

async function verifierCodeConsentement(req, res) {
  if (!ROLES_DEMANDEURS.has(req.userRole)) {
    return res.status(403).json({ message: 'Ce rôle ne signe pas de consentement de demande' })
  }

  const challenge = await prisma.twoFactorChallenge.findFirst({
    where: { userId: req.userId, purpose: PURPOSE_CONSENTEMENT, consumedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: 'desc' },
  })

  const tentative = await consommerChallenge(challenge, req.body.code)
  if (tentative.erreur === 'epuise') {
    return res.status(429).json({ message: 'Trop de codes erronés. Demandez un nouveau code.' })
  }
  if (tentative.erreur) {
    return res.status(401).json({ message: 'Code invalide ou expiré' })
  }

  // Le jeton prouve la verification au moment d'enregistrer le consentement.
  // Court, car il ne sert qu'a franchir l'ecran suivant.
  const consentToken = jwt.sign(
    { sub: req.userId, purpose: 'consentement' },
    env.jwt.accessSecret,
    { expiresIn: '15m' },
  )

  res.json({ consentToken })
}

// Utilise par consentements.controller : le consentement signe n'est accepte
// que si le titulaire du compte a valide le code envoye a son adresse.
function verifierJetonConsentement(token, userId) {
  if (!token) return false
  try {
    const payload = jwt.verify(token, env.jwt.accessSecret)
    return payload.purpose === 'consentement' && payload.sub === userId
  } catch {
    return false
  }
}

async function issueTwoFactorChallenge(user) {
  const code = crypto.randomInt(100000, 999999).toString()
  const codeHash = hashToken(code)

  await prisma.twoFactorChallenge.create({
    data: { userId: user.id, codeHash, expiresAt: new Date(Date.now() + 10 * 60 * 1000) },
  })

  await notify(user.id, user.email, 'DEUX_FACTEURS', { name: user.fullName, code })
  journaliserCodeEnDeveloppement('2FA', user.email, code)

  return jwt.sign({ sub: user.id, purpose: '2fa' }, env.jwt.accessSecret, { expiresIn: '10m' })
}

async function issueSession(user) {
  const accessToken = signAccessToken(user)
  const refreshToken = signRefreshToken(user)

  await prisma.refreshToken.create({
    data: {
      tokenHash: hashToken(refreshToken),
      userId: user.id,
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    },
  })

  return { accessToken, refreshToken, user: serializeUser(user) }
}

async function registerPatient(req, res) {
  const {
    fullName, email, password, dob, gender, phone,
    nationality, country, city, preferredLanguage,
    emergencyContactName, emergencyContactPhone,
    consentDataProcessing, twoFactorLater,
  } = req.body

  const existing = await prisma.user.findUnique({ where: { email } })
  if (existing) return repondreInscription(res, existing)

  const passwordHash = await bcrypt.hash(password, 12)
  const patientRef = await genererPatientRef()

  const user = await prisma.user.create({
    data: {
      email,
      passwordHash,
      fullName,
      phone,
      role: 'PATIENT',
      twoFactorEnabled: twoFactorLater === false,
      patient: {
        create: {
          patientRef,
          dob: dob ? new Date(dob) : null,
          gender,
          nationality,
          country,
          city,
          preferredLanguage,
          emergencyContactName,
          emergencyContactPhone,
        },
      },
    },
    include: { patient: true },
  })

  if (consentDataProcessing) {
    await prisma.consentement.create({
      data: {
        patientId: user.patient.id,
        type: 'TRAITEMENT_DONNEES',
        accepted: true,
        ipAddress: req.ip,
      },
    })
  }

  await sendEmailVerificationCode(user)

  return repondreInscription(res, null)
}

// Self-service registration, deliberately mirroring the patient flow: the
// account is usable straight away but stays unverified until a coordinator
// checks the numéro d'ordre. A patient can designate it either way - the
// consent that grants record access is the patient's, not the platform's.
async function registerMedecinLocal(req, res) {
  const { fullName, email, password, phone, specialite, etablissement, pays, ville, numeroOrdre, anneesExperience } = req.body

  const existing = await prisma.user.findUnique({ where: { email } })
  if (existing) return res.status(409).json({ message: 'Un compte existe déjà avec cet email' })

  const passwordHash = await bcrypt.hash(password, 12)

  const user = await prisma.user.create({
    data: {
      email,
      passwordHash,
      fullName,
      phone,
      role: 'MEDECIN_LOCAL',
      twoFactorEnabled: true,
      medecinLocal: { create: { specialite, etablissement, pays, ville, numeroOrdre, annuaireExperience: anneesExperience } },
    },
    include: { medecinLocal: true },
  })

  await sendEmailVerificationCode(user)

  return repondreInscription(res, null)
}

// Les deux espaces de praticiens de proximite : une erreur de porte entre eux
// merite d'etre signalee (voir `login`), pas une erreur vers un autre role.
const ESPACE_DE_CONNEXION = { MEDECIN_LOCAL: 'medecin', TRADIPRATICIEN: 'tradipraticien' }

async function login(req, res) {
  const { email, password, role } = req.body
  const user = await prisma.user.findUnique({ where: { email }, include: { patient: true, specialiste: true, medecinLocal: true } })
  if (!user) return res.status(401).json({ message: 'Identifiants incorrects' })

  // Blancs en bordure tolérés : voir motDePasseCorrespond.
  const valid = await motDePasseCorrespond(password, user.passwordHash)
  if (!valid) return res.status(401).json({ message: 'Identifiants incorrects' })

  if (role && user.role !== role) {
    // Les tradipraticiens se connectaient par la page des medecins jusqu'a la
    // separation des deux espaces. Leur repondre « identifiants incorrects »
    // avec le bon mot de passe les laisserait croire leur compte perdu. On ne
    // l'indique qu'APRES verification du mot de passe : sans lui, la reponse
    // dirait a n'importe qui quelle adresse appartient a quel type de compte.
    const espace = ESPACE_DE_CONNEXION[user.role]
    if (espace && ESPACE_DE_CONNEXION[role]) {
      return res.status(409).json({
        message: user.role === 'TRADIPRATICIEN'
          ? 'Ce compte est un compte tradipraticien : connectez-vous depuis l\'espace tradipraticien.'
          : 'Ce compte est un compte médecin : connectez-vous depuis l\'espace médecin.',
        espace,
      })
    }
    return res.status(401).json({ message: 'Identifiants incorrects' })
  }

  if (!user.active) {
    return res.status(403).json({ message: 'Ce compte a été désactivé. Contactez un administrateur.' })
  }

  if (ROLES_REQUIRING_2FA.has(user.role) || user.twoFactorEnabled) {
    const challengeToken = await issueTwoFactorChallenge(user)
    return res.json({ twoFactorRequired: true, challengeToken })
  }

  const session = await issueSession(user)
  res.json(session)
}

async function verifyTwoFactor(req, res) {
  const { challengeToken, code } = req.body
  let payload
  try {
    payload = jwt.verify(challengeToken, env.jwt.accessSecret)
    if (payload.purpose !== '2fa') throw new Error('invalid purpose')
  } catch (err) {
    return res.status(401).json({ message: 'Session de vérification expirée' })
  }

  const challenge = await prisma.twoFactorChallenge.findFirst({
    where: { userId: payload.sub, purpose: 'LOGIN_2FA', consumedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: 'desc' },
  })

  const tentative = await consommerChallenge(challenge, code)
  if (tentative.erreur === 'epuise') {
    return res.status(429).json({ message: 'Trop de codes erronés. Reconnectez-vous pour recevoir un nouveau code.' })
  }
  if (tentative.erreur) {
    return res.status(401).json({ message: 'Code invalide ou expiré' })
  }

  const user = await prisma.user.findUnique({ where: { id: payload.sub }, include: { patient: true, specialiste: true, medecinLocal: true } })
  // `login` a bien verifie `active`, mais le challenge reste valable 10 minutes :
  // un compte desactive entre-temps ne doit pas obtenir de session complete.
  if (!user || !user.active) {
    return res.status(403).json({ message: 'Ce compte a été désactivé' })
  }
  const session = await issueSession(user)
  res.json(session)
}

async function verifyEmail(req, res) {
  const { code } = req.body

  const challenge = await prisma.twoFactorChallenge.findFirst({
    where: { userId: req.userId, purpose: 'EMAIL_VERIFICATION', consumedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: 'desc' },
  })

  const tentative = await consommerChallenge(challenge, code)
  if (tentative.erreur === 'epuise') {
    return res.status(429).json({ message: 'Trop de codes erronés. Demandez un nouveau code.' })
  }
  if (tentative.erreur) {
    return res.status(401).json({ message: 'Code invalide ou expiré' })
  }

  const user = await prisma.user.update({
    where: { id: req.userId },
    data: { emailVerified: true },
    include: { patient: true },
  })

  res.json(serializeUser(user))
}

async function resendEmailVerification(req, res) {
  const user = await prisma.user.findUnique({ where: { id: req.userId } })
  if (!user) return res.status(404).json({ message: 'Utilisateur introuvable' })
  if (user.emailVerified) return res.status(400).json({ message: 'Cet e-mail est déjà vérifié' })

  await sendEmailVerificationCode(user)
  res.json({ message: 'Un nouveau code de vérification a été envoyé.' })
}

async function refresh(req, res) {
  const { refreshToken } = req.body

  let payload
  try {
    payload = jwt.verify(refreshToken, env.jwt.refreshSecret)
  } catch (err) {
    return res.status(401).json({ message: 'Refresh token invalide' })
  }

  const stored = await prisma.refreshToken.findUnique({ where: { tokenHash: hashToken(refreshToken) } })
  if (!stored || stored.revokedAt || stored.expiresAt < new Date()) {
    return res.status(401).json({ message: 'Session expirée, veuillez vous reconnecter' })
  }

  await prisma.refreshToken.update({ where: { id: stored.id }, data: { revokedAt: new Date() } })

  const user = await prisma.user.findUnique({ where: { id: payload.sub }, include: { patient: true, specialiste: true, medecinLocal: true } })
  if (!user) return res.status(401).json({ message: 'Utilisateur introuvable' })
  // La desactivation supprime deja les refresh tokens en base ; ce controle
  // couvre les cas ou le compte a ete desactive autrement (script, SQL direct).
  if (!user.active) return res.status(403).json({ message: 'Ce compte a été désactivé' })

  const session = await issueSession(user)
  res.json(session)
}

async function logout(req, res) {
  const { refreshToken } = req.body
  if (refreshToken) {
    await prisma.refreshToken.updateMany({
      where: { tokenHash: hashToken(refreshToken) },
      data: { revokedAt: new Date() },
    })
  }
  res.status(204).send()
}

async function forgotPassword(req, res) {
  const { email } = req.body
  const user = await prisma.user.findUnique({ where: { email } })

  // Always respond the same way whether or not the account exists, to avoid
  // leaking which emails are registered.
  if (user) {
    const rawToken = crypto.randomBytes(32).toString('hex')
    await prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(rawToken),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    })

    const resetUrl = `${env.corsOrigin}/reinitialiser-mot-de-passe?token=${rawToken}`
    await notify(user.id, user.email, 'MOT_DE_PASSE_RESET', { name: user.fullName, resetUrl })
  }

  res.json({ message: 'Si cet e-mail est associé à un compte, un lien de réinitialisation vient d\'être envoyé.' })
}

async function resetPassword(req, res) {
  const { token, newPassword } = req.body
  const tokenHash = hashToken(token)

  const resetToken = await prisma.passwordResetToken.findUnique({ where: { tokenHash } })
  if (!resetToken || resetToken.usedAt || resetToken.expiresAt < new Date()) {
    return res.status(400).json({ message: 'Ce lien de réinitialisation est invalide ou a expiré' })
  }

  const passwordHash = await bcrypt.hash(newPassword, 12)

  await prisma.$transaction([
    prisma.user.update({ where: { id: resetToken.userId }, data: { passwordHash } }),
    prisma.passwordResetToken.update({ where: { id: resetToken.id }, data: { usedAt: new Date() } }),
    prisma.refreshToken.updateMany({
      where: { userId: resetToken.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    }),
  ])

  res.json({ message: 'Mot de passe réinitialisé avec succès. Vous pouvez vous reconnecter.' })
}

async function me(req, res) {
  const user = await prisma.user.findUnique({ where: { id: req.userId }, include: { patient: true, specialiste: true, medecinLocal: true } })
  if (!user) return res.status(404).json({ message: 'Utilisateur introuvable' })
  res.json(serializeUser(user))
}

/**
 * Changement de mot de passe par son propriétaire.
 *
 * Le mot de passe initial d'un praticien recruté est généré par la plateforme
 * et circule par courriel : il doit pouvoir être remplacé par quelque chose que
 * lui seul connaît. L'oubli de mot de passe (lien par courriel) existait déjà,
 * mais il ne sert à rien quand on connaît son mot de passe et qu'on veut juste
 * en changer.
 *
 * L'ancien mot de passe est exigé même si la session est valide : un poste
 * laissé ouvert ne doit pas suffire à verrouiller le compte de son titulaire.
 */
async function changerMotDePasse(req, res) {
  const { motDePasseActuel, nouveauMotDePasse } = req.body

  const user = await prisma.user.findUnique({
    where: { id: req.userId },
    select: { id: true, passwordHash: true },
  })
  if (!user) return res.status(404).json({ message: 'Compte introuvable' })

  const correct = await motDePasseCorrespond(motDePasseActuel, user.passwordHash)
  if (!correct) {
    return res.status(400).json({ message: 'Le mot de passe actuel est incorrect' })
  }

  if (await bcrypt.compare(nouveauMotDePasse, user.passwordHash)) {
    return res.status(400).json({ message: "Le nouveau mot de passe doit être différent de l'actuel" })
  }

  const passwordHash = await bcrypt.hash(nouveauMotDePasse, 12)
  await prisma.$transaction([
    prisma.user.update({ where: { id: user.id }, data: { passwordHash } }),
    // Toutes les sessions tombent, y compris celle en cours : c'est le
    // comportement attendu quand on change un mot de passe qu'on soupçonne
    // connu d'un tiers, et l'écran redemande une connexion.
    prisma.refreshToken.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    }),
  ])

  await logAction({
    userId: user.id,
    action: 'MOT_DE_PASSE_CHANGE',
    entityType: 'User',
    entityId: user.id,
    ipAddress: req.ip,
  })

  res.json({ message: 'Mot de passe modifié. Reconnectez-vous avec le nouveau.' })
}

/**
 * Ajout ou changement de l'adresse e-mail par son titulaire.
 *
 * Des praticiens sont enrôlés sans adresse : tradipraticiens importés de la
 * cartographie (adresse `.invalid`), médecins dont la coordination n'avait
 * qu'un téléphone, adresse mal saisie au recrutement. Sans adresse valable, ni
 * code de connexion, ni « mot de passe oublié », ni notification n'arrivent.
 *
 * Deux temps, parce que l'adresse devient l'identifiant de connexion ET le canal
 * du code à deux facteurs : une faute de frappe enregistrée sans vérification
 * fermerait le compte à son titulaire. Le code part donc à la NOUVELLE adresse,
 * et rien ne change tant qu'il n'est pas rendu.
 *
 * Le mot de passe est exigé, comme pour le changer : une session laissée ouverte
 * ne doit pas suffire à détourner le compte vers une autre boîte.
 */
const PURPOSE_CHANGEMENT_EMAIL = 'CHANGEMENT_EMAIL'

// L'adresse visée n'est pas stockée en base (pas de colonne pour elle) : elle
// voyage dans un jeton signé, et l'empreinte du code l'inclut. Un code reçu pour
// une adresse ne peut donc pas valider un jeton forgé pour une autre.
const empreinteCodeEmail = (code, email) => hashToken(`${code}:${email}`)

async function demanderChangementEmail(req, res) {
  const { nouvelEmail, motDePasse } = req.body

  const user = await prisma.user.findUnique({ where: { id: req.userId } })
  if (!user || !user.active) return res.status(403).json({ message: 'Ce compte a été désactivé' })

  if (!(await motDePasseCorrespond(motDePasse, user.passwordHash))) {
    return res.status(400).json({ message: 'Mot de passe incorrect' })
  }
  if (estAdresseFictive(nouvelEmail)) {
    return res.status(400).json({ message: 'Cette adresse ne peut pas recevoir de courriel' })
  }
  if (nouvelEmail === user.email) {
    return res.status(400).json({ message: 'C\'est déjà l\'adresse de votre compte' })
  }
  // Le dire révèle qu'un compte existe à cette adresse, mais seulement à un
  // titulaire authentifié qui a redonné son mot de passe, sous limiteur. Le
  // taire laisserait un praticien attendre un code qui ne viendrait jamais.
  const prise = await prisma.user.findUnique({ where: { email: nouvelEmail }, select: { id: true } })
  if (prise) {
    return res.status(409).json({ message: 'Cette adresse est déjà utilisée par un autre compte' })
  }

  // Un seul code vivant à la fois, comme pour le consentement.
  await prisma.twoFactorChallenge.updateMany({
    where: { userId: user.id, purpose: PURPOSE_CHANGEMENT_EMAIL, consumedAt: null },
    data: { consumedAt: new Date() },
  })

  const code = crypto.randomInt(100000, 999999).toString()
  await prisma.twoFactorChallenge.create({
    data: {
      userId: user.id,
      purpose: PURPOSE_CHANGEMENT_EMAIL,
      codeHash: empreinteCodeEmail(code, nouvelEmail),
      expiresAt: new Date(Date.now() + 15 * 60 * 1000),
    },
  })

  await notify(user.id, nouvelEmail, 'CHANGEMENT_EMAIL_CODE', { name: user.fullName, code })
  journaliserCodeEnDeveloppement('CHANGEMENT_EMAIL', nouvelEmail, code)

  const jeton = jwt.sign(
    { sub: user.id, purpose: 'changement-email', email: nouvelEmail },
    env.jwt.accessSecret,
    { expiresIn: '15m' },
  )
  res.json({ jeton, email: nouvelEmail })
}

async function confirmerChangementEmail(req, res) {
  const { jeton, code } = req.body

  let payload
  try {
    payload = jwt.verify(jeton, env.jwt.accessSecret)
  } catch {
    return res.status(401).json({ message: 'Demande expirée : recommencez' })
  }
  if (payload.purpose !== 'changement-email' || payload.sub !== req.userId || !payload.email) {
    return res.status(401).json({ message: 'Demande expirée : recommencez' })
  }

  const challenge = await prisma.twoFactorChallenge.findFirst({
    where: { userId: req.userId, purpose: PURPOSE_CHANGEMENT_EMAIL, consumedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: 'desc' },
  })
  // consommerChallenge hache ce qu'on lui donne : on lui passe le couple
  // code + adresse, à l'image de l'empreinte enregistrée.
  const tentative = await consommerChallenge(challenge, `${code}:${payload.email}`)
  if (tentative.erreur === 'epuise') {
    return res.status(429).json({ message: 'Trop de codes erronés. Recommencez la demande.' })
  }
  if (tentative.erreur) {
    return res.status(401).json({ message: 'Code invalide ou expiré' })
  }

  const avant = await prisma.user.findUnique({ where: { id: req.userId }, select: { email: true, fullName: true } })

  let user
  try {
    user = await prisma.user.update({
      where: { id: req.userId },
      // Le code vient d'être reçu à cette adresse : elle est vérifiée.
      data: { email: payload.email, emailVerified: true },
      include: { patient: true, specialiste: true, medecinLocal: true },
    })
  } catch (err) {
    // Un autre compte a pris l'adresse entre la demande et la confirmation.
    if (err.code === 'P2002') {
      return res.status(409).json({ message: 'Cette adresse est déjà utilisée par un autre compte' })
    }
    throw err
  }

  // Pas les adresses dans le journal : l'audit n'a pas à recopier des
  // coordonnées (même règle que pour le téléphone).
  await logAction({ userId: req.userId, action: 'EMAIL_MODIFIE', entityType: 'User', entityId: req.userId, ipAddress: req.ip })

  // L'ancienne boîte est prévenue : si le changement n'est pas de son fait,
  // c'est le seul signal que son titulaire recevra. Une adresse d'import ne
  // reçoit rien (le mailer l'écarte).
  if (avant?.email) {
    await notify(req.userId, avant.email, 'EMAIL_MODIFIE', { name: avant.fullName })
  }

  res.json(serializeUser(user))
}

module.exports = {
  registerMedecinLocal,
  registerPatient, login, verifyTwoFactor, refresh, logout, me,
  forgotPassword, resetPassword, verifyEmail, resendEmailVerification,
  issueSession, issueTwoFactorChallenge, ROLES_REQUIRING_2FA,
  envoyerCodeConsentement, verifierCodeConsentement, verifierJetonConsentement,
  changerMotDePasse, demanderChangementEmail, confirmerChangementEmail,
}
