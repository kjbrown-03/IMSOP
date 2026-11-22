/**
 * Spécialités de l'annuaire « Trouver un médecin ».
 *
 * Plus large que la liste du second avis (qui ne retient que ce où une
 * expertise internationale apporte quelque chose) : ici on cherche un médecin
 * de proximité, donc médecine générale, dentaire, ORL, dermatologie… doivent
 * exister. Un médecin en coche une ou plusieurs dans son profil.
 *
 * Les clés sont stables et servent de valeur en base ; les libellés sont
 * traduits côté front.
 */
const SPECIALITES_LOCALES = [
  'medecine_generale',
  'pediatrie',
  'gynecologie',
  'cardiologie',
  'dermatologie',
  'orl',
  'ophtalmologie',
  'dentaire',
  'psychiatrie',
  'orthopedie',
  'gastroenterologie',
  'pneumologie',
  'nephrologie',
  'urologie',
  'neurologie',
  'oncologie',
  'rhumatologie',
  'endocrinologie',
  'infectiologie',
]

// Libellés français, pour les seuls écrits du serveur : le courriel au comité
// scientifique, qui n'a pas de compte et lit tout dans sa boîte. Les écrans,
// eux, traduisent les clés (src/i18n). À tenir en accord avec fr.json.
const LIBELLES_SPECIALITES_LOCALES = {
  medecine_generale: 'Médecine générale',
  pediatrie: 'Pédiatrie',
  gynecologie: 'Gynécologie',
  cardiologie: 'Cardiologie',
  dermatologie: 'Dermatologie',
  orl: 'ORL',
  ophtalmologie: 'Ophtalmologie',
  dentaire: 'Dentaire',
  psychiatrie: 'Psychiatrie',
  orthopedie: 'Orthopédie',
  gastroenterologie: 'Gastro-entérologie',
  pneumologie: 'Pneumologie',
  nephrologie: 'Néphrologie',
  urologie: 'Urologie',
  neurologie: 'Neurologie',
  oncologie: 'Oncologie',
  rhumatologie: 'Rhumatologie',
  endocrinologie: 'Endocrinologie / Diabète',
  infectiologie: 'Infectiologie',
}

const libelleSpecialiteLocale = (cle) => LIBELLES_SPECIALITES_LOCALES[cle] || cle

function estSpecialiteLocale(cle) {
  return SPECIALITES_LOCALES.includes(cle)
}

module.exports = { SPECIALITES_LOCALES, LIBELLES_SPECIALITES_LOCALES, libelleSpecialiteLocale, estSpecialiteLocale }
