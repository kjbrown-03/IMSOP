require('./helpers/env')
const test = require('node:test')
const assert = require('node:assert/strict')

// Aucun stockage réel pendant les tests : on garde ce qui est écrit pour
// pouvoir le relire au téléchargement.
const s3 = require('../src/lib/s3')
const { Readable } = require('stream')
const stockes = new Map()
s3.putObject = async (cle, corps) => { stockes.set(cle, corps) }
s3.getObjectStream = async (cle) => {
  const corps = stockes.get(cle) || Buffer.alloc(0)
  return { body: Readable.from([corps]), contentType: 'application/pdf', contentLength: corps.length }
}

// Le comité scientifique n'a pas de compte : il reçoit chaque demande par
// courriel. On garde ce qui part pour le relire. Remplacé AVANT de charger
// l'application : notificationService garde sa propre référence à sendMail.
const mailer = require('../src/lib/mailer')
const env = require('../src/config/env')
let courriels = []
mailer.sendMail = async (m) => { courriels.push(m); return { skipped: true } }
const COMITE = ['comite-a@imsop.test', 'comite-b@imsop.test']
env.comite.emails = [...COMITE]
test.beforeEach(() => { courriels = [] })

const { api, entete } = require('./helpers/http')
const { prisma, viderBase, fermerBase } = require('./helpers/db')
const { creerMedecinLocal, creerCoordinateur, creerPatient } = require('./helpers/factories')

test.beforeEach(viderBase)
test.after(fermerBase)

const PDF = Buffer.from('%PDF-1.4 attestation')
const MOTIF = 'Je soigne ces maladies depuis quinze ans, attestation du chef de village jointe.'

async function tradipraticien(specialites = ['medecine_generale']) {
  const { user, medecinLocal } = await creerMedecinLocal()
  await prisma.medecinLocal.update({
    where: { id: medecinLocal.id },
    data: { typePratique: 'TRADITIONNEL', annuaireSpecialites: specialites },
  })
  const u = await prisma.user.update({ where: { id: user.id }, data: { role: 'TRADIPRATICIEN' } })
  return { user: u, medecinLocal }
}

function demander(user, { specialites = ['dermatologie'], motif = MOTIF, pieces = 1 } = {}) {
  let req = api().post('/api/prises-en-charge').set('Authorization', entete(user)).field('motif', motif)
  for (const s of specialites) req = req.field('specialites', s)
  for (let i = 0; i < pieces; i++) req = req.attach('pieces', PDF, { filename: `piece-${i}.pdf`, contentType: 'application/pdf' })
  return req
}

const specialitesDe = async (medecinLocal) =>
  (await prisma.medecinLocal.findUnique({ where: { id: medecinLocal.id } })).annuaireSpecialites

test("le tradipraticien ne modifie plus lui-même ce qu'il prend en charge", async () => {
  const { user, medecinLocal } = await tradipraticien()
  const auth = entete(user)
  const ajout = await api().put('/api/annuaire/medecin/moi').set('Authorization', auth)
    .send({ annuaireVisible: false, annuaireSpecialites: ['medecine_generale', 'cardiologie'] })
  assert.equal(ajout.status, 403)
  const retrait = await api().put('/api/annuaire/medecin/moi').set('Authorization', auth)
    .send({ annuaireVisible: false, annuaireSpecialites: [] })
  assert.equal(retrait.status, 403)
  assert.deepEqual(await specialitesDe(medecinLocal), ['medecine_generale'])

  // Le reste de sa fiche s'enregistre toujours, sans renvoyer la liste.
  const reste = await api().put('/api/annuaire/medecin/moi').set('Authorization', auth)
    .send({ annuaireVisible: true, pays: 'cm', quartier: 'Bonapriso' })
  assert.equal(reste.status, 200)
  assert.equal(reste.body.quartier, 'Bonapriso')
  assert.deepEqual(reste.body.annuaireSpecialites, ['medecine_generale'])
})

