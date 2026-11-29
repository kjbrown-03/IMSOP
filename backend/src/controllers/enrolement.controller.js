const crypto = require('crypto')
const bcrypt = require('bcrypt')
const { prisma } = require('../lib/prisma')
const mailer = require('../lib/mailer')
const env = require('../config/env')
const { logAction } = require('../services/auditService')
const { safeUserSelect } = require('../lib/selectors')
const { motDePasseLisible } = require('../lib/motDePasse')
const { DECOUPAGE_CAMEROUN, lieuCamerounValide } = require('../lib/cemac')
const { SPECIALITES_LOCALES, libelleSpecialiteLocale } = require('../lib/specialitesLocales')
const {
  PATHOLOGIES_TRADITIONNELLES,
  GROUPES_PATHOLOGIES,
  specialitesDesPathologies,
  libellePathologie,
} = require('../lib/pathologiesTraditionnelles')
const { envoyerIdentifiants } = require('./candidatures.controller')

/**
 * Enrôlement des praticiens de proximité.
 *
 * Il se faisait sur un formulaire de terrain extérieur, recopié dans un
 * tableur, puis importé par script (scripts/importer-tradipraticiens.js) :
 * trois cents graphies pour soixante maladies, des doublons, et des semaines
 * entre la visite et la fiche.
 *
 * Désormais : une page publique à part (/enrolement), deux formulaires, et le
 * même circuit que la candidature. La fiche part au comité scientifique, qui
 * décide hors plateforme ; la coordination enregistre la décision, et c'est
 * alors seulement qu'un compte naît. Personne n'entre dans l'annuaire sur la
 * seule foi d'un formulaire public.
 *
 * Deux formulaires, parce que ce ne sont pas les mêmes praticiens :
 *  - le médecin traitant déclare des SPÉCIALITÉS et un numéro d'ordre, que
 *    l'écran Habilitations contrôle ;
 *  - le tradipraticien déclare des PATHOLOGIES, dans son vocabulaire, et n'a
 *    pas d'ordre professionnel.
 */

const ROLE_DE_CHEMIN = { 'medecin-traitant': 'MEDECIN_LOCAL', tradipraticien: 'TRADIPRATICIEN' }

async function referentiels(req, res) {
  res.json({
    decoupage: DECOUPAGE_CAMEROUN.regions,
    specialites: SPECIALITES_LOCALES,
    pathologies: PATHOLOGIES_TRADITIONNELLES.map(({ cle, groupe, fr, en }) => ({ cle, groupe, fr, en })),
    groupes: GROUPES_PATHOLOGIES,
  })
}

// Le même praticien enrôlé deux fois apparaîtrait deux fois dans l'annuaire,
// et un patient paierait deux contacts pour une seule personne. Le téléphone
// est le seul repère commun aux fiches importées, qui n'ont pas d'adresse : on
// compare ses chiffres, pas sa graphie (« 6 53 89 17 68 », « +237653891768 »).
const chiffres = (tel) => String(tel || '').replace(/\D/g, '').replace(/^(00)?237(?=\d{9}$)/, '')

async function doublon({ role, phone, email }, { ignorerEnrolementId } = {}) {
  if (email) {
    const compte = await prisma.user.findUnique({ where: { email }, select: { id: true } })
    if (compte) return 'Un compte existe déjà avec cette adresse e-mail'
  }
  const cible = chiffres(phone)
  const fin = cible.slice(-6)
  const [comptes, fiches] = await Promise.all([
    prisma.user.findMany({ where: { role, phone: { contains: fin } }, select: { phone: true } }),
    prisma.enrolement.findMany({
      where: { role, statut: 'EN_ATTENTE', phone: { contains: fin }, ...(ignorerEnrolementId ? { id: { not: ignorerEnrolementId } } : {}) },
      select: { phone: true },
    }),
  ])
  if (comptes.some((u) => chiffres(u.phone) === cible)) return 'Un praticien est déjà enrôlé avec ce numéro de téléphone'
  if (fiches.some((f) => chiffres(f.phone) === cible)) return 'Une fiche avec ce numéro attend déjà la décision du comité scientifique'
  return null
}

