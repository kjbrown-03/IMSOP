require('./helpers/env')
const test = require('node:test')
const assert = require('node:assert/strict')

// La fiche part au comité, les identifiants au praticien : on garde ce qui
// part pour le relire. Remplacé AVANT de charger l'application.
const mailer = require('../src/lib/mailer')
const env = require('../src/config/env')
let courriels = []
mailer.sendMail = async (m) => { courriels.push(m); return { skipped: true } }
const COMITE = ['comite-a@imsop.test', 'comite-b@imsop.test']
env.comite.emails = [...COMITE]

const { api, entete } = require('./helpers/http')
const { prisma, viderBase, fermerBase } = require('./helpers/db')
const { creerCoordinateur, creerMedecinLocal } = require('./helpers/factories')

test.beforeEach(async () => { courriels = []; await viderBase() })
test.after(fermerBase)

const LIEU = { region: 'Adamaoua', departement: 'Mbéré', arrondissement: 'Meiganga' }

const tradi = (extra = {}) => ({
  fullName: 'Babba Hassan',
  phone: '653891768',
  sexe: 'M',
  anneeNaissance: 1942,
  districtSante: 'District de Meiganga',
  aireSante: 'Meiganga publique',
  quartier: 'Zandaba 2',
  pathologies: ['typhoide', 'diabete', 'hemorroides', 'sorcellerie'],
  anneesExperience: 30,
  ...LIEU,
  ...extra,
})

const medecin = (extra = {}) => ({
  fullName: 'Dr Ngo Bassa',
  email: 'ngo.bassa@imsop.test',
  phone: '699000000',
  numeroOrdre: 'ONMC-1234',
  specialites: ['pediatrie', 'medecine_generale'],
  etablissement: 'CMA de Meiganga',
  ...LIEU,
  ...extra,
})

const deposer = (nature, corps) => api().post(`/api/enrolement/${nature}`).send(corps)

test('la fiche du tradipraticien part au comité, sans créer de compte', async () => {
  const r = await deposer('tradipraticien', tradi())
  assert.equal(r.status, 201, JSON.stringify(r.body))
  assert.equal(r.body.transmiseAuComite, true)

  assert.equal(await prisma.user.count({ where: { role: 'TRADIPRATICIEN' } }), 0)
  const fiche = await prisma.enrolement.findUnique({ where: { id: r.body.id } })
  assert.equal(fiche.statut, 'EN_ATTENTE')
  assert.equal(fiche.role, 'TRADIPRATICIEN')

  const auComite = courriels.filter((c) => COMITE.includes(c.to))
  assert.equal(auComite.length, 2)
  assert.match(auComite[0].subject, /tradipraticien : Babba Hassan/)
  assert.match(auComite[0].text, /Fièvre typhoïde/)
  assert.match(auComite[0].text, /Aire de santé : Meiganga publique/)
})

test('le tradipraticien déclare des pathologies, le médecin des spécialités, jamais l\'inverse', async () => {
  assert.equal((await deposer('tradipraticien', tradi({ pathologies: ['pediatrie'] }))).status, 400)
  assert.equal((await deposer('medecin-traitant', medecin({ specialites: ['sorcellerie'] }))).status, 400)
  assert.equal((await deposer('tradipraticien', { ...tradi(), specialites: ['pediatrie'] })).status, 400)
})

test("un même numéro n'est pas déposé deux fois, quelle qu'en soit la graphie", async () => {
  assert.equal((await deposer('tradipraticien', tradi())).status, 201)
  const second = await deposer('tradipraticien', tradi({ fullName: 'Hassan Babba', phone: '+237 6 53 89 17 68' }))
  assert.equal(second.status, 409)
})

test('un lieu hors du découpage est refusé', async () => {
  assert.equal((await deposer('tradipraticien', tradi({ departement: 'Wouri' }))).status, 400)
})

test('seules la coordination et l\'administration voient les fiches et créent les comptes', async () => {
  const r = await deposer('tradipraticien', tradi())
  const { user: med } = await creerMedecinLocal()
  assert.equal((await api().get('/api/enrolement')).status, 401)
  assert.equal((await api().get('/api/enrolement').set('Authorization', entete(med))).status, 403)
  assert.equal((await api().post(`/api/enrolement/${r.body.id}/creer-compte`).set('Authorization', entete(med))).status, 403)
})

