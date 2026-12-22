// Návrh kategorie pro příchozí platbu ve frontě k roztřídění (SPEC.md, sekce 6). Příchozí platby
// se samy nezařadí, uživatel návrh potvrdí ťuknutím. Čisté funkce bez UI.
import { findCategory } from './calc.ts'
import { invoiceForPayment } from './invoices.ts'
import type { CashflowData, Category, Transaction } from './schema.ts'
import { bankCategoryFor, ownTransferCategory } from './sorting.ts'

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
