const express = require('express')
const { authenticate } = require('../middleware/auth')
const { requireRole } = require('../middleware/rbac')
const { authLimiter } = require('../middleware/rateLimit')
const { validate } = require('../middleware/validate')
const schema = require('../schemas/enrolement.schema')
const ctrl = require('../controllers/enrolement.controller')

// Enrôlement des médecins traitants et des tradipraticiens (voir
// enrolement.controller) : dépôt public, décision du comité, compte créé par
// la coordination.
const router = express.Router()

router.get('/referentiels', ctrl.referentiels)

// Dépôt public, sans compte : même surface d'abus qu'une candidature, donc le
// même limiteur. Chaque nature a son schéma — un tradipraticien n'envoie pas
// de spécialités, un médecin pas de pathologies.
router.post('/medecin-traitant', authLimiter, validate(schema.medecinTraitant), (req, res, next) => { req.params.nature = 'medecin-traitant'; next() }, ctrl.deposer)
router.post('/tradipraticien', authLimiter, validate(schema.tradipraticien), (req, res, next) => { req.params.nature = 'tradipraticien'; next() }, ctrl.deposer)

router.use(authenticate, requireRole('COORDINATEUR', 'ADMIN'))
router.get('/', validate(schema.lister), ctrl.lister)
router.post('/:id/creer-compte', validate(schema.idParam), ctrl.creerCompte)
router.post('/:id/ecarter', validate(schema.ecarter), ctrl.ecarter)

module.exports = router