// --- Dépôt public --------------------------------------------------------------

function ficheEnTexte(role, d) {
  const ligne = (libelle, valeur) => (valeur || valeur === 0 ? `${libelle} : ${valeur}` : null)
  const lieu = [d.quartier, d.arrondissement, d.departement, d.region].filter(Boolean).join(', ')
  const tradi = role === 'TRADIPRATICIEN'
  return [
    `Enrôlement ${tradi ? 'TRADIPRATICIEN' : 'MÉDECIN TRAITANT'}`,
    '',
    ligne('Nom', d.fullName),
    ligne('Sexe', d.sexe === 'F' ? 'Féminin' : d.sexe === 'M' ? 'Masculin' : null),
    ligne('Année de naissance', d.anneeNaissance),
    ligne('Lieu de naissance', d.lieuNaissance),
    ligne('Téléphone', d.phone),
    ligne('Autre numéro', d.autrePhone),
    ligne('E-mail', d.email || (tradi ? 'aucune' : null)),
    ligne("Lieu d'exercice", lieu),
    ligne('District de santé', d.districtSante),
    ligne('Aire de santé', d.aireSante),
    ligne('Formation sanitaire', d.etablissement),
    ligne('Adresse du cabinet', d.annuaireAdresse),
    ligne("Numéro d'ordre", d.numeroOrdre),
    ligne("Années d'expérience", d.anneesExperience != null ? `${d.anneesExperience} an(s)` : null),
    '',
    ...(tradi
      ? ['Pathologies prises en charge :', ...d.pathologies.map((p) => `  - ${libellePathologie(p)}`), ...(d.autresPathologies ? [`  - Autres : ${d.autresPathologies}`] : [])]
      : ['Spécialités :', ...d.specialites.map((s) => `  - ${libelleSpecialiteLocale(s)}`)]),
    '',
    "Pour donner suite, transmettez votre décision à la coordination médicale, qui l'appliquera depuis l'écran « Enrôlements reçus » de la plateforme.",
  ]
    .filter((l) => l !== null)
    .join('\n')
}

async function deposer(req, res) {
  const role = ROLE_DE_CHEMIN[req.params.nature]
  const d = req.body
  if (!lieuCamerounValide({ region: d.region, departement: d.departement, arrondissement: d.arrondissement })) {
    return res.status(400).json({ message: 'Lieu inconnu dans le découpage du Cameroun' })
  }
  const conflit = await doublon({ role, phone: d.phone, email: d.email })
  if (conflit) return res.status(409).json({ message: conflit })

  const fiche = await prisma.enrolement.create({
    data: { role, fullName: d.fullName, phone: d.phone, email: d.email || null, donnees: d },
  })

  await logAction({
    action: 'ENROLEMENT_DEPOSE',
    entityType: 'Enrolement',
    entityId: fiche.id,
    metadata: { role },
    ipAddress: req.ip,
  })

  // Le comité scientifique n'a pas de compte : il reçoit la fiche dans sa boîte
  // et décide de son côté. Attendu, et non lancé en arrière-plan : la page doit
  // dire la vérité sur ce qui est parti.
  if (env.comite.emails.length === 0) {
    console.warn('[enrolement] COMITE_EMAILS non configuré : le comité ne recevra pas cette fiche')
  }
  const sujet = `IMSOP — enrôlement ${role === 'TRADIPRATICIEN' ? 'tradipraticien' : 'médecin traitant'} : ${d.fullName}`
  const texte = ficheEnTexte(role, d)
  const envois = await Promise.allSettled(env.comite.emails.map((to) => mailer.sendMail({ to, subject: sujet, text: texte })))
  const transmise = envois.length > 0 && envois.every((e) => e.status === 'fulfilled')
  for (const e of envois) if (e.status === 'rejected') console.error('envoi de la fiche au comité échoué', e.reason)

  if (d.email) {
    mailer.sendMail({
      to: d.email,
      subject: 'IMSOP — votre fiche d\'enrôlement a bien été reçue',
      text: `Bonjour ${d.fullName},\n\nVotre fiche d'enrôlement a bien été reçue. Le comité scientifique l'examinera ; vous recevrez vos identifiants de connexion par e-mail s'il la retient.\n\nL'équipe IMSOP`,
    }).catch((err) => console.error('accusé de réception enrôlement échoué', err))
  }

  res.status(201).json({ id: fiche.id, transmiseAuComite: transmise })
}

