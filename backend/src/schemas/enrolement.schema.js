const { z } = require('zod')
const { SPECIALITES_LOCALES } = require('../lib/specialitesLocales')
const { CLES_PATHOLOGIES } = require('../lib/pathologiesTraditionnelles')

// Un champ laissé vide arrive en chaîne vide depuis le formulaire : c'est une
// absence, pas une valeur. Sans cela, « » partirait en base pour l'aire de santé.
const texte = (max) => z.string().trim().max(max).optional().transform((v) => v || undefined)

const lieu = {
  region: z.string().trim().min(1).max(100),
  departement: z.string().trim().min(1).max(100),
  arrondissement: texte(100),
  quartier: texte(120),
}

const annees = z.coerce.number().int().min(0).max(80).optional()

// Le médecin traitant se connecte : sans adresse, pas de compte utilisable. Son
// numéro d'ordre fonde son habilitation, il n'est pas facultatif.
const medecinTraitant = {
  body: z.object({
    fullName: z.string().trim().min(2).max(200),
    email: z.string().trim().toLowerCase().email().max(254),
    phone: z.string().trim().min(6).max(40),
    numeroOrdre: z.string().trim().min(1).max(100),
    specialites: z.array(z.enum(SPECIALITES_LOCALES)).min(1).max(SPECIALITES_LOCALES.length),
    etablissement: texte(200),
    annuaireAdresse: texte(300),
    anneesExperience: annees,
    sexe: z.enum(['M', 'F']).optional(),
    ...lieu,
  }).strict(),
}

// Le tradipraticien : ce que relevait la fiche de cartographie. L'adresse est
// facultative — la plupart n'en ont pas —, le téléphone ne l'est pas : une mise
// en relation payée vers une fiche sans numéro ne servirait à rien.
const tradipraticien = {
  body: z.object({
    fullName: z.string().trim().min(2).max(200),
    email: z.string().trim().toLowerCase().email().max(254).optional().or(z.literal('').transform(() => undefined)),
    phone: z.string().trim().min(6).max(40),
    autrePhone: texte(40),
    sexe: z.enum(['M', 'F']),
    anneeNaissance: z.coerce.number().int().min(1900).max(new Date().getFullYear()).optional(),
    lieuNaissance: texte(120),
    districtSante: texte(120),
    aireSante: texte(120),
    pathologies: z.array(z.enum(CLES_PATHOLOGIES)).min(1).max(CLES_PATHOLOGIES.length),
    // Ce que la liste ne prévoit pas, dans les mots du praticien : la fiche
    // l'affiche, l'annuaire ne cherche pas dessus.
    autresPathologies: texte(300),
    anneesExperience: annees,
    ...lieu,
  }).strict(),
}

const idParam = z.object({ id: z.string().uuid() }).strict()

const lister = {
  query: z.object({
    statut: z.enum(['EN_ATTENTE', 'COMPTE_CREE', 'REFUSEE']).optional(),
    role: z.enum(['MEDECIN_LOCAL', 'TRADIPRATICIEN']).optional(),
  }).strict(),
}

const ecarter = {
  params: idParam,
  body: z.object({ motif: z.string().trim().min(3).max(1000) }).strict(),
}

module.exports = { medecinTraitant, tradipraticien, lister, ecarter, idParam: { params: idParam } }
