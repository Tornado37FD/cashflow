import type { MonthEntry, View } from '../core/calc.ts'
import { cashflowDetail, type DetailGroup } from '../core/detail.ts'
import { formatCzk, formatIsoDate, formatMoney, formatMonth, plural } from '../core/format.ts'
import type { CashflowData } from '../core/schema.ts'
import { Row, Sheet } from './ui.tsx'
import { signClass } from './views.ts'

type Props = { data: CashflowData; view: View; month: string; today: Date; onClose: () => void; onOpenImport: () => void }

const PAYMENTS: [string, string, string] = ['platba', 'platby', 'plateb']

// Detail příjmů a výdajů za měsíc z výpisu. Co se kam počítá, řeší core/detail.ts.
export function CashflowDetail({ data, view, month, today, onClose, onOpenImport }: Props) {
  const d = cashflowDetail(data, view, month)
  const { cashflow } = d
  const unsorted = [...d.income, ...d.expenses].some((g) => g.unsorted)
  const accountName = (id: string) => data.accounts.find((a) => a.id === id)?.name

  return (
    <Sheet title={`Příjmy a výdaje za ${formatMonth(month, today)}`} onClose={onClose}>
      <dl className="rows num">
        <div>
          <dt className="muted">Příjmy{cashflow.envelopes > 0 ? ' po obálkách' : ''}</dt>
          <dd className="plus">{formatCzk(cashflow.income - cashflow.envelopes)}</dd>
        </div>
        <div>
          <dt className="muted">Výdaje</dt>
          <dd className="minus">{formatCzk(-cashflow.expenses)}</dd>
        </div>
        <div>
          <dt>Volné cashflow</dt>
          <dd className={signClass(cashflow.free)}>{formatCzk(cashflow.free)}</dd>
        </div>
      </dl>

      {unsorted && (
        <>
          <p className="hint">
            Neroztříděné platby se počítají podle znaménka: odchozí jako výdaj, příchozí jako příjem. Převod mezi tvými účty roztřiď jako „Mezi
            vlastními účty“ a přestane se počítat. Sama ho aplikace pozná, když má v Rozvaze u obou účtů číslo účtu.
          </p>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              onClose()
              onOpenImport()
            }}
          >
            Roztřídit
          </button>
        </>
      )}

      <h3 className="subhead">Příjmy</h3>
      <div className="list">
        {d.income.map((g) => (
          <Group key={g.key} group={g} value={formatCzk(g.total)} valueClass="plus" accountName={accountName} />
        ))}
        {cashflow.envelopes > 0 && <Row title="Do obálek" sub="DPH, daně a rezervy z firemních příjmů" value={formatCzk(-cashflow.envelopes)} valueClass="minus" />}
        {d.income.length === 0 && <p className="hint">Žádné příjmy.</p>}
      </div>

      <h3 className="subhead">Výdaje</h3>
      <div className="list">
        {d.expenses.map((g) => (
          <Group key={g.key} group={g} value={formatCzk(-g.total)} valueClass="minus" accountName={accountName} />
        ))}
        {d.expenses.length === 0 && <p className="hint">Žádné výdaje.</p>}
      </div>

      {d.skipped.length > 0 && (
        <>
          <h3 className="subhead">Nepočítá se</h3>
          <div className="list">
            {d.skipped.map((g) => (
              <Group key={g.key} group={g} value={plural(g.entries.length, PAYMENTS)} valueClass="muted" accountName={accountName} hideCount />
            ))}
          </div>
          <p className="hint">Převody mezi účty, investice a platby z rezerv (DPH, daně) do volného cashflow nepatří.</p>
        </>
      )}
    </Sheet>
  )
}

/** Kategorie, po rozkliknutí její platby. */
function Group(props: { group: DetailGroup; value: string; valueClass: string; accountName: (id: string) => string | undefined; hideCount?: boolean }) {
  const { group } = props
  const sub = [!props.hideCount && plural(group.entries.length, PAYMENTS), group.unsorted && 'počítá se podle znaménka'].filter(Boolean).join(' · ')
  return (
    <details className="group">
      <summary className="row">
        <span className="row-main">
          <span className="row-title">
            {group.name}
            <span className="chevron" aria-hidden="true">
              ›
            </span>
          </span>
          {sub && <span className="row-sub">{sub}</span>}
        </span>
        <span className="row-side num">
          <span className={props.valueClass}>{props.value}</span>
        </span>
      </summary>
      {group.entries.map((e) => (
        <Payment key={e.t.id} entry={e} accountName={props.accountName} />
      ))}
    </details>
  )
}

function Payment({ entry, accountName }: { entry: MonthEntry; accountName: (id: string) => string | undefined }) {
  const { t } = entry
  // Číslo protiúčtu před zprávou: podle něj se pozná převod na vlastní účet.
  const title = t.counterparty ?? t.counterpartyAccount ?? t.message ?? entry.category?.name ?? 'Platba'
  const sub = [formatIsoDate(t.date), accountName(t.accountId), t.message !== title && t.message].filter(Boolean).join(' · ')
  const foreign = t.currency !== 'CZK'
  return (
    <Row
      nested
      title={title}
      sub={sub}
      value={foreign ? `${t.amount > 0 ? '+' : ''}${formatMoney(t.amount, t.currency)}` : formatCzk(t.amount)}
      valueClass={signClass(t.amount)}
      valueSub={foreign && entry.skip !== 'kurz' ? formatCzk(entry.czk) : undefined}
    />
  )
}
