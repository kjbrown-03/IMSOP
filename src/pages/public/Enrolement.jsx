import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, ArrowLeft, CheckCircle2, Leaf, Loader2, Send, ShieldCheck, Stethoscope } from 'lucide-react'
import AuthLayout from '../../components/layout/AuthLayout'
import { api } from '../../lib/api'

// Mêmes champs que le formulaire de candidature : un praticien qui passe de
// l'un à l'autre doit reconnaître la même plateforme.
const CHAMP =
  'w-full bg-surface-container-low border border-outline-variant rounded-xl px-4 py-3 font-body-md text-body-md text-on-surface outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all disabled:opacity-50'
const LIBELLE = 'flex flex-col gap-1.5 font-label-md text-label-md text-on-surface'

// Chaque voie a son adresse : c'est ce lien-là qu'on envoie au praticien, et il
// tombe directement sur son formulaire.
const VOIES = {
  tradipraticien: { role: 'TRADIPRATICIEN', icone: Leaf, image: '/tradipraticien-decor.jpg' },
  'medecin-traitant': { role: 'MEDECIN_LOCAL', icone: Stethoscope, image: '/medecin-traitant-login.jpg' },
}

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
  const { voie } = useParams()
  const navigate = useNavigate()
  const [ref, setRef] = useState(null)
  const [erreurRef, setErreurRef] = useState(null)

  useEffect(() => {
    api.get('/enrolement/referentiels')
      .then(({ data }) => setRef(data))
      .catch(() => setErreurRef(t('enrolement.erreurChargement')))
  }, [t])

  // /enrolement seul ouvre la voie tradipraticien, la plus nombreuse ; une
  // voie inconnue y ramène plutôt que d'afficher un formulaire au hasard.
  if (!VOIES[voie]) return <Navigate to="/enrolement/tradipraticien" replace />
  const { role, icone: Icone, image } = VOIES[voie]
  const tradi = role === 'TRADIPRATICIEN'

  return (
    <AuthLayout
      heading={t(`enrolement.titres.${role}`)}
      tagline={t(`enrolement.accroches.${role}`)}
      bgImage={image}
      badges={
        <>
          <span><Icone className="w-6 h-6 text-primary" /></span>
          <span><ShieldCheck className="w-6 h-6 text-primary" /></span>
        </>
      }
    >
      {/* Aucun lien vers un espace connecté sur cette page : elle est ouverte
          à des praticiens qui n'ont pas de compte, et un coordinateur connecté
          sur le même navigateur ne doit pas s'y retrouver renvoyé vers son
          tableau de bord. Le seul chemin de sortie est l'accueil. */}
      <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-on-surface-variant hover:text-on-surface transition-colors mb-4">
        <ArrowLeft className="w-4 h-4" /> {t('common.backHome')}
      </Link>

      <h1 className="font-headline-lg-mobile text-headline-lg-mobile md:font-headline-lg md:text-headline-lg text-primary mb-2">
        {t('enrolement.titre')}
      </h1>
      <p className="font-body-md text-body-md text-on-surface-variant mb-5">{t('enrolement.sousTitre')}</p>

      <div className="grid grid-cols-2 gap-2 mb-6" role="tablist">
        {Object.entries(VOIES).map(([cle, { role: r, icone: I }]) => (
          <button
            key={cle}
            type="button"
            role="tab"
            aria-selected={role === r}
            onClick={() => navigate(`/enrolement/${cle}`)}
            className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-3 font-label-md text-label-md transition-colors ${
              role === r
                ? 'border-primary bg-primary/10 text-primary'
                : 'border-outline-variant bg-surface-container-low text-on-surface-variant hover:border-primary'
            }`}
          >
            <I className="w-4 h-4 shrink-0" /> {t(`enrolement.onglets.${r}`)}
          </button>
        ))}
      </div>

      {erreurRef && <div className="bg-error-container text-on-error-container text-label-sm font-label-sm rounded-lg px-3 py-2 mb-4">{erreurRef}</div>}
      {!ref && !erreurRef && (
        <div className="flex items-center justify-center gap-2 py-10 text-on-surface-variant"><Loader2 className="w-4 h-4 animate-spin" /> {t('common.loading')}</div>
      )}
      {/* `key` : changer de voie repart d'un formulaire vierge. */}
      {ref && <FormulaireEnrolement key={role} role={role} ref_={ref} tradi={tradi} />}
    </AuthLayout>
  )
}

function FormulaireEnrolement({ role, ref_, tradi }) {
  const { t, i18n } = useTranslation()
  const tx = (cle, o) => t(`enrolement.${cle}`, o)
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
        <div className="rounded-xl bg-secondary-container text-on-secondary-container px-4 py-3 text-sm flex gap-3">
          <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="flex flex-col gap-1">
            <p className="font-semibold">{tx('succes', { nom: resultat.nom })}</p>
            <p>{resultat.email ? tx('suiteAvecEmail', { email: resultat.email }) : tx('suiteSansEmail')}</p>
          </div>
        </div>
      ) : (
        <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200 px-4 py-3 text-sm flex gap-3">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          <p>{tx('nonTransmise', { nom: resultat.nom })}</p>
        </div>
      ))}

      <form onSubmit={envoyer} className="flex flex-col gap-6">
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
            {tradi && <span className="text-xs font-normal text-on-surface-variant">{tx('emailAideTradi')}</span>}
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
          <div className="flex flex-col gap-4">
            {tradi ? (
              <>
                <p className="text-xs text-on-surface-variant">{tx('pathologiesAide')}</p>
                {ref_.groupes.map((g) => {
                  const items = ref_.pathologies.filter((p) => p.groupe === g.cle)
                  if (!items.length) return null
                  return (
                    <fieldset key={g.cle} className="flex flex-col gap-2">
                      <legend className="text-xs font-semibold uppercase tracking-wide text-on-surface-variant mb-1">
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
                <p className="text-xs text-on-surface-variant">{tx('specialitesAide')}</p>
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

        {erreur && <div className="bg-error-container text-on-error-container text-label-sm font-label-sm rounded-lg px-3 py-2">{erreur}</div>}

        <div className="flex flex-col gap-3">
          <p className="text-xs text-on-surface-variant">{tradi ? tx('noteTradi') : tx('noteMedecin')}</p>
          <button
            type="submit"
            disabled={envoi}
            className="bg-primary text-on-primary font-label-md text-label-md rounded-xl py-3.5 hover:bg-primary-container hover:text-on-primary-container transition-colors disabled:opacity-60 flex items-center justify-center gap-2"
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
    <fieldset className="flex flex-col gap-3 rounded-2xl border border-outline-variant bg-surface-container-low/50 p-4">
      <legend className="font-label-md text-label-md text-primary mb-1">{titre}</legend>
      <div className="flex flex-col gap-4">{children}</div>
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
          ? 'bg-primary border-primary text-on-primary'
          : 'border-outline-variant bg-surface text-on-surface-variant hover:border-primary'
      }`}
    >
      {children}
    </button>
  )
}
