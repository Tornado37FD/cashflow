// Připomínky na Přehledu (SPEC.md, fáze 3): na začátku měsíce stáhnout nové výpisy a blížící se
// obnova roční subskripce. Čisté funkce bez UI.
import { importRange, nextDue } from './calc.ts'
import { isoDate } from './edit.ts'
import type { CashflowData, Recurring } from './schema.ts'

/** Dní předem, kdy upozornit na obnovu roční subskripce. */
export const RENEWAL_DAYS = 14

/** Od začátku měsíce se ještě neimportovalo (a už se někdy importovalo)? */
export function importDue(data: CashflowData, today: Date): boolean {
  const range = importRange(data)
  if (!range) return false
  const monthStart = isoDate(new Date(today.getFullYear(), today.getMonth(), 1))
  return (data.lastImport?.date ?? range.to) < monthStart
}

export type Renewal = { item: Recurring; date: Date; days: number }

/** Aktivní roční subskripce, které se obnoví do RENEWAL_DAYS dní, od nejbližší. */
export function upcomingRenewals(data: CashflowData, today: Date): Renewal[] {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  const result: Renewal[] = []
  for (const item of data.recurring) {
    if (!item.active || !item.isSubscription || item.frequency !== 'rocne') continue
    const date = nextDue(item, today)
    if (!date) continue
    const days = Math.round((date.getTime() - start.getTime()) / 86400000)
    if (days <= RENEWAL_DAYS) result.push({ item, date, days })
  }
  return result.sort((a, b) => a.days - b.days)
}

/**
 * Lednová připomínka „zkontroluj daňové parametry“ (src/tax/<rok>.ts). Celý leden, a kdykoli
 * v roce, pro který parametry v aplikaci chybí. `hasParams` = je soubor na letošní rok?
 */
export function taxParamsCheck(today: Date, hasParams: boolean): { year: number; missing: boolean } | null {
  if (today.getMonth() !== 0 && hasParams) return null
  return { year: today.getFullYear(), missing: !hasParams }
}
