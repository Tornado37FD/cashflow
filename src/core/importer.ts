// Import plateb z výpisu do dat (SPEC.md, sekce 6). Čisté funkce bez UI.
//
// Import: přiřadit soubor k účtu, převést platby na transakce, vynechat ty, které už
// v datech jsou, výběry z bankomatu rovnou zařadit do Hotovosti (sekce 7) a zbytek roztřídit
// podle převodů a pravidel (sorting.ts). Co se nezařadí samo, čeká ve frontě k roztřídění.
import { sameAccountNumber, type BankFilePart, type BankRow } from './airbank.ts'
import { findCategory, importRange } from './calc.ts'
import { autoSort } from './sorting.ts'
import type { Account, CashflowData, Transaction } from './schema.ts'

/** Účty, ze kterých jde stáhnout výpis (hotovost ne). */
const bankAccounts = (data: CashflowData) => data.accounts.filter((a) => a.kind !== 'hotovost')

/** Účet, ke kterému soubor patří podle čísla účtu. */
export function matchAccount(data: CashflowData, part: BankFilePart): Account | undefined {
  return part.accountNumber ? bankAccounts(data).find((a) => sameAccountNumber(a.accountNumber, part.accountNumber)) : undefined
}

/**
 * Účty, ze kterých jde vybrat, když se soubor nepřiřadil sám: stejná měna a ještě bez čísla
 * účtu (účet s jiným číslem je jiný účet).
 */
export function candidateAccounts(data: CashflowData, part: BankFilePart): Account[] {
  return bankAccounts(data).filter((a) => a.currency === part.currency && (!a.accountNumber || !part.accountNumber || sameAccountNumber(a.accountNumber, part.accountNumber)))
}

/** Krátký stabilní otisk textu (cyrb53). */
function hash(text: string): string {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}

/**
 * Id transakce pro deduplikaci: účet + referenční číslo banky. Bez reference
 * datum, částka, protiúčet, protistrana a zpráva.
 */
export function transactionId(accountId: string, row: BankRow): string {
  const key = row.reference
    ? `${accountId}|ref|${row.reference}`
    : [accountId, row.date, row.amount, row.counterpartyAccount ?? '', row.counterparty ?? '', row.message ?? ''].join('|')
  return `ab-${hash(key)}`
}

