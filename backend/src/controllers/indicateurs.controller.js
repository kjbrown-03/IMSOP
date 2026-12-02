const { Prisma } = require('@prisma/client')
const { prisma } = require('../lib/prisma')
const { normaliser } = require('../lib/triage')
const { PAYS_CEMAC } = require('../lib/cemac')

/**
 * Indicateurs de la médecine traditionnelle, à deux échelles :
 *
 * - le tradipraticien voit SES chiffres, tirés de son propre registre ;
 * - le ministère (MINSANTE) voit les mêmes chiffres additionnés sur tous les
 *   tradipraticiens, plus l'état du réseau de praticiens.
 *
 * Le registre est le carnet privé du praticien. Le ministère n'en reçoit donc
 * que des DÉCOMPTES : aucune requête ci-dessous ne renvoie un nom de patient,
 * un diagnostic ou une ligne du registre. Les thérapeutiques sont citées parce
 * qu'elles décrivent une pratique, pas une personne.
 */

// Le Cameroun et ses voisins CEMAC sont à UTC+1 toute l'année (pas d'heure
// d'été). Sans ce décalage, un patient enregistré le 1er à 0 h 30 heure locale
// tombait dans le mois précédent : la base stocke en UTC.
const DECALAGE_LOCAL = "interval '1 hour'"
const DECALAGE_LOCAL_MS = 3600 * 1000

const SEUIL_PRATICIEN_ACTIF = 10
const TRANCHES_AGE = [
  [0, 4], [5, 14], [15, 24], [25, 34], [35, 44], [45, 54], [55, 64], [65, null],
]

const moisLocal = (date) => new Date(date.getTime() + DECALAGE_LOCAL_MS).toISOString().slice(0, 7)

// Début (UTC) du mois local `aaaa-mm`.
function debutDuMois(mois) {
  const [a, m] = mois.split('-').map(Number)
  return new Date(Date.UTC(a, m - 1, 1) - DECALAGE_LOCAL_MS)
}

function moisSuivant(mois) {
  const [a, m] = mois.split('-').map(Number)
  return m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, '0')}`
}

// Les douze derniers mois, le mois en cours compris. Un mois sans patient doit
// figurer avec zéro : une courbe qui saute les mois vides ment sur la tendance.
function douzeDerniersMois(maintenant = new Date()) {
  const liste = [moisLocal(maintenant)]
  while (liste.length < 12) {
    const [a, m] = liste[0].split('-').map(Number)
    liste.unshift(m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`)
  }
  return liste
}

function libelleTranche([min, max]) {
  return max === null ? `${min}+` : `${min}-${max}`
}

function trancheDe(age) {
  return TRANCHES_AGE.find(([min, max]) => age >= min && (max === null || age <= max))
}

// `medecinLocalId` absent = échelle nationale, tous tradipraticiens confondus.
// Le filtre sur la pratique reste posé même à l'échelle nationale : un compte
// passé de traditionnel à conventionnel ne doit plus compter.
function filtreRegistre(medecinLocalId) {
  return medecinLocalId
    ? { medecinLocalId }
    : { medecinLocal: { typePratique: 'TRADITIONNEL' } }
}

function filtreSql(medecinLocalId) {
  return medecinLocalId
    ? Prisma.sql`p."medecinLocalId" = ${medecinLocalId}`
    : Prisma.sql`m."typePratique" = 'TRADITIONNEL'`
}

async function patientsParMois(medecinLocalId, mois) {
  const lignes = await prisma.$queryRaw`
    SELECT to_char(p."createdAt" + ${Prisma.raw(DECALAGE_LOCAL)}, 'YYYY-MM') AS mois, count(*)::int AS n
    FROM "PatientRegistre" p JOIN "MedecinLocal" m ON m.id = p."medecinLocalId"
    WHERE ${filtreSql(medecinLocalId)} AND p."createdAt" >= ${debutDuMois(mois[0])}
    GROUP BY 1`
  const parMois = new Map(lignes.map((l) => [l.mois, l.n]))
  return mois.map((m) => ({ mois: m, nombre: parMois.get(m) ?? 0 }))
}

