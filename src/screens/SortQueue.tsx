// Fronta k roztřídění (SPEC.md, sekce 5.5 a 6): nahoře souhrn podle důvodu s hromadnými akcemi
// (propojit kategorii z Air Bank, potvrdit všechny návrhy), pod ním skupiny. Výdaje od stejné
// protistrany najednou (nebo každý zvlášť), příchozí platby po jedné s předvybraným návrhem
// (core/suggest.ts), případně všechny od stejné protistrany naráz. Každé klepnutí se hned uloží.
import { useEffect, useRef, useState } from 'react'
import { formatAmount, formatDate, plural, pluralForm } from '../core/format.ts'
import { linkBankCategory, undoLink } from '../core/categories.ts'
import type { CashflowData, Category, Transaction } from '../core/schema.ts'
import {
  assignGroup,
  groupCategories,
  queueReason,
  queueSummary,
  REASON_LABELS,
  sameCounterpartyGroup,
  splitGroup,
  undoAssignment,
  unsortedGroups,
  type SortGroup,
} from '../core/sorting.ts'
import { KIND_TITLES, scopeLabel } from './forms.ts'
import { Check, Row, Sheet, type Commit } from './ui.tsx'
import { confirmAllSuggestions, pendingSuggestions, suggestion } from '../core/suggest.ts'
import { signClass } from './views.ts'

type Props = { data: CashflowData; commit: Commit; onClose: () => void; autoSorted: number }

type Last = { text: string; count: number; undo: (data: CashflowData) => CashflowData }

const PAYMENTS: [string, string, string] = ['platba', 'platby', 'plateb']
const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Uložení se nepovedlo. Zkus to znovu.')

/** Proč platba čeká a kategorie, jak přišla z Air Bank. */
function reasonText(data: CashflowData, t: Transaction): string {
  const reason = queueReason(data, t)
  if (reason === 'prichozi') return `${REASON_LABELS.prichozi} · Air Bank: ${t.bankCategory ?? 'bez kategorie'}`
  return reason === 'nezname' ? `${REASON_LABELS.nezname}: ${t.bankCategory}` : REASON_LABELS[reason]
}

export function SortQueue({ data, commit, onClose, autoSorted }: Props) {
  const [skipped, setSkipped] = useState<string[]>([])
  const [split, setSplit] = useState<string[]>([]) // skupiny tříděné po jednotlivých platbách
  const [together, setTogether] = useState<string[]>([]) // příchozí, kde se zařadí všechny od stejné protistrany
  const [last, setLast] = useState<Last | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const groups = unsortedGroups(data).flatMap((g) => (split.includes(g.key) ? splitGroup(g) : [g]))
  const waiting = groups.filter((g) => !skipped.includes(g.key))
  const first = waiting[0]
  const merged = first && together.includes(first.key) ? sameCounterpartyGroup(data, first) : undefined
  const group = merged ?? first
  const mergeable = first?.incoming ? sameCounterpartyGroup(data, first) : undefined
  const payments = waiting.reduce((sum, g) => sum + g.transactions.length, 0)

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  const assign = (g: SortGroup, category: Category) =>
    run(async () => {
      const result = assignGroup(data, g, category.id)
      await commit(result.data)
      setLast({ text: `${g.title} → ${category.name}`, count: result.changed.length, undo: (d) => undoAssignment(d, result.changed) })
    })

  const confirmAll = () =>
    run(async () => {
      const result = confirmAllSuggestions(data)
      await commit(result.data)
      setLast({ text: 'Potvrzené návrhy', count: result.changed.length, undo: (d) => undoAssignment(d, result.changed) })
    })

  const link = (name: string, category: Category) =>
    run(async () => {
      const result = linkBankCategory(data, name, category.id)
      await commit(result.data)
      setLast({ text: `${name} (Air Bank) → ${category.name}`, count: result.changed.length, undo: (d) => undoLink(d, name, result.changed) })
    })

  const undo = () =>
    run(async () => {
      if (!last) return
      await commit(last.undo(data))
      setLast(null)
    })

  return (
    <Sheet title="Roztřídit platby" onClose={onClose}>
      <div className="stack">
        {autoSorted > 0 && (
          <p className="hint">
            {pluralForm(autoSorted, ['Sama se zařadila', 'Samy se zařadily', 'Samo se zařadilo'])} {plural(autoSorted, PAYMENTS)} (převody mezi účty a kategorie z Air Bank).
          </p>
        )}
        {last && (
          <div className="undo-bar">
            <span className="hint">
              {last.text}
              {last.count !== 1 && ` (${plural(last.count, PAYMENTS)})`}
            </span>
            <button type="button" className="btn-link plus" disabled={busy} onClick={() => void undo()}>
              Zpět
            </button>
          </div>
        )}
        {error && <p className="warn">{error}</p>}

        {groups.length > 0 && <Summary data={data} busy={busy} onConfirmAll={() => void confirmAll()} onLink={(name, c) => void link(name, c)} />}

        {group ? (
          <GroupCard
            key={group.key}
            data={data}
            group={group}
            left={`${pluralForm(waiting.length, ['Zbývá', 'Zbývají', 'Zbývá'])} ${plural(waiting.length, ['skupina', 'skupiny', 'skupin'])} (${plural(payments, PAYMENTS)})`}
            busy={busy}
            onPick={(category) => void assign(group, category)}
            onSkip={() => setSkipped([...skipped, first.key])}
            onSplit={() => setSplit([...split, group.key])}
            together={mergeable && { count: mergeable.transactions.length, on: Boolean(merged), toggle: (on) => setTogether(on ? [...together, first.key] : together.filter((k) => k !== first.key)) }}
          />
        ) : (
          <>
            <p>{groups.length === 0 ? 'Hotovo, všechno je roztříděné.' : 'Přeskočené platby počkají na příště.'}</p>
            <button type="button" className="btn btn-primary" onClick={onClose}>
              Zavřít
            </button>
          </>
        )}
      </div>
    </Sheet>
  )
}

