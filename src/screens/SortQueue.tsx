// Fronta k roztřídění (SPEC.md, sekce 5.5): jedna skupina plateb od stejné protistrany,
// velká tlačítka kategorií, „Pamatovat si pro …“ vytvoří pravidlo. Každé klepnutí se hned uloží.
import { useEffect, useRef, useState } from 'react'
import { formatAmount, formatDate, plural, pluralForm } from '../core/format.ts'
import type { CashflowData, Category } from '../core/schema.ts'
import { assignGroup, groupCategories, splitGroup, undoAssignment, unsortedGroups, type SortGroup } from '../core/sorting.ts'
import { scopeLabel } from './forms.ts'
import { Check, Row, Sheet, type Commit } from './ui.tsx'
import { signClass } from './views.ts'

type Props = { data: CashflowData; commit: Commit; onClose: () => void; autoSorted: number }

type Last = { title: string; category: string; changed: string[]; ruleId?: string }

const PAYMENTS: [string, string, string] = ['platba', 'platby', 'plateb']
const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Uložení se nepovedlo. Zkus to znovu.')

export function SortQueue({ data, commit, onClose, autoSorted }: Props) {
  const [skipped, setSkipped] = useState<string[]>([])
  const [split, setSplit] = useState<string[]>([]) // skupiny tříděné po jednotlivých platbách
  const [last, setLast] = useState<Last | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const groups = unsortedGroups(data).flatMap((g) => (split.includes(g.key) ? splitGroup(g) : [g]))
  const waiting = groups.filter((g) => !skipped.includes(g.key))
  const group = waiting[0]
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

  const assign = (g: SortGroup, category: Category, remember?: string) =>
    run(async () => {
      const result = assignGroup(data, g, category.id, remember && g.ruleField ? { field: g.ruleField, contains: remember } : undefined)
      await commit(result.data)
      setLast({ title: g.title, category: category.name, changed: result.changed, ruleId: result.ruleId })
    })

  const undo = () =>
    run(async () => {
      if (!last) return
      await commit(undoAssignment(data, last.changed, last.ruleId))
      setLast(null)
    })

  return (
    <Sheet title="Roztřídit platby" onClose={onClose}>
      <div className="stack">
        {autoSorted > 0 && (
          <p className="hint">
            {pluralForm(autoSorted, ['Sama se zařadila', 'Samy se zařadily', 'Samo se zařadilo'])} {plural(autoSorted, PAYMENTS)} (převody mezi účty a pravidla).
          </p>
        )}
        {last && (
          <div className="undo-bar">
            <span className="hint">
              {last.title} → {last.category}
              {last.changed.length > 1 && ` (${plural(last.changed.length, PAYMENTS)})`}
            </span>
            <button type="button" className="btn-link plus" disabled={busy} onClick={() => void undo()}>
              Zpět
            </button>
          </div>
        )}
        {error && <p className="warn">{error}</p>}

        {group ? (
          <GroupCard
            key={group.key}
            data={data}
            group={group}
            left={`${pluralForm(waiting.length, ['Zbývá', 'Zbývají', 'Zbývá'])} ${plural(waiting.length, ['skupina', 'skupiny', 'skupin'])} (${plural(payments, PAYMENTS)})`}
            busy={busy}
            onPick={(category, remember) => void assign(group, category, remember)}
            onSkip={() => setSkipped([...skipped, group.key])}
            onSplit={() => setSplit([...split, group.key])}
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
  onPick: (category: Category, remember?: string) => void
  onSkip: () => void
  onSplit: () => void
}) {
  const { data, group, busy } = props
  const [remember, setRemember] = useState(Boolean(group.ruleField))
  const [ruleText, setRuleText] = useState(group.ruleText ?? '')
  const [showOther, setShowOther] = useState(false)
  const [editRule, setEditRule] = useState(false)
  const { main, other } = groupCategories(data, group)
  const count = group.transactions.length
  const top = useRef<HTMLParagraphElement>(null)

  // Další skupina začíná nahoře, i když byla předchozí odscrollovaná (Jiná kategorie…).
  useEffect(() => {
    top.current?.closest('dialog')?.scrollTo({ top: 0 })
  }, [])

  const button = (c: Category) => (
    <button key={c.id} type="button" className="chip cat" disabled={busy} onClick={() => props.onPick(c, remember ? ruleText : undefined)}>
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
            sub={t.message && t.message !== group.title ? t.message : undefined}
            value={formatAmount(t.amount, t.currency)}
            valueClass={signClass(t.amount)}
          />
        ))}
        {count > 2 && <p className="hint">…a {plural(count - 2, ['další', 'další', 'dalších'])}</p>}
      </div>

      {group.ruleField && (
        <div className="stack-tight">
          <Check
            label={group.ruleField === 'ucet' ? 'Pamatovat si pro tento účet' : `Pamatovat si pro „${ruleText.trim() || group.ruleText}“`}
            checked={remember}
            onChange={setRemember}
          />
          {remember && group.ruleField === 'protistrana' && !editRule && (
            <button type="button" className="btn-link plus" onClick={() => setEditRule(true)}>
              Upravit text
            </button>
          )}
          {remember && group.ruleField === 'protistrana' && editRule && (
            <>
              <input className="input" value={ruleText} onChange={(e) => setRuleText(e.target.value)} aria-label="Pamatovat si pro" />
              <p className="hint">Příště se zařadí sama každá platba, jejíž protistrana tento text obsahuje. Zkrať ho třeba o město.</p>
            </>
          )}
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
