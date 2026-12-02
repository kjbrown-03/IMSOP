const express = require('express')
const { authenticate } = require('../middleware/auth')
const { requireRole } = require('../middleware/rbac')
const { validate } = require('../middleware/validate')
const schema = require('../schemas/indicateurs.schema')
const ctrl = require('../controllers/indicateurs.controller')

// Espace du ministère de la Santé publique : lecture seule, chiffres agrégés.
// Aucune route ici n'écrit, et aucune ne renvoie de fiche patient.
const router = express.Router()
router.use(authenticate, requireRole('MINSANTE'))

router.get('/indicateurs', validate(schema.minsante), ctrl.indicateursMinsante)

module.exports = router