async function referencesParMois(medecinLocalId, mois) {
  const lignes = await prisma.$queryRaw`
    SELECT to_char(p."referenceLe" + ${Prisma.raw(DECALAGE_LOCAL)}, 'YYYY-MM') AS mois,
           p."referenceVers"::text AS vers, count(*)::int AS n
    FROM "PatientRegistre" p JOIN "MedecinLocal" m ON m.id = p."medecinLocalId"
    WHERE ${filtreSql(medecinLocalId)} AND p."referenceVers" IS NOT NULL
      AND p."referenceLe" >= ${debutDuMois(mois[0])}
    GROUP BY 1, 2`
  const table = new Map(mois.map((m) => [m, { mois: m, HOPITAL_CONVENTIONNEL: 0, AUTRE_TRADIPRATICIEN: 0 }]))
  for (const l of lignes) {
    const ligne = table.get(l.mois)
    if (ligne) ligne[l.vers] = l.n
  }
  return [...table.values()]
}

// Sexe et pyramide des âges sortent d'un même regroupement : une seule requête
// au lieu de deux, et les deux graphiques ne peuvent pas se contredire.
async function sexeEtAges(medecinLocalId) {
  const groupes = await prisma.patientRegistre.groupBy({
    by: ['age', 'sexe'],
    where: filtreRegistre(medecinLocalId),
    _count: { _all: true },
  })
  const parSexe = { MASCULIN: 0, FEMININ: 0 }
  const pyramide = TRANCHES_AGE.map((t) => ({ tranche: libelleTranche(t), MASCULIN: 0, FEMININ: 0 }))
  for (const g of groupes) {
    parSexe[g.sexe] += g._count._all
    const i = TRANCHES_AGE.indexOf(trancheDe(g.age))
    if (i >= 0) pyramide[i][g.sexe] += g._count._all
  }
  return { total: parSexe.MASCULIN + parSexe.FEMININ, parSexe, pyramide }
}

/**
 * Regroupe des libellés saisis librement. « Cameroun », « cameroun » et
 * « Cameroun » suivi d'une espace comptaient pour trois pays : on compare la
 * forme normalisée (casse, accents, ligatures) et on affiche la plus fréquente.
 */
function regrouperLibelles(entrees, limite) {
  const groupes = new Map()
  for (const { libelle, nombre } of entrees) {
    const propre = String(libelle || '').trim().replace(/\s+/g, ' ')
    const cle = normaliser(propre)
    if (!cle) continue
    const g = groupes.get(cle) || { total: 0, formes: new Map() }
    g.total += nombre
    g.formes.set(propre, (g.formes.get(propre) || 0) + nombre)
    groupes.set(cle, g)
  }
  const tries = [...groupes.values()]
    .map((g) => ({
      libelle: [...g.formes.entries()].sort((a, b) => b[1] - a[1])[0][0],
      nombre: g.total,
    }))
    .sort((a, b) => b.nombre - a.nombre || a.libelle.localeCompare(b.libelle, 'fr'))
  if (tries.length <= limite) return { elements: tries, autres: 0 }
  const autres = tries.slice(limite).reduce((s, e) => s + e.nombre, 0)
  return { elements: tries.slice(0, limite), autres }
}

async function paysOrigine() {
  const groupes = await prisma.patientRegistre.groupBy({
    by: ['paysOrigine'],
    where: filtreRegistre(null),
    _count: { _all: true },
  })
  return regrouperLibelles(groupes.map((g) => ({ libelle: g.paysOrigine, nombre: g._count._all })), 10)
}

