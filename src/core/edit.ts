// Úpravy dat z formulářů. Čisté funkce: vrací nová data, původní nemění.
import { findCategory, inView, type View } from './calc.ts'
import type { Account, Asset, CashflowData, Scope, Transaction } from './schema.ts'

export type Collection = 'accounts' | 'assets' | 'liabilities' | 'reserves' | 'recurring' | 'transactions'
export type Item<K extends Collection> = CashflowData[K][number]

/** Krátké náhodné id, např. „ucet-3f9a1c2b“. */
export function newId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`
}

/** Místní datum jako 'RRRR-MM-DD'. */
export function isoDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** Přidá položku, nebo nahradí tu se stejným id. */
export function upsertItem<K extends Collection>(data: CashflowData, key: K, item: Item<K>): CashflowData {
  const list = data[key] as Item<K>[]
  const exists = list.some((x) => x.id === item.id)
  const next = exists ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item]
  return { ...data, [key]: next }
}

/**
 * Smaže položku. U aktiva zruší i odkazy závazků na něj, u ručního výdaje z hotovosti
 * smaže i jeho přesun z kategorie Hotovost.
 */
export function removeItem(data: CashflowData, key: Collection, id: string): CashflowData {
  const next: CashflowData = { ...data, [key]: (data[key] as { id: string }[]).filter((x) => x.id !== id) }
  if (key === 'assets') {
    next.liabilities = data.liabilities.map((l) => {
      if (l.linkedAssetId !== id) return l
      const unlinked = { ...l }
      delete unlinked.linkedAssetId
      return unlinked
    })
  }
  if (key === 'transactions') {
    next.transactions = next.transactions.filter((t) => t.id !== id + OFFSET_SUFFIX)
  }
  return next
}

/** Znaménko částky zůstane, jak bylo v datech (někdo píše výdaje záporně). Nová položka je kladná. */
export function keepSign(original: number | undefined, input: number): number {
  return original !== undefined && original < 0 ? -Math.abs(input) : Math.abs(input)
}

/** Měsíční cashflow aktiva podle skupiny: nosí = plus, bere = minus, jen roste = 0. */
export function assetMonthly(group: Asset['group'], input: number): number {
  if (group === 'nosi') return Math.abs(input)
  if (group === 'bere') return -Math.abs(input)
  return 0
}

// ---- Rychlé zadání (tlačítko +) a jednorázový výdaj z kalkulačky ----

/** Přesun z kategorie Hotovost má id hlavní transakce s touto příponou. */
export const OFFSET_SUFFIX = '-z-hotovosti'

export type QuickEntry = {
  kind: 'vydaj' | 'prijem'
  amount: number // kladné číslo
  categoryId: string
  date: string // 'RRRR-MM-DD'
  note?: string
  /** hotovost = tlačítko + (peníze už byly vybrané z bankomatu), ucet = jednorázový výdaj z kalkulačky */
  paidFrom: 'hotovost' | 'ucet'
  scope?: Scope // jinak podle kategorie
}

/** Účet „Hotovost CZK“ (peněženka). */
export const findCashAccount = (data: CashflowData) =>
  data.accounts.find((a) => a.kind === 'hotovost' && a.currency === 'CZK')

/**
 * Zapíše ruční transakci.
 * Výdaj z hotovosti se nepočítá dvakrát (SPEC.md, sekce 7): výběr z bankomatu už je výdaj „Hotovost“,
 * takže vedle výdaje ve zvolené kategorii vznikne stejně velký přesun, který výdaj „Hotovost“ sníží.
 * Když účet „Hotovost CZK“ chybí, založí se s nulovým zůstatkem.
 */
export function addQuickEntry(data: CashflowData, entry: QuickEntry, makeId: (prefix: string) => string = newId): CashflowData {
  const category = findCategory(data.categories, entry.categoryId)
  const scope: Scope = entry.scope ?? category?.scope ?? 'osobni'
  const amount = Math.abs(entry.amount)
  let accounts = data.accounts
  let account: Account | undefined

  if (entry.paidFrom === 'hotovost') {
    account = findCashAccount(data)
    if (!account) {
      account = { id: makeId('hotovost'), name: 'Hotovost CZK', scope: 'osobni', kind: 'hotovost', currency: 'CZK', balance: 0, updatedAt: null }
      accounts = [...accounts, account]
    }
  } else {
    const czk = data.accounts.filter((a) => a.currency === 'CZK' && (a.kind === 'bezny' || a.kind === 'sporici'))
    account = czk.find((a) => a.scope === scope) ?? czk[0]
  }

  const main: Transaction = {
    id: makeId('rucne'),
    date: entry.date,
    amount: entry.kind === 'vydaj' ? -amount : amount,
    currency: 'CZK',
    accountId: account?.id ?? '',
    category: category?.id ?? entry.categoryId,
    scope,
    type: entry.kind,
    source: 'rucne',
  }
  if (entry.note?.trim()) main.message = entry.note.trim()
  const transactions = [...data.transactions, main]

  if (entry.paidFrom === 'hotovost' && entry.kind === 'vydaj') {
    const cash = findCategory(data.categories, 'hotovost')
    transactions.push({
      id: main.id + OFFSET_SUFFIX,
      date: entry.date,
      amount, // kladně = snižuje výdaj Hotovost
      currency: 'CZK',
      accountId: main.accountId,
      category: cash?.id ?? 'hotovost',
      scope: cash?.scope ?? 'osobni',
      type: 'vydaj',
      source: 'rucne',
      message: `Přesunuto do: ${category?.name ?? entry.categoryId}`,
    })
  }
  return { ...data, accounts, transactions }
}

/** Ručně zadané transakce v měsíci ('RRRR-MM') bez technických přesunů, nejnovější první. */
export function manualEntries(data: CashflowData, month: string, view: View): Transaction[] {
  return data.transactions
    .filter((t) => t.source === 'rucne' && !t.id.endsWith(OFFSET_SUFFIX) && t.date.startsWith(month) && inView(view, t.scope))
    .sort((a, b) => b.date.localeCompare(a.date))
}
