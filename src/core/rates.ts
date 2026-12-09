// Kurzy pro účty a platby v EUR a USD (SPEC.md, sekce 6: měnové účty): kolik Kč stojí 1 jednotka
// měny. Stahují se samy z ECB (core/market.ts), jde je zadat i ručně. Bez kurzu se částka v cizí
// měně do součtů nezapočítá. Čisté funkce bez UI.
import type { CashflowData } from './schema.ts'

/** Kurz měny v Kč, CZK = 1, bez zadaného kurzu null. */
export function rateOf(data: CashflowData, currency: string): number | null {
  if (currency === 'CZK') return 1
  const rate = data.settings.rates?.[currency]?.rate
  return rate !== undefined && rate > 0 ? rate : null
}

/** Částka převedená na Kč, nebo null, když chybí kurz. */
export function toCzk(data: CashflowData, amount: number, currency: string): number | null {
  const rate = rateOf(data, currency)
  return rate === null ? null : amount * rate
}

/** Uloží ručně zadaný kurz s datem zadání ('RRRR-MM-DD'). */
export function setRate(data: CashflowData, currency: string, rate: number, date: string): CashflowData {
  return { ...data, settings: { ...data.settings, rates: { ...data.settings.rates, [currency]: { rate, date, source: 'rucne' } } } }
}
