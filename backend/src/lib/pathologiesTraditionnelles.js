/**
 * Ce que les tradipraticiens déclarent soigner, en liste fermée, pour le
 * formulaire d'enrôlement de la coordination.
 *
 * La liste vient du tableur « Cartographie des TPS » (Adamaoua, 396
 * tradipraticiens) : la colonne « Spécialité » y comptait plus de trois cents
 * graphies pour une soixantaine de réalités (« hemoroide », « hémorroïde »,
 * « hemorroides »… ; « sorcellerie », « sourcellerie », « socellerie »). Une
 * saisie libre referait la même chose à chaque enrôlement, et aucune
 * recherche ne pourrait s'y fier. On garde le vocabulaire des praticiens, pas
 * celui des médecins : c'est le leur que la fiche affiche.
 *
 * Ce n'est PAS la liste du médecin traitant, qui coche des spécialités
 * (specialitesLocales.js). Les deux ne se mélangent pas, comme dans l'annuaire.
 *
 * `specialites` relie chaque pathologie aux spécialités sur lesquelles
 * l'annuaire cherche : c'est par elles qu'un patient qui décrit ses symptômes
 * retrouve le tradipraticien. Écrit à la main plutôt que déduit par le
 * dictionnaire de triage : le triage lit des symptômes de patients, pas des
 * noms de soins, et range « sorcellerie » ou « massage » nulle part.
 * La médecine générale est toujours ajoutée (voir specialitesDesPathologies) :
 * c'est le filet de toute recherche, comme à l'import de la cartographie.
 *
 * Les soins spirituels n'ont aucune spécialité : ils figurent sur la fiche,
 * mais aucun symptôme décrit par un patient n'y mène. Les reprendre tous était
 * une décision du porteur du projet (2026-11-15) pour l'import ; elle vaut ici.
 */
