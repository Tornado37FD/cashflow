import { useState } from 'react'
import { findCategory, overview, type View } from '../core/calc.ts'
import { isoDate, manualEntries, removeItem } from '../core/edit.ts'
import { formatCzk, formatCzkValue, formatDate, formatMonths, formatPercent } from '../core/format.ts'
import type { CashflowData } from '../core/schema.ts'
import { Calculator } from './Calculator.tsx'
import { QuickEntryForm, type QuickPrefill } from './QuickEntryForm.tsx'
import { RecurringForm, type RecurringPrefill } from './RecurringForm.tsx'
import { ConfirmButton, Row, Segmented, type Commit } from './ui.tsx'
import { VIEWS, signClass } from './views.ts'

type Props = { data: CashflowData; view: View; onViewChange: (view: View) => void; canEdit: boolean; commit: Commit }

type Panel = { type: 'calc' } | { type: 'recurring'; prefill: RecurringPrefill } | { type: 'quick'; prefill: QuickPrefill }

// Přehled (SPEC.md, sekce 5.1). Čísla počítá core/calc.ts, tady se jen zobrazují.
export function Overview({ data, view, onViewChange, canEdit, commit }: Props) {
  const [today] = useState(() => new Date())
  const [panel, setPanel] = useState<Panel | null>(null)
  const o = overview(data, view, today)
  const { cashflow, netWorth, freeMoney } = o
  const incomeNet = cashflow.income - cashflow.envelopes
  const barMax = Math.max(incomeNet, cashflow.expenses, 1)
  const close = () => setPanel(null)

  return (
    <>
      <Segmented label="Pohled" options={VIEWS} value={view} onChange={onViewChange} />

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

      <button type="button" className="btn btn-primary" onClick={() => setPanel({ type: 'calc' })}>
        Můžu si to dovolit?
      </button>

      <ManualEntries data={data} view={view} today={today} canEdit={canEdit} commit={commit} />

      {canEdit && (
        <button type="button" className="fab" aria-label="Rychlé zadání hotovosti" onClick={() => setPanel({ type: 'quick', prefill: { paidFrom: 'hotovost' } })}>
          <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true">
            <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
          </svg>
        </button>
      )}

      {panel?.type === 'calc' && (
        <Calculator
          data={data}
          canEdit={canEdit}
          onClose={close}
          onAddRecurring={(prefill) => setPanel({ type: 'recurring', prefill })}
          onAddOneOff={(prefill) => setPanel({ type: 'quick', prefill })}
        />
      )}
      {panel?.type === 'recurring' && <RecurringForm data={data} commit={commit} onClose={close} prefill={panel.prefill} />}
      {panel?.type === 'quick' && <QuickEntryForm data={data} commit={commit} onClose={close} prefill={panel.prefill} />}
    </>
  )
}

/** Ručně zadané platby v tomto měsíci – ať je vidět, že se zápis povedl, a jde ho smazat. */
function ManualEntries({ data, view, today, canEdit, commit }: { data: CashflowData; view: View; today: Date; canEdit: boolean; commit: Commit }) {
  const [error, setError] = useState<string | null>(null)
  const entries = manualEntries(data, isoDate(today).slice(0, 7), view)
  if (entries.length === 0) return null

  const remove = (id: string) => {
    setError(null)
    commit(removeItem(data, 'transactions', id)).catch((e: unknown) => setError(e instanceof Error ? e.message : 'Smazání se nepovedlo.'))
  }

  return (
    <section className="card stack">
      <p className="label">Zadáno ručně tento měsíc</p>
      <div className="list">
        {entries.map((t) => {
          const date = new Date(`${t.date}T00:00`)
          return (
            <Row
              key={t.id}
              title={findCategory(data.categories, t.category ?? '')?.name ?? t.category ?? 'Bez kategorie'}
              sub={[Number.isNaN(date.getTime()) ? t.date : formatDate(date, today), t.message].filter(Boolean).join(' · ')}
              value={formatCzk(t.amount)}
              valueClass={signClass(t.amount)}
              valueSub={canEdit ? <ConfirmButton small onConfirm={() => remove(t.id)} /> : undefined}
            />
          )
        })}
      </div>
      {error && <p className="warn">{error}</p>}
      <p className="hint">Do čísel nahoře se ruční zápisy zatím nepočítají. Projeví se, až přibude import z banky.</p>
    </section>
  )
}