// --- Décision du comité, enregistrée par la coordination ------------------------

async function lister(req, res) {
  const statut = req.query.statut || 'EN_ATTENTE'
  const fiches = await prisma.enrolement.findMany({
    where: { statut, ...(req.query.role ? { role: req.query.role } : {}) },
    orderBy: { createdAt: 'desc' },
    take: 200,
  })
  res.json(fiches)
}

function lieuDe(d) {
  return {
    pays: 'cm',
    region: d.region,
    departement: d.departement,
    arrondissement: d.arrondissement || null,
    quartier: d.quartier || null,
  }
}

function presentationTradipraticien(d) {
  const soins = [...d.pathologies.map(libellePathologie), ...(d.autresPathologies ? [d.autresPathologies] : [])]
  const morceaux = [`Soins déclarés : ${soins.join(', ')}.`]
  if (d.aireSante) morceaux.push(`Aire de santé : ${d.aireSante}.`)
  if (d.autrePhone) morceaux.push(`Autre numéro : ${d.autrePhone}.`)
  const texte = morceaux.join(' ')
  return texte.length > 600 ? `${texte.slice(0, 597)}...` : texte
}

function profilMedecin(d, auteurId) {
  return {
    ...lieuDe(d),
    typePratique: 'CONVENTIONNEL',
    specialite: d.specialites.map(libelleSpecialiteLocale).join(', '),
    etablissement: d.etablissement || null,
    numeroOrdre: d.numeroOrdre,
    sexe: d.sexe || null,
    annuaireSpecialites: d.specialites,
    annuaireAdresse: d.annuaireAdresse || null,
    annuaireExperience: d.anneesExperience ?? null,
    // Retenu par le comité, comme un candidat : c'est ce qui l'ouvre à
    // l'annuaire. Son numéro d'ordre reste à contrôler (CDC §16) sur l'écran
    // Habilitations, et il n'y figure que s'il le demande lui-même : c'est son
    // engagement, pas celui de la coordination.
    verificationStatus: 'EN_VERIFICATION',
    valideParComite: true,
    valideParComiteLe: new Date(),
    annuaireVisible: false,
    enroleParId: auteurId,
    enroleLe: new Date(),
  }
}

function profilTradipraticien(d, auteurId) {
  return {
    ...lieuDe(d),
    typePratique: 'TRADITIONNEL',
    specialite: 'Tradipraticien',
    sexe: d.sexe,
    anneeNaissance: d.anneeNaissance ?? null,
    lieuNaissance: d.lieuNaissance || null,
    districtSante: d.districtSante || null,
    aireSante: d.aireSante || null,
    pathologies: d.pathologies,
    annuaireSpecialites: specialitesDesPathologies(d.pathologies),
    annuaireExperience: d.anneesExperience ?? null,
    annuairePresentation: presentationTradipraticien(d),
    // Retenu par le comité, sans ordre professionnel à contrôler : visible
    // d'emblée, comme les tradipraticiens de la cartographie. Le téléphone est
    // obligatoire au dépôt, la mise en relation a donc un numéro à livrer.
    verificationStatus: 'VALIDE',
    verifiedAt: new Date(),
    verifiedById: auteurId,
    valideParComite: true,
    valideParComiteLe: new Date(),
    annuaireVisible: true,
    enroleParId: auteurId,
    enroleLe: new Date(),
  }
}

