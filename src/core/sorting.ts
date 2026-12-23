// Třídění plateb z výpisu do kategorií (SPEC.md, sekce 6). Čisté funkce bez UI.
//
// Kategorie zadává uživatel přímo v Air Bank, aplikace je bere ze sloupce „Kategorie plateb“
// (stejný název = automaticky, jinak settings.airbankCategoryMap). Pravidla třídění nejsou.
//
// Výdaje se zařadí samy: převod mezi vlastními účty (firma → osobní = Výběr z firmy, na investiční
// účet = Investice), výběr z bankomatu (core/importer.ts) a kategorie z Air Bank. Zbytek čeká ve
// frontě, seskupený podle protistrany. Příchozí platby se samy nezařadí nikdy: každá čeká ve frontě
// zvlášť s předvybraným návrhem (core/suggest.ts) a uživatel ji potvrdí.
//
// Scope platby se řídí účtem. Jen když uživatel vybere výdaj nebo příjem z druhého pohledu
// (např. firemní nákup zaplacený osobní kartou), přepne se scope podle kategorie.
import { sameAccountNumber } from './airbank.ts'
import { findCategory } from './calc.ts'
import type { Account, CashflowData, Category, Scope, Transaction } from './schema.ts'

export const normalize = (s: string) =>
  s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim()

const accountOf = (data: CashflowData, t: Transaction) => data.accounts.find((a) => a.id === t.accountId)

/** Scope účtu, ze kterého platba je (u ručně přepnuté platby se liší od t.scope). */
const accountScope = (data: CashflowData, t: Transaction): Scope => accountOf(data, t)?.scope ?? t.scope

/** Zařadí platbu do kategorie: nastaví kategorii, druh a případně scope (viz úvod souboru). */
export function categorize(t: Transaction, category: Category, ownScope: Scope = t.scope): Transaction {
  const type = category.kind === 'prijem' ? 'prijem' : category.kind === 'prevod' ? 'prevod' : 'vydaj'
  const scope = category.kind === 'prevod' ? ownScope : category.scope
  return { ...t, category: category.id, type, scope }
}

/** Vrátí platbu do fronty: bez kategorie, druh podle znaménka, scope podle účtu. */
export function uncategorize(t: Transaction, ownScope: Scope): Transaction {
  const next: Transaction = { ...t, type: t.amount < 0 ? 'vydaj' : 'prijem', scope: ownScope }
  delete next.category
  return next
}

/** Převod mezi vlastními účty? Vrátí id kategorie, jinak undefined. */
export function ownTransferCategory(data: CashflowData, t: Transaction): string | undefined {
  if (!t.counterpartyAccount) return undefined
  const from = accountOf(data, t)
  const other = data.accounts.find((a) => a.id !== t.accountId && sameAccountNumber(a.accountNumber, t.counterpartyAccount))
  if (!from || !other) return undefined
  const pair = (a: Account, b: Account) => (t.amount < 0 ? [a, b] : [b, a]) // [odkud, kam]
  const [source, target] = pair(from, other)
  if (source.scope === 'firma' && target.scope === 'osobni') return 'vyber-z-firmy'
  if (target.kind === 'investicni') return 'investice'
  return 'mezi-vlastnimi-ucty'
}

/** Kategorie pro „Kategorii plateb“ z Air Bank: podle airbankCategoryMap, jinak stejný název. */
export function bankCategoryFor(data: CashflowData, name: string | undefined): Category | undefined {
  if (!name?.trim()) return undefined
  const key = normalize(name)
  const mapped = Object.entries(data.settings.airbankCategoryMap).find(([k]) => normalize(k) === key)?.[1]
  if (mapped) return findCategory(data.categories, mapped)
  return data.categories.find((c) => normalize(c.name) === key)
}

/** Kategorie pro nezařazený výdaj podle převodů a kategorie z Air Bank. Příjmy nikdy (čekají na potvrzení). */
function autoCategory(data: CashflowData, t: Transaction): Category | undefined {
  if (t.amount >= 0) return undefined
  const transfer = ownTransferCategory(data, t)
  if (transfer) return findCategory(data.categories, transfer)
  return bankCategoryFor(data, t.bankCategory)
}

export type SortResult = { data: CashflowData; sorted: string[] } // sorted = id nově zařazených plateb

/** Zařadí, co jde samo. Platby, které už kategorii mají, nemění. */
export function autoSort(data: CashflowData): SortResult {
  const sorted: string[] = []
  const transactions = data.transactions.map((t) => {
    if (t.category) return t
    const category = autoCategory(data, t)
    if (!category) return t
    sorted.push(t.id)
    return categorize(t, category, accountScope(data, t))
  })
  return sorted.length === 0 ? { data, sorted } : { data: { ...data, transactions }, sorted }
}

// ---- Fronta k roztřídění ----

export type QueueReason = 'prichozi' | 'bez-kategorie' | 'nezname'

export const REASON_LABELS: Record<QueueReason, string> = {
  prichozi: 'příchozí platba',
  'bez-kategorie': 'bez kategorie v Air Bank',
  nezname: 'neznámá kategorie z Air Bank',
}

/** Proč platba čeká ve frontě: příchozí, výdaj bez kategorie v Air Bank, nebo s kategorií, kterou aplikace nezná. */
export function queueReason(data: CashflowData, t: Transaction): QueueReason {
  if (t.amount > 0) return 'prichozi'
  return t.bankCategory?.trim() && !bankCategoryFor(data, t.bankCategory) ? 'nezname' : 'bez-kategorie'
}

export type QueueSummary = {
  counts: Record<QueueReason, number>
  unknown: { name: string; count: number }[] // neznámé kategorie z Air Bank, nejčastější první
}

