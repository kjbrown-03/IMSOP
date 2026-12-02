import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Zone, Legende, Vide } from './Carte'

/*
 * Graphiques des tableaux de bord tradipraticien et MINSANTÉ, dessinés en SVG.
 *
 * Pourquoi pas une bibliothèque : tout tourne sur un VPS à deux cœurs et sur
 * des téléphones en 3G. Une bibliothèque de graphiques pèse souvent plus que
 * l'écran qui l'utilise. Ces seize formes tiennent dans ce fichier.
 *
 * Règles communes : traits fins (2 px), un espace de 2 px couleur de fond
 * entre deux aplats voisins, grille discrète, une seule échelle verticale, et
 * une info-bulle sur chaque marque. Les couleurs viennent des variables
 * `--serie-*` et `--seq-*` (index.css), qui ont leurs propres valeurs en mode
 * sombre.
 */

const TEXTE = { fill: 'var(--encre-2)', fontSize: 11 }

export function useNombre() {
  const { i18n } = useTranslation()
  const locale = i18n.language === 'en' ? 'en-GB' : 'fr-FR'
  return (n) => (typeof n === 'number' ? n.toLocaleString(locale) : '—')
}

export function usePourcent() {
  const { i18n } = useTranslation()
  const locale = i18n.language === 'en' ? 'en-GB' : 'fr-FR'
  return (x) => (x == null ? '—' : x.toLocaleString(locale, { style: 'percent', maximumFractionDigits: 1 }))
}

// Graduations « rondes » et entières : on compte des personnes.
function graduations(max, n = 4) {
  const brut = Math.max(max, 1) / n
  const p = 10 ** Math.floor(Math.log10(brut))
  const pas = Math.max(1, [1, 2, 5, 10].map((k) => k * p).find((s) => s >= brut))
  return Array.from({ length: n + 1 }, (_, i) => i * pas)
}

function GrilleHorizontale({ ticks, y, x0, x1, nombre }) {
  return ticks.map((t) => (
    <g key={t}>
      <line x1={x0} x2={x1} y1={y(t)} y2={y(t)} stroke="var(--grille)" strokeWidth={1} />
      <text x={x0 - 6} y={y(t)} dy="0.32em" textAnchor="end" {...TEXTE}>{nombre(t)}</text>
    </g>
  ))
}

