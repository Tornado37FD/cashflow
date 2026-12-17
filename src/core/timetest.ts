// Časový test u akcií a ETF (SPEC.md, sekce 4): zisk z prodeje je osvobozený od daně, když mezi
// nákupem a prodejem uplynou víc než 3 roky (ZDP § 4 odst. 1 písm. u)). Počítá se po nákupech
// (`lots`). Kusy bez zapsaného nákupu se nedají posoudit. Čisté funkce bez UI.
import type { Asset } from './schema.ts'

const pad2 = (n: number) => String(n).padStart(2, '0')

/** Den, od kterého je prodej bez daně: nákup + 3 roky + 1 den ('RRRR-MM-DD'). */
export function taxFreeFrom(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  const free = new Date(y + 3, m - 1, d + 1)
  return `${free.getFullYear()}-${pad2(free.getMonth() + 1)}-${pad2(free.getDate())}`
}

export type TimeTest = {
  passed: number // kusy, které test splnily
  waiting: number // kusy, které ještě čekají
  unknown: number // kusy bez zapsaného nákupu
  next?: { date: string; quantity: number } // nejbližší nákup, který test splní
}

const round4 = (n: number) => Math.round(n * 10000) / 10000

/** Jak je na tom aktivum s časovým testem k dnešku ('RRRR-MM-DD'), nebo null bez nákupů. */
export function timeTest(asset: Asset, today: string): TimeTest | null {
  const lots = asset.lots ?? []
  if (asset.class !== 'akcie' || lots.length === 0) return null
  let passed = 0
  let waiting = 0
  let next: TimeTest['next']
  for (const lot of [...lots].sort((a, b) => a.date.localeCompare(b.date))) {
    const free = taxFreeFrom(lot.date)
    if (free <= today) passed += lot.quantity
    else {
      waiting += lot.quantity
      if (!next) next = { date: free, quantity: lot.quantity }
      else if (next.date === free) next.quantity += lot.quantity
    }
  }
  const unknown = Math.max((asset.quantity ?? 0) - passed - waiting, 0)
  return { passed: round4(passed), waiting: round4(waiting), unknown: round4(unknown), next }
}
