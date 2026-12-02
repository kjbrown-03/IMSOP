import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import TradipraticienShell from '../../components/layout/TradipraticienShell'
import StatBloc from '../../components/admin/StatBloc'
import { Carte, Vide } from '../../components/graphiques/Carte'
import { Courbe, Camembert, Pyramide, BarresEmpilees } from '../../components/graphiques/Graphiques'
import { libellesMois } from '../../components/graphiques/mois'
import { api } from '../../lib/api'

/**
 * Tableau de bord du tradipraticien : ce que dit SON registre. Les mêmes
 * indicateurs, additionnés sur tous les praticiens, nourrissent le tableau de
 * bord du ministère — chaque forme de graphique y est différente, pour qu'on
 * ne confonde pas « mes chiffres » et « les chiffres du pays ».
 */
export default function IndicateursTradipraticien() {
  const { t, i18n } = useTranslation()
  const locale = i18n.language === 'en' ? 'en-GB' : 'fr-FR'
  const [donnees, setDonnees] = useState(null)
  const [erreur, setErreur] = useState(null)

  useEffect(() => {
    api.get('/registre/indicateurs')
      .then(({ data }) => setDonnees(data))
      .catch((err) => setErreur(err.response?.data?.message || t('indicateurs.erreur')))
  }, [t])

  const sexes = {
    MASCULIN: { cle: 'MASCULIN', libelle: t('indicateurs.hommes'), couleur: 'var(--serie-1)' },
    FEMININ: { cle: 'FEMININ', libelle: t('indicateurs.femmes'), couleur: 'var(--serie-2)' },
  }
  const destinations = [
    { cle: 'HOPITAL_CONVENTIONNEL', libelle: t('indicateurs.versHopital'), couleur: 'var(--serie-3)' },
    { cle: 'AUTRE_TRADIPRATICIEN', libelle: t('indicateurs.versConfrere'), couleur: 'var(--serie-4)' },
  ]

  return (
    <TradipraticienShell>
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tracking-tight">
          {t('indicateurs.tradi.titre')}
        </h1>
        <p className="text-sm text-slate-500 dark:text-neutral-400">{t('indicateurs.tradi.sousTitre')}</p>
      </div>

      {erreur && <p className="text-sm text-red-600">{erreur}</p>}
      {!donnees && !erreur && <p className="text-sm text-slate-400">{t('indicateurs.chargement')}</p>}

      {donnees && (
        <>
          {donnees.total === 0 && (
            <p className="rounded-xl border border-dashed border-slate-300 dark:border-neutral-700 p-4 text-sm text-slate-600 dark:text-neutral-300">
              {t('indicateurs.tradi.vide')}{' '}
              <Link to="/tradipraticien/registre" className="font-semibold text-primary-600 underline">{t('indicateurs.tradi.allerRegistre')}</Link>
            </p>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
            <StatBloc label={t('indicateurs.total')} valeur={donnees.total} note={t('indicateurs.tradi.totalNote')} />
            <Carte
              className="lg:col-span-2"
              titre={t('indicateurs.parMois')}
              sousTitre={t('indicateurs.douzeMois')}
              tableau={{
                colonnes: [t('indicateurs.mois'), t('indicateurs.nouveaux')],
                lignes: donnees.parMois.map((p) => [libellesMois(p.mois, locale).etiquetteLongue, p.nombre]),
              }}
            >
              <Courbe
                libelle={t('indicateurs.nouveaux')}
                points={donnees.parMois.map((p) => ({ ...libellesMois(p.mois, locale), valeur: p.nombre }))}
              />
            </Carte>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <Carte
              titre={t('indicateurs.sexe')}
              tableau={{
                colonnes: [t('indicateurs.sexe'), t('indicateurs.patients')],
                lignes: Object.values(sexes).map((s) => [s.libelle, donnees.parSexe[s.cle]]),
              }}
            >
              {donnees.total ? (
                <Camembert parts={Object.values(sexes).map((s) => ({ ...s, valeur: donnees.parSexe[s.cle] }))} />
              ) : <Vide>{t('indicateurs.aucuneDonnee')}</Vide>}
            </Carte>
            <Carte
              titre={t('indicateurs.pyramide')}
              sousTitre={t('indicateurs.pyramideNote')}
              tableau={{
                colonnes: [t('indicateurs.tranche'), sexes.MASCULIN.libelle, sexes.FEMININ.libelle],
                lignes: donnees.pyramide.map((l) => [l.tranche, l.MASCULIN, l.FEMININ]),
              }}
            >
              <Pyramide lignes={donnees.pyramide} series={sexes} />
            </Carte>
          </div>

          <Carte
            titre={t('indicateurs.referencesParMois')}
            sousTitre={t('indicateurs.referencesNote')}
            tableau={{
              colonnes: [t('indicateurs.mois'), ...destinations.map((d) => d.libelle)],
              lignes: donnees.referencesParMois.map((l) => [
                libellesMois(l.mois, locale).etiquetteLongue,
                ...destinations.map((d) => l[d.cle]),
              ]),
            }}
          >
            <BarresEmpilees
              series={destinations}
              largeur={1100}
              lignes={donnees.referencesParMois.map((l) => ({ ...l, ...libellesMois(l.mois, locale) }))}
            />
          </Carte>
        </>
      )}
    </TradipraticienShell>
  )
}
