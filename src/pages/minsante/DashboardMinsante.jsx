import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronLeft, ChevronRight, ShieldCheck } from 'lucide-react'
import MinsanteLayout from '../../components/layout/MinsanteLayout'
import { Carte, Vide } from '../../components/graphiques/Carte'
import {
  Gaufre, Aires, Anneau, HistogrammeGroupe, BarresHorizontales, Treemap,
  Jauge, Entonnoir, Soleil, Cascade, Sucettes, useNombre,
} from '../../components/graphiques/Graphiques'
import { libellesMois, decalerMois } from '../../components/graphiques/mois'
import { api } from '../../lib/api'

const moisCourant = () => new Date(Date.now() + 3600 * 1000).toISOString().slice(0, 7)

/**
 * Tableau de bord du ministère de la Santé publique : la médecine
 * traditionnelle à l'échelle nationale. Des décomptes seulement — le serveur
 * ne renvoie aucune fiche patient (voir indicateurs.controller.js).
 */
export default function DashboardMinsante() {
  const { t, i18n } = useTranslation()
  const locale = i18n.language === 'en' ? 'en-GB' : 'fr-FR'
  const nombre = useNombre()
  const [mois, setMois] = useState(moisCourant)
  const [donnees, setDonnees] = useState(null)
  const [erreur, setErreur] = useState(null)

  const charger = useCallback(async () => {
    try {
      const { data } = await api.get('/minsante/indicateurs', { params: { mois } })
      setDonnees(data)
      setErreur(null)
    } catch (err) {
      setErreur(err.response?.data?.message || t('indicateurs.erreur'))
    }
  }, [mois, t])

  useEffect(() => { charger() }, [charger])

  const sexes = {
    MASCULIN: { cle: 'MASCULIN', libelle: t('indicateurs.hommes'), couleur: 'var(--serie-1)' },
    FEMININ: { cle: 'FEMININ', libelle: t('indicateurs.femmes'), couleur: 'var(--serie-2)' },
  }

  return (
    <MinsanteLayout>
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tracking-tight">
          {t('indicateurs.minsante.titre')}
        </h1>
        <p className="text-sm text-slate-500 dark:text-neutral-400 flex items-center gap-1.5">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          {t('indicateurs.minsante.sousTitre')}
        </p>
      </div>

      {erreur && <p className="text-sm text-red-600">{erreur}</p>}
      {!donnees && !erreur && <p className="text-sm text-slate-400">{t('indicateurs.chargement')}</p>}

      {donnees && (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
            <Carte className="lg:col-span-2" titre={t('indicateurs.total')} sousTitre={t('indicateurs.minsante.totalNote')}>
              <Gaufre valeur={donnees.total} libelleUnite={(n) => t('indicateurs.uniteGaufre', { count: n })} />
            </Carte>
            <Carte
              className="lg:col-span-3"
              titre={t('indicateurs.parMois')}
              sousTitre={t('indicateurs.douzeMois')}
              tableau={{
                colonnes: [t('indicateurs.mois'), t('indicateurs.nouveaux')],
                lignes: donnees.parMois.map((p) => [libellesMois(p.mois, locale).etiquetteLongue, p.nombre]),
              }}
            >
              <Aires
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
                <Anneau
                  libelleCentre={t('indicateurs.patients')}
                  parts={Object.values(sexes).map((s) => ({ ...s, valeur: donnees.parSexe[s.cle] }))}
                />
              ) : <Vide>{t('indicateurs.aucuneDonnee')}</Vide>}
            </Carte>
            <Carte
              titre={t('indicateurs.agesSexe')}
              tableau={{
                colonnes: [t('indicateurs.tranche'), sexes.MASCULIN.libelle, sexes.FEMININ.libelle],
                lignes: donnees.pyramide.map((l) => [l.tranche, l.MASCULIN, l.FEMININ]),
              }}
            >
              <HistogrammeGroupe lignes={donnees.pyramide} series={Object.values(sexes)} />
            </Carte>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <Carte
              titre={t('indicateurs.paysOrigine')}
              sousTitre={t('indicateurs.paysNote')}
              tableau={{
                colonnes: [t('indicateurs.pays'), t('indicateurs.patients')],
                lignes: [
                  ...donnees.paysOrigine.elements.map((e) => [e.libelle, e.nombre]),
                  ...(donnees.paysOrigine.autres ? [[t('indicateurs.autres'), donnees.paysOrigine.autres]] : []),
                ],
              }}
            >
              {donnees.paysOrigine.elements.length ? (
                <BarresHorizontales {...donnees.paysOrigine} libelleAutres={t('indicateurs.autres')} />
              ) : <Vide>{t('indicateurs.aucuneDonnee')}</Vide>}
            </Carte>
            <Carte
              titre={t('indicateurs.therapeutiques')}
              sousTitre={t('indicateurs.therapeutiquesNote')}
              tableau={{
                colonnes: [t('indicateurs.therapeutique'), t('indicateurs.citations')],
                lignes: [
                  ...donnees.therapeutiques.elements.map((e) => [e.libelle, e.nombre]),
                  ...(donnees.therapeutiques.autres ? [[t('indicateurs.autres'), donnees.therapeutiques.autres]] : []),
                ],
              }}
            >
              {donnees.therapeutiques.elements.length ? (
                <Treemap {...donnees.therapeutiques} libelleAutres={t('indicateurs.autres')} />
              ) : <Vide>{t('indicateurs.aucuneDonnee')}</Vide>}
            </Carte>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
            <Carte className="lg:col-span-2" titre={t('indicateurs.tauxReference')} sousTitre={t('indicateurs.tauxReferenceNote')}>
              <Jauge
                taux={donnees.reference.taux}
                detail={t('indicateurs.referesSur', { referes: nombre(donnees.reference.referes), total: nombre(donnees.reference.total) })}
              />
            </Carte>
            <Carte
              className="lg:col-span-3"
              titre={t('indicateurs.praticiens')}
              sousTitre={t('indicateurs.praticiensNote')}
              tableau={{
                colonnes: [t('indicateurs.etape'), t('indicateurs.tradipraticiens')],
                lignes: [
                  [t('indicateurs.inscrits'), donnees.praticiens.inscrits],
                  [t('indicateurs.habilites'), donnees.praticiens.habilites],
                  [t('indicateurs.retenusComite'), donnees.praticiens.retenusComite],
                  [t('indicateurs.visibles'), donnees.praticiens.visibles],
                ],
              }}
            >
              <Entonnoir
                etapes={[
                  { libelle: t('indicateurs.inscrits'), valeur: donnees.praticiens.inscrits },
                  { libelle: t('indicateurs.habilites'), valeur: donnees.praticiens.habilites },
                  { libelle: t('indicateurs.retenusComite'), valeur: donnees.praticiens.retenusComite },
                  { libelle: t('indicateurs.visibles'), valeur: donnees.praticiens.visibles },
                ]}
              />
            </Carte>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <Carte
              titre={t('indicateurs.geographie')}
              sousTitre={t('indicateurs.geographieNote')}
              tableau={{
                colonnes: [t('indicateurs.pays'), t('indicateurs.ville'), t('indicateurs.tradipraticiens')],
                lignes: donnees.geographie.flatMap((p) =>
                  p.villes.map((v) => [p.pays || t('indicateurs.nonRenseigne'), v.ville || t('indicateurs.nonRenseigne'), v.nombre])),
              }}
            >
              {donnees.geographie.length ? (
                <Soleil pays={donnees.geographie} libelleInconnu={t('indicateurs.nonRenseigne')} />
              ) : <Vide>{t('indicateurs.aucuneDonnee')}</Vide>}
            </Carte>
            <Carte
              titre={t('indicateurs.candidatures')}
              sousTitre={t('indicateurs.candidaturesNote')}
              tableau={{
                colonnes: [t('indicateurs.etape'), t('indicateurs.candidaturesCol')],
                lignes: [
                  [t('indicateurs.recues'), donnees.candidatures.recues],
                  [t('indicateurs.refusees'), donnees.candidatures.refusees],
                  [t('indicateurs.enAttente'), donnees.candidatures.enAttente],
                  [t('indicateurs.retenues'), donnees.candidatures.retenues],
                ],
              }}
            >
              <Cascade
                barres={[
                  { libelle: t('indicateurs.recues'), valeur: donnees.candidatures.recues, type: 'total', couleur: 'var(--serie-1)' },
                  { libelle: t('indicateurs.refusees'), valeur: donnees.candidatures.refusees, type: 'retrait', couleur: 'var(--serie-8)' },
                  { libelle: t('indicateurs.enAttente'), valeur: donnees.candidatures.enAttente, type: 'retrait', couleur: 'var(--serie-4)' },
                  { libelle: t('indicateurs.retenues'), valeur: donnees.candidatures.retenues, type: 'total', couleur: 'var(--serie-3)' },
                ]}
              />
            </Carte>
          </div>

          <Carte
            titre={t('indicateurs.plusActifs', { seuil: donnees.plusActifs.seuil })}
            sousTitre={t('indicateurs.plusActifsNote', {
              seuil: donnees.plusActifs.seuil,
              actifs: donnees.plusActifs.praticiens.filter((p) => p.actif).length,
            })}
            tableau={{
              colonnes: [t('indicateurs.tradipraticien'), t('indicateurs.ville'), t('indicateurs.nouveaux'), t('indicateurs.statut')],
              lignes: donnees.plusActifs.praticiens.map((p) => [
                p.nom, p.ville || '—', p.nouveauxPatients, p.actif ? t('indicateurs.actif') : '—',
              ]),
            }}
          >
            <div className="flex items-center gap-2 -mt-1">
              <button
                type="button"
                onClick={() => setMois((m) => decalerMois(m, -1))}
                className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-neutral-800"
                aria-label={t('indicateurs.moisPrecedent')}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-sm font-semibold text-slate-700 dark:text-neutral-200 min-w-[9rem] text-center capitalize">
                {libellesMois(mois, locale).etiquetteLongue}
              </span>
              <button
                type="button"
                onClick={() => setMois((m) => decalerMois(m, 1))}
                disabled={mois >= moisCourant()}
                className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-neutral-800 disabled:opacity-30"
                aria-label={t('indicateurs.moisSuivant')}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
            <Sucettes
              praticiens={donnees.plusActifs.praticiens}
              seuil={donnees.plusActifs.seuil}
              libelleSeuil={t('indicateurs.seuil', { seuil: donnees.plusActifs.seuil })}
              libelleActif={t('indicateurs.actif')}
              libelleVide={t('indicateurs.aucunPatientMois')}
            />
          </Carte>
        </>
      )}
    </MinsanteLayout>
  )
}
