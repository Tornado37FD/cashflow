// Graf po měsících (SVG, bez knihovny): sloupce se znaménkem (volné cashflow) nebo čára (čisté jmění).
// Klepnutím na měsíc se nahoře ukáže jeho hodnota; všechna čísla jsou i v seznamu pod grafem.
import { useState } from 'react'
import { formatCompact } from '../core/format.ts'
import type { Point } from '../core/history.ts'
import { signClass } from './views.ts'

type Props = {
  points: Point[]
  kind: 'bars' | 'line'
  format: (value: number) => string
  monthLabel: (month: string) => string
  signed?: boolean // hodnota nahoře barevně podle znaménka
}

const MONTHS = ['led', 'úno', 'bře', 'dub', 'kvě', 'čvn', 'čvc', 'srp', 'zář', 'říj', 'lis', 'pro']
const W = 320
const LEFT = 40 // místo pro popisky osy (20 tis.), ať nepřekrývají sloupce ani čáru
const PLOT_TOP = 16
const PLOT_H = 120
const AXIS_H = 20
const H = PLOT_TOP + PLOT_H + AXIS_H
const BAR_MAX = 24
const R = 4 // zaoblení konce sloupce

const short = (month: string) => MONTHS[Number(month.slice(5, 7)) - 1] ?? month

/** Sloupec od základny k hodnotě, zaoblený jen na konci s hodnotou. */
function barPath(x: number, width: number, base: number, end: number): string {
  const h = Math.abs(base - end)
  const r = Math.min(R, h, width / 2)
  const dir = end < base ? 1 : -1 // nahoru, nebo dolů
  const tip = end + dir * r
  return `M${x},${base} L${x},${tip} Q${x},${end} ${x + r},${end} L${x + width - r},${end} Q${x + width},${end} ${x + width},${tip} L${x + width},${base} Z`
}

export function MonthChart({ points, kind, format, monthLabel, signed = false }: Props) {
  const [picked, setPicked] = useState<string | null>(null)
  const n = points.length
  // Vybraný měsíc, jinak poslední (i když se po přepnutí pohledu vybraný v datech už nenajde).
  const found = points.findIndex((p) => p.month === picked)
  const active = found >= 0 ? found : n - 1
  const current = points[active]

  const values = points.map((p) => p.value)
  let lo = Math.min(...values)
  let hi = Math.max(...values)
  if (kind === 'bars') {
    lo = Math.min(lo, 0)
    hi = Math.max(hi, 0)
  }
  if (hi === lo) {
    hi += 1
    lo -= kind === 'bars' ? 0 : 1
  }
  const pad = (hi - lo) * 0.08
  const top = hi + (kind === 'line' || hi > 0 ? pad : 0)
  const bottom = lo - (kind === 'line' || lo < 0 ? pad : 0)
  const y = (v: number) => PLOT_TOP + ((top - v) / (top - bottom)) * PLOT_H
  const slot = (W - LEFT) / n
  const cx = (i: number) => LEFT + slot * (i + 0.5)
  const everyOther = slot < 20

  // Mřížka: u sloupců nula a krajní hodnoty, u čáry nejnižší a nejvyšší hodnota.
  const ticks = kind === 'bars' ? [...new Set([hi > 0 ? Math.max(...values) : null, 0, lo < 0 ? Math.min(...values) : null])].filter((v): v is number => v !== null) : [Math.max(...values), Math.min(...values)]

  return (
    <div className="chart">
      <p className="chart-readout">
        <span className="muted">{monthLabel(current.month)}</span>
        <strong className={`num ${signed ? signClass(current.value) : ''}`}>{format(current.value)}</strong>
      </p>
      <svg viewBox={`0 0 ${W} ${H}`} role="group" aria-label="Graf po měsících">
        {[...new Set(ticks)].map((v) => (
          <g key={v}>
            <line x1={0} x2={W} y1={y(v)} y2={y(v)} className="chart-grid" />
            <text x={2} y={y(v) - 4} className="chart-tick">
              {v === 0 ? '0' : formatCompact(v)}
            </text>
          </g>
        ))}

        {kind === 'bars' &&
          points.map((p, i) => {
            const width = Math.min(BAR_MAX, slot * 0.6)
            if (p.value === 0) return null
            return (
              <path
                key={p.month}
                d={barPath(cx(i) - width / 2, width, y(0), y(p.value))}
                className={p.value > 0 ? 'chart-plus' : 'chart-minus'}
                opacity={i === active ? 1 : 0.55}
              />
            )
          })}

        {kind === 'line' && (
          <>
            <line x1={cx(active)} x2={cx(active)} y1={PLOT_TOP} y2={PLOT_TOP + PLOT_H} className="chart-cross" />
            <polyline points={points.map((p, i) => `${cx(i)},${y(p.value)}`).join(' ')} className="chart-line" />
            <circle cx={cx(active)} cy={y(points[active].value)} r={4} className="chart-dot" />
          </>
        )}

        {points.map((p, i) =>
          everyOther && i % 2 !== (n - 1) % 2 ? null : (
            <text key={p.month} x={cx(i)} y={H - 6} className={`chart-axis ${i === active ? 'chart-axis-active' : ''}`}>
              {short(p.month)}
            </text>
          ),
        )}

        {points.map((p, i) => (
          <rect
            key={p.month}
            x={LEFT + slot * i}
            y={0}
            width={slot}
            height={H}
            className="chart-hit"
            role="button"
            tabIndex={0}
            aria-label={`${monthLabel(p.month)}: ${format(p.value)}`}
            onClick={() => setPicked(p.month)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                setPicked(p.month)
              }
            }}
          />
        ))}
      </svg>
      <details className="chart-table">
        <summary>Čísla po měsících</summary>
        <dl className="rows num">
          {[...points].reverse().map((p) => (
            <div key={p.month}>
              <dt className="muted">{monthLabel(p.month)}</dt>
              <dd className={signed ? signClass(p.value) : ''}>{format(p.value)}</dd>
            </div>
          ))}
        </dl>
      </details>
    </div>
  )
}
