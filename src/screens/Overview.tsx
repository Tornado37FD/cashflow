import { useState } from 'react'
import { findCategory, inView, overview, type Basis, type View } from '../core/calc.ts'
import { isoDate, manualEntries, removeItem } from '../core/edit.ts'
import { formatCzk, formatCzkValue, formatDate, formatIsoDate, formatMoney, formatMonth, formatMonths, formatPercent, formatRate, parseAmount, plural, pluralForm } from '../core/format.ts'
import { cashflowHistory } from '../core/history.ts'
import { importStatus } from '../core/importer.ts'
import { SHOWN_CURRENCIES } from '../core/market.ts'
import { rateOf, toCzk } from '../core/rates.ts'
import { receivables } from '../core/receivables.ts'
import { importDue, taxParamsCheck, upcomingRenewals } from '../core/reminders.ts'
import { taxStatus } from '../core/tax.ts'
import { deductions, deductionsCardDue } from '../core/deductions.ts'
import { taxParamsFor } from '../tax/index.ts'
import type { CashflowData } from '../core/schema.ts'
import { Calculator } from './Calculator.tsx'
import { CashflowDetail } from './CashflowDetail.tsx'
import { MonthChart } from './MonthChart.tsx'
import { QuickEntryForm, type QuickPrefill } from './QuickEntryForm.tsx'
import { RecurringForm, type RecurringPrefill } from './RecurringForm.tsx'
import { ConfirmButton, Field, Row, Segmented, type Commit } from './ui.tsx'
import { VIEWS, signClass } from './views.ts'

type Props = { data: CashflowData; view: View; onViewChange: (view: View) => void; canEdit: boolean; commit: Commit; onOpenImport: () => void }

type Panel = { type: 'calc' } | { type: 'detail'; month: string } | { type: 'recurring'; prefill: RecurringPrefill } | { type: 'quick'; prefill: QuickPrefill }

// Přehled (SPEC.md, sekce 5.1). Čísla počítá core/calc.ts, tady se jen zobrazují.
export function Overview({ data, view, onViewChange, canEdit, commit, onOpenImport }: Props) {
  const [today] = useState(() => new Date())
  const [panel, setPanel] = useState<Panel | null>(null)
  const o = overview(data, view, today)
  const { cashflow, netWorth, freeMoney, basis } = o
  const incomeNet = cashflow.income - cashflow.envelopes
  const barMax = Math.max(incomeNet, cashflow.expenses, 1)
  const close = () => setPanel(null)

  return (
    <>
      <Segmented label="Pohled" options={VIEWS} value={view} onChange={onViewChange} />

      <Reminders data={data} view={view} today={today} onOpenImport={onOpenImport} />

      <section className="card stack">
        <p className="label">{basis.kind === 'vypis' ? `Volné cashflow za ${formatMonth(basis.month, today)}` : 'Volné cashflow za měsíc'}</p>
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
        <CashflowNote basis={basis} today={today} />
        {basis.kind === 'vypis' && (
          <button type="button" className="btn btn-ghost" onClick={() => setPanel({ type: 'detail', month: basis.month })}>
            Detail příjmů a výdajů
          </button>
        )}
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
              Pasivní příjem po dani {formatCzk(o.passive)} z výdajů {formatCzkValue(o.expenses)} měsíčně
              {basis.kind === 'vypis' && basis.months > 1 ? ` (průměr za ${basis.months} měsíce)` : ''}.
              {o.freedom >= 1 ? ' Konec krysího závodu!' : ' 100 % = konec krysího závodu.'}
            </p>
          </>
        )}
      </section>

      <div className="tiles">
        <section className="card stack">
          <p className="label">Čisté jmění</p>
          <p className={`mid num ${netWorth.value < 0 ? 'minus' : ''}`}>{formatCzkValue(netWorth.value)}</p>
          {netWorth.foreignAccounts.length > 0 && <p className="hint">Bez {[...new Set(netWorth.foreignAccounts.map((a) => a.currency))].join(' a ')}, chybí kurz.</p>}
        </section>
        <section className="card stack">
          <p className="label">Rezerva</p>
          <p className={`mid num ${o.reserveMonths !== null && o.reserveMonths < 0 ? 'minus' : ''}`}>
            {o.reserveMonths === null ? '—' : formatMonths(o.reserveMonths)}
          </p>
          <p className="hint num">Volné peníze {formatCzkValue(freeMoney.value)}</p>
        </section>
      </div>

      <RatesCard data={data} />

      <CashflowHistory data={data} view={view} today={today} />

      {view !== 'osobni' && <WaitingCard data={data} today={today} />}

      {view !== 'osobni' && <TaxCard data={data} today={today} />}

      {view !== 'firma' && <DeductionsCard data={data} today={today} />}

      <ImportCard data={data} onOpenImport={onOpenImport} />

      <button type="button" className="btn btn-primary" onClick={() => setPanel({ type: 'calc' })}>
        Můžu si to dovolit?
      </button>

      <ManualEntries data={data} view={view} today={today} canEdit={canEdit} commit={commit} actual={basis.kind === 'vypis'} />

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
      {panel?.type === 'detail' && <CashflowDetail data={data} view={view} month={panel.month} today={today} onClose={close} onOpenImport={onOpenImport} />}
      {panel?.type === 'recurring' && <RecurringForm data={data} commit={commit} onClose={close} prefill={panel.prefill} />}
      {panel?.type === 'quick' && <QuickEntryForm data={data} commit={commit} onClose={close} prefill={panel.prefill} />}
    </>
  )
}

