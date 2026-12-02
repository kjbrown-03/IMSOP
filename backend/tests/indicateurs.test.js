require('./helpers/env')
const test = require('node:test')
const assert = require('node:assert/strict')

const { api, entete } = require('./helpers/http')
const { prisma, viderBase, fermerBase } = require('./helpers/db')
const { creerMedecinLocal, creerUtilisateur, creerCoordinateur, creerPatient } = require('./helpers/factories')
const { regrouperLibelles, douzeDerniersMois } = require('../src/controllers/indicateurs.controller')

test.beforeEach(viderBase)
test.after(fermerBase)

async function tradipraticien(nom = 'Tradipraticien') {
  const { user, medecinLocal } = await creerMedecinLocal({ fullName: nom })
  await prisma.medecinLocal.update({
    where: { id: medecinLocal.id },
    data: { typePratique: 'TRADITIONNEL', ville: 'Douala' },
  })
  const u = await prisma.user.update({ where: { id: user.id }, data: { role: 'TRADIPRATICIEN' } })
  return { user: u, medecinLocal }
}

function patients(medecinLocalId, n, extra = {}) {
  return prisma.patientRegistre.createMany({
    data: Array.from({ length: n }, (_, i) => ({
      medecinLocalId,
      nom: `Patient secret ${i}`,
      age: 20 + i,
      sexe: i % 2 ? 'MASCULIN' : 'FEMININ',
      paysOrigine: i % 2 ? 'Cameroun' : 'cameroun ',
      diagnostic: 'Diagnostic confidentiel',
      therapeutique: 'Décoction d’écorces, massage',
      dureeTraitement: '21 jours',
      ...extra,
    })),
  })
}

const lire = (user, chemin) => api().get(chemin).set('Authorization', entete(user))

test('le tradipraticien voit ses seuls chiffres, pas ceux d’un confrère', async () => {
  const { user: a, medecinLocal: ma } = await tradipraticien()
  const { medecinLocal: mb } = await tradipraticien()
  await patients(ma.id, 3)
  await patients(mb.id, 7)
  await prisma.patientRegistre.updateMany({
    where: { medecinLocalId: ma.id, age: 20 },
    data: { referenceVers: 'HOPITAL_CONVENTIONNEL', referenceDestinataire: 'Hôpital Laquintinie', referenceLe: new Date() },
  })

  const res = await lire(a, '/api/registre/indicateurs')
  assert.equal(res.status, 200)
  assert.equal(res.body.total, 3)
  assert.deepEqual(res.body.parSexe, { FEMININ: 2, MASCULIN: 1 })
  assert.equal(res.body.parMois.length, 12)
  assert.equal(res.body.parMois.at(-1).nombre, 3)
  assert.equal(res.body.referencesParMois.at(-1).HOPITAL_CONVENTIONNEL, 1)
  const tranche = res.body.pyramide.find((t) => t.tranche === '15-24')
  assert.equal(tranche.FEMININ + tranche.MASCULIN, 3)
})

test('les indicateurs du registre sont fermés au médecin conventionnel et au ministère', async () => {
  const { user: conventionnel } = await creerMedecinLocal()
  assert.equal((await lire(conventionnel, '/api/registre/indicateurs')).status, 403)
  const minsante = await creerUtilisateur('MINSANTE')
  assert.equal((await lire(minsante, '/api/registre/indicateurs')).status, 403)
  // Le ministère ne lit pas non plus le registre lui-même.
  assert.equal((await lire(minsante, '/api/registre')).status, 403)
})

test('les candidatures comptent la candidature en ligne ET l’enrôlement de terrain', async () => {
  const base = { photoKey: 'x', specialite: 'x', presentation: 'x', typePratique: 'TRADITIONNEL', type: 'MEDECIN_LOCAL' }
  await prisma.candidature.create({ data: { ...base, statut: 'COMPTE_CREE', email: 'a@x.test', fullName: 'A' } })
  await prisma.candidature.create({ data: { ...base, statut: 'REFUSEE', email: 'b@x.test', fullName: 'B' } })
  // Une candidature de médecin conventionnel ne compte pas.
  await prisma.candidature.create({ data: { ...base, typePratique: 'CONVENTIONNEL', statut: 'REFUSEE', email: 'c@x.test', fullName: 'C' } })
  await prisma.enrolement.create({ data: { role: 'TRADIPRATICIEN', fullName: 'D', phone: '600000001', donnees: {} } })
  await prisma.enrolement.create({ data: { role: 'TRADIPRATICIEN', statut: 'COMPTE_CREE', fullName: 'E', phone: '600000002', donnees: {} } })
  await prisma.enrolement.create({ data: { role: 'MEDECIN_LOCAL', fullName: 'F', phone: '600000003', donnees: {} } })

  const minsante = await creerUtilisateur('MINSANTE')
  const { body } = await lire(minsante, '/api/minsante/indicateurs')
  assert.deepEqual(body.candidatures, { recues: 4, enAttente: 1, refusees: 1, retenues: 2 })
})

