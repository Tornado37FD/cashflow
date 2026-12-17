// Odpočty od základu daně (SPEC.md, sekce 4): penzijní spoření, DIP a životní pojištění.
// Příspěvky = letošní odchozí platby příjemci, kterého má aktivum zapsaného (číslo účtu nebo název).
// Limit je společný pro všechny (src/tax/<rok>.ts). Čisté funkce bez UI.
import { sameAccountNumber } from './airbank.ts'
import { rateOf } from './rates.ts'
import type { Asset, CashflowData, Transaction } from './schema.ts'
import { normalize } from './sorting.ts'

export const deductionAssets = (data: CashflowData) => data.assets.filter((a) => a.taxDeduction === 'penzijni_dip_zivotni')

/** Platba jde příjemci zapsanému u aktiva? Číslo účtu přesně, název jako část protistrany. */
export function isContribution(asset: Asset, t: Transaction): boolean {
  const match = asset.contributionMatch?.trim()
  if (!match || t.amount >= 0) return false
  if (/\d{2,}/.test(match) && sameAccountNumber(match, t.counterpartyAccount)) return true
  return t.counterparty !== undefined && normalize(t.counterparty).includes(normalize(match))
}

export type Deductions = {
  year: number
  limit: number
  items: { asset: Asset; paid: number }[]
  total: number // příspěvky celkem
  counted: number // nejvýš limit
  remaining: number // kolik ještě do limitu (0, když je splněný)
}

/** Příspěvky za rok proti společnému limitu. Každá platba se počítá jen jednou. */
export function deductions(data: CashflowData, year: number, limit: number): Deductions {
  const assets = deductionAssets(data)
  const items = assets.map((asset) => ({ asset, paid: 0 }))
  for (const t of data.transactions) {
    if (!t.date.startsWith(`${year}-`)) continue
    const item = items.find((i) => isContribution(i.asset, t))
    if (item) item.paid += -t.amount * (rateOf(data, t.currency) ?? 0)
  }
  for (const i of items) i.paid = Math.round(i.paid)
  const total = items.reduce((sum, i) => sum + i.paid, 0)
  const counted = Math.min(total, limit)
  return { year, limit, items, total, counted, remaining: limit - counted }
}

/** Karta Odpočty se ukazuje jen od října do konce roku, a jen když je co odečítat. */
export const deductionsCardDue = (data: CashflowData, today: Date) => today.getMonth() >= 9 && deductionAssets(data).length > 0
