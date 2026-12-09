// Vývoj v čase (SPEC.md, sekce 3 a F2: měsíční snímky a grafy). Čisté funkce bez UI.
//
// Čisté jmění se zpětně dopočítat nedá (zůstatky účtů a ceny aktiv známe jen dnešní), proto se
// ukládá měsíční snímek: při každém uložení dat se přepíše snímek aktuálního měsíce, takže v něm
// zůstane stav z posledního uložení v měsíci. Snímek = čísla z Přehledu v pohledu Vše.
// Volné cashflow po měsících se snímkovat nemusí, počítá se kdykoli z plateb ve výpisu.
import { actualMonth, importRange, overview, shiftMonth, type ActualMonth, type View } from './calc.ts'
import type { CashflowData, Snapshot } from './schema.ts'

const pad2 = (n: number) => String(n).padStart(2, '0')
const monthOf = (date: Date) => `${date.getFullYear()}-${pad2(date.getMonth() + 1)}`
const round1 = (n: number) => Math.round(n * 10) / 10

/** Snímek aktuálního měsíce podle dnešních dat. */
export function snapshotOf(data: CashflowData, today: Date): Snapshot {
  const o = overview(data, 'vse', today)
  return {
    month: monthOf(today),
    netWorth: Math.round(o.netWorth.value),
    freeCashflow: Math.round(o.cashflow.free), // jak ho ukazoval Přehled (za poslední celý měsíc)
    freedomPct: o.freedom === null ? 0 : round1(o.freedom * 100),
    reserveMonths: o.reserveMonths === null ? 0 : round1(o.reserveMonths),
  }
}

/** Uloží (přepíše) snímek aktuálního měsíce. Když se nic nezměnilo, vrátí stejná data. */
export function takeSnapshot(data: CashflowData, today: Date): CashflowData {
  const fresh = snapshotOf(data, today)
  const existing = data.snapshots.find((s) => s.month === fresh.month)
  const next = { ...existing, ...fresh }
  if (existing && JSON.stringify(next) === JSON.stringify(existing)) return data
  const snapshots = [...data.snapshots.filter((s) => s.month !== fresh.month), next].sort((a, b) => a.month.localeCompare(b.month))
  return { ...data, snapshots }
}

export type Point = { month: string; value: number }

/** Čisté jmění ze snímků, posledních `months` měsíců. */
export function netWorthHistory(data: CashflowData, months = 12): Point[] {
  return [...data.snapshots]
    .sort((a, b) => a.month.localeCompare(b.month))
    .slice(-months)
    .map((s) => ({ month: s.month, value: s.netWorth }))
}

/**
 * Volné cashflow za celé měsíce s výpisem, posledních `months` (bez aktuálního měsíce).
 * Měsíc, ve kterém výpis začíná až v průběhu, se vynechá – vyšel by nesmyslně malý.
 */
export function cashflowHistory(data: CashflowData, view: View, today: Date, months = 12): ActualMonth[] {
  const range = importRange(data)
  if (!range) return []
  const last = shiftMonth(monthOf(today), -1)
  const end = range.to.slice(0, 7) < last ? range.to.slice(0, 7) : last
  let month = range.from <= `${range.from.slice(0, 7)}-01` ? range.from.slice(0, 7) : shiftMonth(range.from.slice(0, 7), 1)
  const result: ActualMonth[] = []
  while (month <= end) {
    result.push(actualMonth(data, view, month))
    month = shiftMonth(month, 1)
  }
  return result.slice(-months)
}