test("le tradipraticien ne modifie pas ses années d'expérience", async () => {
  const { user, medecinLocal } = await tradipraticien()
  await prisma.medecinLocal.update({ where: { id: medecinLocal.id }, data: { annuaireExperience: 12 } })
  const auth = entete(user)
  const changement = await api().put('/api/annuaire/medecin/moi').set('Authorization', auth)
    .send({ annuaireVisible: false, annuaireExperience: 40 })
  assert.equal(changement.status, 403)
  const identique = await api().put('/api/annuaire/medecin/moi').set('Authorization', auth)
    .send({ annuaireVisible: false, annuaireExperience: 12 })
  assert.equal(identique.status, 200)
  assert.equal((await prisma.medecinLocal.findUnique({ where: { id: medecinLocal.id } })).annuaireExperience, 12)

  // La coordination, elle, les corrige.
  const coord = await creerCoordinateur()
  const parCoord = await api().patch(`/api/admin/users/${user.id}`).set('Authorization', entete(coord))
    .send({ annuaireExperience: 20 })
  assert.equal(parCoord.status, 200)
  assert.equal((await prisma.medecinLocal.findUnique({ where: { id: medecinLocal.id } })).annuaireExperience, 20)

  // Le médecin conventionnel, lui, garde la main.
  const { user: medecin } = await creerMedecinLocal()
  const conv = await api().put('/api/annuaire/medecin/moi').set('Authorization', entete(medecin))
    .send({ annuaireVisible: false, annuaireExperience: 8 })
  assert.equal(conv.status, 200)
})

test('le médecin traitant ne coche plus seul ses spécialités', async () => {
  const { user, medecinLocal } = await creerMedecinLocal({ annuaireSpecialites: ['medecine_generale'] })
  const auth = entete(user)
  const ajout = await api().put('/api/annuaire/medecin/moi').set('Authorization', auth)
    .send({ annuaireVisible: false, annuaireSpecialites: ['medecine_generale', 'pediatrie'] })
  assert.equal(ajout.status, 403)
  assert.match(ajout.body.message, /comité scientifique/)
  assert.deepEqual(await specialitesDe(medecinLocal), ['medecine_generale'])

  // Le renvoi à l'identique d'un écran resté en cache n'empêche pas d'enregistrer le reste.
  const identique = await api().put('/api/annuaire/medecin/moi').set('Authorization', auth)
    .send({ annuaireVisible: false, annuaireSpecialites: ['medecine_generale'], quartier: 'Akwa' })
  assert.equal(identique.status, 200)
  assert.equal(identique.body.quartier, 'Akwa')
})

test('la demande part au comité scientifique, pas à la coordination', async () => {
  const { user } = await tradipraticien()
  const coord = await creerCoordinateur()
  const depot = await demander(user, { specialites: ['dermatologie'], pieces: 2 })
  assert.equal(depot.status, 201)

  const auComite = courriels.filter((m) => COMITE.includes(m.to))
  assert.equal(auComite.length, 2, 'un courriel par membre du comité')
  for (const m of auComite) {
    assert.match(m.subject, /tradipraticien/)
    assert.match(m.text, /Dermatologie/, 'libellé lisible, pas la clé')
    assert.match(m.text, /Médecine générale/, 'ce qu\'il soigne déjà')
    assert.match(m.text, /quinze ans/, 'son explication')
    assert.match(m.text, /coordination/, 'à qui répondre')
    assert.equal(m.attachments.length, 2, 'justificatifs joints')
  }

  // Le comité répond à la coordination hors plateforme : elle n'est pas
  // alertée au dépôt, mais retrouve la demande dans son écran.
  assert.equal(await prisma.notification.count({ where: { userId: coord.id } }), 0)
  assert.equal(courriels.filter((m) => m.to === coord.email).length, 0)
  const file = await api().get('/api/prises-en-charge').set('Authorization', entete(coord))
  assert.equal(file.body.length, 1)
  assert.equal(file.body[0].medecinLocal.user.role, 'TRADIPRATICIEN')
})

