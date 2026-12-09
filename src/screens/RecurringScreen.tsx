// Subskripce a pravidelné platby (SPEC.md, sekce 5.4).
import { useState } from 'react'
import type { View } from '../core/calc.ts'
import { formatCzk, formatDate } from '../core/format.ts'
import { recurringList, type RecurringRow } from '../core/recurring.ts'
import type { CashflowData, Category, Recurring } from '../core/schema.ts'
import { scopeLabel } from './forms.ts'
import { RecurringForm } from './RecurringForm.tsx'
import { AddButton, Row, Segmented, type Commit } from './ui.tsx'
import { VIEWS } from './views.ts'

type Props = { data: CashflowData; view: View; onViewChange: (view: View) => void; canEdit: boolean; commit: Commit }

export function RecurringScreen({ data, view, onViewChange, canEdit, commit }: Props) {
  const [today] = useState(() => new Date())
  const [editing, setEditing] = useState<{ item?: Recurring } | null>(null)
  const list = recurringList(data, view, today)
  const open = (item?: Recurring) => (canEdit ? () => setEditing({ item }) : undefined)

  const row = (r: RecurringRow, kind: Category['kind'] | 'neaktivni') => {
    const sign = kind === 'prijem' ? 1 : -1
    const sub = [
      r.category?.name ?? r.item.category,
      view === 'vse' ? scopeLabel(r.item.scope) : null,
      r.next ? `další ${formatDate(r.next, today)}` : null,
    ]
      .filter(Boolean)
      .join(' · ')
    return (
      <Row
        key={r.item.id}
        dim={kind === 'neaktivni'}
        title={
          <>
            {r.item.name}
            {r.item.source === 'detekovano' && <span className="tag">nalezeno ve výpisu</span>}
          </>
        }
        sub={sub}
        value={`${formatCzk(sign * r.monthly)}/měs`}
        valueClass={kind === 'neaktivni' ? '' : sign > 0 ? 'plus' : 'minus'}
        valueSub={`${formatCzk(sign * r.yearly)}/rok`}
        onClick={open(r.item)}
      />
    )
  }

  return (
    <>
      <Segmented label="Pohled" options={VIEWS} value={view} onChange={onViewChange} />

      <section className="card stack">
        <p className="label">Pravidelné výdaje</p>
        <p className={`big num ${list.expenses > 0 ? 'minus' : ''}`}>{formatCzk(-list.expenses)}/měs</p>
        <p className="hint num">
          {formatCzk(-list.expenses * 12)} ročně
          {list.subscriptions > 0 && ` · z toho subskripce ${formatCzk(-list.subscriptions)}/měs`}
        </p>
        {list.income > 0 && (
          <dl className="rows num">
            <div>
              <dt className="muted">Pravidelné příjmy</dt>
              <dd className="plus">{formatCzk(list.income)}/měs</dd>
            </div>
          </dl>
        )}
        {canEdit && <AddButton label="Přidat platbu" onClick={() => setEditing({})} />}
      </section>

      {list.groups.map((g) => (
        <section key={g.kind} className="card stack">
          <div className="card-head">
            <h2>{g.title}</h2>
          </div>
          <div className="list">{g.rows.map((r) => row(r, g.kind))}</div>
        </section>
      ))}

      {list.inactive.length > 0 && (
        <section className="card stack">
          <div className="card-head">
            <h2>Neaktivní</h2>
          </div>
          <div className="list">{list.inactive.map((r) => row(r, 'neaktivni'))}</div>
        </section>
      )}

      {list.groups.length === 0 && list.inactive.length === 0 && <p className="muted">Zatím tu nejsou žádné pravidelné platby.</p>}

      {editing && <RecurringForm data={data} commit={commit} onClose={() => setEditing(null)} item={editing.item} />}
    </>
  )
}
