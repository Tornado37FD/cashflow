// Stahování kurzů (a cen aktiv) z veřejných API, nejvýš jednou denně na zařízení. Co stáhnout a jak
// to zapsat do dat řeší core/market.ts. Bez sítě nebo při chybě API zůstanou poslední známé hodnoty.
import { isoDate } from '../core/edit.ts'
import { applyPrices, applyRates, ecbRatesToCzk, neededCurrencies, parseAlphaVantage, parseCoingecko, parseGoldApi, priceRequests, type Prices } from '../core/market.ts'
import type { CashflowData } from '../core/schema.ts'

const ECB_URL = 'https://api.frankfurter.dev/v1/latest?base=EUR'
const COINGECKO_URL = 'https://api.coingecko.com/api/v3/simple/price?vs_currencies=czk&ids='
const GOLD_API_URL = 'https://api.gold-api.com/price/'
const ALPHA_VANTAGE_URL = 'https://www.alphavantage.co/query?function=GLOBAL_QUOTE'
const CHECKED_KEY = 'cashflow.marketCheckedAt'
// Klíč k Alpha Vantage (ceny akcií) je jen v tomhle zařízení, ne v datech na OneDrivu (SPEC.md, sekce 9).
const STOCK_KEY = 'cashflow.alphaVantageKey'

export function stockKey(): string {
  return localStorage.getItem(STOCK_KEY) ?? ''
}

export function setStockKey(key: string): void {
  if (key) localStorage.setItem(STOCK_KEY, key)
  else localStorage.removeItem(STOCK_KEY)
}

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

/** Ceny aktiv s automatickou cenou. Co nejde stáhnout, chybí (hodnota aktiva zůstane). */
async function fetchPrices(data: CashflowData): Promise<Prices> {
  const requests = priceRequests(data)
  const prices: Prices = { crypto: {}, metals: {}, stocks: {} }
  if (requests.crypto.length > 0) {
    try {
      prices.crypto = parseCoingecko(await getJson(COINGECKO_URL + requests.crypto.map(encodeURIComponent).join(',')))
    } catch {
      // bez ceny
    }
  }
  for (const symbol of requests.metals) {
    try {
      const price = parseGoldApi(await getJson(GOLD_API_URL + encodeURIComponent(symbol)))
      if (price) prices.metals[symbol] = price
    } catch {
      // bez ceny
    }
  }
  const key = stockKey()
  for (const symbol of key ? requests.stocks : []) {
    try {
      const price = parseAlphaVantage(await getJson(`${ALPHA_VANTAGE_URL}&symbol=${encodeURIComponent(symbol)}&apikey=${encodeURIComponent(key)}`))
      if (price) prices.stocks[symbol] = price
    } catch {
      // bez ceny
    }
  }
  return prices
}

/**
 * Stáhne kurzy a ceny aktiv, které data potřebují. Vrací funkci, která je zapíše do aktuálních
 * dat (mezitím se mohla změnit), nebo null, když se nestáhlo nic.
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
  const prices = await fetchPrices(data)
  if (Object.keys(prices.crypto).length + Object.keys(prices.metals).length + Object.keys(prices.stocks).length > 0) {
    const today = isoDate(new Date())
    updates.push((d) => applyPrices(d, prices, today)) // až po kurzech: kovy a akcie se přepočítají novým kurzem
  }
  if (updates.length === 0) return null
  return (d) => updates.reduce((acc, update) => update(acc), d)
}
