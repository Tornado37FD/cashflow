// Seznam pravidelných plateb a subskripcí (SPEC.md, sekce 5.4).
import { findCategory, inView, monthlyAmount, nextDue, recurringKind, type View } from './calc.ts'
import type { CashflowData, Category, Recurring } from './schema.ts'

export type RecurringRow = {
  item: Recurring
  category?: Category
  monthly: number // vždy kladně
  yearly: number
  next: Date | null
}

export type RecurringGroup = { kind: Category['kind']; title: string; rows: RecurringRow[]; monthly: number }

export type RecurringList = {
  groups: RecurringGroup[] // jen aktivní platby, prázdné skupiny vynechané
  inactive: RecurringRow[]
  expenses: number // měsíčně
  subscriptions: number // měsíčně, z toho subskripce
  income: number // měsíčně
}

const GROUPS: { kind: Category['kind']; title: string }[] = [
  { kind: 'vydaj', title: 'Výdaje' },
  { kind: 'prijem', title: 'Příjmy' },
  { kind: 'prevod', title: 'Převody a investice' },
  { kind: 'rezerva', title: 'Platí se z rezerv' },
]

/** Platby v pohledu, rozdělené podle druhu a seřazené od nejdražší. */
export function recurringList(data: CashflowData, view: View, today: Date): RecurringList {
  const rows = data.recurring
    .filter((r) => inView(view, r.scope))
    .map((item) => {
      const monthly = monthlyAmount(item)
      return { item, category: findCategory(data.categories, item.category), monthly, yearly: monthly * 12, next: nextDue(item, today) }
    })
    .sort((a, b) => b.monthly - a.monthly)

  const active = rows.filter((r) => r.item.active)
  const kindOf = (r: RecurringRow) => recurringKind(data, r.item)
  const groups = GROUPS.map(({ kind, title }) => {
    const groupRows = active.filter((r) => kindOf(r) === kind)
    return { kind, title, rows: groupRows, monthly: groupRows.reduce((s, r) => s + r.monthly, 0) }
  }).filter((g) => g.rows.length > 0)

  const expenses = active.filter((r) => kindOf(r) === 'vydaj')
  return {
    groups,
    inactive: rows.filter((r) => !r.item.active),
    expenses: expenses.reduce((s, r) => s + r.monthly, 0),
    subscriptions: expenses.filter((r) => r.item.isSubscription).reduce((s, r) => s + r.monthly, 0),
    income: active.filter((r) => kindOf(r) === 'prijem').reduce((s, r) => s + r.monthly, 0),
  }
}