/** Ručně zadané platby v tomto měsíci – ať je vidět, že se zápis povedl, a jde ho smazat. */
function ManualEntries(props: { data: CashflowData; view: View; today: Date; canEdit: boolean; commit: Commit; actual: boolean }) {
  const { data, view, today, canEdit, commit } = props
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
              sub={[Number.isNaN(date.getTime()) ? t.date : formatDate(date), t.message].filter(Boolean).join(' · ')}
              value={formatCzk(t.amount)}
              valueClass={signClass(t.amount)}
              valueSub={canEdit ? <ConfirmButton small onConfirm={() => remove(t.id)} /> : undefined}
            />
          )
        })}
      </div>
      {error && <p className="warn">{error}</p>}
      <p className="hint">
        {props.actual
          ? 'Zápisy z hotovosti se do skutečnosti počítají za svůj měsíc. Výdaj z účtu ne, ten přijde s výpisem z banky.'
          : 'Do čísel nahoře se ruční zápisy zatím nepočítají. Projeví se, až přibude výpis z banky.'}
      </p>
    </section>
  )
}

const NEW_PAYMENTS: [string, string, string] = ['nová platba', 'nové platby', 'nových plateb']
const WAITING: [string, string, string] = ['platba čeká', 'platby čekají', 'plateb čeká']

/** Odkud je volné cashflow: plán, nebo výpis (a co v něm chybí). */
function CashflowNote({ basis, today }: { basis: Basis; today: Date }) {
  if (basis.kind === 'plan') {
    const missing = basis.missingMonth ? `Nahraj výpis za ${formatMonth(basis.missingMonth, today)}, ať tu je skutečnost.` : 'Skutečnost doplní import z banky.'
    return <p className="hint">Plán z pravidelných plateb. {missing}</p>
  }
  const range = [basis.partialFrom && `od ${formatIsoDate(basis.partialFrom)}`, basis.partialTo && `do ${formatIsoDate(basis.partialTo)}`].filter(Boolean).join(' ')
  return (
    <>
      <p className="hint">Skutečnost z výpisu.{range && ` Za tento měsíc ho máš jen ${range}`}</p>
      {basis.unsorted > 0 && (
        <p className="hint">Neroztříděné platby se zatím počítají podle znaménka jako příjem nebo výdaj.</p>
      )}
      {basis.foreign > 0 && <p className="hint">Bez plateb v cizí měně, chybí kurz. Zadáš ho v Rozvaze › Účetně.</p>}
    </>
  )
}

