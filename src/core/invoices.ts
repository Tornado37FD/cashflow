// Vystavené faktury (SPEC.md, sekce 6 – Vystavené faktury z Fakturoidu): import z exportu,
// párování s příchozími platbami a rezerva „DPH k odvodu“ podle DUZP: + DPH z faktur, − odpočet
// DPH z nákladů. Čisté funkce bez UI.
//
// syncInvoices se volá při každém uložení dat (App.tsx). Je idempotentní: u faktury i nákladu si
// pamatuje, o kolik změnil rezervu (vatReserved), a dorovná jen rozdíl. Tak sedí i opakovaný
// import, storno faktury nebo vrácení platby DPH do fronty k roztřídění.
import { findCategory, shiftMonth } from './calc.ts'
import { newId } from './edit.ts'
import { syncEnvelopes } from './envelopes.ts'
import { invoiceCzk } from './receivables.ts'
import type { CashflowData, Expense, Invoice, Reserve, Transaction } from './schema.ts'
import { normalize } from './sorting.ts'

const round2 = (n: number) => Math.round(n * 100) / 100

export type InvoiceImport = { data: CashflowData; added: number; updated: number }

/**
 * Uloží faktury z exportu: nové přidá, známé (podle čísla faktury) aktualizuje. Zaplacenou
 * fakturu, kterou aplikace spárovala s platbou, export bez úhrady nevrátí na „čeká“.
 * `vatFrom` = od kterého DUZP přičítat DPH do rezervy; uloží se jen poprvé.
 */
export function importInvoices(data: CashflowData, incoming: Invoice[], vatFrom?: string): InvoiceImport {
  const invoices = [...data.invoices]
  let added = 0
  let updated = 0
  for (const invoice of incoming) {
    const i = invoices.findIndex((x) => x.number === invoice.number)
    if (i < 0) {
      invoices.push(invoice)
      added++
      continue
    }
    const existing = invoices[i]
    const merged: Invoice = { ...existing, ...invoice, id: existing.id }
    if (invoice.status === 'ceka' && existing.status === 'zaplaceno') {
      merged.status = 'zaplaceno'
      if (existing.paidOn) merged.paidOn = existing.paidOn
    }
    if (JSON.stringify(merged) !== JSON.stringify(existing)) {
      invoices[i] = merged
      updated++
    }
  }
  const settings = data.settings.vatReserveFrom || !vatFrom ? data.settings : { ...data.settings, vatReserveFrom: vatFrom }
  return { data: { ...data, settings, invoices }, added, updated }
}

/**
 * Uloží náklady z exportu: nové přidá, známé (podle id z Fakturoidu) aktualizuje.
 * `vatFrom` = od kterého DUZP počítat DPH v rezervě; uloží se jen poprvé (jako u faktur).
 */
export function importExpenses(data: CashflowData, incoming: Expense[], vatFrom?: string): InvoiceImport {
  const expenses = [...data.expenses]
  let added = 0
  let updated = 0
  for (const expense of incoming) {
    const i = expenses.findIndex((x) => x.id === expense.id)
    if (i < 0) {
      expenses.push(expense)
      added++
      continue
    }
    const merged: Expense = { ...expenses[i], ...expense }
    if (JSON.stringify(merged) !== JSON.stringify(expenses[i])) {
      expenses[i] = merged
      updated++
    }
  }
  const settings = data.settings.vatReserveFrom || !vatFrom ? data.settings : { ...data.settings, vatReserveFrom: vatFrom }
  return { data: { ...data, settings, expenses }, added, updated }
}

/** Výchozí začátek pro DPH: první den minulého měsíce (DPH za něj se platí až teď do 25.). */
export function defaultVatFrom(today: string): string {
  return `${shiftMonth(today.slice(0, 7), -1)}-01`
}

// Právní forma a krátká slova se při porovnání jmen ignorují („Firma s.r.o.“ = „FIRMA SRO“).
const LEGAL = new Set(['sro', 'spol', 'gmbh', 'ltd', 'inc'])
const nameKey = (s: string) =>
  normalize(s)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !LEGAL.has(w))
    .join('')

/** Odběratel z faktury a protistrana z výpisu jsou nejspíš stejní. */
function sameParty(client: string, counterparty: string | undefined): boolean {
  const a = nameKey(client)
  const b = nameKey(counterparty ?? '')
  return a.length >= 3 && b.length >= 3 && (a.includes(b) || b.includes(a))
}

