// Třídění plateb z výpisu do kategorií (SPEC.md, sekce 6). Čisté funkce bez UI.
//
// Samo se zařadí:
// 1. převody mezi vlastními účty podle čísla protiúčtu (firma → osobní = Výběr z firmy,
//    na investiční účet = Investice),
// 2. platby, na které sedí pravidlo (protistrana, zpráva nebo číslo protiúčtu obsahuje text),
// 3. platby, jejichž „Kategorie plateb“ z Air Bank se jmenuje stejně jako kategorie v aplikaci.
// Zbytek čeká ve frontě k roztřídění, seskupený podle protistrany. Ruční zařazení skupiny
// může rovnou vytvořit pravidlo („Pamatovat si pro …“).
//
// Scope platby se řídí účtem. Jen když uživatel vybere výdaj nebo příjem z druhého pohledu
// (např. firemní nákup zaplacený osobní kartou), přepne se scope podle kategorie.
import { sameAccountNumber } from './airbank.ts'
import { findCategory } from './calc.ts'
import { newId } from './edit.ts'
import type { Account, CashflowData, Category, Rule, Scope, Transaction } from './schema.ts'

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

const RULE_FIELD: Record<Rule['field'], (t: Transaction) => string | undefined> = {
  protistrana: (t) => t.counterparty,
  zprava: (t) => t.message,
  ucet: (t) => t.counterpartyAccount,
}

/** Sedí pravidlo na platbu? Bez ohledu na velikost písmen a diakritiku. */
export function ruleMatches(rule: Rule, t: Transaction): boolean {
  const value = RULE_FIELD[rule.field](t)
  if (!value || !rule.contains.trim()) return false
  if (rule.field === 'ucet' && sameAccountNumber(value, rule.contains)) return true
  return normalize(value).includes(normalize(rule.contains))
}

/** Pravidla v pořadí, v jakém se zkoušejí: ruční opravy před startovními, delší (přesnější) text dřív. */
function orderedRules(rules: Rule[]): Rule[] {
  return [...rules].sort((a, b) => Number(a.createdFrom === 'seed') - Number(b.createdFrom === 'seed') || b.contains.length - a.contains.length)
}

/** Kategorie pro nezařazenou platbu podle převodů, pravidel a kategorie z Air Bank, nebo undefined. */
function autoCategory(data: CashflowData, rules: Rule[], t: Transaction): Category | undefined {
  const transfer = ownTransferCategory(data, t)
  if (transfer) return findCategory(data.categories, transfer)
  const scope = accountScope(data, t)
  // Pravidlo platí jen pro účty stejného scope: obchod naučený na osobním účtu nezařadí firemní platbu.
  const rule = rules.find((r) => r.scope === scope && ruleMatches(r, t))
  if (rule) return findCategory(data.categories, rule.category)
  return categoryByName(data.categories, t.bankCategory)
}

/** Kategorie se stejným názvem (bez ohledu na velikost písmen a diakritiku), nebo undefined. */
export function categoryByName(categories: Category[], name: string | undefined): Category | undefined {
  if (!name?.trim()) return undefined
  return categories.find((c) => normalize(c.name) === normalize(name))
}

export type SortResult = { data: CashflowData; sorted: string[] } // sorted = id nově zařazených plateb

/** Zařadí, co jde samo. Platby, které už kategorii mají, nemění. */
export function autoSort(data: CashflowData): SortResult {
  const rules = orderedRules(data.rules)
  const sorted: string[] = []
  const transactions = data.transactions.map((t) => {
    if (t.category) return t
    const category = autoCategory(data, rules, t)
    if (!category) return t
    sorted.push(t.id)
    return categorize(t, category, accountScope(data, t))
  })
  return sorted.length === 0 ? { data, sorted } : { data: { ...data, transactions }, sorted }
}

// ---- Fronta k roztřídění ----

export type SortGroup = {
  key: string
  title: string // protistrana, číslo protiúčtu, nebo popis platby
  ruleField?: 'protistrana' | 'ucet' // podle čeho jde pravidlo vytvořit
  ruleText?: string
  scope: Scope // scope účtu
  currency: string
  incoming: boolean
  transactions: Transaction[] // nejnovější první
  total: number
}

/**
 * Nezařazené platby seskupené podle protistrany (zvlášť příchozí a odchozí, osobní a firemní),
 * nejčastější nahoře – nejdřív se vyplatí roztřídit ty.
 */