function GroupCard(props: {
  data: CashflowData
  group: SortGroup
  left: string
  busy: boolean
  onPick: (category: Category) => void
  onSkip: () => void
  onSplit: () => void
  together: { count: number; on: boolean; toggle: (on: boolean) => void } | undefined
}) {
  const { data, group, busy } = props
  const [showOther, setShowOther] = useState(false)
  const suggested = group.incoming ? suggestion(data, group.transactions[0]) : undefined
  const { main, other } = groupCategories(data, group)
  const count = group.transactions.length
  const top = useRef<HTMLParagraphElement>(null)

  // Další skupina začíná nahoře, i když byla předchozí odscrollovaná (Jiná kategorie…).
  useEffect(() => {
    top.current?.closest('dialog')?.scrollTo({ top: 0 })
  }, [])

  const button = (c: Category) => (
    <button key={c.id} type="button" className={c.id === suggested?.category.id ? 'chip cat active' : 'chip cat'} disabled={busy} onClick={() => props.onPick(c)}>
      {c.name}
    </button>
  )

  return (
    <>
      <p ref={top} className="hint">
        {props.left}
      </p>
      <div className="stack-tight">
        <h3 className="group-title">{group.title}</h3>
        <p className="hint">
          {[count > 1 && plural(count, PAYMENTS), count > 1 && `celkem ${formatAmount(group.total, group.currency)}`, scopeLabel(group.scope)].filter(Boolean).join(' · ')}
        </p>
      </div>
      <div className="list">
        {group.transactions.slice(0, 2).map((t) => (
          <Row
            key={t.id}
            title={formatDate(new Date(`${t.date}T00:00`))}
            sub={[t.message !== group.title && t.message, reasonText(data, t)].filter(Boolean).join(' · ')}
            value={formatAmount(t.amount, t.currency)}
            valueClass={signClass(t.amount)}
          />
        ))}
        {count > 2 && <p className="hint">…a {plural(count - 2, ['další', 'další', 'dalších'])}</p>}
      </div>

      {props.together && (
        <Check
          label={`Všech ${props.together.count} příchozích od této protistrany naráz`}
          checked={props.together.on}
          onChange={props.together.toggle}
        />
      )}

      {suggested && (
        <div className="stack-tight">
          <p className="hint">Návrh: {suggested.reason}</p>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => props.onPick(suggested.category)}>
            Potvrdit: {suggested.category.name}
          </button>
        </div>
      )}

      <div className="cat-grid">{main.map(button)}</div>
      {other.length > 0 &&
        (showOther ? (
          <>
            <p className="hint">Ostatní kategorie. Výdaj nebo příjem z druhého pohledu platbu přepne (třeba firemní nákup osobní kartou).</p>
            <div className="cat-grid">{other.map(button)}</div>
          </>
        ) : (
          <button type="button" className="btn-link plus" onClick={() => setShowOther(true)}>
            Jiná kategorie…
          </button>
        ))}

      {count > 1 && (
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={props.onSplit}>
          Každou platbu zvlášť
        </button>
      )}
      <button type="button" className="btn btn-ghost" disabled={busy} onClick={props.onSkip}>
        Přeskočit
      </button>
    </>
  )
}

/** Souhrn fronty podle důvodu s hromadnými akcemi. */
function Summary(props: { data: CashflowData; busy: boolean; onConfirmAll: () => void; onLink: (name: string, category: Category) => void }) {
  const { data, busy } = props
  const { counts, unknown } = queueSummary(data)
  const suggested = pendingSuggestions(data).length
  const expenseCategories = data.categories.filter((c) => c.kind !== 'prijem')
  return (
    <div className="queue-summary stack-tight">
      <div className="list">
        <Row title="Příchozí platby" sub={suggested > 0 ? `${suggested} s návrhem` : undefined} value={counts.prichozi} />
        <Row title="Bez kategorie v Air Bank" value={counts['bez-kategorie']} />
        <Row title="Neznámá kategorie z Air Bank" value={counts.nezname} />
      </div>
      {suggested > 0 && (
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={props.onConfirmAll}>
          Potvrdit všechny návrhy ({suggested})
        </button>
      )}
      {unknown.length > 0 && (
        <>
          <p className="hint">Propojit kategorii: vyřeší všechny čekající výdaje s touto kategorií z Air Bank.</p>
          {unknown.map((u) => (
            <label key={u.name} className="field">
              <span className="field-label">
                {u.name} ({plural(u.count, PAYMENTS)})
              </span>
              <select
                className="input"
                value=""
                disabled={busy}
                onChange={(e) => {
                  const category = data.categories.find((c) => c.id === e.target.value)
                  if (category) props.onLink(u.name, category)
                }}
              >
                <option value="">Propojit s…</option>
                {expenseCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({KIND_TITLES[c.kind].toLowerCase()}, {scopeLabel(c.scope)})
                  </option>
                ))}
              </select>
            </label>
          ))}
        </>
      )}
    </div>
  )
}
