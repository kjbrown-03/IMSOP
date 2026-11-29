import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, CheckCircle2, Leaf, Loader2, Send, Stethoscope } from 'lucide-react'
import Navbar from '../../components/layout/Navbar'
import { api } from '../../lib/api'

const CHAMP =
  'w-full rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white outline-none focus:border-[var(--color-primary)] focus:ring-1 focus:ring-[var(--color-primary)]'
const LIBELLE = 'flex flex-col gap-1.5 text-sm font-medium text-slate-700 dark:text-neutral-300'

const VIDE_COMMUN = { fullName: '', email: '', phone: '', sexe: '', region: '', departement: '', arrondissement: '', quartier: '', anneesExperience: '' }
const VIDE = {
  MEDECIN_LOCAL: { ...VIDE_COMMUN, numeroOrdre: '', specialites: [], etablissement: '', annuaireAdresse: '' },
  TRADIPRATICIEN: {
    ...VIDE_COMMUN, autrePhone: '', anneeNaissance: '', lieuNaissance: '', districtSante: '', aireSante: '',
    pathologies: [], autresPathologies: '',
  },
}

// Les champs vides ne partent pas : le serveur refuse ce qu'il ne connaît pas
// sous une forme invalide (« » pour une année), et une absence se dit en
// n'envoyant rien.
function corps(valeurs) {
  return Object.fromEntries(Object.entries(valeurs).filter(([, v]) => (Array.isArray(v) ? true : String(v).trim() !== '')))
}

/**
 * Page d'enrôlement des praticiens de proximité, à part des espaces connectés.
 *
 * Remplace le formulaire de terrain extérieur, dont les réponses étaient
 * recopiées dans un tableur puis importées par script. Deux onglets, deux
 * formulaires : le médecin traitant coche des spécialités et donne son numéro
 * d'ordre ; le tradipraticien déclare des pathologies, dans la liste tirée de
 * la cartographie de l'Adamaoua. Les deux listes ne se mélangent pas, comme
 * dans l'annuaire.
 *
 * Envoyer la fiche ne crée pas de compte : elle part au comité scientifique,
 * et la coordination crée le compte quand le comité l'a retenue (écran
 * « Enrôlements reçus »). L'écran le dit, pour qu'on n'attende pas des
 * identifiants à la minute.
 */