test('retenu par le comité, le tradipraticien entre dans l\'annuaire avec ses pathologies', async () => {
  const coord = await creerCoordinateur()
  const r = await deposer('tradipraticien', tradi())
  const liste = await api().get('/api/enrolement').set('Authorization', entete(coord))
  assert.deepEqual(liste.body.map((f) => f.fullName), ['Babba Hassan'])

  const c = await api().post(`/api/enrolement/${r.body.id}/creer-compte`).set('Authorization', entete(coord))
  assert.equal(c.status, 201, JSON.stringify(c.body))
  assert.equal(c.body.connexionPossible, false)

  const user = await prisma.user.findUnique({ where: { id: c.body.user.id }, include: { medecinLocal: true } })
  assert.equal(user.role, 'TRADIPRATICIEN')
  assert.match(user.email, /\.invalid$/)
  const f = user.medecinLocal
  assert.equal(f.typePratique, 'TRADITIONNEL')
  assert.deepEqual(f.pathologies, ['typhoide', 'diabete', 'hemorroides', 'sorcellerie'])
  for (const s of ['medecine_generale', 'infectiologie', 'endocrinologie', 'gastroenterologie']) {
    assert.ok(f.annuaireSpecialites.includes(s), s)
  }
  assert.equal(f.annuaireVisible, true)
  assert.equal(f.valideParComite, true)
  assert.equal(f.enroleParId, coord.id)

  // Deux clics ne font pas deux comptes.
  const encore = await api().post(`/api/enrolement/${r.body.id}/creer-compte`).set('Authorization', entete(coord))
  assert.equal(encore.status, 409)
  assert.equal(await prisma.user.count({ where: { role: 'TRADIPRATICIEN' } }), 1)
})

test('avec une adresse, le tradipraticien retenu reçoit ses identifiants', async () => {
  const coord = await creerCoordinateur()
  const r = await deposer('tradipraticien', tradi({ email: 'babba@imsop.test' }))
  courriels = []
  const c = await api().post(`/api/enrolement/${r.body.id}/creer-compte`).set('Authorization', entete(coord))
  assert.equal(c.status, 201)
  assert.equal(c.body.connexionPossible, true)
  const envoye = courriels.find((m) => m.to === 'babba@imsop.test')
  assert.ok(envoye)
  assert.match(envoye.text, /connexion\/tradipraticien/)
  assert.doesNotMatch(envoye.text, /candidature/)
})

test("le médecin retenu attend le contrôle de son numéro d'ordre, hors de l'annuaire", async () => {
  const coord = await creerCoordinateur()
  const r = await deposer('medecin-traitant', medecin())
  assert.equal(r.status, 201, JSON.stringify(r.body))
  assert.ok(courriels.some((m) => COMITE.includes(m.to) && /Pédiatrie/.test(m.text) && /ONMC-1234/.test(m.text)))

  const c = await api().post(`/api/enrolement/${r.body.id}/creer-compte`).set('Authorization', entete(coord))
  assert.equal(c.status, 201, JSON.stringify(c.body))
  const user = await prisma.user.findUnique({ where: { id: c.body.user.id }, include: { medecinLocal: true } })
  assert.equal(user.role, 'MEDECIN_LOCAL')
  assert.equal(user.medecinLocal.verificationStatus, 'EN_VERIFICATION')
  assert.equal(user.medecinLocal.annuaireVisible, false)
  assert.deepEqual(user.medecinLocal.annuaireSpecialites, ['pediatrie', 'medecine_generale'])
  assert.deepEqual(user.medecinLocal.pathologies, [])
  assert.ok(courriels.some((m) => m.to === 'ngo.bassa@imsop.test' && /connexion\/medecin/.test(m.text)))

  // Le compte existe : la même adresse ne repasse pas.
  assert.equal((await deposer('medecin-traitant', medecin({ phone: '677000000' }))).status, 409)
})

test('une fiche écartée ne donne pas de compte', async () => {
  const coord = await creerCoordinateur()
  const r = await deposer('tradipraticien', tradi())
  const e = await api().post(`/api/enrolement/${r.body.id}/ecarter`).set('Authorization', entete(coord)).send({ motif: 'Refus du comité' })
  assert.equal(e.status, 200)
  const c = await api().post(`/api/enrolement/${r.body.id}/creer-compte`).set('Authorization', entete(coord))
  assert.equal(c.status, 409)
  // Écartée, elle ne bloque plus un nouveau dépôt du même numéro.
  assert.equal((await deposer('tradipraticien', tradi())).status, 201)
})