/** Volné cashflow po měsících z výpisu (SPEC.md, F2: grafy). Až od dvou celých měsíců. */
function CashflowHistory({ data, view, today }: { data: CashflowData; view: View; today: Date }) {
  const months = cashflowHistory(data, view, today)
  if (months.length < 2) return null
  const average = months.reduce((sum, m) => sum + m.free, 0) / months.length
  return (
    <section className="card stack">
      <p className="label">Volné cashflow po měsících</p>
      <MonthChart
        kind="bars"
        signed
        points={months.map((m) => ({ month: m.month, value: Math.round(m.free) }))}
        format={formatCzk}
        monthLabel={(m) => formatMonth(m, today)}
      />
      <p className="hint num">
        Průměr za {plural(months.length, ['měsíc', 'měsíce', 'měsíců'])}: {formatCzk(Math.round(average))}. Ze skutečných plateb ve výpisu.
      </p>
    </section>
  )
}

const INVOICES: [string, string, string] = ['faktura', 'faktury', 'faktur']
// „splatnost 24. 11.“ se nerozdělí na dva řádky.
const NBSP = String.fromCharCode(0xa0)
const dueText = (iso: string) => `splatnost ${formatIsoDate(iso)}`.replaceAll(' ', NBSP)

/** Čeká na zaplacení (SPEC.md, sekce 5.1): nezaplacené vystavené faktury, po splatnosti oranžově. */
function WaitingCard({ data, today }: { data: CashflowData; today: Date }) {
  if (data.invoices.length === 0) return null
  const r = receivables(data, isoDate(today))
  const late = new Set(r.overdue.map((i) => i.id))
  return (
    <section className="card stack">
      <p className="label">Čeká na zaplacení</p>
      {r.invoices.length === 0 ? (
        <p className="muted">Všechny faktury jsou zaplacené.</p>
      ) : (
        <>
          <p className="mid num">{formatCzkValue(r.total)}</p>
          <div className="list">
            {r.invoices.slice(0, 5).map((i) => (
              <Row
                key={i.id}
                title={`Faktura ${i.number}`}
                sub={`${i.client ? `${i.client} · ` : ''}${dueText(i.dueOn)}`}
                value={formatMoney(i.total, i.currency)}
                valueClass={late.has(i.id) ? 'warn' : ''}
                valueSub={late.has(i.id) ? <span className="warn">po splatnosti</span> : undefined}
              />
            ))}
          </div>
          {r.overdue.length > 0 && (
            <p className="warn">
              Po splatnosti {plural(r.overdue.length, INVOICES)} za {formatCzkValue(r.overdueTotal)}.
            </p>
          )}
          <p className="hint">Do volných peněz se počítá, až peníze přijdou. Do čistého jmění už teď.</p>
        </>
      )}
    </section>
  )
}