export default function Enrolement() {
  const { t } = useTranslation()
  const [role, setRole] = useState('TRADIPRATICIEN')
  const [ref, setRef] = useState(null)
  const [erreurRef, setErreurRef] = useState(null)

  useEffect(() => {
    api.get('/enrolement/referentiels')
      .then(({ data }) => setRef(data))
      .catch(() => setErreurRef(t('enrolement.erreurChargement')))
  }, [t])

  return (
    <div className="bg-[var(--color-bg)] text-[var(--color-text-main)] antialiased font-body-md min-h-screen">
      <Navbar />
      <main className="pt-24 pb-28 md:pb-16 px-4">
      <div className="max-w-[860px] mx-auto flex flex-col gap-6">
      <section className="flex flex-col gap-2">
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tracking-tight">
          {t('enrolement.titre')}
        </h1>
        <p className="text-slate-500 dark:text-neutral-400 text-sm leading-relaxed max-w-2xl">
          {t('enrolement.sousTitre')}
        </p>
      </section>

      <div className="flex gap-2 flex-wrap" role="tablist">
        {[
          { r: 'TRADIPRATICIEN', icone: Leaf },
          { r: 'MEDECIN_LOCAL', icone: Stethoscope },
        ].map(({ r, icone: Icone }) => (
          <button
            key={r}
            type="button"
            role="tab"
            aria-selected={role === r}
            onClick={() => setRole(r)}
            className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium ${
              role === r
                ? 'bg-[var(--color-primary)] text-white'
                : 'bg-slate-100 dark:bg-neutral-800 text-slate-600 dark:text-neutral-300'
            }`}
          >
            <Icone className="w-4 h-4" /> {t(`enrolement.onglets.${r}`)}
          </button>
        ))}
      </div>

      {erreurRef && <div className="bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 text-sm rounded-xl px-4 py-3">{erreurRef}</div>}
      {!ref && !erreurRef && (
        <div className="glass-card rounded-2xl p-8 flex items-center justify-center gap-2 text-slate-500"><Loader2 className="w-4 h-4 animate-spin" /> {t('common.loading')}</div>
      )}
      {/* `key` : changer d'onglet repart d'un formulaire vierge. */}
      {ref && <FormulaireEnrolement key={role} role={role} ref_={ref} />}
      </div>
      </main>
    </div>
  )
}

function FormulaireEnrolement({ role, ref_ }) {
  const { t, i18n } = useTranslation()
  const tx = (cle, o) => t(`enrolement.${cle}`, o)
  const tradi = role === 'TRADIPRATICIEN'
  const [v, setV] = useState(VIDE[role])
  const [envoi, setEnvoi] = useState(false)
  const [erreur, setErreur] = useState(null)
  const [resultat, setResultat] = useState(null)

  const departements = useMemo(() => ref_.decoupage.find((r) => r.nom === v.region)?.departements ?? [], [ref_, v.region])
  const arrondissements = useMemo(() => departements.find((d) => d.nom === v.departement)?.arrondissements ?? [], [departements, v.departement])
  const nomDe = (a) => (typeof a === 'string' ? a : a.nom)

  const changer = (champ) => (e) => {
    const valeur = e.target.value
    // Changer un niveau vide ceux d'en dessous : « Wouri » n'est pas dans
    // l'Adamaoua, et le serveur refuserait la fiche.
    if (champ === 'region') return setV((p) => ({ ...p, region: valeur, departement: '', arrondissement: '' }))
    if (champ === 'departement') return setV((p) => ({ ...p, departement: valeur, arrondissement: '' }))
    setV((p) => ({ ...p, [champ]: valeur }))
  }
  const basculer = (champ, cle) => setV((p) => ({
    ...p,
    [champ]: p[champ].includes(cle) ? p[champ].filter((c) => c !== cle) : [...p[champ], cle],
  }))

  const libellePatho = (p) => (i18n.language === 'en' ? p.en : p.fr)

  async function envoyer(e) {
    e.preventDefault()
    setErreur(null)
    setResultat(null)
    if (tradi && v.pathologies.length === 0) return setErreur(tx('erreurPathologies'))
    if (!tradi && v.specialites.length === 0) return setErreur(tx('erreurSpecialites'))
    setEnvoi(true)
    try {
      const { data } = await api.post(tradi ? '/enrolement/tradipraticien' : '/enrolement/medecin-traitant', corps(v))
      setResultat({ ...data, nom: v.fullName, email: v.email })
      setV(VIDE[role])
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (err) {
      setErreur(err.response?.data?.message || tx('erreurEnvoi'))
    } finally {
      setEnvoi(false)
    }
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Ce qui s'est vraiment passé : une fiche enregistrée mais pas partie au
          comité ne doit pas s'afficher comme transmise. */}
      {resultat && (resultat.transmiseAuComite ? (
        <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200 px-5 py-4 text-sm flex gap-3">
          <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="flex flex-col gap-1">
            <p className="font-semibold">{tx('succes', { nom: resultat.nom })}</p>
            <p>{resultat.email ? tx('suiteAvecEmail', { email: resultat.email }) : tx('suiteSansEmail')}</p>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200 px-5 py-4 text-sm flex gap-3">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          <p>{tx('nonTransmise', { nom: resultat.nom })}</p>
        </div>
      ))}

      <form onSubmit={envoyer} className="glass-card rounded-2xl p-5 sm:p-6 flex flex-col gap-6">
        <Bloc titre={tx('blocIdentite')}>
          <label className={LIBELLE}>{tx('nom')} *
            <input className={CHAMP} required minLength={2} value={v.fullName} onChange={changer('fullName')} />
          </label>
          <label className={LIBELLE}>{tx('sexe')}{tradi && ' *'}
            <select className={CHAMP} required={tradi} value={v.sexe} onChange={changer('sexe')}>
              <option value="">—</option>
              <option value="M">{tx('masculin')}</option>
              <option value="F">{tx('feminin')}</option>
            </select>
          </label>
          {tradi && (
            <>
              <label className={LIBELLE}>{tx('anneeNaissance')}
                <input className={CHAMP} type="number" min={1900} max={new Date().getFullYear()} value={v.anneeNaissance} onChange={changer('anneeNaissance')} />
              </label>
              <label className={LIBELLE}>{tx('lieuNaissance')}
                <input className={CHAMP} value={v.lieuNaissance} onChange={changer('lieuNaissance')} />
              </label>
            </>
          )}
        </Bloc>

        <Bloc titre={tx('blocContact')}>
          <label className={LIBELLE}>{tx('telephone')} *
            <input className={CHAMP} type="tel" required minLength={6} value={v.phone} onChange={changer('phone')} />
          </label>
          {tradi && (
            <label className={LIBELLE}>{tx('autreTelephone')}
              <input className={CHAMP} type="tel" value={v.autrePhone} onChange={changer('autrePhone')} />
            </label>
          )}
          <label className={LIBELLE}>{tx('email')}{!tradi && ' *'}
            <input className={CHAMP} type="email" required={!tradi} value={v.email} onChange={changer('email')} />
            {tradi && <span className="text-xs font-normal text-slate-500 dark:text-neutral-400">{tx('emailAideTradi')}</span>}
          </label>
        </Bloc>

        <Bloc titre={tx('blocLieu')}>
          <label className={LIBELLE}>{tx('region')} *
            <select className={CHAMP} required value={v.region} onChange={changer('region')}>
              <option value="">—</option>
              {ref_.decoupage.map((r) => <option key={r.nom} value={r.nom}>{r.nom}</option>)}
            </select>
          </label>
          <label className={LIBELLE}>{tx('departement')} *
            <select className={CHAMP} required disabled={!v.region} value={v.departement} onChange={changer('departement')}>
              <option value="">—</option>
              {departements.map((d) => <option key={d.nom} value={d.nom}>{d.nom}</option>)}
            </select>
          </label>
          <label className={LIBELLE}>{tx('arrondissement')}
            <select className={CHAMP} disabled={!v.departement} value={v.arrondissement} onChange={changer('arrondissement')}>
              <option value="">—</option>
              {arrondissements.map((a) => <option key={nomDe(a)} value={nomDe(a)}>{nomDe(a)}</option>)}
            </select>
          </label>
          <label className={LIBELLE}>{tradi ? tx('localite') : tx('quartier')}
            <input className={CHAMP} value={v.quartier} onChange={changer('quartier')} />
          </label>
          {tradi ? (
            <>
              <label className={LIBELLE}>{tx('districtSante')}
                <input className={CHAMP} value={v.districtSante} onChange={changer('districtSante')} />
              </label>
              <label className={LIBELLE}>{tx('aireSante')}
                <input className={CHAMP} value={v.aireSante} onChange={changer('aireSante')} />
              </label>
            </>
          ) : (
            <>
              <label className={LIBELLE}>{tx('etablissement')}
                <input className={CHAMP} value={v.etablissement} onChange={changer('etablissement')} />
              </label>
              <label className={LIBELLE}>{tx('adresseCabinet')}
                <input className={CHAMP} value={v.annuaireAdresse} onChange={changer('annuaireAdresse')} />
              </label>
            </>
          )}
        </Bloc>

        <Bloc titre={tradi ? tx('blocPathologies') : tx('blocPratique')}>
          {!tradi && (
            <label className={LIBELLE}>{tx('numeroOrdre')} *
              <input className={CHAMP} required value={v.numeroOrdre} onChange={changer('numeroOrdre')} />
            </label>
          )}
          <label className={LIBELLE}>{tx('experience')}
            <input className={CHAMP} type="number" min={0} max={80} value={v.anneesExperience} onChange={changer('anneesExperience')} />
          </label>
          <div className="sm:col-span-2 flex flex-col gap-4">
            {tradi ? (
              <>
                <p className="text-xs text-slate-500 dark:text-neutral-400">{tx('pathologiesAide')}</p>
                {ref_.groupes.map((g) => {
                  const items = ref_.pathologies.filter((p) => p.groupe === g.cle)
                  if (!items.length) return null
                  return (
                    <fieldset key={g.cle} className="flex flex-col gap-2">
                      <legend className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-neutral-400 mb-1">
                        {i18n.language === 'en' ? g.en : g.fr}
                      </legend>
                      <div className="flex flex-wrap gap-2">
                        {items.map((p) => (
                          <Puce key={p.cle} actif={v.pathologies.includes(p.cle)} onClick={() => basculer('pathologies', p.cle)}>
                            {libellePatho(p)}
                          </Puce>
                        ))}
                      </div>
                    </fieldset>
                  )
                })}
                <label className={LIBELLE}>{tx('autresPathologies')}
                  <input className={CHAMP} maxLength={300} value={v.autresPathologies} onChange={changer('autresPathologies')} placeholder={tx('autresPathologiesExemple')} />
                </label>
              </>
            ) : (
              <>
                <p className="text-xs text-slate-500 dark:text-neutral-400">{tx('specialitesAide')}</p>
                <div className="flex flex-wrap gap-2">
                  {ref_.specialites.map((s) => (
                    <Puce key={s} actif={v.specialites.includes(s)} onClick={() => basculer('specialites', s)}>
                      {t(`annuaire.specialites.${s}`)}
                    </Puce>
                  ))}
                </div>
              </>
            )}
          </div>
        </Bloc>

        {erreur && <div className="bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 text-sm rounded-xl px-4 py-3">{erreur}</div>}

        <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
          <p className="text-xs text-slate-500 dark:text-neutral-400 max-w-xl">{tradi ? tx('noteTradi') : tx('noteMedecin')}</p>
          <button
            type="submit"
            disabled={envoi}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--color-primary)] text-white px-5 py-2.5 text-sm font-semibold disabled:opacity-60"
          >
            {envoi ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            {tx('envoyer')}
          </button>
        </div>
      </form>

    </div>
  )
}

function Bloc({ titre, children }) {
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="text-base font-semibold text-slate-900 dark:text-white mb-2">{titre}</legend>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  )
}

function Puce({ actif, onClick, children }) {
  return (
    <button
      type="button"
      aria-pressed={actif}
      onClick={onClick}
      className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
        actif
          ? 'bg-[var(--color-primary)] border-[var(--color-primary)] text-white'
          : 'border-slate-200 dark:border-neutral-700 text-slate-600 dark:text-neutral-300 hover:border-[var(--color-primary)]'
      }`}
    >
      {children}
    </button>
  )
}
