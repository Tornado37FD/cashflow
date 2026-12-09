// Stahování kurzů (a cen aktiv) z veřejných API, nejvýš jednou denně na zařízení. Co stáhnout a jak
// to zapsat do dat řeší core/market.ts. Bez sítě nebo při chybě API zůstanou poslední známé hodnoty.
import { applyRates, ecbRatesToCzk, neededCurrencies } from '../core/market.ts'
import type { CashflowData } from '../core/schema.ts'

const ECB_URL = 'https://api.frankfurter.dev/v1/latest?base=EUR'
const CHECKED_KEY = 'cashflow.marketCheckedAt'

export type MarketUpdate = (data: CashflowData) => CashflowData

/** Stahovalo se dnes už na tomhle zařízení? */
export function marketCheckedToday(today: string): boolean {
  return localStorage.getItem(CHECKED_KEY) === today
}

export function markMarketChecked(today: string): void {
  localStorage.setItem(CHECKED_KEY, today)
}

async function getJson(url: string): Promise<unknown> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}

/**
 * Stáhne kurzy, které data potřebují. Vrací funkci, která je zapíše do aktuálních dat
 * (mezitím se mohla změnit), nebo null, když se nestáhlo nic.
 */
export async function fetchMarket(data: CashflowData): Promise<MarketUpdate | null> {
  const updates: MarketUpdate[] = []
  const currencies = neededCurrencies(data)
  if (currencies.length > 0) {
    const symbols = ['CZK', ...currencies.filter((c) => c !== 'EUR')].join(',')
    try {
      const fetched = ecbRatesToCzk(await getJson(`${ECB_URL}&symbols=${symbols}`))
      if (fetched) updates.push((d) => applyRates(d, fetched, currencies))
    } catch {
      // Bez sítě nebo výpadek API: zůstane poslední kurz.
    }
  }
  if (updates.length === 0) return null
  return (d) => updates.reduce((acc, update) => update(acc), d)
}