const symbol = (s: string | undefined) => (s ?? '').replace(/[^0-9]/g, '').replace(/^0+/, '')
const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000

/** Faktury bez platby k párování: napřed zaplacené ve Fakturoidu (datum úhrady je známé), pak čekající od nejstarší. */
function openInvoices(data: CashflowData): Invoice[] {
  return data.invoices
    .filter((i) => !i.paymentTransactionId && i.status !== 'stornovano')
    .sort((a, b) => Number(a.status !== 'zaplaceno') - Number(b.status !== 'zaplaceno') || a.issuedOn.localeCompare(b.issuedOn))
}

/**
 * Platba k faktuře: podle variabilního symbolu, jinak podle částky a protistrany (u čekající faktury
 * platba od data vystavení, u faktury zaplacené ve Fakturoidu platba ±3 dny od data úhrady).
 */
function paymentFor(invoice: Invoice, payments: Transaction[]): Transaction | undefined {
  const vs = symbol(invoice.variableSymbol)
  return (
    (vs ? payments.find((t) => symbol(t.variableSymbol) === vs) : undefined) ??
    payments.find(
      (t) =>
        t.currency === invoice.currency &&
        Math.abs(t.amount - invoice.total) < 0.01 &&
        sameParty(invoice.client, t.counterparty) &&
        (invoice.status === 'zaplaceno' && invoice.paidOn ? days(t.date, invoice.paidOn) <= 3 : t.date >= invoice.issuedOn),
    )
  )
}

const isFirmIncome = (data: CashflowData, t: Transaction) =>
  t.source === 'airbank-csv' && t.amount > 0 && data.accounts.some((a) => a.id === t.accountId && a.scope === 'firma')

/** Faktura, kterou příchozí platba nejspíš platí (návrh ve frontě k roztřídění, core/suggest.ts). */
export function invoiceForPayment(data: CashflowData, t: Transaction): Invoice | undefined {
  if (!isFirmIncome(data, t)) return undefined
  return openInvoices(data).find((i) => paymentFor(i, [t]))
}

/**
 * Spáruje faktury s platbami, které uživatel ve frontě potvrdil jako Fakturu (příchozí na
 * podnikatelský účet). Spárovaná faktura je zaplacená.
 */
export function pairPayments(input: CashflowData): CashflowData {
  const faktura = findCategory(input.categories, 'faktura')?.id
  if (!faktura) return input
  // Platba vrácená do fronty nebo přeřazená jinam (třeba „Zpět“) fakturu uvolní, ať jde znovu navrhnout.
  const category = new Map(input.transactions.map((t) => [t.id, t.category]))
  const released = (i: Invoice) => i.paymentTransactionId && category.has(i.paymentTransactionId) && category.get(i.paymentTransactionId) !== faktura
  const data = input.invoices.some(released) ? { ...input, invoices: input.invoices.map((i) => (released(i) ? { ...i, paymentTransactionId: null } : i)) } : input
  const claimed = new Set(data.invoices.map((i) => i.paymentTransactionId).filter(Boolean))
  const payments = data.transactions
    .filter((t) => t.category === faktura && isFirmIncome(data, t) && !claimed.has(t.id))
    .sort((a, b) => a.date.localeCompare(b.date))

  const used = new Set<string>() // id plateb
  const links = new Map<string, Transaction>() // id faktury → platba
  for (const invoice of openInvoices(data)) {
    const match = paymentFor(invoice, payments.filter((t) => !used.has(t.id)))
    if (!match) continue
    used.add(match.id)
    links.set(invoice.id, match)
  }
  if (links.size === 0) return data
  return {
    ...data,
    invoices: data.invoices.map((i) => {
      const t = links.get(i.id)
      return t ? { ...i, status: 'zaplaceno' as const, paidOn: i.paidOn ?? t.date, paymentTransactionId: t.id } : i
    }),
  }
}

/** Firemní rezerva na DPH (název obsahuje „DPH“). */
export function vatReserveOf(data: CashflowData): Reserve | undefined {
  return data.reserves.find((r) => r.scope === 'firma' && normalize(r.name).includes('dph'))
}

/**
 * Od kdy DPH ještě není zaplacené: 1. den měsíce poslední platby DPH z výpisu ('' = žádná platba).
 * DPH za měsíc i za čtvrtletí se platí do 25. dne následujícího měsíce, takže platba v prosinci
 * vyrovná všechno s DUZP do konce listopadu. (Zaplatí-li se až po termínu v dalším měsíci,
 * vyrovná omylem i ten.)
 */