async function creerCompte(req, res) {
  const fiche = await prisma.enrolement.findUnique({ where: { id: req.params.id } })
  if (!fiche) return res.status(404).json({ message: 'Fiche introuvable' })
  if (fiche.statut !== 'EN_ATTENTE') return res.status(409).json({ message: 'Cette fiche a déjà été traitée' })

  const d = fiche.donnees
  // Le temps du comité, un compte a pu naître par une autre porte.
  const conflit = await doublon({ role: fiche.role, phone: fiche.phone, email: fiche.email }, { ignorerEnrolementId: fiche.id })
  if (conflit) return res.status(409).json({ message: conflit })

  const tradi = fiche.role === 'TRADIPRATICIEN'
  // Sans adresse, une adresse réservée (`.invalid`, jamais attribuée) tient la
  // place, comme à l'import : aucun courriel n'y part (voir lib/mailer.js). Le
  // mot de passe est tiré puis jeté — il n'y a personne à qui l'envoyer. Le
  // praticien figure dans l'annuaire mais ne peut pas se connecter tant
  // qu'une vraie adresse n'est pas attachée à son compte ; l'écran le dit.
  const sansEmail = !fiche.email
  const email = fiche.email || `tp-${crypto.randomBytes(8).toString('hex')}@tradipraticiens.imsop.invalid`
  const motDePasse = sansEmail ? crypto.randomBytes(32).toString('hex') : motDePasseLisible()

  // Conditionnel : deux clics de la coordination ne créent pas deux comptes.
  const pris = await prisma.enrolement.updateMany({
    where: { id: fiche.id, statut: 'EN_ATTENTE' },
    data: { statut: 'COMPTE_CREE', traiteParId: req.userId, traiteLe: new Date() },
  })
  if (pris.count === 0) return res.status(409).json({ message: 'Cette fiche a déjà été traitée' })

  let user
  try {
    user = await prisma.user.create({
      data: {
        email,
        passwordHash: await bcrypt.hash(motDePasse, 12),
        fullName: fiche.fullName,
        phone: fiche.phone,
        role: fiche.role,
        twoFactorEnabled: true,
        emailVerified: !sansEmail,
        medecinLocal: { create: tradi ? profilTradipraticien(d, req.userId) : profilMedecin(d, req.userId) },
      },
      select: { ...safeUserSelect, medecinLocal: true },
    })
  } catch (err) {
    await prisma.enrolement.update({ where: { id: fiche.id }, data: { statut: 'EN_ATTENTE', traiteParId: null, traiteLe: null } })
    throw err
  }
  await prisma.enrolement.update({ where: { id: fiche.id }, data: { compteUserId: user.id } })

  await logAction({
    userId: req.userId,
    action: 'COMPTE_CREE_DEPUIS_ENROLEMENT',
    entityType: 'User',
    entityId: user.id,
    metadata: { enrolementId: fiche.id, role: fiche.role, sansEmail },
    ipAddress: req.ip,
  })

  if (sansEmail) return res.status(201).json({ user, identifiantsEnvoyes: false, connexionPossible: false })

  const envoi = await envoyerIdentifiants({
    user,
    motDePasse,
    role: fiche.role,
    auteurId: req.userId,
    ip: req.ip,
    motif: 'Le comité scientifique a retenu votre fiche d\'enrôlement et votre compte est créé.',
  })
  res.status(201).json({ user, identifiantsEnvoyes: envoi.envoye, connexionPossible: true })
}

async function ecarter(req, res) {
  const r = await prisma.enrolement.updateMany({
    where: { id: req.params.id, statut: 'EN_ATTENTE' },
    data: { statut: 'REFUSEE', motifRefus: req.body.motif, traiteParId: req.userId, traiteLe: new Date() },
  })
  if (r.count === 0) return res.status(409).json({ message: 'Cette fiche a déjà été traitée' })
  await logAction({
    userId: req.userId,
    action: 'ENROLEMENT_ECARTE',
    entityType: 'Enrolement',
    entityId: req.params.id,
    ipAddress: req.ip,
  })
  res.json({ ok: true })
}

module.exports = { referentiels, deposer, lister, creerCompte, ecarter }
