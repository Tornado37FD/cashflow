// Výpočty pro Přehled a kalkulačku (SPEC.md, sekce 4). Čisté funkce bez UI, všechno v Kč.
//
// Dokud není výpis z banky za poslední celý měsíc, berou se měsíční příjmy a výdaje z aktivních
// pravidelných plateb (plán). Pak ze skutečných plateb (actualMonth, overview).
// Aktiva a závazky vstupují jen do čistého jmění a pasivního příjmu.
// Účty a platby v EUR a USD se přepočtou ručně zadaným kurzem (rates.ts). Bez kurzu se nezapočítají.
import { rateOf } from './rates.ts'
import { receivablesTotal } from './receivables.ts'
import type { Account, CashflowData, Category, Recurring, Scope, Transaction } from './schema.ts'

export type View = 'osobni' | 'firma' | 'vse'

// Které platby a zůstatky patří do kterého pohledu.
// Osobní příjem zahrnuje i firemní příjem po odečtení obálek (DPH, daně, rezerva).
const INCOME_SCOPES: Record<View, Scope[]> = { osobni: ['osobni', 'firma'], firma: ['firma'], vse: ['osobni', 'firma'] }
const OWN_SCOPES: Record<View, Scope[]> = { osobni: ['osobni'], firma: ['firma'], vse: ['osobni', 'firma'] }

/** Patří položka s tímto scope do pohledu? (Osobní = jen osobní, Firma = jen firemní, Vše = obojí.) */
export const inView = (view: View, scope: Scope) => OWN_SCOPES[view].includes(scope)

const PER_MONTH: Record<Recurring['frequency'], number> = {
  mesicne: 1,
  ctvrtletne: 1 / 3,
  rocne: 1 / 12,
  tydne: 52 / 12,
}

/** Pravidelná platba přepočtená na měsíc (vždy kladné číslo). */
export function monthlyAmount(r: Pick<Recurring, 'amount' | 'frequency'>): number {
  return Math.abs(r.amount) * PER_MONTH[r.frequency]
}

const normalize = (s: string) =>
  s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim()

/** Kategorie podle id, nebo podle názvu (bez ohledu na velikost písmen a diakritiku). */
export function findCategory(categories: Category[], ref: string): Category | undefined {
  return categories.find((c) => c.id === ref) ?? categories.find((c) => normalize(c.name) === normalize(ref))
}

/** Druh pravidelné platby podle její kategorie. Neznámá kategorie se bere jako výdaj (opatrnější odhad). */
export function recurringKind(data: CashflowData, r: Recurring): Category['kind'] {
  return findCategory(data.categories, r.category)?.kind ?? 'vydaj'
}

/** Procento obálky jako podíl: 15 i 0,15 → 0,15. */
export const toFraction = (percent: number) => (percent >= 1 ? percent / 100 : percent)

/** Součet obálek z firemního příjmu jako podíl (0,21 + 0,15 + 0,10 → 0,46). */
export function envelopeShare(data: CashflowData): number {
  return data.settings.envelopes.reduce((sum, e) => sum + toFraction(e.percent), 0)
}

export type MonthlyCashflow = {
  income: number // všechny započtené příjmy
  envelopes: number // odečteno z firemního příjmu do obálek
  expenses: number // spotřební výdaje
  free: number // volné cashflow = income − envelopes − expenses
}

/** Volné cashflow na měsíc podle pravidelných plateb. Převody a platby z rezerv se nepočítají. */
export function plannedCashflow(data: CashflowData, view: View): MonthlyCashflow {
  let incomePersonal = 0
  let incomeBusiness = 0
  let expenses = 0
  for (const r of data.recurring) {
    if (!r.active) continue
    const kind = recurringKind(data, r)
    if (kind === 'prijem' && INCOME_SCOPES[view].includes(r.scope)) {
      if (r.scope === 'firma') incomeBusiness += monthlyAmount(r)
      else incomePersonal += monthlyAmount(r)
    } else if (kind === 'vydaj' && OWN_SCOPES[view].includes(r.scope)) {
      expenses += monthlyAmount(r)
    }
  }
  const income = incomePersonal + incomeBusiness
  const envelopes = incomeBusiness * envelopeShare(data)
  return { income, envelopes, expenses, free: income - envelopes - expenses }
}

/**
 * Pasivní příjem po dani (`settings.passiveTaxRate`, SPEC.md sekce 4). Úroky z účtů chodí už po
 * srážkové dani, kategorie „Úroky a odměny“ se proto nesnižuje. Ostatní pasivní příjmy (dividendy,
 * nájem) a cashflow aktiv, která „nosí“ (bez kategorie), ano.
 */
