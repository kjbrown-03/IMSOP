import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle2, ExternalLink, Leaf, Loader2, MapPin, Phone, Stethoscope } from 'lucide-react'
import CoordinatorLayout from '../../components/layout/CoordinatorLayout'
import { api } from '../../lib/api'

const STATUTS = ['EN_ATTENTE', 'COMPTE_CREE', 'REFUSEE']

/**
 * Fiches déposées sur la page publique d'enrôlement (/enrolement).
 *
 * Ce n'est pas la coordination qui en juge : la fiche est partie au comité
 * scientifique, qui lui transmet sa décision hors plateforme. Elle l'applique
 * ici — créer le compte, ou écarter la fiche. Le formulaire, lui, n'est pas
 * dans cet espace : il a sa propre page.
 */
export default function CoordinateurEnrolements() {
  const { t, i18n } = useTranslation()
  const tx = (cle, o) => t(`coordinateur.enrolementsRecus.${cle}`, o)
  const [statut, setStatut] = useState('EN_ATTENTE')
  const [fiches, setFiches] = useState(null)
  const [ref, setRef] = useState(null)
  const [erreur, setErreur] = useState(null)
  const [message, setMessage] = useState(null)
  const [occupe, setOccupe] = useState(null)
  const [ecart, setEcart] = useState(null)
  const [motif, setMotif] = useState('')

  const charger = useCallback(async () => {
    setErreur(null)
    try {
      const { data } = await api.get('/enrolement', { params: { statut } })
      setFiches(data)
    } catch (err) {
      setFiches([])
      setErreur(err.response?.data?.message || tx('erreur'))
    }
  }, [statut]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { charger() }, [charger])
  useEffect(() => { api.get('/enrolement/referentiels').then(({ data }) => setRef(data)).catch(() => {}) }, [])

  const patho = (cle) => {
    const p = ref?.pathologies.find((x) => x.cle === cle)
    return p ? (i18n.language === 'en' ? p.en : p.fr) : cle
  }
  const date = (iso) => new Date(iso).toLocaleDateString(i18n.language === 'en' ? 'en-GB' : 'fr-FR')

  async function creer(f) {
    setOccupe(f.id)
    setErreur(null)
    setMessage(null)
    try {
      const { data } = await api.post(`/enrolement/${f.id}/creer-compte`)
      const base = !data.connexionPossible
        ? tx('creeSansEmail', { nom: f.fullName })
        : data.identifiantsEnvoyes ? tx('cree', { nom: f.fullName }) : tx('creeEnvoiEchoue', { nom: f.fullName })
      setMessage(f.role === 'MEDECIN_LOCAL' ? `${base} ${tx('creeMedecin')}` : base)
      await charger()
    } catch (err) {
      setErreur(err.response?.data?.message || tx('erreur'))
    } finally {
      setOccupe(null)
    }
  }

  async function confirmerEcart(f) {
    setOccupe(f.id)
    setErreur(null)
    try {
      await api.post(`/enrolement/${f.id}/ecarter`, { motif: motif.trim() })
      setEcart(null)
      setMotif('')
      await charger()
    } catch (err) {
      setErreur(err.response?.data?.message || tx('erreur'))
    } finally {
      setOccupe(null)
    }
  }

  return (
    <CoordinatorLayout>
      <section className="flex flex-col gap-2">
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tracking-tight">{tx('titre')}</h1>
        <p className="text-slate-500 dark:text-neutral-400 text-sm leading-relaxed max-w-2xl">{tx('sousTitre')}</p>
        <a href="/enrolement" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--color-primary)] w-fit">
          <ExternalLink className="w-4 h-4" /> {tx('lienPage')}
        </a>
      </section>

      <div className="flex gap-2 flex-wrap">
        {STATUTS.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => { setStatut(s); setFiches(null); setMessage(null) }}
            className={`text-xs font-semibold px-3.5 py-2 rounded-xl border transition-colors ${
              statut === s
                ? 'bg-[var(--color-primary)] border-[var(--color-primary)] text-white'
                : 'border-slate-200 dark:border-neutral-700 text-slate-600 dark:text-neutral-300'
            }`}
          >
            {tx(`statuts.${s}`)}
          </button>
        ))}
      </div>

      {message && (
        <div className="bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200 text-sm rounded-xl px-4 py-3 flex gap-2">
          <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" /> {message}
        </div>
      )}
      {erreur && <div className="bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 text-sm rounded-xl px-4 py-3">{erreur}</div>}

      {fiches === null ? (
        <div className="glass-card rounded-2xl p-8 flex items-center justify-center gap-2 text-slate-500"><Loader2 className="w-4 h-4 animate-spin" /> {t('common.loading')}</div>
      ) : fiches.length === 0 ? (
        <div className="glass-card rounded-2xl p-10 text-center text-slate-500 dark:text-neutral-400 text-sm">{tx('aucune')}</div>
      ) : (
        <div className="flex flex-col gap-3">
          {fiches.map((f) => {
            const d = f.donnees || {}
            const tradi = f.role === 'TRADIPRATICIEN'
            return (
              <article key={f.id} className="glass-card rounded-2xl p-5 flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-2 justify-between">
                  <h2 className="font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                    {tradi ? <Leaf className="w-4 h-4 text-emerald-600" /> : <Stethoscope className="w-4 h-4 text-sky-600" />}
                    {f.fullName}
                  </h2>
                  <span className="text-xs text-slate-400">{date(f.createdAt)}</span>
                </div>
                <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-600 dark:text-neutral-300">
                  <span className="inline-flex items-center gap-1.5"><Phone className="w-3.5 h-3.5" /> {f.phone}</span>
                  <span>{f.email || tx('sansEmail')}</span>
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5" /> {[d.quartier, d.arrondissement || d.departement, d.region].filter(Boolean).join(' · ')}
                  </span>
                  {!tradi && d.numeroOrdre && <span>{tx('ordre')} : {d.numeroOrdre}</span>}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <span className="text-xs font-semibold text-slate-500 mr-1">{tradi ? tx('pathologies') : tx('specialites')} :</span>
                  {(tradi ? d.pathologies || [] : d.specialites || []).map((c) => (
                    <span key={c} className="rounded-full bg-slate-100 dark:bg-neutral-800 px-2.5 py-0.5 text-xs text-slate-700 dark:text-neutral-300">
                      {tradi ? patho(c) : t(`annuaire.specialites.${c}`)}
                    </span>
                  ))}
                  {tradi && d.autresPathologies && (
                    <span className="rounded-full bg-slate-100 dark:bg-neutral-800 px-2.5 py-0.5 text-xs italic text-slate-700 dark:text-neutral-300">{d.autresPathologies}</span>
                  )}
                </div>
                {f.statut === 'REFUSEE' && f.motifRefus && <p className="text-xs text-rose-600">{f.motifRefus}</p>}

                {f.statut === 'EN_ATTENTE' && (ecart === f.id ? (
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      className="flex-1 rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3 py-2 text-sm"
                      placeholder={tx('motif')}
                      value={motif}
                      onChange={(e) => setMotif(e.target.value)}
                    />
                    <button type="button" disabled={motif.trim().length < 3 || occupe === f.id} onClick={() => confirmerEcart(f)} className="rounded-xl bg-rose-600 text-white px-4 py-2 text-sm font-semibold disabled:opacity-50">
                      {tx('confirmerEcart')}
                    </button>
                    <button type="button" onClick={() => { setEcart(null); setMotif('') }} className="rounded-xl border border-slate-200 dark:border-neutral-700 px-4 py-2 text-sm">
                      {tx('annuler')}
                    </button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <button type="button" disabled={occupe === f.id} onClick={() => creer(f)} className="inline-flex items-center gap-2 rounded-xl bg-[var(--color-primary)] text-white px-4 py-2 text-sm font-semibold disabled:opacity-50">
                      {occupe === f.id && <Loader2 className="w-4 h-4 animate-spin" />} {tx('creer')}
                    </button>
                    <button type="button" onClick={() => setEcart(f.id)} className="rounded-xl border border-slate-200 dark:border-neutral-700 px-4 py-2 text-sm text-slate-600 dark:text-neutral-300">
                      {tx('ecarter')}
                    </button>
                  </div>
                ))}
              </article>
            )
          })}
        </div>
      )}
    </CoordinatorLayout>
  )
}
