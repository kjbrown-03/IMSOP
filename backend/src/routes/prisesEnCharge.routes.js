const express = require('express')
const { authenticate } = require('../middleware/auth')
const { requireRole } = require('../middleware/rbac')
const { validate } = require('../middleware/validate')
const { piecesPriseEnChargeUpload, handleUploadErrors } = require('../middleware/upload')
const schema = require('../schemas/prisesEnCharge.schema')
const ctrl = require('../controllers/prisesEnCharge.controller')

// Demandes d'ajout de maladies (ou de spécialités) prises en charge : déposées
// par le praticien, examinées par le comité scientifique, dont la coordination
// enregistre la décision.
const router = express.Router()
router.use(authenticate)

const CONTROLEURS = ['COORDINATEUR', 'ADMIN']
// Le médecin traitant passe par le même circuit que le tradipraticien : tous
// deux sont proposés par l'annuaire à des inconnus sur la foi de cette liste.
const DEMANDEURS = ['TRADIPRATICIEN', 'MEDECIN_LOCAL']

router.post(
  '/',
  requireRole(...DEMANDEURS),
  (req, res, next) => {
    req.maxUploadLabel = '10 Mo'
    next()
  },
  piecesPriseEnChargeUpload.array('pieces', 5),
  handleUploadErrors,
  validate(schema.creer),
  ctrl.creer,
)
router.get('/moi', requireRole(...DEMANDEURS), ctrl.mesDemandes)

router.get('/', requireRole(...CONTROLEURS), validate(schema.lister), ctrl.lister)
router.post('/:id/decision', requireRole(...CONTROLEURS), validate(schema.decider), ctrl.decider)

// Propriétaire ou coordination : contrôlé dans le contrôleur.
router.get('/pieces/:id', requireRole(...DEMANDEURS, ...CONTROLEURS), validate(schema.parId), ctrl.telechargerPiece)

module.exports = router