// Rectangle aux coins supérieurs arrondis : l'extrémité « donnée » est
// arrondie, la base reste posée à plat sur l'axe.
function barreVerticale(x, y, w, h, r = 4) {
  if (h <= 0) return ''
  const rr = Math.min(r, w / 2, h)
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`
}

function barreHorizontale(x, y, w, h, r = 4, versGauche = false) {
  if (w <= 0) return ''
  const rr = Math.min(r, h / 2, w)
  return versGauche
    ? `M${x + w},${y}H${x + rr}Q${x},${y} ${x},${y + rr}V${y + h - rr}Q${x},${y + h} ${x + rr},${y + h}H${x + w}Z`
    : `M${x},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h - rr}Q${x + w},${y + h} ${x + w - rr},${y + h}H${x}Z`
}

// Secteur d'anneau, angles en radians depuis midi, sens horaire.
function secteur(cx, cy, r0, r1, a0, a1) {
  const fin = Math.min(a1, a0 + Math.PI * 2 - 1e-4)
  const pt = (r, a) => [cx + r * Math.sin(a), cy - r * Math.cos(a)]
  const grand = fin - a0 > Math.PI ? 1 : 0
  const [x0, y0] = pt(r1, a0)
  const [x1, y1] = pt(r1, fin)
  if (r0 === 0) return `M${cx},${cy}L${x0},${y0}A${r1},${r1} 0 ${grand} 1 ${x1},${y1}Z`
  const [x2, y2] = pt(r0, fin)
  const [x3, y3] = pt(r0, a0)
  return `M${x0},${y0}A${r1},${r1} 0 ${grand} 1 ${x1},${y1}L${x2},${y2}A${r0},${r0} 0 ${grand} 0 ${x3},${y3}Z`
}

// --- 1. Courbe de tendance ---------------------------------------------------

/** points : [{ etiquette, etiquetteLongue, valeur }] */
function Tendance({ points, libelle, aire }) {
  const nombre = useNombre()
  const [survol, setSurvol] = useState(null)
  const W = 640, H = 240, m = { l: 40, r: 20, t: 16, b: 28 }
  const ticks = graduations(Math.max(...points.map((p) => p.valeur)))
  const max = ticks.at(-1)
  const pasX = (W - m.l - m.r) / Math.max(points.length - 1, 1)
  const x = (i) => m.l + i * pasX
  const y = (v) => H - m.b - (v / max) * (H - m.t - m.b)
  const ligne = points.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p.valeur)}`).join('')
  const surface = `${ligne}L${x(points.length - 1)},${y(0)}L${x(0)},${y(0)}Z`
  const dernier = points.length - 1
  const couleur = aire ? 'var(--serie-3)' : 'var(--serie-1)'
  const idDegrade = aire ? 'degrade-aire' : null

  return (
    <Zone>
      {({ montrer, cacher }) => (
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={libelle}>
          {aire && (
            <defs>
              <linearGradient id={idDegrade} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor={couleur} stopOpacity={0.35} />
                <stop offset="100%" stopColor={couleur} stopOpacity={0.03} />
              </linearGradient>
            </defs>
          )}
          <GrilleHorizontale ticks={ticks} y={y} x0={m.l} x1={W - m.r} nombre={nombre} />
          {points.map((p, i) => (
            <text key={p.etiquetteLongue} x={x(i)} y={H - 8} textAnchor="middle" {...TEXTE}>{p.etiquette}</text>
          ))}
          {aire && <path d={surface} fill={`url(#${idDegrade})`} />}
          <path d={ligne} fill="none" stroke={couleur} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {survol !== null && (
            <line x1={x(survol)} x2={x(survol)} y1={m.t} y2={H - m.b} stroke="var(--axe)" strokeDasharray="3 3" />
          )}
          {points.map((p, i) => (
            // Une courbe en aires ne pose ses points qu'au survol : l'aire porte
            // déjà la forme, des pastilles partout la rendraient confuse.
            (!aire || survol === i || i === dernier) && (
              <circle key={i} cx={x(i)} cy={y(p.valeur)} r={4} fill={couleur} stroke="var(--surface-graphique)" strokeWidth={2} />
            )
          ))}
          <text x={x(dernier)} y={y(points[dernier].valeur) - 10} textAnchor="end" fontSize={12} fontWeight={600} fill="var(--encre)">
            {nombre(points[dernier].valeur)}
          </text>
          {points.map((p, i) => (
            <rect
              key={`cible-${i}`}
              x={x(i) - pasX / 2}
              y={m.t}
              width={pasX}
              height={H - m.t - m.b}
              fill="transparent"
              onPointerMove={(e) => {
                setSurvol(i)
                montrer(e, { titre: p.etiquetteLongue, lignes: [{ libelle, valeur: nombre(p.valeur), couleur }] })
              }}
              onPointerLeave={() => { setSurvol(null); cacher() }}
            />
          ))}
        </svg>
      )}
    </Zone>
  )
}

export const Courbe = (props) => <Tendance {...props} />
export const Aires = (props) => <Tendance {...props} aire />

// --- 2. Camembert et anneau --------------------------------------------------

