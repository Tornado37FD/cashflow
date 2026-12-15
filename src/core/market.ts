// Automatické kurzy a ceny aktiv (SPEC.md, sekce 9 – Ceny, fáze 3). Čisté funkce: co je potřeba
// stáhnout, jak číst odpovědi API a jak výsledek zapsat do dat. Samotné stahování je v data/market.ts.
//
// Kurzy: ECB přes api.frankfurter.dev (bez klíče, povoluje CORS). Kurzy ČNB z prohlížeče stáhnout
// nejdou, ECB se od nich liší o tisíciny. Ručně zadaný kurz platí, dokud ECB nevydá novější.
//
// Ceny aktiv s automatickou cenou (priceSource 'auto', počet kusů a ticker): krypto z CoinGecko
// (v Kč), drahé kovy z gold-api.com (USD za trojskou unci), akcie z Alpha Vantage (v měně aktiva,
// potřebuje klíč). Ostatní aktiva mají cenu ruční.
import { rateOf } from './rates.ts'
import type { Asset, CashflowData } from './schema.ts'

const round3 = (n: number) => Math.round(n * 1000) / 1000

/** Kurzy, které jsou vidět na Přehledu, a proto se stahují vždycky. */
export const SHOWN_CURRENCIES = ['EUR', 'USD'] as const

/** Cizí měny, které data potřebují převádět na Kč (účty, platby, faktury, náklady), a EUR s USD, seřazené. */
export function neededCurrencies(data: CashflowData): string[] {
  const all = new Set<string>(SHOWN_CURRENCIES)
  const add = (currency: string | undefined) => {
    const c = currency?.toUpperCase()
    if (c && c !== 'CZK') all.add(c)
  }
  for (const a of data.accounts) add(a.currency)
  for (const t of data.transactions) add(t.currency)
  for (const i of data.invoices) add(i.currency)
  for (const e of data.expenses) add(e.currency)
  for (const a of data.assets) {
    const key = priceKey(a)
    if (key?.kind === 'metal') add('USD')
    if (key?.kind === 'stock') add(a.currency)
  }
  return [...all].sort()
}

/** Gramů v trojské unci (v té se kovy obchodují). */
export const TROY_OUNCE = 31.1034768

export const METALS = ['XAU', 'XAG', 'XPT', 'XPD'] as const

// Krypto se u CoinGecko hledá podle id, ne podle symbolu. Běžné symboly, jinak se ticker bere jako id.
const COINGECKO_IDS: Record<string, string> = {
  BTC: 'bitcoin',
  ETH: 'ethereum',
  SOL: 'solana',
  ADA: 'cardano',
  XRP: 'ripple',
  DOT: 'polkadot',
  LTC: 'litecoin',
  DOGE: 'dogecoin',
  BNB: 'binancecoin',
  USDT: 'tether',
  USDC: 'usd-coin',
  PAXG: 'pax-gold',
}

export type PriceKey = { kind: 'crypto'; id: string } | { kind: 'metal'; symbol: string } | { kind: 'stock'; symbol: string }

/** Odkud se bere cena aktiva, nebo null, když se cena zadává ručně. */
export function priceKey(a: Asset): PriceKey | null {
  const ticker = a.ticker?.trim()
  if (a.priceSource !== 'auto' || !ticker || !(a.quantity && a.quantity > 0)) return null
  if (a.class === 'krypto') return { kind: 'crypto', id: COINGECKO_IDS[ticker.toUpperCase()] ?? ticker.toLowerCase() }
  if (a.class === 'kov' || a.class === 'mince') return { kind: 'metal', symbol: ticker.toUpperCase() }
  if (a.class === 'akcie') return { kind: 'stock', symbol: ticker.toUpperCase() }
  return null
}

/** Co stáhnout: id kryptoměn, symboly kovů a akcií (každé jednou). */
export function priceRequests(data: CashflowData): { crypto: string[]; metals: string[]; stocks: string[] } {
  const crypto = new Set<string>()
  const metals = new Set<string>()
  const stocks = new Set<string>()
  for (const a of data.assets) {
    const key = priceKey(a)
    if (key?.kind === 'crypto') crypto.add(key.id)
    if (key?.kind === 'metal') metals.add(key.symbol)
    if (key?.kind === 'stock') stocks.add(key.symbol)
  }
  return { crypto: [...crypto].sort(), metals: [...metals].sort(), stocks: [...stocks].sort() }
}

/** Co se má při změně hned stáhnout znovu: aktiva s automatickou cenou a potřebné měny. */
export function marketSignature(data: CashflowData): string {
  const assets = data.assets.filter((a) => priceKey(a)).map((a) => [a.id, a.class, a.ticker, a.quantity, a.unit, a.currency, a.premium])
  return JSON.stringify([assets, neededCurrencies(data)])
}