export function unsortedGroups(data: CashflowData): SortGroup[] {
  const groups = new Map<string, SortGroup>()
  for (const t of data.transactions) {
    if (t.category) continue
    const scope = accountScope(data, t)
    const incoming = t.amount > 0
    const ruleField = t.counterparty ? 'protistrana' : t.counterpartyAccount ? 'ucet' : undefined
    const ruleText = t.counterparty ?? t.counterpartyAccount
    const who = ruleText ? normalize(ruleText) : `platba:${t.id}`
    const key = [scope, incoming ? '+' : '-', t.currency, who].join('|')
    let group = groups.get(key)
    if (!group) {
      const title = ruleText ?? t.message ?? (incoming ? 'Příchozí platba' : 'Odchozí platba')
      group = { key, title, ruleField, ruleText, scope, currency: t.currency, incoming, transactions: [], total: 0 }
      groups.set(key, group)
    }
    group.transactions.push(t)
    group.total = Math.round((group.total + t.amount) * 100) / 100
  }
  for (const g of groups.values()) g.transactions.sort((a, b) => b.date.localeCompare(a.date))
  return [...groups.values()].sort((a, b) => b.transactions.length - a.transactions.length || Math.abs(b.total) - Math.abs(a.total))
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

export type Assignment = { data: CashflowData; changed: string[]; ruleId?: string }

/**
 * Zařadí celou skupinu do kategorie. S `remember` vznikne pravidlo a hned se použije
 * i na další nezařazené platby. Vrací id změněných plateb (kvůli „Zpět“).
 */
export function assignGroup(
  data: CashflowData,
  group: SortGroup,
  categoryId: string,
  remember?: { field: Rule['field']; contains: string },
  makeId: (prefix: string) => string = newId,
): Assignment {
  const category = findCategory(data.categories, categoryId)
  if (!category) throw new Error('Kategorie neexistuje.')
  const ids = new Set(group.transactions.map((t) => t.id))
  let next: CashflowData = {
    ...data,
    transactions: data.transactions.map((t) => (ids.has(t.id) && !t.category ? categorize(t, category, accountScope(data, t)) : t)),
  }
  const changed = [...ids]
  let ruleId: string | undefined
  if (remember && remember.contains.trim()) {
    ruleId = makeId('pravidlo')
    const rule: Rule = { id: ruleId, field: remember.field, contains: remember.contains.trim(), category: category.id, scope: group.scope, createdFrom: 'oprava' }
    next = { ...next, rules: [...next.rules, rule] }
    const sorted = autoSort(next)
    next = sorted.data
    changed.push(...sorted.sorted)
  }
  return { data: next, changed, ruleId }
}

/** Vrátí zařazení zpět: platby znovu do fronty, pravidlo pryč. */
export function undoAssignment(data: CashflowData, changed: string[], ruleId?: string): CashflowData {
  const ids = new Set(changed)
  return {
    ...data,
    transactions: data.transactions.map((t) => (ids.has(t.id) ? uncategorize(t, accountScope(data, t)) : t)),
    rules: ruleId ? data.rules.filter((r) => r.id !== ruleId) : data.rules,
  }
}

/** Skupina rozdělená na jednotlivé platby, každá jde zařadit jinam (bez pravidla). */
export function splitGroup(group: SortGroup): SortGroup[] {
  return group.transactions.map((t) => ({
    ...group,
    key: `${group.key}|${t.id}`,
    ruleField: undefined,
    ruleText: undefined,
    transactions: [t],
    total: t.amount,
  }))
}

/** Platby, které pravidlo zařadilo: sedí na ně a mají jeho kategorii. */
export function ruleTransactions(data: CashflowData, rule: Rule): Transaction[] {
  const category = findCategory(data.categories, rule.category)?.id
  return data.transactions.filter((t) => t.category === category && accountScope(data, t) === rule.scope && ruleMatches(rule, t))
}

/** Zapomene pravidlo a jeho platby vrátí k roztřídění. */
export function forgetRule(data: CashflowData, ruleId: string): CashflowData {
  const rule = data.rules.find((r) => r.id === ruleId)
  if (!rule) return data
  const ids = new Set(ruleTransactions(data, rule).map((t) => t.id))
  return {
    ...data,
    rules: data.rules.filter((r) => r.id !== ruleId),
    transactions: data.transactions.map((t) => (ids.has(t.id) ? uncategorize(t, accountScope(data, t)) : t)),
  }
}