/** parts : [{ cle, libelle, valeur, couleur }] */
function Secteurs({ parts, trou, libelleCentre }) {
  const nombre = useNombre()
  const pourcent = usePourcent()
  const total = parts.reduce((s, p) => s + p.valeur, 0)
  if (!total) return null
  const S = 240, c = S / 2, r1 = 100, r0 = trou ? 64 : 0
  let angle = 0
  const arcs = parts.filter((p) => p.valeur > 0).map((p) => {
    const a0 = angle
    angle += (p.valeur / total) * Math.PI * 2
    return { ...p, a0, a1: angle }
  })
  return (
    <div className="flex flex-col sm:flex-row items-center gap-5">
      <Zone>
        {({ montrer, cacher }) => (
          <svg viewBox={`0 0 ${S} ${S}`} className="w-48 h-48" role="img" aria-label={parts.map((p) => `${p.libelle} ${p.valeur}`).join(', ')}>
            {arcs.map((a) => (
              <path
                key={a.cle}
                d={secteur(c, c, r0, r1, a.a0, a.a1)}
                fill={a.couleur}
                stroke="var(--surface-graphique)"
                strokeWidth={2}
                onPointerMove={(e) => montrer(e, { titre: a.libelle, lignes: [{ libelle: nombre(a.valeur), valeur: pourcent(a.valeur / total), couleur: a.couleur }] })}
                onPointerLeave={cacher}
              />
            ))}
            {trou && (
              <>
                <text x={c} y={c - 4} textAnchor="middle" fontSize={28} fontWeight={700} fill="var(--encre)">{nombre(total)}</text>
                <text x={c} y={c + 18} textAnchor="middle" {...TEXTE}>{libelleCentre}</text>
              </>
            )}
          </svg>
        )}
      </Zone>
      <ul className="flex flex-col gap-2 text-sm">
        {parts.map((p) => (
          <li key={p.cle} className="flex items-center gap-2 text-slate-600 dark:text-neutral-300">
            <span className="inline-block w-3 h-3 rounded-sm" style={{ background: p.couleur }} />
            <span className="min-w-[5rem]">{p.libelle}</span>
            <span className="font-semibold tabular-nums text-slate-900 dark:text-white">{nombre(p.valeur)}</span>
            <span className="text-xs tabular-nums text-slate-400">({pourcent(p.valeur / total)})</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

export const Camembert = (props) => <Secteurs {...props} />
export const Anneau = (props) => <Secteurs {...props} trou />

// --- 3. Pyramide des âges ----------------------------------------------------

/** lignes : [{ tranche, MASCULIN, FEMININ }] ; series : { MASCULIN, FEMININ } → { libelle, couleur } */
export function Pyramide({ lignes, series }) {
  const nombre = useNombre()
  const W = 640, gouttiere = 60, hauteurLigne = 26, m = { t: 8, b: 8 }
  // Les plus âgés en haut, comme toute pyramide des âges.
  const rangs = [...lignes].reverse()
  const H = m.t + m.b + rangs.length * hauteurLigne
  const max = Math.max(1, ...lignes.flatMap((l) => [l.MASCULIN, l.FEMININ]))
  const demi = (W - gouttiere) / 2 - 36
  const centre = W / 2
  const largeur = (v) => (v / max) * demi
  return (
    <div className="flex flex-col gap-3">
      <Legende elements={['MASCULIN', 'FEMININ'].map((k) => series[k])} />
      <Zone>
        {({ montrer, cacher }) => (
          <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label="Pyramide des âges">
            {rangs.map((l, i) => {
              const y = m.t + i * hauteurLigne + 3
              const h = hauteurLigne - 6
              const wm = largeur(l.MASCULIN)
              const wf = largeur(l.FEMININ)
              const bulle = (e) => montrer(e, {
                titre: `${l.tranche} ans`,
                lignes: ['MASCULIN', 'FEMININ'].map((k) => ({ libelle: series[k].libelle, valeur: nombre(l[k]), couleur: series[k].couleur })),
              })
              return (
                <g key={l.tranche} onPointerMove={bulle} onPointerLeave={cacher}>
                  <rect x={0} y={y - 3} width={W} height={hauteurLigne} fill="transparent" />
                  <path d={barreHorizontale(centre - gouttiere / 2 - wm, y, wm, h, 4, true)} fill={series.MASCULIN.couleur} />
                  <path d={barreHorizontale(centre + gouttiere / 2, y, wf, h)} fill={series.FEMININ.couleur} />
                  <text x={centre} y={y + h / 2} dy="0.32em" textAnchor="middle" {...TEXTE} fontWeight={600}>{l.tranche}</text>
                  {l.MASCULIN > 0 && <text x={centre - gouttiere / 2 - wm - 6} y={y + h / 2} dy="0.32em" textAnchor="end" {...TEXTE}>{nombre(l.MASCULIN)}</text>}
                  {l.FEMININ > 0 && <text x={centre + gouttiere / 2 + wf + 6} y={y + h / 2} dy="0.32em" {...TEXTE}>{nombre(l.FEMININ)}</text>}
                </g>
              )
            })}
          </svg>
        )}
      </Zone>
    </div>
  )
}

// --- 4. Barres empilées (par mois) -------------------------------------------

/** lignes : [{ etiquette, etiquetteLongue, [cle]: n }] ; series : [{ cle, libelle, couleur }] */
// `largeur` : unités du viewBox. Sur une carte pleine largeur, 640 unités
// agrandissaient textes et barres d'un facteur deux.
export function BarresEmpilees({ lignes, series, largeur = 640 }) {
  const nombre = useNombre()
  const W = largeur, H = 240, m = { l: 40, r: 12, t: 16, b: 28 }
  const totaux = lignes.map((l) => series.reduce((s, se) => s + (l[se.cle] || 0), 0))
  const ticks = graduations(Math.max(...totaux))
  const max = ticks.at(-1)
  const pas = (W - m.l - m.r) / lignes.length
  const larg = Math.min(28, pas * 0.6)
  const y = (v) => H - m.b - (v / max) * (H - m.t - m.b)
  return (
    <div className="flex flex-col gap-3">
      <Legende elements={series} />
      <Zone>
        {({ montrer, cacher }) => (
          <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={series.map((s) => s.libelle).join(', ')}>
            <GrilleHorizontale ticks={ticks} y={y} x0={m.l} x1={W - m.r} nombre={nombre} />
            {lignes.map((l, i) => {
              const x = m.l + i * pas + (pas - larg) / 2
              let cumul = 0
              const segments = series.map((s) => {
                const v = l[s.cle] || 0
                const bas = cumul
                cumul += v
                return { ...s, v, bas }
              }).filter((s) => s.v > 0)
              return (
                <g
                  key={l.etiquetteLongue}
                  onPointerMove={(e) => montrer(e, {
                    titre: l.etiquetteLongue,
                    lignes: series.map((s) => ({ libelle: s.libelle, valeur: nombre(l[s.cle] || 0), couleur: s.couleur })),
                  })}
                  onPointerLeave={cacher}
                >
                  <rect x={m.l + i * pas} y={m.t} width={pas} height={H - m.t - m.b} fill="transparent" />
                  {segments.map((s, j) => {
                    const haut = y(s.bas + s.v)
                    // 2 px de fond entre deux segments : la frontière se lit
                    // sans dépendre de l'écart entre les deux couleurs.
                    const h = y(s.bas) - haut - (j > 0 ? 2 : 0)
                    return j === segments.length - 1
                      ? <path key={s.cle} d={barreVerticale(x, haut, larg, h)} fill={s.couleur} />
                      : <rect key={s.cle} x={x} y={haut} width={larg} height={Math.max(h, 0)} fill={s.couleur} />
                  })}
                  <text x={m.l + i * pas + pas / 2} y={H - 8} textAnchor="middle" {...TEXTE}>{l.etiquette}</text>
                </g>
              )
            })}
          </svg>
        )}
      </Zone>
    </div>
  )
}

// --- 5. Gaufre (pictogramme) -------------------------------------------------

export function Gaufre({ valeur, libelleUnite }) {
  const nombre = useNombre()
  // Cent carrés au plus : au-delà, chaque carré vaut plusieurs patients.
  const unite = Math.max(1, Math.ceil(valeur / 100))
  const remplis = Math.ceil(valeur / unite)
  const cote = 16, ecart = 3, colonnes = 10
  const S = colonnes * (cote + ecart)
  return (
    <div className="flex flex-col sm:flex-row items-center gap-6">
      <div className="flex flex-col items-center sm:items-start">
        <span className="text-5xl font-display font-bold tabular-nums text-slate-900 dark:text-white">{nombre(valeur)}</span>
        <span className="text-xs text-slate-500 dark:text-neutral-400 mt-1">{libelleUnite(unite)}</span>
      </div>
      <svg viewBox={`0 0 ${S} ${S}`} className="w-40 h-40 shrink-0" role="img" aria-label={nombre(valeur)}>
        {Array.from({ length: 100 }, (_, i) => (
          <rect
            key={i}
            x={(i % colonnes) * (cote + ecart)}
            y={Math.floor(i / colonnes) * (cote + ecart)}
            width={cote}
            height={cote}
            rx={3}
            fill={i < remplis ? 'var(--serie-1)' : 'var(--neutre)'}
            opacity={i < remplis ? 1 : 0.5}
          />
        ))}
      </svg>
    </div>
  )
}

// --- 6. Histogramme groupé ---------------------------------------------------

/** lignes : [{ tranche, [cle]: n }] ; series : [{ cle, libelle, couleur }] */
export function HistogrammeGroupe({ lignes, series }) {
  const nombre = useNombre()
  const W = 640, H = 250, m = { l: 40, r: 12, t: 16, b: 28 }
  const ticks = graduations(Math.max(...lignes.flatMap((l) => series.map((s) => l[s.cle] || 0))))
  const max = ticks.at(-1)
  const pas = (W - m.l - m.r) / lignes.length
  const larg = Math.min(20, (pas * 0.7) / series.length)
  const y = (v) => H - m.b - (v / max) * (H - m.t - m.b)
  return (
    <div className="flex flex-col gap-3">
      <Legende elements={series} />
      <Zone>
        {({ montrer, cacher }) => (
          <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label="Histogramme">
            <GrilleHorizontale ticks={ticks} y={y} x0={m.l} x1={W - m.r} nombre={nombre} />
            {lignes.map((l, i) => {
              const x0 = m.l + i * pas + (pas - larg * series.length - 2 * (series.length - 1)) / 2
              return (
                <g
                  key={l.tranche}
                  onPointerMove={(e) => montrer(e, {
                    titre: `${l.tranche} ans`,
                    lignes: series.map((s) => ({ libelle: s.libelle, valeur: nombre(l[s.cle] || 0), couleur: s.couleur })),
                  })}
                  onPointerLeave={cacher}
                >
                  <rect x={m.l + i * pas} y={m.t} width={pas} height={H - m.t - m.b} fill="transparent" />
                  {series.map((s, j) => {
                    const v = l[s.cle] || 0
                    return <path key={s.cle} d={barreVerticale(x0 + j * (larg + 2), y(v), larg, y(0) - y(v))} fill={s.couleur} />
                  })}
                  <text x={m.l + i * pas + pas / 2} y={H - 8} textAnchor="middle" {...TEXTE}>{l.tranche}</text>
                </g>
              )
            })}
          </svg>
        )}
      </Zone>
    </div>
  )
}

// --- 7. Barres horizontales classées -----------------------------------------

/** elements : [{ libelle, nombre }], autres : n, libelleAutres */
export function BarresHorizontales({ elements, autres, libelleAutres }) {
  const nombre = useNombre()
  const lignes = autres ? [...elements, { libelle: libelleAutres, nombre: autres, autres: true }] : elements
  const W = 640, gauche = 150, hauteurLigne = 28
  const H = lignes.length * hauteurLigne
  const max = Math.max(1, ...lignes.map((l) => l.nombre))
  const largeur = (v) => (v / max) * (W - gauche - 50)
  return (
    <Zone>
      {({ montrer, cacher }) => (
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label="Classement">
          {lignes.map((l, i) => {
            const y = i * hauteurLigne + 4
            return (
              <g
                key={l.libelle}
                onPointerMove={(e) => montrer(e, { titre: l.libelle, lignes: [{ libelle: '', valeur: nombre(l.nombre) }] })}
                onPointerLeave={cacher}
              >
                <rect x={0} y={y - 4} width={W} height={hauteurLigne} fill="transparent" />
                <text x={gauche - 8} y={y + 10} dy="0.32em" textAnchor="end" {...TEXTE}>
                  {l.libelle.length > 22 ? `${l.libelle.slice(0, 21)}…` : l.libelle}
                </text>
                <path d={barreHorizontale(gauche, y, largeur(l.nombre), 20)} fill={l.autres ? 'var(--neutre)' : 'var(--serie-1)'} />
                <text x={gauche + largeur(l.nombre) + 6} y={y + 10} dy="0.32em" fontSize={11} fontWeight={600} fill="var(--encre)">{nombre(l.nombre)}</text>
              </g>
            )
          })}
        </svg>
      )}
    </Zone>
  )
}

// --- 8. Carte proportionnelle (treemap) --------------------------------------

// Algorithme « squarified » (Bruls, Huizing, van Wijk) : des rectangles aussi
// proches du carré que possible, donc des libellés qui tiennent dedans.
function disposer(aires, x, y, w, h) {
  const res = []
  const pire = (rang, cote) => {
    const s = rang.reduce((a, b) => a + b, 0)
    return Math.max((cote * cote * Math.max(...rang)) / (s * s), (s * s) / (cote * cote * Math.min(...rang)))
  }
  const poser = (rang) => {
    const s = rang.reduce((a, b) => a + b, 0)
    if (w >= h) {
      const lw = s / h
      let yy = y
      for (const a of rang) { res.push({ x, y: yy, w: lw, h: a / lw }); yy += a / lw }
      x += lw; w -= lw
    } else {
      const lh = s / w
      let xx = x
      for (const a of rang) { res.push({ x: xx, y, w: a / lh, h: lh }); xx += a / lh }
      y += lh; h -= lh
    }
  }
  let rang = []
  let i = 0
  while (i < aires.length) {
    const cote = Math.min(w, h)
    if (!rang.length || pire([...rang, aires[i]], cote) <= pire(rang, cote)) {
      rang.push(aires[i])
      i++
    } else {
      poser(rang)
      rang = []
    }
  }
  if (rang.length) poser(rang)
  return res
}

export function Treemap({ elements, autres, libelleAutres }) {
  const nombre = useNombre()
  const liste = autres ? [...elements, { libelle: libelleAutres, nombre: autres, autres: true }] : elements
  const W = 640, H = 300
  const total = liste.reduce((s, e) => s + e.nombre, 0)
  if (!total) return null
  const rects = disposer(liste.map((e) => (e.nombre / total) * W * H), 0, 0, W, H)
  return (
    <Zone>
      {({ montrer, cacher }) => (
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label="Thérapeutiques">
          {rects.map((r, i) => {
            const e = liste[i]
            // Échelle séquentielle d'une seule teinte : la plus citée est la
            // plus foncée. « Autres » reste neutre, ce n'est pas une thérapeutique.
            const pas = e.autres ? null : 7 - Math.floor((i * 4) / Math.max(elements.length, 1))
            const fond = e.autres ? 'var(--neutre)' : `var(--seq-${pas})`
            const encre = !e.autres && pas >= 5 ? 'var(--sur-fonce)' : 'var(--encre)'
            const place = r.w > 70 && r.h > 34
            return (
              <g
                key={e.libelle}
                onPointerMove={(ev) => montrer(ev, { titre: e.libelle, lignes: [{ libelle: '', valeur: nombre(e.nombre) }] })}
                onPointerLeave={cacher}
              >
                <rect x={r.x + 1} y={r.y + 1} width={Math.max(r.w - 2, 0)} height={Math.max(r.h - 2, 0)} rx={4} fill={fond} />
                {place && (
                  <>
                    <text x={r.x + 8} y={r.y + 18} fontSize={12} fontWeight={600} fill={encre}>
                      {e.libelle.length > r.w / 7.5 ? `${e.libelle.slice(0, Math.max(3, Math.floor(r.w / 7.5) - 1))}…` : e.libelle}
                    </text>
                    <text x={r.x + 8} y={r.y + 34} fontSize={11} fill={encre} opacity={0.85}>{nombre(e.nombre)}</text>
                  </>
                )}
              </g>
            )
          })}
        </svg>
      )}
    </Zone>
  )
}

// --- 9. Jauge ----------------------------------------------------------------

export function Jauge({ taux, detail }) {
  const pourcent = usePourcent()
  const W = 300, H = 170, cx = W / 2, cy = 150, r1 = 120, r0 = 94
  const debut = -Math.PI / 2
  const fin = debut + Math.PI * Math.min(Math.max(taux ?? 0, 0), 1)
  return (
    <div className="flex flex-col items-center">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-w-xs h-auto" role="img" aria-label={pourcent(taux)}>
        <path d={secteur(cx, cy, r0, r1, debut, Math.PI / 2)} fill="var(--neutre)" opacity={0.6} />
        {taux > 0 && <path d={secteur(cx, cy, r0, r1, debut, fin)} fill="var(--serie-1)" />}
        <text x={cx} y={cy - 22} textAnchor="middle" fontSize={34} fontWeight={700} fill="var(--encre)">{pourcent(taux)}</text>
        <text x={cx - (r0 + r1) / 2} y={cy + 16} textAnchor="middle" {...TEXTE}>0 %</text>
        <text x={cx + (r0 + r1) / 2} y={cy + 16} textAnchor="middle" {...TEXTE}>100 %</text>
      </svg>
      <p className="text-sm text-slate-500 dark:text-neutral-400 text-center">{detail}</p>
    </div>
  )
}

// --- 10. Entonnoir -----------------------------------------------------------

/** etapes : [{ libelle, valeur }], de la plus large à la plus étroite */
export function Entonnoir({ etapes }) {
  const nombre = useNombre()
  const pourcent = usePourcent()
  const W = 640, hauteur = 46, ecart = 6
  const H = etapes.length * (hauteur + ecart)
  const max = Math.max(1, etapes[0]?.valeur ?? 0)
  const larg = (v) => Math.max(4, (v / max) * (W - 40))
  // Rampe ordinale : la première étape la plus foncée.
  const teintes = ['var(--seq-7)', 'var(--seq-6)', 'var(--seq-5)', 'var(--seq-4)']
  return (
    <Zone>
      {({ montrer, cacher }) => (
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label="Entonnoir">
          {etapes.map((e, i) => {
            const y = i * (hauteur + ecart)
            const w = larg(e.valeur)
            const suivant = etapes[i + 1] ? larg(etapes[i + 1].valeur) : w
            const x = (W - w) / 2
            const xs = (W - suivant) / 2
            // Trapèze : le bas a la largeur de l'étape suivante, ce qui fait
            // voir la perte d'une étape à l'autre.
            const d = `M${x},${y}H${x + w}L${xs + suivant},${y + hauteur}H${xs}Z`
            const encre = i < 3 ? 'var(--sur-fonce)' : 'var(--encre)'
            return (
              <g
                key={e.libelle}
                onPointerMove={(ev) => montrer(ev, {
                  titre: e.libelle,
                  lignes: [
                    { libelle: nombre(e.valeur), valeur: i ? pourcent(e.valeur / max) : '' },
                  ],
                })}
                onPointerLeave={cacher}
              >
                <path d={d} fill={teintes[i % teintes.length]} />
                <text x={W / 2} y={y + hauteur / 2} dy="0.32em" textAnchor="middle" fontSize={13} fontWeight={600} fill={encre}>
                  {e.libelle} · {nombre(e.valeur)}{i ? ` (${pourcent(e.valeur / max)})` : ''}
                </text>
              </g>
            )
          })}
        </svg>
      )}
    </Zone>
  )
}

// --- 11. Soleil (pays → villes) ----------------------------------------------

/** pays : [{ pays, nombre, villes: [{ ville, nombre }] }] */
export function Soleil({ pays, libelleInconnu }) {
  const nombre = useNombre()
  const total = pays.reduce((s, p) => s + p.nombre, 0)
  if (!total) return null
  const S = 300, c = S / 2
  const couleurs = ['var(--serie-1)', 'var(--serie-2)', 'var(--serie-3)', 'var(--serie-4)', 'var(--serie-5)', 'var(--serie-6)']
  let angle = 0
  const anneaux = pays.map((p, i) => {
    const a0 = angle
    const a1 = a0 + (p.nombre / total) * Math.PI * 2
    angle = a1
    let av = a0
    const villes = p.villes.map((v) => {
      const b0 = av
      av += (v.nombre / total) * Math.PI * 2
      return { ...v, a0: b0, a1: av }
    })
    return { ...p, nom: p.pays || libelleInconnu, a0, a1, couleur: couleurs[i % couleurs.length], villes }
  })
  return (
    <div className="flex flex-col sm:flex-row items-center gap-5">
      <Zone>
        {({ montrer, cacher }) => (
          <svg viewBox={`0 0 ${S} ${S}`} className="w-60 h-60" role="img" aria-label="Répartition géographique">
            {anneaux.map((p) => (
              <g key={p.nom}>
                <path
                  d={secteur(c, c, 42, 88, p.a0, p.a1)}
                  fill={p.couleur}
                  stroke="var(--surface-graphique)"
                  strokeWidth={2}
                  onPointerMove={(e) => montrer(e, { titre: p.nom, lignes: [{ libelle: '', valeur: nombre(p.nombre), couleur: p.couleur }] })}
                  onPointerLeave={cacher}
                />
                {p.villes.map((v) => (
                  <path
                    key={`${p.nom}-${v.ville}`}
                    d={secteur(c, c, 92, 142, v.a0, v.a1)}
                    fill={p.couleur}
                    fillOpacity={0.55}
                    stroke="var(--surface-graphique)"
                    strokeWidth={2}
                    onPointerMove={(e) => montrer(e, {
                      titre: `${v.ville || libelleInconnu} · ${p.nom}`,
                      lignes: [{ libelle: '', valeur: nombre(v.nombre), couleur: p.couleur }],
                    })}
                    onPointerLeave={cacher}
                  />
                ))}
              </g>
            ))}
            <text x={c} y={c} dy="0.32em" textAnchor="middle" fontSize={22} fontWeight={700} fill="var(--encre)">{nombre(total)}</text>
          </svg>
        )}
      </Zone>
      <ul className="flex flex-col gap-2 text-sm min-w-0">
        {anneaux.map((p) => (
          <li key={p.nom} className="flex flex-col">
            <span className="flex items-center gap-2 text-slate-700 dark:text-neutral-200 font-medium">
              <span className="inline-block w-3 h-3 rounded-sm" style={{ background: p.couleur }} />
              {p.nom} <span className="tabular-nums">{nombre(p.nombre)}</span>
            </span>
            <span className="text-xs text-slate-500 dark:text-neutral-400 pl-5">
              {p.villes.slice(0, 4).map((v) => `${v.ville || libelleInconnu} (${nombre(v.nombre)})`).join(', ')}
              {p.villes.length > 4 ? '…' : ''}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

// --- 12. Cascade -------------------------------------------------------------

/**
 * barres : [{ libelle, valeur, type: 'total' | 'retrait', couleur }]
 * Un total part de zéro ; un retrait part du niveau courant et descend.
 */
export function Cascade({ barres }) {
  const nombre = useNombre()
  const W = 640, H = 250, m = { l: 40, r: 12, t: 22, b: 30 }
  const ticks = graduations(Math.max(...barres.filter((b) => b.type === 'total').map((b) => b.valeur)))
  const max = ticks.at(-1)
  const y = (v) => H - m.b - (v / max) * (H - m.t - m.b)
  const pas = (W - m.l - m.r) / barres.length
  const larg = Math.min(70, pas * 0.55)
  let niveau = 0
  const blocs = barres.map((b) => {
    if (b.type === 'total') {
      niveau = b.valeur
      return { ...b, bas: 0, haut: b.valeur }
    }
    const haut = niveau
    niveau -= b.valeur
    return { ...b, bas: niveau, haut }
  })
  return (
    <Zone>
      {({ montrer, cacher }) => (
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label="Cascade">
          <GrilleHorizontale ticks={ticks} y={y} x0={m.l} x1={W - m.r} nombre={nombre} />
          {blocs.map((b, i) => {
            const x = m.l + i * pas + (pas - larg) / 2
            const suivant = blocs[i + 1]
            return (
              <g
                key={b.libelle}
                onPointerMove={(e) => montrer(e, { titre: b.libelle, lignes: [{ libelle: '', valeur: `${b.type === 'retrait' ? '−' : ''}${nombre(b.valeur)}`, couleur: b.couleur }] })}
                onPointerLeave={cacher}
              >
                <rect x={m.l + i * pas} y={m.t} width={pas} height={H - m.t - m.b} fill="transparent" />
                <rect x={x} y={y(b.haut)} width={larg} height={Math.max(y(b.bas) - y(b.haut), b.valeur ? 2 : 0)} rx={3} fill={b.couleur} />
                {suivant && (
                  // Le trait relie le niveau atteint à la barre suivante :
                  // c'est lui qui fait lire « on part d'ici ».
                  <line
                    x1={x + larg}
                    x2={m.l + (i + 1) * pas + (pas - larg) / 2}
                    y1={y(b.type === 'total' ? b.haut : b.bas)}
                    y2={y(b.type === 'total' ? b.haut : b.bas)}
                    stroke="var(--axe)"
                    strokeDasharray="3 3"
                  />
                )}
                <text x={x + larg / 2} y={y(b.haut) - 6} textAnchor="middle" fontSize={12} fontWeight={600} fill="var(--encre)">
                  {b.type === 'retrait' && b.valeur ? '−' : ''}{nombre(b.valeur)}
                </text>
                <text x={m.l + i * pas + pas / 2} y={H - 10} textAnchor="middle" {...TEXTE}>{b.libelle}</text>
              </g>
            )
          })}
        </svg>
      )}
    </Zone>
  )
}

// --- 13. Sucettes (classement avec seuil) -------------------------------------

/** praticiens : [{ id, nom, ville, nouveauxPatients, actif }] */
export function Sucettes({ praticiens, seuil, libelleSeuil, libelleActif, libelleVide }) {
  const nombre = useNombre()
  if (!praticiens.length) return <Vide>{libelleVide}</Vide>
  // Plus large que les autres : cette carte occupe toute la largeur de la page,
  // et à 640 unités le texte y était agrandi d'autant.
  const W = 1100, gauche = 220, droite = 110, hauteurLigne = 32, m = { t: 22, b: 6 }
  const H = m.t + m.b + praticiens.length * hauteurLigne
  const max = Math.max(seuil + 2, ...praticiens.map((p) => p.nouveauxPatients))
  const x = (v) => gauche + (v / max) * (W - gauche - droite)
  return (
    <Zone>
      {({ montrer, cacher }) => (
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={libelleSeuil}>
          <line x1={x(seuil)} x2={x(seuil)} y1={m.t - 6} y2={H - m.b} stroke="var(--serie-2)" strokeWidth={1.5} strokeDasharray="5 4" />
          <text x={x(seuil)} y={12} textAnchor="middle" fontSize={11} fontWeight={600} fill="var(--encre-2)">{libelleSeuil}</text>
          {praticiens.map((p, i) => {
            const y = m.t + i * hauteurLigne + hauteurLigne / 2
            const couleur = p.actif ? 'var(--serie-3)' : 'var(--axe)'
            return (
              <g
                key={p.id}
                onPointerMove={(e) => montrer(e, {
                  titre: p.nom,
                  lignes: [
                    ...(p.ville ? [{ libelle: p.ville, valeur: '' }] : []),
                    { libelle: '', valeur: nombre(p.nouveauxPatients), couleur },
                  ],
                })}
                onPointerLeave={cacher}
              >
                <rect x={0} y={y - hauteurLigne / 2} width={W} height={hauteurLigne} fill="transparent" />
                <text x={gauche - 10} y={y} dy="0.32em" textAnchor="end" fontSize={12} fill="var(--encre)" fontWeight={p.actif ? 600 : 400}>
                  {p.nom.length > 24 ? `${p.nom.slice(0, 23)}…` : p.nom}
                </text>
                <line x1={x(0)} x2={x(p.nouveauxPatients)} y1={y} y2={y} stroke={couleur} strokeWidth={2} />
                <circle cx={x(p.nouveauxPatients)} cy={y} r={6} fill={couleur} stroke="var(--surface-graphique)" strokeWidth={2} />
                <text x={x(p.nouveauxPatients) + 12} y={y} dy="0.32em" fontSize={12} fontWeight={600} fill="var(--encre)">
                  {nombre(p.nouveauxPatients)}
                  {p.actif && <tspan fontWeight={400} fill="var(--encre-2)"> · {libelleActif}</tspan>}
                </text>
              </g>
            )
          })}
        </svg>
      )}
    </Zone>
  )
}
