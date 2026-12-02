const { z } = require('zod')

// Mois du classement des praticiens actifs, au format aaaa-mm.
const minsante = {
  query: z.object({
    mois: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mois attendu au format aaaa-mm').optional(),
  }).strict(),
}

const aucun = { query: z.object({}).strict() }

module.exports = { minsante, aucun }
