// Hotovost (SPEC.md, sekce 7): nepovinné měsíční dorovnání peněženky na konci importu.
// Výběr z bankomatu je výdaj „Hotovost“. Kolik z vybraného zbylo nebo kolik chybí, dorovná
// jedna transakce hotovost-dorovnani. Čisté funkce bez UI.
import { findCategory } from './calc.ts'
import { findCashAccount, isoDate, newId } from './edit.ts'
import type { Account, CashflowData, Transaction } from './schema.ts'

/** Zeptat se v importu na peněženku? Ne, když už je v tomto měsíci dorovnaná. */
export function cashCountDue(data: CashflowData, today: Date): boolean {
  const updatedAt = findCashAccount(data)?.updatedAt
  return !updatedAt || updatedAt.slice(0, 7) !== isoDate(today).slice(0, 7)
}

export type CashCount = {
  data: CashflowData
  previous: number | null // minulý zůstatek, null = první dorovnání
  adjustment: number | null // + výdaj Hotovost se snížil, − zvýšil, null = poprvé jen zůstatek
}

const round2 = (n: number) => Math.round(n * 100) / 100

/**
 * Uloží, kolik je teď v peněžence (zůstatek účtu Hotovost CZK), a rozdíl proti minulému stavu
 * zapíše jako jednu transakci hotovost-dorovnani v kategorii Hotovost:
 * přibylo = utratilo se míň, než se vybralo, výdaj se sníží; ubylo = výdaj se zvýší.
 * Hotově přijaté platby zapsané tlačítkem + se od rozdílu odečtou, v příjmech už jsou.
 * Poprvé (účet ještě nikdy aktualizovaný nebo chybí) se jen uloží zůstatek, není s čím porovnat.
 */
export function countCash(data: CashflowData, amount: number, today: Date, makeId: (prefix: string) => string = newId): CashCount {
  const day = isoDate(today)
  const existing = findCashAccount(data)
  const account: Account = existing ?? { id: makeId('hotovost'), name: 'Hotovost CZK', scope: 'osobni', kind: 'hotovost', currency: 'CZK', balance: 0, updatedAt: null }
  const updated: Account = { ...account, balance: amount, updatedAt: day }
  const accounts = existing ? data.accounts.map((a) => (a.id === account.id ? updated : a)) : [...data.accounts, updated]

  const since = account.updatedAt?.slice(0, 10)
  if (!since) return { data: { ...data, accounts }, previous: null, adjustment: null }

  const cashIncome = data.transactions
    .filter((t) => t.accountId === account.id && t.source === 'rucne' && t.type === 'prijem' && t.date > since && t.date <= day)
    .reduce((sum, t) => sum + t.amount, 0)
  const adjustment = round2(amount - account.balance - cashIncome)
  if (adjustment === 0) return { data: { ...data, accounts }, previous: account.balance, adjustment }

  const cash = findCategory(data.categories, 'hotovost')
  const transaction: Transaction = {
    id: makeId('dorovnani'),
    date: day,
    amount: adjustment, // kladně = snižuje výdaj Hotovost
    currency: 'CZK',
    accountId: account.id,
    category: cash?.id ?? 'hotovost',
    scope: cash?.scope ?? 'osobni',
    type: 'vydaj',
    source: 'hotovost-dorovnani',
    message: 'Dorovnání peněženky',
  }
  return { data: { ...data, accounts, transactions: [...data.transactions, transaction] }, previous: account.balance, adjustment }
}
