const { v4: uuidv4 } = require('uuid')
const { prisma } = require('../lib/prisma')
// Le module, pas la fonction : les tests le substituent.
const s3 = require('../lib/s3')
const mailer = require('../lib/mailer')
const env = require('../config/env')
const { servirObjet } = require('../lib/servirFichier')
const { logAction } = require('../services/auditService')
const { notify } = require('../services/notificationService')
const { libelleSpecialiteLocale } = require('../lib/specialitesLocales')

// Ce que soigne un praticien de l'annuaire, tradipraticien ou médecin traitant,
// décide des patients que l'annuaire lui envoie : des inconnus qui paient pour
// être mis en relation. Il ne l'écrit donc pas lui-même. Le circuit est celui
// des candidatures :
//   praticien -> comité scientifique (par courriel, il n'a pas de compte)
//   comité -> coordination (hors plateforme)
//   coordination -> praticien (elle enregistre la décision, il est prévenu)
// Les spécialités n'atteignent sa fiche qu'à l'acceptation.

const SELECT_PIECE = { id: true, filename: true, mimeType: true, sizeBytes: true, createdAt: true }

// Au-delà, beaucoup de messageries refusent le courriel entier (25 Mo chez
// Gmail, encodage base64 compris) : le comité ne recevrait rien du tout. Les
// pièces restent alors consultables par la coordination.
const PIECES_JOINTES_MAX_OCTETS = 15 * 1024 * 1024

async function profilPraticien(req, res) {
  const medecin = await prisma.medecinLocal.findUnique({
    where: { userId: req.userId },
    select: { id: true, annuaireSpecialites: true, typePratique: true, pays: true, ville: true, region: true, departement: true, arrondissement: true, quartier: true },
  })
  if (!medecin) res.status(404).json({ message: 'Profil praticien introuvable' })
  return medecin
}

/**
 * Le courriel au comité scientifique : tout ce qu'il faut pour décider sans se
 * connecter, comme pour une candidature.
 */
function demandeEnTexte({ demande, praticien, medecin, role, piecesJointes, nbPieces }) {
  const traditionnel = role === 'TRADIPRATICIEN'
  const ligne = (libelle, valeur) => (valeur ? `${libelle} : ${valeur}` : null)
  const noms = (liste) => liste.map(libelleSpecialiteLocale).join(', ')
  const lieu = [medecin.quartier, medecin.arrondissement, medecin.departement, medecin.region, medecin.ville]
    .filter(Boolean).join(', ')
  return [
    `Demande de prise en charge — ${traditionnel ? 'TRADIPRATICIEN' : 'MÉDECIN TRAITANT'}`,
    '',
    ligne('Praticien', praticien.fullName),
    // Une adresse d'import (.invalid) n'apprendrait rien au comité.
    ligne('E-mail', mailer.estAdresseFictive(praticien.email) ? null : praticien.email),
    ligne('Téléphone', praticien.phone),
    ligne('Lieu d\'exercice', lieu),
    ligne('Déjà pris en charge', medecin.annuaireSpecialites.length ? noms(medecin.annuaireSpecialites) : 'rien pour le moment'),
    ligne('Demandé', noms(demande.specialites)),
    '',
    'Explication du praticien :',
    demande.motif,
    '',
    piecesJointes
      ? `Les ${nbPieces} justificatif(s) sont joints à ce message.`
      : `Les ${nbPieces} justificatif(s) sont trop lourds pour un courriel : la coordination peut vous les transmettre.`,
    '',
    "Pour donner suite, transmettez votre décision à la coordination médicale (et le motif en cas de refus) : elle l'enregistrera sur la plateforme, et le praticien en sera prévenu.",
  ]
    .filter((l) => l !== null)
    .join('\n')
}

