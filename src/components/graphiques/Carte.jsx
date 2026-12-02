import { useCallback, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { BarChart3, Table2 } from 'lucide-react'

/**
 * Carte d'un indicateur : titre, graphique, et une vue « tableau » des mêmes
 * chiffres. Le tableau n'est pas un luxe : c'est ce qui reste lisible pour qui
 * distingue mal les couleurs, lit au lecteur d'écran, ou veut recopier un
 * chiffre exact dans un rapport.
 */
export function Carte({ titre, sousTitre, tableau, children, className = '' }) {
  const { t } = useTranslation()
  const [voirTableau, setVoirTableau] = useState(false)
  return (
    <section
      className={`graphiques rounded-2xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 p-5 flex flex-col gap-4 min-w-0 ${className}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display font-bold text-slate-900 dark:text-white leading-snug">{titre}</h2>
          {sousTitre && <p className="text-xs text-slate-500 dark:text-neutral-400 mt-0.5">{sousTitre}</p>}
        </div>
        {tableau && (
          <button
            type="button"
            onClick={() => setVoirTableau((v) => !v)}
            className="shrink-0 inline-flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-neutral-700 px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-neutral-300 hover:bg-slate-50 dark:hover:bg-neutral-800"
            aria-pressed={voirTableau}
          >
            {voirTableau ? <BarChart3 className="w-3.5 h-3.5" /> : <Table2 className="w-3.5 h-3.5" />}
            {voirTableau ? t('graphiques.voirGraphique') : t('graphiques.voirTableau')}
          </button>
        )}
      </div>
      {voirTableau && tableau ? <Tableau {...tableau} /> : children}
    </section>
  )
}

function Tableau({ colonnes, lignes }) {
  const { i18n } = useTranslation()
  const locale = i18n.language === 'en' ? 'en-GB' : 'fr-FR'
  const format = (v) => (typeof v === 'number' ? v.toLocaleString(locale) : v ?? '—')
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-slate-500 dark:text-neutral-400 border-b border-slate-200 dark:border-neutral-700">
            {colonnes.map((c, i) => (
              <th key={c} className={`py-1.5 pr-3 font-medium ${i ? 'text-right' : ''}`}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lignes.map((l, i) => (
            <tr key={i} className="border-b border-slate-100 dark:border-neutral-800 text-slate-700 dark:text-neutral-200">
              {l.map((v, j) => (
                <td key={j} className={`py-1.5 pr-3 ${j ? 'text-right tabular-nums' : ''}`}>{format(v)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/**
 * Zone de dessin avec info-bulle. Le graphique reçoit `montrer(evenement,
 * contenu)` et `cacher()`. Les évènements « pointer » couvrent la souris ET le
 * doigt : sur téléphone, toucher une barre affiche sa valeur.
 */
export function Zone({ children }) {
  const ref = useRef(null)
  const [bulle, setBulle] = useState(null)
  const montrer = useCallback((e, contenu) => {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return
    setBulle({ x: e.clientX - r.left, y: e.clientY - r.top, largeur: r.width, contenu })
  }, [])
  const cacher = useCallback(() => setBulle(null), [])
  return (
    <div ref={ref} className="relative" onPointerLeave={cacher}>
      {children({ montrer, cacher })}
      {bulle && (
        <div
          role="status"
          className="pointer-events-none absolute z-10 min-w-[9rem] max-w-[16rem] rounded-lg border border-slate-200 dark:border-neutral-700 bg-white/95 dark:bg-neutral-900/95 shadow-lg px-3 py-2 text-xs"
          style={{
            left: Math.max(0, Math.min(bulle.x + 14, bulle.largeur - 180)),
            top: Math.max(0, bulle.y - 10),
            transform: 'translateY(-100%)',
          }}
        >
          <Bulle {...bulle.contenu} />
        </div>
      )}
    </div>
  )
}

function Bulle({ titre, lignes = [] }) {
  return (
    <div className="flex flex-col gap-1">
      {titre && <span className="font-semibold text-slate-900 dark:text-white">{titre}</span>}
      {lignes.map((l) => (
        <span key={l.libelle} className="flex items-center gap-2 text-slate-600 dark:text-neutral-300">
          {l.couleur && <span className="inline-block w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: l.couleur }} />}
          <span className="flex-1">{l.libelle}</span>
          <span className="font-semibold tabular-nums text-slate-900 dark:text-white">{l.valeur}</span>
        </span>
      ))}
    </div>
  )
}

export function Legende({ elements }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-600 dark:text-neutral-300">
      {elements.map((e) => (
        <li key={e.libelle} className="flex items-center gap-1.5">
          <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: e.couleur }} />
          {e.libelle}
          {e.valeur !== undefined && <span className="font-semibold tabular-nums text-slate-900 dark:text-white">{e.valeur}</span>}
        </li>
      ))}
    </ul>
  )
}

export function Vide({ children }) {
  return <p className="text-sm text-slate-400 dark:text-neutral-500 italic py-6 text-center">{children}</p>
}