const PATHOLOGIES_TRADITIONNELLES = [
  // --- Fièvres et maladies infectieuses ---
  { cle: 'paludisme', groupe: 'infectieuses', fr: 'Paludisme', en: 'Malaria', specialites: ['infectiologie'] },
  { cle: 'typhoide', groupe: 'infectieuses', fr: 'Fièvre typhoïde', en: 'Typhoid fever', specialites: ['infectiologie', 'gastroenterologie'] },
  { cle: 'fievre_jaune', groupe: 'infectieuses', fr: 'Fièvre jaune', en: 'Yellow fever', specialites: ['infectiologie'] },
  { cle: 'jaunisse', groupe: 'infectieuses', fr: 'Jaunisse', en: 'Jaundice', specialites: ['gastroenterologie'] },
  { cle: 'hepatite', groupe: 'infectieuses', fr: 'Hépatite', en: 'Hepatitis', specialites: ['gastroenterologie', 'infectiologie'] },
  { cle: 'rougeole', groupe: 'infectieuses', fr: 'Rougeole', en: 'Measles', specialites: ['pediatrie', 'infectiologie'] },
  { cle: 'varicelle', groupe: 'infectieuses', fr: 'Varicelle', en: 'Chickenpox', specialites: ['infectiologie', 'dermatologie'] },
  { cle: 'poliomyelite', groupe: 'infectieuses', fr: 'Poliomyélite', en: 'Polio', specialites: ['neurologie', 'pediatrie'] },
  { cle: 'ist', groupe: 'infectieuses', fr: 'IST (gonococcie, syphilis, chlamydia)', en: 'STIs (gonorrhoea, syphilis, chlamydia)', specialites: ['infectiologie', 'urologie', 'gynecologie'] },
  { cle: 'vih', groupe: 'infectieuses', fr: 'VIH / sida', en: 'HIV / AIDS', specialites: ['infectiologie'] },
  { cle: 'lepre', groupe: 'infectieuses', fr: 'Lèpre', en: 'Leprosy', specialites: ['dermatologie', 'infectiologie'] },
  { cle: 'toux', groupe: 'infectieuses', fr: 'Toux, infections respiratoires', en: 'Cough, respiratory infections', specialites: ['pneumologie'] },
  { cle: 'asthme', groupe: 'infectieuses', fr: 'Asthme', en: 'Asthma', specialites: ['pneumologie'] },

  // --- Ventre et digestion ---
  { cle: 'maux_ventre', groupe: 'digestif', fr: 'Maux de ventre', en: 'Stomach ache', specialites: ['gastroenterologie'] },
  { cle: 'gastrite', groupe: 'digestif', fr: "Gastrite, mal d'estomac", en: 'Gastritis, stomach pain', specialites: ['gastroenterologie'] },
  { cle: 'hemorroides', groupe: 'digestif', fr: 'Hémorroïdes', en: 'Haemorrhoids', specialites: ['gastroenterologie'] },
  { cle: 'hernie', groupe: 'digestif', fr: 'Hernie', en: 'Hernia', specialites: ['gastroenterologie'] },
  { cle: 'vers_intestinaux', groupe: 'digestif', fr: 'Vers intestinaux, amibes', en: 'Intestinal worms, amoebas', specialites: ['gastroenterologie', 'infectiologie'] },
  { cle: 'diarrhee', groupe: 'digestif', fr: 'Diarrhée, dysenterie', en: 'Diarrhoea, dysentery', specialites: ['gastroenterologie'] },
  { cle: 'rate', groupe: 'digestif', fr: 'Maladie de la rate', en: 'Spleen disease', specialites: ['gastroenterologie'] },
  { cle: 'empoisonnement', groupe: 'digestif', fr: 'Empoisonnement', en: 'Poisoning', specialites: [] },

  // --- Tension, sucre, reins ---
  { cle: 'diabete', groupe: 'chroniques', fr: 'Diabète', en: 'Diabetes', specialites: ['endocrinologie'] },
  { cle: 'hypertension', groupe: 'chroniques', fr: 'Hypertension', en: 'High blood pressure', specialites: ['cardiologie'] },
  { cle: 'avc', groupe: 'chroniques', fr: 'AVC', en: 'Stroke', specialites: ['neurologie', 'cardiologie'] },
  { cle: 'reins', groupe: 'chroniques', fr: 'Mal de reins', en: 'Kidney pain', specialites: ['nephrologie'] },
  { cle: 'anemie', groupe: 'chroniques', fr: 'Anémie', en: 'Anaemia', specialites: [] },
  { cle: 'cancer', groupe: 'chroniques', fr: 'Cancer', en: 'Cancer', specialites: ['oncologie'] },

  // --- Femme, couple, accouchement ---
  { cle: 'infertilite', groupe: 'femme', fr: 'Infertilité, stérilité', en: 'Infertility', specialites: ['gynecologie', 'urologie'] },
  { cle: 'regles_douloureuses', groupe: 'femme', fr: 'Règles douloureuses', en: 'Painful periods', specialites: ['gynecologie'] },
  { cle: 'kystes_fibromes', groupe: 'femme', fr: 'Kystes, fibromes, myomes', en: 'Cysts, fibroids', specialites: ['gynecologie'] },
  { cle: 'grossesse_accouchement', groupe: 'femme', fr: 'Grossesse et accouchement', en: 'Pregnancy and childbirth', specialites: ['gynecologie'] },
  { cle: 'faiblesse_sexuelle', groupe: 'femme', fr: 'Faiblesse sexuelle', en: 'Sexual weakness', specialites: ['urologie'] },
  { cle: 'prostate', groupe: 'femme', fr: 'Prostate', en: 'Prostate', specialites: ['urologie'] },

  // --- Os, muscles, nerfs ---
  { cle: 'fracture', groupe: 'os', fr: 'Fractures', en: 'Fractures', specialites: ['orthopedie'] },
  { cle: 'entorse', groupe: 'os', fr: 'Entorses, luxations, déboîtements', en: 'Sprains, dislocations', specialites: ['orthopedie'] },
  { cle: 'rhumatisme', groupe: 'os', fr: 'Rhumatismes', en: 'Rheumatism', specialites: ['rhumatologie'] },
  { cle: 'maux_dos', groupe: 'os', fr: 'Mal de dos', en: 'Back pain', specialites: ['rhumatologie'] },
  { cle: 'paralysie', groupe: 'os', fr: 'Paralysie', en: 'Paralysis', specialites: ['neurologie'] },
  { cle: 'massage', groupe: 'os', fr: 'Massage traditionnel', en: 'Traditional massage', specialites: ['rhumatologie'] },

  // --- Tête et esprit ---
  { cle: 'epilepsie', groupe: 'tete', fr: 'Épilepsie, convulsions', en: 'Epilepsy, seizures', specialites: ['neurologie'] },
  { cle: 'troubles_mentaux', groupe: 'tete', fr: 'Troubles mentaux, folie, hallucinations', en: 'Mental disorders, hallucinations', specialites: ['psychiatrie'] },
  { cle: 'maux_tete', groupe: 'tete', fr: 'Maux de tête, migraines', en: 'Headaches, migraines', specialites: ['neurologie'] },
  { cle: 'nerfs', groupe: 'tete', fr: 'Mal de nerfs', en: 'Nerve pain', specialites: ['neurologie'] },

  // --- Peau, yeux, dents, oreilles ---
  { cle: 'dermatoses', groupe: 'peau', fr: 'Maladies de la peau, gale, démangeaisons', en: 'Skin diseases, scabies, itching', specialites: ['dermatologie'] },
  { cle: 'plaies', groupe: 'peau', fr: 'Plaies chroniques ou infectées', en: 'Chronic or infected wounds', specialites: ['dermatologie'] },
  { cle: 'morsure_serpent', groupe: 'peau', fr: 'Morsure de serpent', en: 'Snake bite', specialites: [] },
  { cle: 'yeux', groupe: 'peau', fr: 'Mal des yeux', en: 'Eye problems', specialites: ['ophtalmologie'] },
  { cle: 'dents', groupe: 'peau', fr: 'Mal de dents', en: 'Toothache', specialites: ['dentaire'] },
  { cle: 'oreilles_sinus', groupe: 'peau', fr: "Mal d'oreille, sinusite", en: 'Earache, sinusitis', specialites: ['orl'] },

  // --- Enfants ---
  { cle: 'maladies_enfants', groupe: 'enfants', fr: 'Maladies des enfants', en: "Children's illnesses", specialites: ['pediatrie'] },
  { cle: 'malnutrition', groupe: 'enfants', fr: 'Malnutrition, kwashiorkor', en: 'Malnutrition, kwashiorkor', specialites: ['pediatrie'] },

  // --- Soins spirituels ---
  { cle: 'sorcellerie', groupe: 'spirituel', fr: 'Sorcellerie', en: 'Witchcraft', specialites: [] },
  { cle: 'envoutement', groupe: 'spirituel', fr: 'Envoûtement, mauvais sort, blocages', en: 'Spells, bad luck, blockages', specialites: [] },
  { cle: 'mauvais_esprits', groupe: 'spirituel', fr: 'Mauvais esprits, possession', en: 'Evil spirits, possession', specialites: [] },
  { cle: 'voyance', groupe: 'spirituel', fr: 'Voyance', en: 'Divination', specialites: [] },
  { cle: 'protection', groupe: 'spirituel', fr: 'Protection, blindage', en: 'Protection', specialites: [] },

  // « Tout maladie » : la réponse de près d'un praticien sur quatre dans la
  // cartographie. Elle ne désigne aucune spécialité ; la médecine générale,
  // toujours ajoutée, suffit à le faire ressortir.
  { cle: 'toutes_maladies', groupe: 'general', fr: 'Toutes maladies (généraliste)', en: 'All illnesses (general)', specialites: [] },
]