/** Daně a odvody OSVČ (core/tax.ts): efektivní sazba a odhad doplatku za rok. Jen orientačně. */
function TaxCard({ data, today }: { data: CashflowData; today: Date }) {
  const { params, exact } = taxParamsFor(today.getFullYear())
  const s = taxStatus(data, params, today)
  if (s.estimate.income <= 0 || s.estimate.effectiveRate === null) return null
  const overpaid = s.remaining < 0
  return (
    <section className="card stack">
      <p className="label">Daně a odvody {s.year}</p>
      <p className="big num">{formatPercent(s.estimate.effectiveRate)}</p>
      <p className="hint">z obratu bez DPH (daň z příjmů, sociální a zdravotní)</p>
      <dl className="rows num">
        <div>
          <dt className="muted">Odhad za rok</dt>
          <dd>{formatCzkValue(s.estimate.total)}</dd>
        </div>
        <div>
          <dt className="muted">Zaplacené zálohy</dt>
          <dd>{formatCzkValue(s.paid)}</dd>
        </div>
        <div>
          <dt>{overpaid ? 'Přeplatek' : 'Zbývá doplatit'}</dt>
          <dd className={overpaid ? 'plus' : 'warn'}>{formatCzkValue(Math.abs(s.remaining))}</dd>
        </div>
      </dl>
      <p className="hint num">
        Z obratu {formatCzkValue(s.estimate.income)} za rok (od ledna přepočteno na 12 měsíců), výdaje{' '}
        {data.settings.taxMode === 'pausal60' ? 'paušálem 60 %' : 'podle nákladů z Fakturoidu'}. Zálohy = platby v kategorii Daně a odvody.
        Orientačně, ověř s účetní.
      </p>
      {!exact && <p className="warn">Daňové parametry na rok {s.year} v aplikaci ještě nejsou, počítá se s rokem {s.paramsYear}.</p>}
    </section>
  )
}

/** Odpočty (core/deductions.ts): od října, kolik ještě poslat do limitu, ať se odečte z daní. */
function DeductionsCard({ data, today }: { data: CashflowData; today: Date }) {
  if (!deductionsCardDue(data, today)) return null
  const d = deductions(data, today.getFullYear(), taxParamsFor(today.getFullYear()).params.deductionLimit)
  return (
    <section className="card stack">
      <p className="label">Odpočty {d.year}</p>
      <p className="mid num">
        {formatCzkValue(d.total)} z {formatCzkValue(d.limit)}
      </p>
      <div className="progress" role="progressbar" aria-valuenow={Math.round((d.counted / d.limit) * 100)} aria-valuemin={0} aria-valuemax={100}>
        <div style={{ width: `${(d.counted / d.limit) * 100}%` }} />
      </div>
      <div className="list">
        {d.items.map((i) => (
          <Row key={i.asset.id} title={i.asset.name} sub={i.asset.contributionMatch ? undefined : 'Chybí příjemce plateb, doplň ho v Rozvaze.'} value={formatCzkValue(i.paid)} />
        ))}
      </div>
      <p className="hint num">
        {d.remaining > 0
          ? `Do konce roku můžeš poslat ještě ${formatCzkValue(d.remaining)} a odečíst si je od základu daně.`
          : 'Limit je letos naplněný.'}{' '}
        U penzijního spoření se odečítá jen to, co pošleš nad částku pro nejvyšší státní příspěvek. Orientačně, ověř s účetní.
      </p>
    </section>
  )
}

const inDays = (days: number) => (days === 0 ? 'dnes' : days === 1 ? 'zítra' : `za ${plural(days, ['den', 'dny', 'dní'])}`)

/** Připomínky (core/reminders.ts): stáhnout výpisy na začátku měsíce a blížící se obnova roční subskripce. */
function Reminders({ data, view, today, onOpenImport }: { data: CashflowData; view: View; today: Date; onOpenImport: () => void }) {
  const importNow = importDue(data, today)
  const renewals = upcomingRenewals(data, today).filter((r) => inView(view, r.item.scope))
  const taxCheck = view !== 'osobni' && data.invoices.length > 0 ? taxParamsCheck(today, taxParamsFor(today.getFullYear()).exact) : null
  if (!importNow && renewals.length === 0 && !taxCheck) return null
  return (
    <section className="card stack">
      <p className="label">Připomínky</p>
      {importNow && (
        <>
          <p>Nový měsíc: stáhni CSV z Air Bank a z Fakturoidu export faktur a nákladů.</p>
          <button type="button" className="btn btn-ghost" onClick={onOpenImport}>
            Na import
          </button>
        </>
      )}
      {taxCheck && (
        <p>
          {taxCheck.missing
            ? `Daňové parametry na rok ${taxCheck.year} v aplikaci chybí, odhad daní počítá se starším rokem. Je potřeba doplnit src/tax/${taxCheck.year}.ts.`
            : `Nový rok: zkontroluj daňové parametry na ${taxCheck.year} (zálohy na sociální a zdravotní, hranice 23 %) v src/tax/${taxCheck.year}.ts.`}
        </p>
      )}
      {renewals.map((r) => (
        <p key={r.item.id}>
          Obnova předplatného {r.item.name} {inDays(r.days)} ({formatDate(r.date)}): <span className="num">{formatCzkValue(Math.abs(r.item.amount))}</span>. Ještě ho chceš?
        </p>
      ))}
    </section>
  )
}

