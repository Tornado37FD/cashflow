// Hledání opakovaných plateb ve výpisu (SPEC.md, sekce 6): stejná protistrana, částka ±10 %,
// interval zhruba měsíc nebo rok, aspoň 2 výskyty. Nabídnou se v Pravidelných platbách
// jako subskripce nebo pravidelná platba. Čisté funkce bez UI.
import { findCategory, importRange, nextDue } from './calc.ts'
import { isoDate } from './edit.ts'
import { rateOf } from './rates.ts'
import type { CashflowData, Recurring, Scope, Transaction } from './schema.ts'
import { normalize } from './sorting.ts'

export type Suggestion = {
  key: string // pohled + protistrana, podle něj si aplikace pamatuje „Skrýt“
  name: string // protistrana z poslední platby
  amount: number // poslední částka v Kč (EUR a USD přepočtené kurzem), kladně
  frequency: 'mesicne' | 'rocne'
  nextDate: string // příští platba odhadem (dnes nebo později)
  category?: string // kategorie poslední platby, když je roztříděná
  scope: Scope
  isSubscription: boolean // odhad: kategorie Předplatné
  count: number // kolikrát je ve výpisu
  last: string // datum poslední platby
}

// Rozmezí mezer mezi platbami ve dnech; „stale“ = jak dlouho po poslední platbě ještě běží.
const PERIODS = [
  { frequency: 'mesicne', min: 24, max: 38, stale: 45 },
  { frequency: 'rocne', min: 335, max: 395, stale: 400 },
] as const

// Výběry z bankomatu a převody mezi vlastními účty pravidelné platby nejsou.
const SKIPPED = ['hotovost', 'mezi-vlastnimi-ucty', 'vyber-z-firmy']

const TOLERANCE = 1.1 // ±10 %

const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000)
const close = (a: number, b: number) => Math.max(a, b) <= Math.min(a, b) * TOLERANCE

export const suggestionKey = (scope: Scope, who: string) => `${scope}|${normalize(who)}`

/** Odchozí platby z výpisu podle protistrany (v rámci osobní / firma). Cizí měna jen se zadaným kurzem. */
function byCounterparty(data: CashflowData): Map<string, Transaction[]> {
  const skipped = new Set(SKIPPED.map((ref) => findCategory(data.categories, ref)?.id ?? ref))
  const groups = new Map<string, Transaction[]>()
  for (const t of data.transactions) {
    if (t.source !== 'airbank-csv' || t.amount >= 0 || rateOf(data, t.currency) === null) continue
    if (t.category && skipped.has(t.category)) continue
    const who = t.counterparty ?? t.counterpartyAccount
    if (!who) continue
    const key = suggestionKey(t.scope, who)
    groups.set(key, [...(groups.get(key) ?? []), t])
  }
  return groups
}

/** Platby podobné částky: seřazené od nejmenší, nová skupina, když částka vyskočí o víc než 10 %. */
function byAmount(list: Transaction[]): Transaction[][] {
  const clusters: Transaction[][] = []
  for (const t of [...list].sort((a, b) => Math.abs(a.amount) - Math.abs(b.amount))) {
    const current = clusters.at(-1)
    if (current && close(Math.abs(current[0].amount), Math.abs(t.amount))) current.push(t)
    else clusters.push([t])
  }
  return clusters
}

/** Série platby, jestli je pravidelná: všechny mezery sedí na měsíc, nebo na rok. */
function periodOf(series: Transaction[]) {
  const gaps = series.slice(1).map((t, i) => days(series[i].date, t.date))
  return PERIODS.find((p) => gaps.every((g) => g >= p.min && g <= p.max))
}

/**
 * Už je v pravidelných platbách? Stejný název (jeden obsahuje druhý), nebo podobná částka
 * se stejnou frekvencí a kategorií (nájem zadaný ručně jako „Nájem“, ve výpisu jméno pronajímatele).
 */
function isKnown(data: CashflowData, s: Suggestion): boolean {
  const name = normalize(s.name)
  return data.recurring.some((r) => {
    if (r.scope !== s.scope) return false
    const own = normalize(r.name)
    if (own.length >= 3 && (name.includes(own) || own.includes(name))) return true
    const category = findCategory(data.categories, r.category)?.id ?? r.category
    return close(Math.abs(r.amount), s.amount) && r.frequency === s.frequency && (!s.category || category === s.category)
  })
}

const perMonth = (s: Pick<Suggestion, 'amount' | 'frequency'>) => (s.frequency === 'rocne' ? s.amount / 12 : s.amount)

/**
 * Opakované platby ve výpisu, které ještě nejsou v pravidelných platbách ani skryté.
 * U jedné protistrany se nabídne jen jedna (ta s nejvíc výskyty). Seřazené od nejdražší za měsíc.
 */
export function detectRecurring(data: CashflowData, today: Date): Suggestion[] {
  const range = importRange(data)
  if (!range) return []
  const dismissed = new Set(data.dismissedRecurring ?? [])
  const found: Suggestion[] = []
  for (const [key, list] of byCounterparty(data)) {
    if (dismissed.has(key)) continue
    let best: Suggestion | undefined
    for (const cluster of byAmount(list)) {
      if (cluster.length < 2) continue
      const series = [...cluster].sort((a, b) => a.date.localeCompare(b.date))
      const latest = series[series.length - 1]
      // Častý obchod (třeba potraviny) není předplatné: jiných plateb té protistrany
      // v době série smí být nanejvýš tolik jako plateb v sérii.
      const others = list.filter((t) => t.date >= series[0].date && t.date <= latest.date).length - series.length
      const period = periodOf(series)
      if (others > series.length || !period || days(latest.date, range.to) > period.stale) continue
      const category = latest.category ? (findCategory(data.categories, latest.category)?.id ?? latest.category) : undefined
      const suggestion: Suggestion = {
        key,
        name: latest.counterparty ?? latest.counterpartyAccount ?? key,
        amount: Math.round(Math.abs(latest.amount) * (rateOf(data, latest.currency) ?? 1) * 100) / 100,
        frequency: period.frequency,
        nextDate: isoDate(nextDue({ nextDate: latest.date, frequency: period.frequency }, today) ?? today),
        scope: latest.scope,
        isSubscription: category !== undefined && category === findCategory(data.categories, 'predplatne')?.id,
        count: series.length,
        last: latest.date,
      }
      if (category) suggestion.category = category
      if (!best || suggestion.count > best.count) best = suggestion
    }
    if (best && !isKnown(data, best)) found.push(best)
  }
  return found.sort((a, b) => perMonth(b) - perMonth(a))
}

/** Pravidelná platba z návrhu (před uložením ji jde ve formuláři upravit). */
export function suggestionToRecurring(s: Suggestion): Pick<Recurring, 'name' | 'amount' | 'frequency' | 'nextDate' | 'category' | 'scope' | 'isSubscription' | 'source'> {
  return {
    name: s.name,
    amount: s.amount,
    frequency: s.frequency,
    nextDate: s.nextDate,
    // Neroztříděná platba: odhad podle pohledu, ve formuláři jde změnit.
    category: s.category ?? (s.scope === 'firma' ? 'naklady-firmy' : 'predplatne'),
    scope: s.scope,
    isSubscription: s.isSubscription || (!s.category && s.scope === 'osobni'),
    source: 'detekovano',
  }
}

/** „Skrýt“: tahle protistrana se už nenabídne. */
export function dismissSuggestion(data: CashflowData, key: string): CashflowData {
  const dismissed = data.dismissedRecurring ?? []
  return dismissed.includes(key) ? data : { ...data, dismissedRecurring: [...dismissed, key] }
}