export function passiveAfterTax(data: CashflowData, amount: number, categoryId?: string): number {
  const interest = findCategory(data.categories, 'uroky-a-odmeny')?.id
  if (categoryId !== undefined && categoryId === interest) return amount
  return amount * (1 - data.settings.passiveTaxRate)
}

/** Pasivní příjem na měsíc po dani: pravidelné příjmy v pasivních kategoriích + aktiva, která „nosí“. */
export function passiveIncome(data: CashflowData, view: View): number {
  let total = 0
  for (const r of data.recurring) {
    if (!r.active || !INCOME_SCOPES[view].includes(r.scope)) continue
    const category = findCategory(data.categories, r.category)
    if (category?.kind === 'prijem' && category.passive) total += passiveAfterTax(data, monthlyAmount(r), category.id)
  }
  return total + carryingAssets(data, view)
}

/** Měsíční cashflow aktiv, která „nosí“, po dani. Aktiva nemají osobní/firma – patří k osobnímu pohledu. */
function carryingAssets(data: CashflowData, view: View): number {
  if (view === 'firma') return 0
  return passiveAfterTax(data, data.assets.reduce((total, a) => (a.group === 'nosi' && a.monthlyCashflow > 0 ? total + a.monthlyCashflow : total), 0))
}

/** Zůstatek účtu v Kč, null když chybí kurz. */
const balanceCzk = (data: CashflowData, a: Account) => {
  const rate = rateOf(data, a.currency)
  return rate === null ? null : a.balance * rate
}
const accountsIn = (data: CashflowData, view: View) => data.accounts.filter((a) => OWN_SCOPES[view].includes(a.scope))
const sum = (values: number[]) => values.reduce((total, v) => total + v, 0)

export type NetWorth = {
  value: number
  assets: number
  accounts: number
  receivables: number // nezaplacené vystavené faktury (jen Firma a Vše)
  liabilities: number
  obligations: number // rezervy na DPH a daně
  foreignAccounts: Account[] // nezapočtené účty v cizí měně (chybí kurz)
}

/**
 * Čisté jmění = aktiva + zůstatky účtů + nezaplacené vystavené faktury − závazky − rezervy na DPH a daně.
 * Jako DPH a daně se berou firemní rezervy. Osobní rezerva (finanční polštář) jsou pořád tvoje peníze.
 */
export function netWorth(data: CashflowData, view: View): NetWorth {
  const accounts = accountsIn(data, view)
  const assets = view === 'firma' ? 0 : sum(data.assets.map((a) => a.currentValue))
  const liabilities = view === 'firma' ? 0 : sum(data.liabilities.map((l) => l.principal))
  const balances = sum(accounts.map((a) => balanceCzk(data, a) ?? 0))
  const obligations = view === 'osobni' ? 0 : sum(data.reserves.filter((r) => r.scope === 'firma').map((r) => r.amount))
  const receivables = view === 'osobni' ? 0 : receivablesTotal(data)
  return {
    value: assets + balances + receivables - liabilities - obligations,
    assets,
    accounts: balances,
    receivables,
    liabilities,
    obligations,
    foreignAccounts: accounts.filter((a) => balanceCzk(data, a) === null),
  }
}

// ---- Data ----

/** 'RRRR-MM-DD' → místní půlnoc, nebo null. */
export function parseLocalDate(value: string | null | undefined): Date | null {
  const match = value ? /^(\d{4})-(\d{2})-(\d{2})/.exec(value) : null
  if (!match) return null
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return Number.isNaN(date.getTime()) ? null : date
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
const endOfMonth = (d: Date) => new Date(d.getFullYear(), d.getMonth() + 1, 0)

function addMonths(date: Date, months: number): Date {
  const target = new Date(date.getFullYear(), date.getMonth() + months, 1)
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()
  target.setDate(Math.min(date.getDate(), lastDay))
  return target
}

function nextOccurrence(date: Date, frequency: Recurring['frequency']): Date {
  switch (frequency) {
    case 'tydne':
      return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 7)
    case 'mesicne':
      return addMonths(date, 1)
    case 'ctvrtletne':
      return addMonths(date, 3)
    case 'rocne':
      return addMonths(date, 12)
  }
}

/**
 * Kolik z platby ještě odejde do konce měsíce.
 * Prošlé datum se posune o frekvenci dopředu. Měsíční platba bez data se počítá celá (opatrnější odhad),
 * ostatní platby bez data se nepočítají.
 */
