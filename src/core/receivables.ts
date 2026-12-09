// Pohledávky = nezaplacené vystavené faktury (SPEC.md, sekce 4 a 5.1: „Čeká na zaplacení“).
// Čisté funkce bez UI.
import { rateOf } from './rates.ts'
import type { CashflowData, Invoice } from './schema.ts'

/** Částka z faktury v Kč: kurz z faktury, jinak ručně zadaný kurz, bez kurzu 0. */
export function invoiceCzk(data: CashflowData, invoice: Pick<Invoice, 'currency' | 'exchangeRate'>, amount: number): number {
  if (invoice.currency === 'CZK') return amount
  return amount * (invoice.exchangeRate ?? rateOf(data, invoice.currency) ?? 0)
}

const unpaid = (data: CashflowData) => data.invoices.filter((i) => i.status === 'ceka')

/** Součet nezaplacených faktur v Kč (s DPH – DPH z nich už je v rezervě). */
export function receivablesTotal(data: CashflowData): number {
  return unpaid(data).reduce((sum, i) => sum + invoiceCzk(data, i, i.total), 0)
}

export type Receivables = {
  invoices: Invoice[] // nezaplacené, od nejbližší splatnosti
  total: number
  overdue: Invoice[] // po splatnosti
  overdueTotal: number
}

/** Co čeká na zaplacení. `today` = 'RRRR-MM-DD'; splatnost dnes ještě není po splatnosti. */
export function receivables(data: CashflowData, today: string): Receivables {
  const invoices = unpaid(data).sort((a, b) => a.dueOn.localeCompare(b.dueOn))
  const overdue = invoices.filter((i) => i.dueOn < today)
  const sum = (list: Invoice[]) => list.reduce((s, i) => s + invoiceCzk(data, i, i.total), 0)
  return { invoices, total: sum(invoices), overdue, overdueTotal: sum(overdue) }
}