const GROUPES_PATHOLOGIES = [
  // Libellé choisi par l'auteur : « Généraliste » se lisait comme un titre de
  // médecin, pas comme ce que soigne le tradipraticien.
  { cle: 'general', fr: 'Pathologies prises en charge', en: 'Conditions treated' },
  { cle: 'infectieuses', fr: 'Fièvres et maladies infectieuses', en: 'Fevers and infections' },
  { cle: 'digestif', fr: 'Ventre et digestion', en: 'Stomach and digestion' },
  { cle: 'chroniques', fr: 'Tension, sucre, reins', en: 'Blood pressure, sugar, kidneys' },
  { cle: 'femme', fr: 'Femme, couple, accouchement', en: 'Women, couples, childbirth' },
  { cle: 'os', fr: 'Os, muscles, articulations', en: 'Bones, muscles, joints' },
  { cle: 'tete', fr: 'Tête et esprit', en: 'Head and mind' },
  { cle: 'peau', fr: 'Peau, yeux, dents, oreilles', en: 'Skin, eyes, teeth, ears' },
  { cle: 'enfants', fr: 'Enfants', en: 'Children' },
  { cle: 'spirituel', fr: 'Soins spirituels', en: 'Spiritual care' },
]

const PAR_CLE = new Map(PATHOLOGIES_TRADITIONNELLES.map((p) => [p.cle, p]))
const CLES_PATHOLOGIES = PATHOLOGIES_TRADITIONNELLES.map((p) => p.cle)

function specialitesDesPathologies(cles) {
  const resultat = new Set(['medecine_generale'])
  for (const cle of cles) for (const s of PAR_CLE.get(cle)?.specialites ?? []) resultat.add(s)
  return [...resultat]
}

const libellePathologie = (cle) => PAR_CLE.get(cle)?.fr ?? cle

module.exports = {
  PATHOLOGIES_TRADITIONNELLES,
  GROUPES_PATHOLOGIES,
  CLES_PATHOLOGIES,
  specialitesDesPathologies,
  libellePathologie,
}
