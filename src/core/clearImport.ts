// Smazání importovaných dat: platby z výpisů Air Bank, faktury a náklady z Fakturoidu. Účty, aktiva,
// rezervy, kategorie, pravidla a pravidelné platby zůstanou. Čisté funkce bez UI.
//
// Import mění i rezervy (DPH podle faktur a nákladů, obálky z přijatých plateb, platby z rezerv,
// core/invoices.ts a core/envelopes.ts). Každý doklad si pamatuje, o kolik rezervu změnil, takže
// se to tady vrátí a v rezervách zůstane jen to, co se do nich zadalo ručně.
import { vatReserveOf } from './invoices.ts'
import type { CashflowData, Transaction } from './schema.ts'

const round2 = (n: number) => Math.round(n * 100) / 100

/** Platby, které přišly z importu: výpisy a dorovnání hotovosti po výběrech z bankomatu. */
const imported = (t: Transaction) => t.source === 'airbank-csv' || t.source === 'hotovost-dorovnani'

export type ImportedCounts = { payments: number; invoices: number; expenses: number }

export function importedCounts(data: CashflowData): ImportedCounts {
  return {
    payments: data.transactions.filter(imported).length,
    invoices: data.invoices.filter((i) => i.source === 'fakturoid-csv').length,
    expenses: data.expenses.length,
  }
}

/** Smaže importované platby, faktury a náklady a vrátí jejich vliv na rezervy. */
export function clearImported(data: CashflowData): CashflowData {
  const deltas = new Map<string, number>()
  const add = (reserveId: string | undefined, amount: number | undefined) => {
    if (reserveId && amount) deltas.set(reserveId, (deltas.get(reserveId) ?? 0) + amount)
  }
  const vatId = vatReserveOf(data)?.id

  const removedPayments = data.transactions.filter(imported)
  for (const t of removedPayments) {
    if (t.reserveDeducted) add(t.reserveDeducted.reserveId, -t.reserveDeducted.amount)
    add(vatId, t.vatReserved)
  }
  const removedInvoices = data.invoices.filter((i) => i.source === 'fakturoid-csv')
  for (const i of removedInvoices) {
    add(vatId, -(i.vatReserved ?? 0))
    for (const [reserveId, amount] of Object.entries(i.envelopesAdded ?? {})) add(reserveId, -amount)
  }
  for (const e of data.expenses) add(vatId, -(e.vatReserved ?? 0))

  const gone = new Set(removedPayments.map((t) => t.id))
  // Ručně zadaná faktura zaplacená smazanou platbou: odpojit, ať neodkazuje do prázdna.
  const invoices = data.invoices
    .filter((i) => i.source !== 'fakturoid-csv')
    .map((i) => (i.paymentTransactionId && gone.has(i.paymentTransactionId) ? { ...i, paymentTransactionId: null } : i))
  const reserves = data.reserves.map((r) => {
    const delta = round2(deltas.get(r.id) ?? 0)
    return delta === 0 ? r : { ...r, amount: round2(r.amount + delta) }
  })
  const next: CashflowData = { ...data, transactions: data.transactions.filter((t) => !imported(t)), invoices, expenses: [], reserves }
  delete next.lastImport
  return next
}
