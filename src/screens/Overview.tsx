import { useState } from 'react'
import { overview, type View } from '../core/calc.ts'
import { formatCzk, formatCzkValue, formatMonths, formatPercent } from '../core/format.ts'
import type { CashflowData } from '../core/schema.ts'

const VIEWS: { id: View; label: string }[] = [
  { id: 'osobni', label: 'Osobní' },
  { id: 'firma', label: 'Firma' },
  { id: 'vse', label: 'Vše' },
]

const signClass = (n: number) => (n > 0 ? 'plus' : n < 0 ? 'minus' : '')

type Props = { data: CashflowData; view: View; onViewChange: (view: View) => void }

// Přehled (SPEC.md, sekce 5.1). Čísla počítá core/calc.ts, tady se jen zobrazují.
export function Overview({ data, view, onViewChange }: Props) {
  const [today] = useState(() => new Date())
  const o = overview(data, view, today)
  const { cashflow, netWorth, freeMoney } = o
  const incomeNet = cashflow.income - cashflow.envelopes
  const barMax = Math.max(incomeNet, cashflow.expenses, 1)

  return (
    <>
      <div className="segmented" role="tablist" aria-label="Pohled">
        {VIEWS.map((v) => (
          <button
            key={v.id}
            role="tab"
            aria-selected={view === v.id}
            className={view === v.id ? 'active' : ''}
            onClick={() => onViewChange(v.id)}
          >
            {v.label}
          </button>
        ))}
      </div>

      <section className="card stack">
        <p className="label">Volné cashflow za měsíc</p>
        <p className={`big num ${signClass(cashflow.free)}`}>{formatCzk(cashflow.free)}</p>
        <div className="bars" aria-hidden="true">
          <div className="bar plus-bg" style={{ width: `${(Math.max(incomeNet, 0) / barMax) * 100}%` }} />
          <div className="bar minus-bg" style={{ width: `${(cashflow.expenses / barMax) * 100}%` }} />
        </div>
        <dl className="rows num">
          <div>
            <dt className="muted">Příjmy{cashflow.envelopes > 0 ? ' po obálkách' : ''}</dt>
            <dd className="plus">{formatCzk(incomeNet)}</dd>
          </div>
          <div>
            <dt className="muted">Výdaje</dt>
            <dd className="minus">{formatCzk(-cashflow.expenses)}</dd>
          </div>
        </dl>
        <p className="hint">Plán z pravidelných plateb. Skutečnost doplní import z banky.</p>
      </section>

      <section className="card stack">
        <p className="label">Finanční svoboda</p>
        {o.freedom === null ? (
          <p className="muted">Zatím nejsou žádné výdaje, není z čeho počítat.</p>
        ) : (
          <>
            <p className="big num">{formatPercent(o.freedom)}</p>
            <div className="progress" role="progressbar" aria-valuenow={Math.round(o.freedom * 100)} aria-valuemin={0} aria-valuemax={100}>
              <div style={{ width: `${Math.min(o.freedom, 1) * 100}%` }} />
            </div>
            <p className="hint num">
              Pasivní příjem {formatCzk(o.passive)} z výdajů {formatCzkValue(cashflow.expenses)} měsíčně.
              {o.freedom >= 1 ? ' Konec krysího závodu!' : ' 100 % = konec krysího závodu.'}
            </p>
          </>
        )}
      </section>

      <div className="tiles">
        <section className="card stack">
          <p className="label">Čisté jmění</p>
          <p className={`mid num ${netWorth.value < 0 ? 'minus' : ''}`}>{formatCzkValue(netWorth.value)}</p>
          {netWorth.foreignAccounts.length > 0 && <p className="hint">Bez účtů v cizí měně.</p>}
        </section>
        <section className="card stack">
          <p className="label">Rezerva</p>
          <p className={`mid num ${o.reserveMonths !== null && o.reserveMonths < 0 ? 'minus' : ''}`}>
            {o.reserveMonths === null ? '—' : formatMonths(o.reserveMonths)}
          </p>
          <p className="hint num">Volné peníze {formatCzkValue(freeMoney.value)}</p>
        </section>
      </div>
    </>
  )
}
