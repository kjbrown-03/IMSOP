require('./helpers/env')
const test = require('node:test')
const assert = require('node:assert/strict')

const { api } = require('./helpers/http')
const { viderBase, fermerBase } = require('./helpers/db')
const { creerSpecialiste, MOT_DE_PASSE } = require('./helpers/factories')
const env = require('../src/config/env')

test.beforeEach(viderBase)
test.after(fermerBase)

// Une connexion de praticien declenche un code de double authentification.
// L'adresse en .invalid court-circuite le mailer : aucun envoi, meme en mode
// production, et seul le log du code reste a observer.
async function connexionAvecCode(t, nodeEnv) {
  const { user } = await creerSpecialiste({ email: `logs-${nodeEnv}@imsop.invalid` })
  const lignes = []
  t.mock.method(console, 'log', (...args) => lignes.push(args.join(' ')))
  const avant = env.nodeEnv
  env.nodeEnv = nodeEnv
  try {
    const res = await api().post('/api/auth/login').send({ email: user.email, password: MOT_DE_PASSE, role: 'SPECIALISTE' })
    assert.equal(res.body.twoFactorRequired, true)
  } finally {
    env.nodeEnv = avant
  }
  return lignes.filter((l) => l.includes('[2FA]'))
}

test("en production, le code de connexion n'apparaît pas dans les logs", async (t) => {
  assert.deepEqual(await connexionAvecCode(t, 'production'), [])
})

test('en développement, le code reste lisible dans la console', async (t) => {
  const lignes = await connexionAvecCode(t, 'development')
  assert.equal(lignes.length, 1)
  assert.match(lignes[0], /\[2FA\] Code for logs-development@imsop\.invalid: \d{6}/)
})
