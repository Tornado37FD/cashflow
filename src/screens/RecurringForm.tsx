// Formulář pravidelné platby nebo subskripce.
import { useState } from 'react'
import { findCategory } from '../core/calc.ts'
import { keepSign, newId, removeItem, upsertItem } from '../core/edit.ts'
import { amountToInput, dateToInput } from '../core/format.ts'
import type { CashflowData, Category, Recurring } from '../core/schema.ts'
import { dropUndefined, FREQUENCIES, KIND_TITLES, optionalDate, requireAmount, requireName, SCOPES } from './forms.ts'
import { Check, type Commit, DateInput, Field, FieldGroup, FormSheet, Segmented } from './ui.tsx'

export type RecurringPrefill = Partial<Pick<Recurring, 'name' | 'amount' | 'frequency' | 'nextDate' | 'category' | 'scope' | 'isSubscription' | 'source'>>

type Props = { data: CashflowData; commit: Commit; onClose: () => void; item?: Recurring; prefill?: RecurringPrefill }

const KINDS: Category['kind'][] = ['vydaj', 'prijem', 'prevod', 'rezerva']

export function RecurringForm({ data, commit, onClose, item, prefill }: Props) {
  const start: RecurringPrefill = item ?? prefill ?? {}
  const startCategory = start.category ? findCategory(data.categories, start.category) : findCategory(data.categories, 'predplatne')
  const [name, setName] = useState(start.name ?? '')
  const [amount, setAmount] = useState(start.amount !== undefined ? amountToInput(Math.abs(start.amount)) : '')
  const [frequency, setFrequency] = useState<Recurring['frequency']>(start.frequency ?? 'mesicne')
  const [category, setCategory] = useState(startCategory?.id ?? start.category ?? data.categories[0]?.id ?? '')
  const [scope, setScope] = useState(start.scope ?? startCategory?.scope ?? 'osobni')
  const [nextDate, setNextDate] = useState(dateToInput(start.nextDate))
  const [subscription, setSubscription] = useState(start.isSubscription ?? false)
  const [active, setActive] = useState(item?.active ?? true)
  const unknownCategory = category && !data.categories.some((c) => c.id === category) ? category : null

  const changeCategory = (id: string) => {
    setCategory(id)
    const found = data.categories.find((c) => c.id === id)
    if (found) setScope(found.scope)
  }

  const submit = async () => {
    const recurring: Recurring = dropUndefined({
      ...item,
      id: item?.id ?? newId('platba'),
      name: requireName(name),
      amount: keepSign(item?.amount, requireAmount(amount, 'Částka')),
      frequency,
      nextDate: optionalDate(nextDate, 'Další platba') ?? (item?.nextDate === undefined ? undefined : null),
      category,
      scope,
      isSubscription: subscription,
      source: start.source ?? 'rucne',
      active,
    })
    await commit(upsertItem(data, 'recurring', recurring))
  }

  return (
    <FormSheet
      title={item ? 'Upravit platbu' : 'Nová pravidelná platba'}
      onClose={onClose}
      onSubmit={submit}
      onDelete={item ? () => commit(removeItem(data, 'recurring', item.id)) : undefined}
    >
      {start.source === 'detekovano' && <p className="hint">Nalezeno ve výpisu.{item ? '' : ' Zkontroluj, co je potřeba, a ulož.'}</p>}
      <Field label="Název">
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Netflix, nájem, pojištění…" />
      </Field>
      <Field label="Částka (Kč)">
        <input className="input num" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" />
      </Field>
      <Field label="Jak často">
        <select className="input" value={frequency} onChange={(e) => setFrequency(e.target.value as Recurring['frequency'])}>
          {FREQUENCIES.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Kategorie">
        <select className="input" value={category} onChange={(e) => changeCategory(e.target.value)}>
          {unknownCategory && <option value={unknownCategory}>{unknownCategory} (neznámá)</option>}
          {KINDS.map((kind) => (
            <optgroup key={kind} label={KIND_TITLES[kind]}>
              {data.categories
                .filter((c) => c.kind === kind)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </Field>
      <FieldGroup label="Čí">
        <Segmented label="Čí" options={SCOPES} value={scope} onChange={setScope} />
      </FieldGroup>
      <Field label="Další platba (nepovinné)">
        <DateInput value={nextDate} onChange={setNextDate} />
      </Field>
      <Check label="Je to subskripce" checked={subscription} onChange={setSubscription} />
      {item && <Check label="Aktivní (počítá se do cashflow)" checked={active} onChange={setActive} />}
    </FormSheet>
  )
}