test('le médecin traitant passe par le même circuit', async () => {
  const { user, medecinLocal } = await creerMedecinLocal({ annuaireSpecialites: ['medecine_generale'] })
  const coord = await creerCoordinateur()
  const depot = await demander(user, { specialites: ['pediatrie'] })
  assert.equal(depot.status, 201)
  const auComite = courriels.filter((m) => COMITE.includes(m.to))
  assert.equal(auComite.length, 2)
  assert.match(auComite[0].subject, /médecin traitant/)
  assert.match(auComite[0].text, /Pédiatrie/)

  assert.equal((await api().get('/api/prises-en-charge/moi').set('Authorization', entete(user))).body.length, 1)
  const piece = await api().get(`/api/prises-en-charge/pieces/${depot.body.pieces[0].id}`).set('Authorization', entete(user))
  assert.equal(piece.status, 200)

  // La coordination enregistre la décision du comité ; le médecin en est prévenu.
  await api().post(`/api/prises-en-charge/${depot.body.id}/decision`).set('Authorization', entete(coord))
    .send({ decision: 'ACCEPTEE' }).expect(200)
  assert.deepEqual((await specialitesDe(medecinLocal)).sort(), ['medecine_generale', 'pediatrie'])
  const notif = await prisma.notification.findFirst({ where: { userId: user.id, type: 'PRISE_EN_CHARGE_TRAITEE' } })
  assert.ok(notif)
  const avis = courriels.find((m) => m.to === user.email)
  assert.ok(avis, 'le médecin reçoit la décision')
  assert.match(avis.text, /comité scientifique/)
  assert.match(avis.text, /spécialités/)
})

test('sans comité configuré, la demande est enregistrée quand même', async () => {
  const { user } = await tradipraticien()
  env.comite.emails = []
  try {
    assert.equal((await demander(user)).status, 201)
    assert.equal(courriels.length, 0)
  } finally {
    env.comite.emails = [...COMITE]
  }
})

test('une demande sans justificatif ou sans motif est refusée', async () => {
  const { user } = await tradipraticien()
  assert.equal((await demander(user, { pieces: 0 })).status, 400)
  assert.equal((await demander(user, { motif: 'court' })).status, 400)
  assert.equal((await demander(user, { specialites: ['inventee'] })).status, 400)
  assert.equal((await demander(user, { specialites: ['medecine_generale'] })).status, 400, 'déjà prise en charge')
  assert.equal(await prisma.demandePriseEnCharge.count(), 0)
})

test('acceptée par le comité, enregistrée par la coordination, la demande ajoute les maladies à la fiche', async () => {
  const { user, medecinLocal } = await tradipraticien()
  const coord = await creerCoordinateur()

  const depot = await demander(user, { specialites: ['dermatologie', 'medecine_generale'], pieces: 2 })
  assert.equal(depot.status, 201)
  // Ce qu'il a déjà n'est pas redemandé.
  assert.deepEqual(depot.body.specialites, ['dermatologie'])
  assert.equal(depot.body.pieces.length, 2)
  assert.deepEqual(await specialitesDe(medecinLocal), ['medecine_generale'], 'rien avant la décision')

  // Une seule demande à la fois.
  assert.equal((await demander(user, { specialites: ['pediatrie'] })).status, 409)

  const enAttente = await api().get('/api/prises-en-charge').set('Authorization', entete(coord))
  assert.equal(enAttente.status, 200)
  assert.equal(enAttente.body.length, 1)
  assert.equal(enAttente.body[0].medecinLocal.user.id, user.id)

  const piece = await api().get(`/api/prises-en-charge/pieces/${depot.body.pieces[0].id}`).set('Authorization', entete(coord))
  assert.equal(piece.status, 200)

  const decision = await api().post(`/api/prises-en-charge/${depot.body.id}/decision`).set('Authorization', entete(coord))
    .send({ decision: 'ACCEPTEE' })
  assert.equal(decision.status, 200)
  assert.deepEqual((await specialitesDe(medecinLocal)).sort(), ['dermatologie', 'medecine_generale'])

  // Une décision ne se rejoue pas : un refus arrivé second ne défait rien.
  const rejeu = await api().post(`/api/prises-en-charge/${depot.body.id}/decision`).set('Authorization', entete(coord))
    .send({ decision: 'REFUSEE', motifRefus: 'Pièces illisibles' })
  assert.equal(rejeu.status, 409)
  assert.equal((await prisma.demandePriseEnCharge.findUnique({ where: { id: depot.body.id } })).statut, 'ACCEPTEE')

  const notif = await prisma.notification.findFirst({ where: { userId: user.id, type: 'PRISE_EN_CHARGE_TRAITEE' } })
  assert.ok(notif)

  // La demande traitée, il peut en déposer une autre.
  assert.equal((await demander(user, { specialites: ['pediatrie'] })).status, 201)
})