test('le ministère reçoit des décomptes nationaux, jamais un nom ni un diagnostic', async () => {
  const { medecinLocal: ma } = await tradipraticien()
  const { medecinLocal: mb } = await tradipraticien()
  await patients(ma.id, 4)
  await patients(mb.id, 2)
  // Un médecin conventionnel n'a pas de registre à compter : s'il en avait un
  // (compte passé d'une pratique à l'autre), ses lignes ne compteraient pas.
  const { medecinLocal: conv } = await creerMedecinLocal()
  await patients(conv.id, 5)

  const minsante = await creerUtilisateur('MINSANTE')
  const res = await lire(minsante, '/api/minsante/indicateurs')
  assert.equal(res.status, 200)
  assert.equal(res.body.total, 6)
  assert.equal(res.body.paysOrigine.elements.length, 1, '« Cameroun » et « cameroun » sont un seul pays')
  assert.equal(res.body.paysOrigine.elements[0].nombre, 6)
  assert.deepEqual(
    res.body.therapeutiques.elements.map((t) => t.libelle).sort(),
    ['Décoction d’écorces', 'Massage'],
  )
  assert.equal(res.body.praticiens.inscrits, 2)
  assert.equal(res.body.reference.taux, 0)

  const brut = JSON.stringify(res.body)
  assert.ok(!brut.includes('Patient secret'), 'aucun nom de patient')
  assert.ok(!brut.includes('Diagnostic confidentiel'), 'aucun diagnostic')
})

test('un praticien est actif à partir de 10 nouveaux patients dans le mois', async () => {
  const { medecinLocal: actif } = await tradipraticien('Praticien actif')
  const { medecinLocal: calme } = await tradipraticien('Praticien calme')
  await patients(actif.id, 10)
  await patients(calme.id, 9)
  // Des patients d'un autre mois ne comptent pas pour le mois en cours.
  await patients(calme.id, 5, { createdAt: new Date(Date.now() - 70 * 86400000) })

  const minsante = await creerUtilisateur('MINSANTE')
  const res = await lire(minsante, '/api/minsante/indicateurs')
  const { seuil, praticiens } = res.body.plusActifs
  assert.equal(seuil, 10)
  assert.deepEqual(
    praticiens.map((p) => [p.nom, p.nouveauxPatients, p.actif]),
    [['Praticien actif', 10, true], ['Praticien calme', 9, false]],
  )
})

test('l’espace ministère est fermé aux autres rôles, et le mois est validé', async () => {
  const coord = await creerCoordinateur()
  const { user: patient } = await creerPatient()
  const { user: tradi } = await tradipraticien()
  for (const user of [coord, patient, tradi]) {
    assert.equal((await lire(user, '/api/minsante/indicateurs')).status, 403)
  }
  assert.equal((await api().get('/api/minsante/indicateurs')).status, 401)
  const minsante = await creerUtilisateur('MINSANTE')
  assert.equal((await lire(minsante, '/api/minsante/indicateurs?mois=2026-13')).status, 400)
  assert.equal((await lire(minsante, '/api/minsante/indicateurs?mois=2026-11')).status, 200)
})

test('regrouperLibelles fusionne casse, accents et ligatures, et replie la traîne', () => {
  const { elements, autres } = regrouperLibelles([
    { libelle: 'Œdème', nombre: 2 },
    { libelle: 'oedeme', nombre: 1 },
    { libelle: 'Écorce', nombre: 1 },
    { libelle: 'ecorce ', nombre: 1 },
    { libelle: 'Rare', nombre: 1 },
  ], 2)
  assert.deepEqual(elements, [{ libelle: 'Œdème', nombre: 3 }, { libelle: 'Écorce', nombre: 2 }])
  assert.equal(autres, 1)
})

test('douzeDerniersMois franchit le changement d’année', () => {
  const mois = douzeDerniersMois(new Date('2026-03-15T12:00:00Z'))
  assert.equal(mois.length, 12)
  assert.equal(mois[0], '2025-04')
  assert.equal(mois.at(-1), '2026-03')
})