function envoyerAuComite({ demande, praticien, medecin, role, fichiers }) {
  // Sans adresse configurée, rien ne part : la demande attendrait une décision
  // que personne n'a été invité à prendre. La coordination le verra au journal.
  if (env.comite.emails.length === 0) {
    console.warn('[prises-en-charge] COMITE_EMAILS non configuré : le comité ne recevra pas cette demande')
    return
  }
  const total = fichiers.reduce((n, f) => n + f.size, 0)
  const piecesJointes = total <= PIECES_JOINTES_MAX_OCTETS
  const text = demandeEnTexte({ demande, praticien, medecin, role, piecesJointes, nbPieces: fichiers.length })
  const attachments = piecesJointes
    ? fichiers.map((f) => ({ filename: f.originalname, content: f.buffer, contentType: f.mimetype }))
    : []
  for (const destinataire of env.comite.emails) {
    mailer.sendMail({
      to: destinataire,
      subject: `IMSOP — demande de prise en charge (${role === 'TRADIPRATICIEN' ? 'tradipraticien' : 'médecin traitant'}) : ${praticien.fullName}`,
      text,
      attachments,
    }).catch((err) => console.error('envoi de la demande de prise en charge au comité échoué', err))
  }
}

async function creer(req, res) {
  const medecin = await profilPraticien(req, res)
  if (!medecin) return

  const fichiers = req.files || []
  if (fichiers.length === 0) {
    return res.status(400).json({ message: 'Joignez au moins un justificatif à votre demande' })
  }

  // On ne redemande pas ce qu'on a déjà : le comité n'aurait rien à juger.
  const nouvelles = [...new Set(req.body.specialites)].filter((s) => !medecin.annuaireSpecialites.includes(s))
  if (nouvelles.length === 0) {
    return res.status(400).json({ message: 'Vous prenez déjà en charge tout ce que vous demandez' })
  }

  // Une demande à la fois : deux demandes croisées laisseraient le comité
  // juger l'une sans voir l'autre.
  const enCours = await prisma.demandePriseEnCharge.count({
    where: { medecinLocalId: medecin.id, statut: 'EN_ATTENTE' },
  })
  if (enCours > 0) {
    return res.status(409).json({ message: 'Une demande est déjà en cours d’examen. Attendez la réponse du comité scientifique.' })
  }

  // Les fichiers d'abord : une demande sans ses pièces ne doit jamais exister,
  // le comité la refuserait faute de preuve.
  const pieces = []
  for (const f of fichiers) {
    const storageKey = `prises-en-charge/${medecin.id}/${uuidv4()}-${f.originalname}`
    await s3.putObject(storageKey, f.buffer, f.mimetype)
    pieces.push({ filename: f.originalname, mimeType: f.mimetype, sizeBytes: f.size, storageKey })
  }

  const demande = await prisma.demandePriseEnCharge.create({
    data: {
      medecinLocalId: medecin.id,
      specialites: nouvelles,
      motif: req.body.motif,
      pieces: { create: pieces },
    },
    include: { pieces: { select: SELECT_PIECE } },
  })

  await logAction({
    userId: req.userId,
    action: 'PRISE_EN_CHARGE_DEMANDEE',
    entityType: 'DemandePriseEnCharge',
    entityId: demande.id,
    metadata: { specialites: nouvelles, pieces: pieces.length },
    ipAddress: req.ip,
  })

  const praticien = await prisma.user.findUnique({
    where: { id: req.userId },
    select: { fullName: true, email: true, phone: true },
  })
  envoyerAuComite({ demande, praticien, medecin, role: req.userRole, fichiers })

  // Volontairement, la coordination n'est PAS prévenue ici, comme pour les
  // candidatures : c'est le comité qui lui transmet sa décision. La demande
  // reste visible dans son écran « Prises en charge », pour qu'elle y retrouve
  // le dossier quand la réponse du comité lui parvient.

  res.status(201).json(demande)
}

async function mesDemandes(req, res) {
  const medecin = await profilPraticien(req, res)
  if (!medecin) return
  const demandes = await prisma.demandePriseEnCharge.findMany({
    where: { medecinLocalId: medecin.id },
    orderBy: { createdAt: 'desc' },
    take: 20,
    select: {
      id: true, specialites: true, motif: true, statut: true, motifRefus: true, traiteLe: true, createdAt: true,
      pieces: { select: SELECT_PIECE },
    },
  })
  res.json(demandes)
}