/** Aktuální kurz EUR a USD (stahuje se sám z ECB jednou denně, jde zadat i ručně v Rozvaze) a rychlý přepočet na Kč. */
function RatesCard({ data }: { data: CashflowData }) {
  const [amountText, setAmountText] = useState('')
  const amount = parseAmount(amountText)
  const sources = new Set<string>()
  for (const currency of SHOWN_CURRENCIES) {
    const entry = data.settings.rates?.[currency]
    if (entry && rateOf(data, currency) !== null) sources.add(entry.source === 'ecb' ? `ECB ${formatIsoDate(entry.date)}` : `${currency} zadáno ručně ${formatIsoDate(entry.date)}`)
  }
  return (
    <section className="card stack">
      <p className="label">Kurz</p>
      <dl className="rows num">
        {SHOWN_CURRENCIES.map((currency) => {
          const rate = rateOf(data, currency)
          return (
            <div key={currency}>
              <dt className="muted">1 {currency}</dt>
              <dd>{rate === null ? '—' : `${formatRate(rate)} Kč`}</dd>
            </div>
          )
        })}
      </dl>
      <p className="hint">{sources.size > 0 ? [...sources].join(', ') : 'Kurz se stáhne, až bude internet.'}</p>
      <Field label="Přepočet na Kč">
        <input className="input num" inputMode="decimal" value={amountText} onChange={(e) => setAmountText(e.target.value)} placeholder="Částka v EUR nebo USD" />
      </Field>
      {amount !== null && (
        <dl className="rows num">
          {SHOWN_CURRENCIES.map((currency) => {
            const czk = toCzk(data, amount, currency)
            return (
              <div key={currency}>
                <dt className="muted">{formatMoney(amount, currency)}</dt>
                <dd>{czk === null ? '—' : formatCzkValue(czk)}</dd>
              </div>
            )
          })}
        </dl>
      )}
    </section>
  )
}

/** Karta posledního importu (SPEC.md, sekce 5.1): kolik plateb, kolik se zařadilo samo, kolik čeká. */
function ImportCard({ data, onOpenImport }: { data: CashflowData; onOpenImport: () => void }) {
  const status = importStatus(data)
  if (!status) return null
  const { last } = status
  return (
    <section className="card stack">
      <p className="label">Poslední import</p>
      {last && (
        <p>
          {formatIsoDate(last.date)}: {last.added === 0 ? 'nic nového' : plural(last.added, NEW_PAYMENTS)}
          {last.added > 0 && `, z toho ${last.sorted} ${pluralForm(last.sorted, ['se roztřídila sama', 'se roztřídily samy', 'se roztřídilo samo'])}`}.
        </p>
      )}
      <p className="hint">Výpis sahá do {formatIsoDate(status.to)}</p>
      {status.unsorted > 0 ? (
        <>
          <p className="warn">{plural(status.unsorted, WAITING)} na roztřídění.</p>
          <button type="button" className="btn btn-ghost" onClick={onOpenImport}>
            Roztřídit
          </button>
        </>
      ) : (
        <p className="muted">Všechno je roztříděné.</p>
      )}
    </section>
  )
}