/** Souhrn fronty podle důvodu (nahoře ve frontě). */
export function queueSummary(data: CashflowData): QueueSummary {
  const counts: Record<QueueReason, number> = { prichozi: 0, 'bez-kategorie': 0, nezname: 0 }
  const unknown = new Map<string, { name: string; count: number }>()
  for (const t of data.transactions) {
    if (t.category) continue
    const reason = queueReason(data, t)
    counts[reason]++
    if (reason !== 'nezname' || !t.bankCategory) continue
    const name = t.bankCategory.trim()
    const entry = unknown.get(normalize(name)) ?? { name, count: 0 }
    entry.count++
    unknown.set(normalize(name), entry)
  }
  return { counts, unknown: [...unknown.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'cs')) }
}

export type SortGroup = {
  key: string
  title: string // protistrana, číslo protiúčtu, nebo popis platby
  scope: Scope // scope účtu
  currency: string
  incoming: boolean
  transactions: Transaction[] // nejnovější první
  total: number
}

/**
 * Nezařazené platby: výdaje seskupené podle protistrany (zvlášť osobní a firemní), nejčastější
 * nahoře, a pod nimi příchozí platby, každá zvlášť (potvrzuje se návrh, core/suggest.ts).
 */
export function unsortedGroups(data: CashflowData): SortGroup[] {
  const groups = new Map<string, SortGroup>()
  for (const t of data.transactions) {
    if (t.category) continue
    const scope = accountScope(data, t)
    const incoming = t.amount > 0
    const who = t.counterparty ?? t.counterpartyAccount
    const key = incoming ? `+|${t.id}` : [scope, '-', t.currency, who ? normalize(who) : `platba:${t.id}`].join('|')
    let group = groups.get(key)
    if (!group) {
      const title = who ?? t.message ?? (incoming ? 'Příchozí platba' : 'Odchozí platba')
      group = { key, title, scope, currency: t.currency, incoming, transactions: [], total: 0 }
      groups.set(key, group)
    }
    group.transactions.push(t)
    group.total = Math.round((group.total + t.amount) * 100) / 100
  }
  for (const g of groups.values()) g.transactions.sort((a, b) => b.date.localeCompare(a.date))
  return [...groups.values()].sort(
    (a, b) => Number(a.incoming) - Number(b.incoming) || b.transactions.length - a.transactions.length || Math.abs(b.total) - Math.abs(a.total),
  )
}

const KIND_ORDER: Record<Category['kind'], number> = { vydaj: 0, prijem: 0, rezerva: 1, prevod: 2 }

/**
 * Kategorie k výběru pro skupinu: hlavní (pohled účtu, podle směru platby a převody)
 * a ostatní (druhý pohled, nebo výdaj u příchozí platby – třeba vratka).
 */
export function groupCategories(data: CashflowData, group: SortGroup): { main: Category[]; other: Category[] } {
  const fits = (c: Category) =>
    c.kind === 'prevod' || (c.scope === group.scope && (group.incoming ? c.kind === 'prijem' : c.kind === 'vydaj' || c.kind === 'rezerva'))
  const sorted = [...data.categories].sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind])
  return { main: sorted.filter(fits), other: sorted.filter((c) => !fits(c)) }
}

export type Assignment = { data: CashflowData; changed: string[] }

/** Zařadí celou skupinu do kategorie. Vrací id změněných plateb (kvůli „Zpět“). */
export function assignGroup(data: CashflowData, group: SortGroup, categoryId: string): Assignment {
  const category = findCategory(data.categories, categoryId)
  if (!category) throw new Error('Kategorie neexistuje.')
  const ids = new Set(group.transactions.filter((t) => !t.category).map((t) => t.id))
  const transactions = data.transactions.map((t) => (ids.has(t.id) ? categorize(t, category, accountScope(data, t)) : t))
  return { data: { ...data, transactions }, changed: [...ids] }
}

/** Vrátí zařazení zpět: platby znovu do fronty. */
export function undoAssignment(data: CashflowData, changed: string[]): CashflowData {
  const ids = new Set(changed)
  return { ...data, transactions: data.transactions.map((t) => (ids.has(t.id) ? uncategorize(t, accountScope(data, t)) : t)) }
}

/**
 * Příchozí platba spolu s ostatními čekajícími příchozími od stejné protistrany (stejný pohled a měna),
 * ať jdou zařadit naráz. Nic se neukládá. Undefined, když jiné takové nejsou.
 */
export function sameCounterpartyGroup(data: CashflowData, group: SortGroup): SortGroup | undefined {
  const first = group.transactions[0]
  const who = (t: Transaction) => {
    const name = t.counterparty ?? t.counterpartyAccount
    return name ? normalize(name) : undefined
  }
  const key = first && group.incoming ? who(first) : undefined
  if (!key) return undefined
  const transactions = data.transactions
    .filter((t) => !t.category && t.amount > 0 && t.currency === group.currency && accountScope(data, t) === group.scope && who(t) === key)
    .sort((a, b) => b.date.localeCompare(a.date))
  if (transactions.length < 2) return undefined
  const total = Math.round(transactions.reduce((sum, t) => sum + t.amount, 0) * 100) / 100
  return { ...group, key: `${group.key}|naraz`, transactions, total }
}

/** Skupina rozdělená na jednotlivé platby, každá jde zařadit jinam. */
export function splitGroup(group: SortGroup): SortGroup[] {
  return group.transactions.map((t) => ({
    ...group,
    key: `${group.key}|${t.id}`,
    transactions: [t],
    total: t.amount,
  }))
}
