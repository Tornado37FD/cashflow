// Automatické kurzy a ceny aktiv (SPEC.md, sekce 9 – Ceny, fáze 3). Čisté funkce: co je potřeba
// stáhnout, jak číst odpovědi API a jak výsledek zapsat do dat. Samotné stahování je v data/market.ts.
//
// Kurzy: ECB přes api.frankfurter.dev (bez klíče, povoluje CORS). Kurzy ČNB z prohlížeče stáhnout
// nejdou, ECB se od nich liší o tisíciny. Ručně zadaný kurz platí, dokud ECB nevydá novější.
import type { CashflowData } from './schema.ts'

const round3 = (n: number) => Math.round(n * 1000) / 1000

/** Cizí měny, které data potřebují převádět na Kč (účty, platby, faktury, náklady), seřazené. */
export function neededCurrencies(data: CashflowData): string[] {
  const all = new Set<string>()
  const add = (currency: string | undefined) => {
    const c = currency?.toUpperCase()
    if (c && c !== 'CZK') all.add(c)
  }
  for (const a of data.accounts) add(a.currency)
  for (const t of data.transactions) add(t.currency)
  for (const i of data.invoices) add(i.currency)
  for (const e of data.expenses) add(e.currency)
  return [...all].sort()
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