// Une fiche porte souvent plusieurs remèdes : « Décoction d'écorces, massage ».
// Les compter comme une seule thérapeutique rendrait chaque combinaison unique,
// et le classement vide de sens.
const SEPARATEURS_THERAPEUTIQUE = /[,;+/\n]|\s+et\s+/i

async function therapeutiques() {
  const groupes = await prisma.patientRegistre.groupBy({
    by: ['therapeutique'],
    where: filtreRegistre(null),
    _count: { _all: true },
  })
  const entrees = groupes.flatMap((g) =>
    g.therapeutique.split(SEPARATEURS_THERAPEUTIQUE)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2)
      .map((t) => ({ libelle: t.charAt(0).toUpperCase() + t.slice(1), nombre: g._count._all })),
  )
  return regrouperLibelles(entrees, 12)
}

async function tauxReference(total) {
  const referes = await prisma.patientRegistre.count({
    where: { ...filtreRegistre(null), referenceVers: { not: null } },
  })
  // Sans patient, il n'y a pas de taux : 0 % affirmerait que personne n'est
  // orienté, ce qu'on ne sait pas.
  return { referes, total, taux: total ? referes / total : null }
}

async function etatDesPraticiens() {
  const tradi = { typePratique: 'TRADITIONNEL' }
  const [inscrits, habilites, retenusComite, visibles] = await Promise.all([
    prisma.medecinLocal.count({ where: tradi }),
    prisma.medecinLocal.count({ where: { ...tradi, verificationStatus: 'VALIDE' } }),
    prisma.medecinLocal.count({ where: { ...tradi, valideParComite: true } }),
    prisma.medecinLocal.count({ where: { ...tradi, annuaireVisible: true } }),
  ])
  return { inscrits, habilites, retenusComite, visibles }
}

async function repartitionGeographique() {
  const groupes = await prisma.medecinLocal.groupBy({
    by: ['pays', 'ville'],
    where: { typePratique: 'TRADITIONNEL' },
    _count: { _all: true },
  })
  const parPays = new Map()
  for (const g of groupes) {
    const code = String(g.pays || '').toLowerCase()
    const nom = PAYS_CEMAC[code]?.nom || (g.pays ? g.pays : null)
    const cle = nom || '—'
    const p = parPays.get(cle) || { pays: nom, nombre: 0, villes: [] }
    p.nombre += g._count._all
    p.villes.push({ ville: g.ville, nombre: g._count._all })
    parPays.set(cle, p)
  }
  return [...parPays.values()]
    .map((p) => ({ ...p, villes: p.villes.sort((a, b) => b.nombre - a.nombre) }))
    .sort((a, b) => b.nombre - a.nombre)
}

// Un tradipraticien arrive par deux portes : la candidature en ligne
// (Candidature, pratique traditionnelle) et l'enrôlement de terrain
// (Enrolement, rôle TRADIPRATICIEN). Ne compter que la première aurait fait
// croire au ministère que presque personne ne postule.
async function candidatures() {
  const [parCandidature, parEnrolement] = await Promise.all([
    prisma.candidature.groupBy({
      by: ['statut'],
      where: { type: 'MEDECIN_LOCAL', typePratique: 'TRADITIONNEL' },
      _count: { _all: true },
    }),
    prisma.enrolement.groupBy({
      by: ['statut'],
      where: { role: 'TRADIPRATICIEN' },
      _count: { _all: true },
    }),
  ])
  const parStatut = { EN_ATTENTE: 0, ACCEPTEE: 0, REFUSEE: 0, COMPTE_CREE: 0 }
  for (const g of [...parCandidature, ...parEnrolement]) parStatut[g.statut] += g._count._all
  const recues = Object.values(parStatut).reduce((s, n) => s + n, 0)
  return {
    recues,
    enAttente: parStatut.EN_ATTENTE,
    refusees: parStatut.REFUSEE,
    // Accepter et créer le compte sont deux étapes (voir CandidatureStatut) :
    // pour le ministère, les deux veulent dire « retenu ».
    retenues: parStatut.ACCEPTEE + parStatut.COMPTE_CREE,
  }
}