test('un refus doit être motivé et ne touche pas la fiche', async () => {
  const { user, medecinLocal } = await tradipraticien()
  const coord = await creerCoordinateur()
  const { body: d } = await demander(user)

  const sansMotif = await api().post(`/api/prises-en-charge/${d.id}/decision`).set('Authorization', entete(coord))
    .send({ decision: 'REFUSEE' })
  assert.equal(sansMotif.status, 400)

  const refus = await api().post(`/api/prises-en-charge/${d.id}/decision`).set('Authorization', entete(coord))
    .send({ decision: 'REFUSEE', motifRefus: 'Aucune pièce ne concerne la dermatologie.' })
  assert.equal(refus.status, 200)
  assert.deepEqual(await specialitesDe(medecinLocal), ['medecine_generale'])

  const miennes = await api().get('/api/prises-en-charge/moi').set('Authorization', entete(user))
  assert.equal(miennes.body[0].statut, 'REFUSEE')
  assert.equal(miennes.body[0].motifRefus, 'Aucune pièce ne concerne la dermatologie.')
})

test('cloisonnement : ni un confrère ni un médecin ne voient ou ne tranchent', async () => {
  const { user: a } = await tradipraticien()
  const { user: b } = await tradipraticien()
  const { user: medecin } = await creerMedecinLocal()
  const { user: patient } = await creerPatient()
  const { body: d } = await demander(a)

  assert.equal((await api().get(`/api/prises-en-charge/pieces/${d.pieces[0].id}`).set('Authorization', entete(b))).status, 404)
  assert.equal((await api().get('/api/prises-en-charge/moi').set('Authorization', entete(b))).body.length, 0)
  assert.equal((await api().get('/api/prises-en-charge').set('Authorization', entete(a))).status, 403)
  assert.equal((await api().post(`/api/prises-en-charge/${d.id}/decision`).set('Authorization', entete(a)).send({ decision: 'ACCEPTEE' })).status, 403)
  assert.equal((await api().get(`/api/prises-en-charge/pieces/${d.pieces[0].id}`).set('Authorization', entete(medecin))).status, 404)
  assert.equal((await api().get('/api/prises-en-charge').set('Authorization', entete(medecin))).status, 403)
  assert.equal((await demander(patient)).status, 403)
})

test('le tradipraticien change son numéro de téléphone, et lui seul', async () => {
  const { user } = await tradipraticien()
  const res = await api().patch('/api/users/me/telephone').set('Authorization', entete(user)).send({ phone: '+237 6 99 12 34 56' })
  assert.equal(res.status, 200)
  assert.equal(res.body.phone, '+237 6 99 12 34 56')
  assert.equal((await api().patch('/api/users/me/telephone').set('Authorization', entete(user)).send({ phone: 'abc' })).status, 400)
  assert.equal((await api().patch('/api/users/me/telephone').set('Authorization', entete(user)).send({ phone: '12' })).status, 400)

  const { user: medecin } = await creerMedecinLocal()
  assert.equal((await api().patch('/api/users/me/telephone').set('Authorization', entete(medecin)).send({ phone: '+237699123456' })).status, 403)
})
