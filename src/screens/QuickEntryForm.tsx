// Rychlé zadání tlačítkem + (hotovost, SPEC.md sekce 7) a jednorázový výdaj z kalkulačky.
import { useState } from 'react'
import { findCategory } from '../core/calc.ts'
import { addQuickEntry, isoDate, type QuickEntry } from '../core/edit.ts'
import { amountToInput } from '../core/format.ts'
import type { CashflowData } from '../core/schema.ts'
import { requireAmount } from './forms.ts'
import { Field, FieldGroup, FormSheet, Segmented, type Commit } from './ui.tsx'

export type QuickPrefill = { paidFrom: QuickEntry['paidFrom']; amount?: number; categoryId?: string }

type Props = { data: CashflowData; commit: Commit; onClose: () => void; prefill: QuickPrefill }

export function QuickEntryForm({ data, commit, onClose, prefill }: Props) {
  const fromCash = prefill.paidFrom === 'hotovost'
  const [kind, setKind] = useState<QuickEntry['kind']>('vydaj')
  const [amount, setAmount] = useState(amountToInput(prefill.amount))
  const [categoryId, setCategoryId] = useState(prefill.categoryId ?? '')
  const [date, setDate] = useState(() => isoDate(new Date()))
  const [note, setNote] = useState('')

  const cashCategory = findCategory(data.categories, 'hotovost')
  // Osobní kategorie první. Z hotovosti do Hotovosti přesouvat nejde.
  const categories = data.categories
    .filter((c) => c.kind === kind && !(fromCash && c.id === cashCategory?.id))
    .sort((a, b) => (a.scope === b.scope ? 0 : a.scope === 'osobni' ? -1 : 1))

  const changeKind = (next: QuickEntry['kind']) => {
    setKind(next)
    setCategoryId('')
  }

  const submit = async () => {
    const value = requireAmount(amount, 'Částka')
    if (value <= 0) throw new Error('Částka musí být větší než nula.')
    if (!categories.some((c) => c.id === categoryId)) throw new Error('Vyber kategorii.')
    if (!date) throw new Error('Vyplň datum.')
    await commit(addQuickEntry(data, { kind, amount: value, categoryId, date, note, paidFrom: prefill.paidFrom }))
  }

  return (
    <FormSheet title={fromCash ? 'Zadat hotovost' : 'Jednorázový výdaj'} onClose={onClose} onSubmit={submit}>
      {fromCash && (
        <Segmented
          label="Druh"
          options={[
            { id: 'vydaj', label: 'Výdaj' },
            { id: 'prijem', label: 'Příjem' },
          ]}
          value={kind}
          onChange={changeKind}
        />
      )}
      <Field label="Částka (Kč)">
        <input className="input input-big num" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" data-autofocus />
      </Field>
      <FieldGroup label="Kategorie">
        <div className="chips">
          {categories.map((c) => (
            <button key={c.id} type="button" className={c.id === categoryId ? 'chip active' : 'chip'} aria-pressed={c.id === categoryId} onClick={() => setCategoryId(c.id)}>
              {c.name}
            </button>
          ))}
        </div>
      </FieldGroup>
      <Field label="Datum">
        <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <Field label="Poznámka (nepovinné)">
        <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Dovolená, oprava…" />
      </Field>
      {fromCash && kind === 'vydaj' && (
        <p className="hint">Výběr z bankomatu už je výdaj Hotovost. Tímhle se částka jen přesune do zvolené kategorie, nic se nezapočte dvakrát.</p>
      )}
    </FormSheet>
  )
}