export function vatSettledBefore(data: CashflowData): string {
  const vatCategory = findCategory(data.categories, 'dph')?.id ?? 'dph'
  let latest = ''
  for (const t of data.transactions) {
    if (t.source !== 'airbank-csv' || t.category !== vatCategory || t.amount === 0) continue
    const start = `${t.date.slice(0, 7)}-01`
    if (start > latest) latest = start
  }
  return latest
}

/**
 * Rezerva „DPH k odvodu“ = DPH z faktur − DPH k odpočtu z nákladů, obojí s DUZP od
 * settings.vatReserveFrom (bez stornovaných faktur), co ještě nevyrovnala platba DPH
 * (vatSettledBefore). Platba DPH tak z rezervy odečte celé období, ne zaplacenou částku: když
 * nějaký náklad ve Fakturoidu chybí, zbytek odpočtu se po platbě stejně vrátí do volných peněz.
 * Ručně zadaná část rezervy zůstane. Když rezerva chybí, založí se.
 */
export function syncVatReserve(data: CashflowData, makeId: (prefix: string) => string = newId): CashflowData {
  const from = data.settings.vatReserveFrom
  if (!from) return data
  const settledBefore = vatSettledBefore(data)
  let delta = 0
  let changed = false

  const invoices = data.invoices.map((i) => {
    const open = i.status !== 'stornovano' && i.taxableDate >= from && i.taxableDate >= settledBefore
    const target = open ? round2(invoiceCzk(data, i, i.vat)) : 0
    if (target === (i.vatReserved ?? 0)) return i
    delta += target - (i.vatReserved ?? 0)
    changed = true
    return { ...i, vatReserved: target }
  })
  const expenses = data.expenses.map((e) => {
    const open = e.taxableDate >= from && e.taxableDate >= settledBefore
    const target = open ? -round2(invoiceCzk(data, e, e.vat)) : 0
    if (target === (e.vatReserved ?? 0)) return e
    delta += target - (e.vatReserved ?? 0)
    changed = true
    return { ...e, vatReserved: target }
  })
  // Dřívější verze odečítala z rezervy zaplacenou částku (vatReserved u platby). Vrátit a smazat.
  const transactions = data.transactions.map((t) => {
    if (!t.vatReserved) return t
    delta -= t.vatReserved
    changed = true
    return { ...t, vatReserved: undefined }
  })
  if (!changed) return data

  delta = round2(delta)
  const reserve = vatReserveOf(data)
  const reserves =
    delta === 0
      ? data.reserves
      : reserve
        ? data.reserves.map((r) => (r.id === reserve.id ? { ...r, amount: round2(r.amount + delta) } : r))
        : [...data.reserves, { id: makeId('rezerva'), name: 'DPH k odvodu', scope: 'firma' as const, amount: delta }]
  return { ...data, invoices, expenses, transactions, reserves }
}

/**
 * Spárovat platby s fakturami, dorovnat rezervu DPH a obálky (core/envelopes.ts). Volá se před
 * každým uložením. S `today` se obálka na daně a odvody nastaví podle odhadu.
 */
export function syncInvoices(data: CashflowData, today?: Date): CashflowData {
  const synced = syncVatReserve(pairPayments(data))
  return syncEnvelopes(synced, vatReserveOf(synced)?.id, today)
}

export type InvoiceEffects = { paid: Invoice[]; vatChange: number; reserves: { name: string; change: number }[] }

/** Co se změnilo mezi dvěma stavy: nově spárované faktury, změna rezervy DPH a ostatních rezerv (obálky). */
export function invoiceEffects(before: CashflowData, after: CashflowData): InvoiceEffects {
  const linked = new Set(before.invoices.filter((i) => i.paymentTransactionId).map((i) => i.id))
  const vatId = vatReserveOf(after)?.id
  const reserves = after.reserves
    .filter((r) => r.id !== vatId)
    .map((r) => ({ name: r.name, change: round2(r.amount - (before.reserves.find((b) => b.id === r.id)?.amount ?? 0)) }))
    .filter((r) => r.change !== 0)
  return {
    paid: after.invoices.filter((i) => i.paymentTransactionId && !linked.has(i.id)),
    vatChange: round2((vatReserveOf(after)?.amount ?? 0) - (vatReserveOf(before)?.amount ?? 0)),
    reserves,
  }
}