export function remainingThisMonth(r: Recurring, today: Date): number {
  const from = startOfDay(today)
  const until = endOfMonth(from)
  let date = parseLocalDate(r.nextDate)
  if (!date) return r.frequency === 'mesicne' ? Math.abs(r.amount) : 0
  while (date < from) date = nextOccurrence(date, r.frequency)
  let count = 0
  while (date <= until) {
    count++
    date = nextOccurrence(date, r.frequency)
  }
  return count * Math.abs(r.amount)
}

/** Datum příští platby (dnes nebo později). Prošlé datum se posune o frekvenci, bez data null. */
export function nextDue(r: Pick<Recurring, 'nextDate' | 'frequency'>, today: Date): Date | null {
  let date = parseLocalDate(r.nextDate)
  if (!date) return null
  const from = startOfDay(today)
  while (date < from) date = nextOccurrence(date, r.frequency)
  return date
}

export type FreeMoney = { value: number; liquid: number; reserves: number; upcoming: number }

/**
 * Volné peníze = zůstatky účtů (EUR a USD přepočtené kurzem) − rezervy − pravidelné platby, které ještě do konce měsíce odejdou.
 * Investiční účet se nepočítá – peníze v akciích nejsou k utracení (do čistého jmění patří).
 * Mezi platby patří výdaje i převody (např. pravidelná investice), ne platby hrazené z rezerv.
 */
export function freeMoney(data: CashflowData, view: View, today: Date): FreeMoney {
  const spendable = accountsIn(data, view).filter((a) => a.kind !== 'investicni')
  const liquid = sum(spendable.map((a) => balanceCzk(data, a) ?? 0))
  const reserves = sum(data.reserves.filter((r) => OWN_SCOPES[view].includes(r.scope)).map((r) => r.amount))
  let upcoming = 0
  for (const r of data.recurring) {
    if (!r.active || !OWN_SCOPES[view].includes(r.scope)) continue
    const kind = recurringKind(data, r)
    if (kind === 'vydaj' || kind === 'prevod') upcoming += remainingThisMonth(r, today)
  }
  return { value: liquid - reserves - upcoming, liquid, reserves, upcoming }
}

// ---- Skutečnost z výpisu (F2) ----