const isAtmWithdrawal = (row: BankRow) =>
  row.amount < 0 && /bankomat|vyber hotovosti/.test((row.paymentType ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase())

/** Platba z výpisu jako transakce. Scope se řídí účtem, výběr z bankomatu = výdaj Hotovost. */
export function toTransaction(data: CashflowData, account: Account, row: BankRow, fileName: string): Transaction {
  const t: Transaction = {
    id: transactionId(account.id, row),
    date: row.date,
    amount: row.amount,
    currency: row.currency,
    accountId: account.id,
    scope: account.scope,
    type: row.amount < 0 ? 'vydaj' : 'prijem',
    source: 'airbank-csv',
    importFile: fileName,
  }
  if (row.counterparty) t.counterparty = row.counterparty
  if (row.counterpartyAccount) t.counterpartyAccount = row.counterpartyAccount
  if (row.message) t.message = row.message
  if (row.variableSymbol) t.variableSymbol = row.variableSymbol
  if (row.bankCategory) t.bankCategory = row.bankCategory
  if (isAtmWithdrawal(row)) t.category = findCategory(data.categories, 'hotovost')?.id ?? 'hotovost'
  return t
}

export type PartPreview = {
  fresh: Transaction[] // nové, nejnovější první
  duplicates: number // už jsou v datech (nebo dvakrát ve vybraných souborech)
  refresh: { id: string; bankCategory: string }[] // čekající platby, kterým se doplní nebo změní kategorie z Air Bank
  from?: string // nejstarší a nejnovější datum v souboru
  to?: string
}

/** Co by import části souboru udělal. `seen` = id už přidaná z dřívějších vybraných souborů. */
export function previewPart(data: CashflowData, part: BankFilePart, account: Account, seen = new Set<string>()): PartPreview {
  const existing = new Map(data.transactions.map((t) => [t.id, t]))
  const fresh: Transaction[] = []
  const refresh: PartPreview['refresh'] = []
  let duplicates = 0
  for (const row of part.rows) {
    const t = toTransaction(data, account, row, part.fileName)
    const old = existing.get(t.id)
    // Opakovaný import doplní kategorii z Air Bank jen platbám ve frontě, ručně roztříděné nemění.
    if (old && !old.category && t.bankCategory && t.bankCategory !== old.bankCategory) refresh.push({ id: t.id, bankCategory: t.bankCategory })
    if (old || seen.has(t.id)) {
      duplicates++
      continue
    }
    seen.add(t.id)
    fresh.push(t)
  }
  fresh.sort((a, b) => b.date.localeCompare(a.date))
  const dates = part.rows.map((r) => r.date).sort()
  return { fresh, duplicates, refresh, from: dates[0], to: dates.at(-1) }
}

export type ImportItem = { part: BankFilePart; account: Account }

export type ImportResult = {
  data: CashflowData
  added: number // nových plateb
  sorted: number // z toho zařazených samo (bankomat, převody mezi účty, kategorie z Air Bank)
  duplicates: number
  refreshed: number // čekajících plateb s doplněnou kategorií z Air Bank
}

/**
 * Uloží platby ze všech vybraných souborů. Účtu bez čísla doplní číslo ze souboru
 * (SPEC.md, sekce 8: čísla účtů se doplní při prvním importu). `date` = den importu ('RRRR-MM-DD').
 */
export function applyImport(data: CashflowData, items: ImportItem[], date: string): ImportResult {
  const seen = new Set<string>()
  const added: Transaction[] = []
  const refresh = new Map<string, string>()
  let duplicates = 0
  let accounts = data.accounts
  for (const { part, account } of items) {
    const preview = previewPart(data, part, account, seen)
    added.push(...preview.fresh)
    duplicates += preview.duplicates
    for (const r of preview.refresh) refresh.set(r.id, r.bankCategory)
    if (part.accountNumber && !account.accountNumber) {
      accounts = accounts.map((a) => (a.id === account.id ? { ...a, accountNumber: part.accountNumber } : a))
    }
  }
  added.sort((a, b) => a.date.localeCompare(b.date))
  // Třídí se až s doplněnými čísly účtů, ať se poznají převody i mezi právě nahranými soubory.
  const existing = data.transactions.map((t) => (refresh.has(t.id) ? { ...t, bankCategory: refresh.get(t.id) } : t))
  const { data: next } = autoSort({ ...data, accounts, transactions: [...existing, ...added] })
  const addedIds = new Set(added.map((t) => t.id))
  const sorted = next.transactions.filter((t) => addedIds.has(t.id) && t.category).length
  return {
    data: { ...next, lastImport: { date, added: added.length, sorted } },
    added: added.length,
    sorted,
    duplicates,
    refreshed: refresh.size,
  }
}

export type ImportStatus = {
  last?: CashflowData['lastImport'] // chybí u importů z dřívějška
  to: string // datum nejnovější platby z výpisu
  unsorted: number // čeká na roztřídění (všechny platby, ne jen z posledního importu)
}

/** Stav importu pro kartu na Přehledu, nebo null, když ještě nic naimportované není. */
export function importStatus(data: CashflowData): ImportStatus | null {
  const range = importRange(data)
  if (!range) return null
  return { last: data.lastImport, to: range.to, unsorted: data.transactions.filter((t) => !t.category).length }
}

export type ImportedAccount = { account: Account; count: number; last: string; unsorted: number }

/** Co už je naimportované: po účtech počet plateb, poslední datum a kolik čeká na roztřídění. */
export function importedSummary(data: CashflowData): ImportedAccount[] {
  const byAccount = new Map<string, ImportedAccount>()
  for (const t of data.transactions) {
    if (t.source !== 'airbank-csv') continue
    const account = data.accounts.find((a) => a.id === t.accountId)
    if (!account) continue
    const entry = byAccount.get(account.id) ?? { account, count: 0, last: '', unsorted: 0 }
    entry.count++
    if (t.date > entry.last) entry.last = t.date
    if (!t.category) entry.unsorted++
    byAccount.set(account.id, entry)
  }
  return [...byAccount.values()]
}