async function lister(req, res) {
  const statut = req.query.statut || 'EN_ATTENTE'
  const demandes = await prisma.demandePriseEnCharge.findMany({
    where: { statut },
    // Les plus anciennes d'abord tant qu'elles attendent : premier arrivé,
    // premier servi. Les plus récentes d'abord dans l'historique.
    orderBy: { createdAt: statut === 'EN_ATTENTE' ? 'asc' : 'desc' },
    take: 100,
    include: {
      pieces: { select: SELECT_PIECE },
      medecinLocal: {
        select: {
          id: true, annuaireSpecialites: true, typePratique: true, pays: true, ville: true, region: true, departement: true, arrondissement: true, quartier: true,
          user: { select: { id: true, fullName: true, email: true, phone: true, role: true } },
        },
      },
    },
  })
  res.json(demandes)
}

async function decider(req, res) {
  const { decision, motifRefus } = req.body
  const demande = await prisma.demandePriseEnCharge.findUnique({
    where: { id: req.params.id },
    include: { medecinLocal: { select: { id: true, user: { select: { id: true, email: true, fullName: true, role: true } } } } },
  })
  if (!demande) return res.status(404).json({ message: 'Demande introuvable' })

  // Écriture sous condition, comme les paiements : deux coordinateurs qui
  // cliquent en même temps ne doivent pas tous deux statuer, ni un refus
  // arrivé second défaire une acceptation.
  const resultat = await prisma.$transaction(async (tx) => {
    const { count } = await tx.demandePriseEnCharge.updateMany({
      where: { id: demande.id, statut: 'EN_ATTENTE' },
      data: {
        statut: decision,
        motifRefus: decision === 'REFUSEE' ? motifRefus : null,
        traiteParId: req.userId,
        traiteLe: new Date(),
      },
    })
    if (count === 0) return null
    if (decision === 'ACCEPTEE') {
      const m = await tx.medecinLocal.findUnique({ where: { id: demande.medecinLocalId }, select: { annuaireSpecialites: true } })
      await tx.medecinLocal.update({
        where: { id: demande.medecinLocalId },
        data: { annuaireSpecialites: [...new Set([...m.annuaireSpecialites, ...demande.specialites])] },
      })
    }
    return true
  })
  if (!resultat) return res.status(409).json({ message: 'Cette demande a déjà été traitée' })

  await logAction({
    userId: req.userId,
    action: decision === 'ACCEPTEE' ? 'PRISE_EN_CHARGE_ACCEPTEE' : 'PRISE_EN_CHARGE_REFUSEE',
    entityType: 'DemandePriseEnCharge',
    entityId: demande.id,
    metadata: { specialites: demande.specialites, praticien: demande.medecinLocal.user.id },
    ipAddress: req.ip,
  })

  const praticien = demande.medecinLocal.user
  notify(praticien.id, praticien.email, 'PRISE_EN_CHARGE_TRAITEE', {
    name: praticien.fullName,
    traditionnel: praticien.role === 'TRADIPRATICIEN',
    acceptee: decision === 'ACCEPTEE',
    reason: decision === 'REFUSEE' ? motifRefus : undefined,
  }).catch((err) => console.error('notification de décision de prise en charge', err))

  const maj = await prisma.demandePriseEnCharge.findUnique({ where: { id: demande.id }, include: { pieces: { select: SELECT_PIECE } } })
  res.json(maj)
}

async function telechargerPiece(req, res) {
  const piece = await prisma.pieceDemandePriseEnCharge.findUnique({
    where: { id: req.params.id },
    include: { demande: { select: { medecinLocal: { select: { userId: true } } } } },
  })
  if (!piece) return res.status(404).json({ message: 'Pièce introuvable' })

  const estProprietaire = piece.demande.medecinLocal.userId === req.userId
  const estControleur = ['COORDINATEUR', 'ADMIN'].includes(req.userRole)
  // 404 plutôt que 403 : on ne confirme pas qu'une pièce d'un autre existe.
  if (!estProprietaire && !estControleur) return res.status(404).json({ message: 'Pièce introuvable' })

  await logAction({
    userId: req.userId,
    action: 'PRISE_EN_CHARGE_PIECE_CONSULTEE',
    entityType: 'PieceDemandePriseEnCharge',
    entityId: piece.id,
    ipAddress: req.ip,
  })
  await servirObjet(res, piece.storageKey, { filename: piece.filename, contentType: piece.mimeType })
}

module.exports = { creer, mesDemandes, lister, decider, telechargerPiece }