const pad2 = (n: number) => String(n).padStart(2, '0')
const monthKey = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`

/** Měsíc 'RRRR-MM' posunutý o `n` měsíců. */
export function shiftMonth(month: string, n: number): string {
  const [year, m] = month.split('-').map(Number)
  return monthKey(new Date(year, m - 1 + n, 1))
}

/** Poslední den měsíce jako 'RRRR-MM-DD'. */
export function monthEnd(month: string): string {
  const [year, m] = month.split('-').map(Number)
  return `${month}-${pad2(new Date(year, m, 0).getDate())}`
}

/** Od kdy do kdy sahají platby z výpisu, nebo null, když ještě nic naimportované není. */
export function importRange(data: CashflowData): { from: string; to: string } | null {
  let from = ''
  let to = ''
  for (const t of data.transactions) {
    if (t.source !== 'airbank-csv') continue
    if (!from || t.date < from) from = t.date
    if (t.date > to) to = t.date
  }
  return from ? { from, to } : null
}

export type ActualMonth = MonthlyCashflow & {
  month: string
  passive: number // příjmy v pasivních kategoriích, po dani
  unsorted: number // započtené platby bez kategorie (podle znaménka)
  foreign: number // nezapočtené platby v cizí měně (chybí kurz)
}

/** Platba v měsíci a jak vstupuje do volného cashflow (actualMonth a detail na Přehledu). */
export type MonthEntry = {
  t: Transaction
  czk: number // částka v Kč se znaménkem jako ve výpisu (bez kurzu 0)
  category?: Category
  counts: 'prijem' | 'vydaj' | null // null = nepočítá se
  skip?: 'rucne' | 'kurz' // ruční výdaj z účtu, nebo cizí měna bez kurzu
}

/**
 * Platby za měsíc ('RRRR-MM') v pohledu a jak se počítají (SPEC.md, sekce 4).
 *
 * Počítají se platby z výpisu, dorovnání hotovosti a ruční zápisy z hotovosti. Ruční výdaj z účtu
 * (z kalkulačky) ne: skutečná platba přijde s výpisem a počítala by se dvakrát.
 * Převody, investice a platby z rezerv (DPH, daně) se nepočítají, kromě výběru z firmy
 * v pohledu Osobní (příchozí strana je osobní příjem). Neroztříděná platba se počítá podle
 * znaménka jako příjem nebo výdaj.
 */
export function monthEntries(data: CashflowData, view: View, month: string): MonthEntry[] {
  const cashAccounts = new Set(data.accounts.filter((a) => a.kind === 'hotovost').map((a) => a.id))
  const withdrawal = findCategory(data.categories, 'vyber-z-firmy')?.id
  const entries: MonthEntry[] = []
  for (const t of data.transactions) {
    if (!t.date.startsWith(month) || !inView(view, t.scope)) continue
    const rate = rateOf(data, t.currency)
    const category = t.category ? findCategory(data.categories, t.category) : undefined
    const entry: MonthEntry = { t, czk: rate === null ? 0 : t.amount * rate, counts: null }
    if (category) entry.category = category
    if (t.source === 'rucne' && !cashAccounts.has(t.accountId)) entry.skip = 'rucne'
    else if (rate === null) entry.skip = 'kurz'
    else {
      const kind = category?.kind ?? t.type
      if (kind === 'prijem' || kind === 'vydaj') entry.counts = kind
      else if (kind === 'prevod' && view === 'osobni' && withdrawal && category?.id === withdrawal && entry.czk > 0) entry.counts = 'prijem'
    }
    entries.push(entry)
  }
  return entries
}

/**
 * Skutečné cashflow za měsíc ('RRRR-MM') z plateb (které se počítají, viz monthEntries).
 * - Osobní: osobní příjmy + výběry z firmy (příchozí strana) − osobní výdaje.
 * - Firma: firemní příjmy po odečtení obálek − firemní náklady. Výběr z firmy není náklad.
 * - Vše: výběr z firmy se vyruší, firemní příjmy po obálkách + osobní příjmy − všechny výdaje.
 * Vratka ve výdajové kategorii výdaj sníží.
 */
export function actualMonth(data: CashflowData, view: View, month: string): ActualMonth {
  let incomePersonal = 0
  let incomeBusiness = 0
  let expenses = 0
  let passive = 0
  let unsorted = 0
  let foreign = 0
  for (const e of monthEntries(data, view, month)) {
    if (e.skip === 'rucne') continue
    if (e.skip === 'kurz') {
      foreign++
      continue
    }
    if (!e.t.category) unsorted++
    if (e.counts === 'prijem') {
      if (e.t.scope === 'firma') incomeBusiness += e.czk
      else incomePersonal += e.czk
      if (e.category?.passive) passive += passiveAfterTax(data, e.czk, e.category.id)
    } else if (e.counts === 'vydaj') {
      expenses -= e.czk
    }
  }
  const income = incomePersonal + incomeBusiness
  const envelopes = Math.max(incomeBusiness, 0) * envelopeShare(data)
  return { month, income, envelopes, expenses, free: income - envelopes - expenses, passive, unsorted, foreign }
}

/** Z čeho Přehled počítá: plán z pravidelných plateb, nebo skutečnost z výpisu. */
export type Basis =
  | { kind: 'plan'; missingMonth?: string } // missingMonth = výpis už je, jen ne za poslední celý měsíc
  | {
      kind: 'vypis'
      month: string // poslední celý měsíc
      months: number // z kolika měsíců je průměr výdajů a pasivního příjmu (1–3)
      partialFrom?: string // výpis za měsíc začíná až tímto dnem
      partialTo?: string // výpis za měsíc končí už tímto dnem
      unsorted: number
      foreign: number
    }

export type Overview = {
  cashflow: MonthlyCashflow
  passive: number
  expenses: number // průměrné měsíční výdaje: z výpisu za 3 měsíce, jinak plán
  freedom: number | null // podíl (1 = 100 %), null když nejsou výdaje
  netWorth: NetWorth
  freeMoney: FreeMoney
  reserveMonths: number | null
  basis: Basis
}

const average = (values: number[]) => sum(values) / values.length

/**
 * Všechno pro Přehled najednou.
 *
 * Když výpis sahá do posledního celého měsíce: volné cashflow za ten měsíc, finanční svoboda
 * a rezerva z průměru posledních 3 celých měsíců s výpisem. Měsíc, ve kterém výpis začíná
 * až v průběhu, se do průměru nebere, pokud jsou i jiné. Jinak plán z pravidelných plateb.
 */
export function overview(data: CashflowData, view: View, today: Date): Overview {
  const money = freeMoney(data, view, today)
  const range = importRange(data)
  const last = shiftMonth(monthKey(today), -1)
  const covered = (m: string) => range !== null && range.from.slice(0, 7) <= m && m <= range.to.slice(0, 7)

  let cashflow: MonthlyCashflow
  let passive: number
  let expenses: number
  let basis: Basis
  if (range && covered(last)) {
    const candidates = [last, shiftMonth(last, -1), shiftMonth(last, -2)].filter(covered)
    const whole = candidates.filter((m) => range.from <= `${m}-01`)
    const months = (whole.length > 0 ? whole : candidates).map((m) => actualMonth(data, view, m))
    const current = actualMonth(data, view, last)
    cashflow = current
    expenses = average(months.map((m) => m.expenses))
    passive = average(months.map((m) => m.passive)) + carryingAssets(data, view)
    basis = {
      kind: 'vypis',
      month: last,
      months: months.length,
      partialFrom: range.from > `${last}-01` ? range.from : undefined,
      partialTo: range.to < monthEnd(last) ? range.to : undefined,
      unsorted: current.unsorted,
      foreign: current.foreign,
    }
  } else {
    cashflow = plannedCashflow(data, view)
    passive = passiveIncome(data, view)
    expenses = cashflow.expenses
    basis = range ? { kind: 'plan', missingMonth: last } : { kind: 'plan' }
  }

  const hasExpenses = expenses > 0
  return {
    cashflow,
    passive,
    expenses,
    freedom: hasExpenses ? passive / expenses : null,
    netWorth: netWorth(data, view),
    freeMoney: money,
    reserveMonths: hasExpenses ? money.value / expenses : null,
    basis,
  }
}

// ---- Kalkulačka „Můžu si to dovolit?“ ----

export type Tone = 'ok' | 'warn' | 'bad'
export type Verdict = { label: string; tone: Tone }

export type RecurringImpact = {
  monthly: number
  yearly: number
  newCashflow: number
  share: number | null // podíl z volného cashflow
  newFreedom: number | null
  verdict: Verdict
}

/** Nová pravidelná platba (měsíčně, nebo ročně → /12). */
export function recurringImpact(input: {
  amount: number
  period: 'mesicne' | 'rocne'
  freeCashflow: number
  passive: number
  expenses: number
}): RecurringImpact {
  const monthly = input.period === 'rocne' ? input.amount / 12 : input.amount
  const share = input.freeCashflow > 0 ? monthly / input.freeCashflow : null
  const newExpenses = input.expenses + monthly
  let verdict: Verdict
  if (share === null) verdict = { label: 'Nedává smysl', tone: 'bad' }
  else if (share < 0.03) verdict = { label: 'V pohodě', tone: 'ok' }
  else if (share < 0.1) verdict = { label: 'Zvaž to', tone: 'warn' }
  else verdict = { label: 'Zatíží ti cashflow', tone: 'bad' }
  return {
    monthly,
    yearly: monthly * 12,
    newCashflow: input.freeCashflow - monthly,
    share,
    newFreedom: newExpenses > 0 ? input.passive / newExpenses : null,
    verdict,
  }
}

export type OneOffImpact = { months: number | null; reserveAfter: number; verdict: Verdict }

/** Jednorázový nákup: kolik měsíců volného cashflow sní a kolik zbude volných peněz. */
export function oneOffImpact(input: { amount: number; freeCashflow: number; freeMoney: number }): OneOffImpact {
  const months = input.freeCashflow > 0 ? input.amount / input.freeCashflow : null
  let verdict: Verdict
  if (months !== null && months <= 1) verdict = { label: 'Vejde se do jednoho měsíce', tone: 'ok' }
  else if (months !== null && months <= 3) verdict = { label: 'Vejde se do tří měsíců', tone: 'warn' }
  else verdict = { label: 'Sáhne na rezervu', tone: 'bad' }
  return { months, reserveAfter: input.freeMoney - input.amount, verdict }
}

/** Kolik by částka udělala za `years` let při výnosu `rate` (orientační předpoklad). */
export function futureValue(input: { amount: number; kind: 'jednorazove' | 'mesicne'; rate: number; years?: number }): number {
  const years = input.years ?? 10
  if (input.kind === 'jednorazove') return input.amount * (1 + input.rate) ** years
  const monthlyRate = input.rate / 12
  const months = years * 12
  if (monthlyRate === 0) return input.amount * months
  return input.amount * (((1 + monthlyRate) ** months - 1) / monthlyRate)
}

/** Cena po odpočtu DPH pro plátce DPH (orientačně, ověř s účetní). */
export function priceWithoutVat(amount: number, vatRate: number): number {
  return amount / (1 + vatRate)
}