export type Prices = {
  crypto: Record<string, number> // Kč za kus podle id CoinGecko
  metals: Record<string, number> // USD za trojskou unci
  stocks: Record<string, number> // v měně aktiva
}

const num = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN)
const positive = (v: unknown) => {
  const n = num(v)
  return Number.isFinite(n) && n > 0 ? n : null
}

/** Odpověď CoinGecko /simple/price?vs_currencies=czk: id → Kč. */
export function parseCoingecko(json: unknown): Record<string, number> {
  const result: Record<string, number> = {}
  for (const [id, value] of Object.entries((json ?? {}) as Record<string, { czk?: unknown }>)) {
    const price = positive(value?.czk)
    if (price) result[id] = price
  }
  return result
}

/** Odpověď gold-api.com /price/XAU: USD za trojskou unci. */
export function parseGoldApi(json: unknown): number | null {
  const body = json as { price?: unknown; currency?: unknown } | null
  return body?.currency === 'USD' ? positive(body.price) : null
}

/** Odpověď Alpha Vantage GLOBAL_QUOTE: cena, nebo null (neznámý ticker, vyčerpaný limit). */
export function parseAlphaVantage(json: unknown): number | null {
  const quote = (json as { 'Global Quote'?: Record<string, unknown> } | null)?.['Global Quote']
  return positive(quote?.['05. price'])
}

/** Hodnota aktiva v Kč podle stažených cen (u mincí i cena kovu), nebo null, když cena či kurz chybí. */
export function autoValue(data: CashflowData, a: Asset, prices: Prices): { currentValue: number; metalValue?: number } | null {
  const key = priceKey(a)
  const quantity = a.quantity ?? 0
  if (!key) return null
  if (key.kind === 'crypto') {
    const price = prices.crypto[key.id]
    return price ? { currentValue: Math.round(quantity * price) } : null
  }
  if (key.kind === 'stock') {
    const price = prices.stocks[key.symbol]
    const rate = rateOf(data, a.currency.toUpperCase())
    return price && rate ? { currentValue: Math.round(quantity * price * rate) } : null
  }
  const price = prices.metals[key.symbol]
  const usd = rateOf(data, 'USD')
  if (!price || !usd) return null
  const ounces = a.unit === 'oz' ? quantity : quantity / TROY_OUNCE
  const metal = Math.round(ounces * price * usd)
  return a.class === 'mince' ? { currentValue: metal + Math.round(a.premium ?? 0), metalValue: metal } : { currentValue: metal }
}

/** Zapíše hodnoty aktiv podle cen (datum aktualizace = `date`). Beze změny vrátí stejná data. */
export function applyPrices(data: CashflowData, prices: Prices, date: string): CashflowData {
  let changed = false
  const assets = data.assets.map((a) => {
    const value = autoValue(data, a, prices)
    if (!value) return a
    if (a.currentValue === value.currentValue && a.metalValue === (value.metalValue ?? a.metalValue) && a.updatedAt === date) return a
    changed = true
    return { ...a, ...value, updatedAt: date }
  })
  return changed ? { ...data, assets } : data
}

export type FetchedRates = { date: string; rates: Record<string, number> }

/** Odpověď api.frankfurter.dev se základem EUR přepočtená na Kč za 1 jednotku měny. */
export function ecbRatesToCzk(json: unknown): FetchedRates | null {
  const body = json as { date?: unknown; rates?: Record<string, unknown> } | null
  const czk = body?.rates?.CZK
  if (typeof body?.date !== 'string' || typeof czk !== 'number' || czk <= 0) return null
  const rates: Record<string, number> = { EUR: round3(czk) }
  for (const [currency, value] of Object.entries(body.rates ?? {})) {
    if (currency !== 'CZK' && typeof value === 'number' && value > 0) rates[currency] = round3(czk / value)
  }
  return { date: body.date, rates }
}

/**
 * Zapíše kurzy ECB pro dané měny. Ručně zadaný kurz s novějším datem nechá být.
 * Když se nic nezmění, vrátí stejná data.
 */
export function applyRates(data: CashflowData, fetched: FetchedRates, currencies: string[]): CashflowData {
  const rates = { ...data.settings.rates }
  let changed = false
  for (const currency of currencies) {
    const rate = fetched.rates[currency]
    if (!rate) continue
    const old = rates[currency]
    if (old && old.source !== 'ecb' && old.date > fetched.date) continue
    if (old && old.source === 'ecb' && old.rate === rate && old.date === fetched.date) continue
    rates[currency] = { rate, date: fetched.date, source: 'ecb' }
    changed = true
  }
  return changed ? { ...data, settings: { ...data.settings, rates } } : data
}
