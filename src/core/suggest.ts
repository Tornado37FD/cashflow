// Návrh kategorie pro příchozí platbu ve frontě k roztřídění (SPEC.md, sekce 6). Příchozí platby
// se samy nezařadí, uživatel návrh potvrdí ťuknutím. Čisté funkce bez UI.
import { findCategory } from './calc.ts'
import { invoiceForPayment } from './invoices.ts'
import type { CashflowData, Category, Transaction } from './schema.ts'
import { bankCategoryFor, categorize, ownTransferCategory, type Assignment } from './sorting.ts'

export type Suggestion = { category: Category; reason: string }

/** Převod z vlastního účtu, faktura (podle VS, jinak částky a protistrany), nebo kategorie z Air Bank. */
export function suggestion(data: CashflowData, t: Transaction): Suggestion | undefined {
  if (t.amount <= 0) return undefined
  const transfer = ownTransferCategory(data, t)
  const transferCategory = transfer ? findCategory(data.categories, transfer) : undefined
  if (transferCategory) return { category: transferCategory, reason: 'převod z vlastního účtu' }
  const invoice = invoiceForPayment(data, t)
  const faktura = findCategory(data.categories, 'faktura')
  if (invoice && faktura) return { category: faktura, reason: `faktura ${invoice.number}` }
  const bank = bankCategoryFor(data, t.bankCategory)
  if (bank) return { category: bank, reason: 'podle kategorie v Air Bank' }
  return undefined
}

/** Čekající příchozí platby, které mají návrh. */
export function pendingSuggestions(data: CashflowData): { t: Transaction; s: Suggestion }[] {
  return data.transactions.flatMap((t) => {
    const s = t.category ? undefined : suggestion(data, t)
    return s ? [{ t, s }] : []
  })
}

/** Potvrdí návrh u všech čekajících příchozích plateb, které nějaký mají. Vrací id změněných (kvůli „Zpět“). */
export function confirmAllSuggestions(data: CashflowData): Assignment {
  const picks = new Map(pendingSuggestions(data).map(({ t, s }) => [t.id, s.category]))
  const ownScope = (t: Transaction) => data.accounts.find((a) => a.id === t.accountId)?.scope ?? t.scope
  const transactions = data.transactions.map((t) => {
    const category = picks.get(t.id)
    return category ? categorize(t, category, ownScope(t)) : t
  })
  return { data: { ...data, transactions }, changed: [...picks.keys()] }
}