/**
 * Tradipraticiens classés par nouveaux patients enregistrés dans le mois.
 * « Actif » = au moins SEUIL_PRATICIEN_ACTIF nouveaux patients dans le mois :
 * critère fixé par la coordination pour la présentation au ministère.
 */
async function plusActifs(mois) {
  const debut = debutDuMois(mois)
  const fin = debutDuMois(moisSuivant(mois))
  const groupes = await prisma.patientRegistre.groupBy({
    by: ['medecinLocalId'],
    where: { ...filtreRegistre(null), createdAt: { gte: debut, lt: fin } },
    _count: { _all: true },
  })
  if (!groupes.length) return []
  const medecins = await prisma.medecinLocal.findMany({
    where: { id: { in: groupes.map((g) => g.medecinLocalId) } },
    select: { id: true, ville: true, pays: true, user: { select: { fullName: true } } },
  })
  const parId = new Map(medecins.map((m) => [m.id, m]))
  return groupes
    .map((g) => {
      const m = parId.get(g.medecinLocalId)
      return {
        id: g.medecinLocalId,
        nom: m?.user?.fullName ?? '—',
        ville: m?.ville ?? null,
        pays: PAYS_CEMAC[String(m?.pays || '').toLowerCase()]?.nom ?? null,
        nouveauxPatients: g._count._all,
        actif: g._count._all >= SEUIL_PRATICIEN_ACTIF,
      }
    })
    .sort((a, b) => b.nouveauxPatients - a.nouveauxPatients || a.nom.localeCompare(b.nom, 'fr'))
    .slice(0, 15)
}

// --- Points d'entrée ---------------------------------------------------------

async function indicateursTradipraticien(req, res) {
  const medecin = await prisma.medecinLocal.findUnique({
    where: { userId: req.userId },
    select: { id: true, typePratique: true },
  })
  if (!medecin) return res.status(404).json({ message: 'Profil tradipraticien introuvable' })
  // La route exige déjà le rôle TRADIPRATICIEN. On vérifie aussi la pratique :
  // c'est elle que filtrent les chiffres nationaux, les deux doivent concorder.
  if (medecin.typePratique !== 'TRADITIONNEL') {
    return res.status(403).json({ message: 'Ces indicateurs sont réservés aux tradipraticiens' })
  }
  const mois = douzeDerniersMois()
  const [{ total, parSexe, pyramide }, parMois, references] = await Promise.all([
    sexeEtAges(medecin.id),
    patientsParMois(medecin.id, mois),
    referencesParMois(medecin.id, mois),
  ])
  res.json({ total, parMois, parSexe, pyramide, referencesParMois: references })
}

async function indicateursMinsante(req, res) {
  const moisActifs = req.query.mois || moisLocal(new Date())
  const mois = douzeDerniersMois()
  const [ages, parMois, pays, therap, praticiens, geographie, cand, actifs] = await Promise.all([
    sexeEtAges(null),
    patientsParMois(null, mois),
    paysOrigine(),
    therapeutiques(),
    etatDesPraticiens(),
    repartitionGeographique(),
    candidatures(),
    plusActifs(moisActifs),
  ])
  res.json({
    total: ages.total,
    parMois,
    parSexe: ages.parSexe,
    pyramide: ages.pyramide,
    paysOrigine: pays,
    therapeutiques: therap,
    reference: await tauxReference(ages.total),
    praticiens,
    geographie,
    candidatures: cand,
    plusActifs: { mois: moisActifs, seuil: SEUIL_PRATICIEN_ACTIF, praticiens: actifs },
  })
}

module.exports = {
  indicateursTradipraticien,
  indicateursMinsante,
  // Exportés pour les tests.
  douzeDerniersMois,
  regrouperLibelles,
  SEUIL_PRATICIEN_ACTIF,
}
