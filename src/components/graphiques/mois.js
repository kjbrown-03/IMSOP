// Libellés d'un mois « aaaa-mm » renvoyé par l'API. On construit la date au
// 15 du mois, en UTC : au 1er, un fuseau à l'ouest de Greenwich afficherait le
// mois précédent.
export function libellesMois(mois, locale) {
  const [a, m] = mois.split('-').map(Number)
  const d = new Date(Date.UTC(a, m - 1, 15))
  return {
    etiquette: d.toLocaleDateString(locale, { month: 'short', timeZone: 'UTC' }),
    etiquetteLongue: d.toLocaleDateString(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }),
  }
}

export function decalerMois(mois, delta) {
  const [a, m] = mois.split('-').map(Number)
  const d = new Date(Date.UTC(a, m - 1 + delta, 15))
  return d.toISOString().slice(0, 7)
}
