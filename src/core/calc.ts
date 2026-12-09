// Výpočty pro Přehled a kalkulačku (SPEC.md, sekce 4). Čisté funkce bez UI, všechno v Kč.
//
// Fáze 1 (dokud není import z banky): měsíční příjmy a výdaje se berou jen z aktivních
// pravidelných plateb. Aktiva a závazky vstupují jen do čistého jmění a pasivního příjmu.
// Účty v cizí měně se do součtů nezapočítávají (kurzy přijdou ve fázi 3).
import type { Account, CashflowData, Category, Recurring, Scope } from './schema.ts'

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

const toFraction = (percent: number) => (percent >= 1 ? percent / 100 : percent)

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

/** Pasivní příjem na měsíc: pravidelné příjmy v pasivních kategoriích + aktiva, která „nosí“. */
export function passiveIncome(data: CashflowData, view: View): number {
  let total = 0
  for (const r of data.recurring) {
    if (!r.active || !INCOME_SCOPES[view].includes(r.scope)) continue
    const category = findCategory(data.categories, r.category)
    if (category?.kind === 'prijem' && category.passive) total += monthlyAmount(r)
  }
  // Aktiva nemají osobní/firma – patří k osobnímu pohledu.
  if (view !== 'firma') {
    for (const a of data.assets) if (a.group === 'nosi' && a.monthlyCashflow > 0) total += a.monthlyCashflow
  }
  return total
}

const isCzk = (a: Account) => a.currency === 'CZK'
const accountsIn = (data: CashflowData, view: View) => data.accounts.filter((a) => OWN_SCOPES[view].includes(a.scope))
const sum = (values: number[]) => values.reduce((total, v) => total + v, 0)

export type NetWorth = {
  value: number
  assets: number
  accounts: number
  liabilities: number
  obligations: number // rezervy na DPH a daně
  foreignAccounts: Account[] // nezapočtené účty v cizí měně
}

/**
 * Čisté jmění = aktiva + zůstatky účtů − závazky − rezervy na DPH a daně.
 * Jako DPH a daně se berou firemní rezervy. Osobní rezerva (finanční polštář) jsou pořád tvoje peníze.
 */
export function netWorth(data: CashflowData, view: View): NetWorth {
  const accounts = accountsIn(data, view)
  const assets = view === 'firma' ? 0 : sum(data.assets.map((a) => a.currentValue))
  const liabilities = view === 'firma' ? 0 : sum(data.liabilities.map((l) => l.principal))
  const balances = sum(accounts.filter(isCzk).map((a) => a.balance))
  const obligations = view === 'osobni' ? 0 : sum(data.reserves.filter((r) => r.scope === 'firma').map((r) => r.amount))
  return {
    value: assets + balances - liabilities - obligations,
    assets,
    accounts: balances,
    liabilities,
    obligations,
    foreignAccounts: accounts.filter((a) => !isCzk(a)),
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
 * Volné peníze = zůstatky účtů v Kč − rezervy − pravidelné platby, které ještě do konce měsíce odejdou.
 * Investiční účet se nepočítá – peníze v akciích nejsou k utracení (do čistého jmění patří).
 * Mezi platby patří výdaje i převody (např. pravidelná investice), ne platby hrazené z rezerv.
 */
export function freeMoney(data: CashflowData, view: View, today: Date): FreeMoney {
  const spendable = accountsIn(data, view).filter((a) => isCzk(a) && a.kind !== 'investicni')
  const liquid = sum(spendable.map((a) => a.balance))
  const reserves = sum(data.reserves.filter((r) => OWN_SCOPES[view].includes(r.scope)).map((r) => r.amount))
  let upcoming = 0
  for (const r of data.recurring) {
    if (!r.active || !OWN_SCOPES[view].includes(r.scope)) continue
    const kind = recurringKind(data, r)
    if (kind === 'vydaj' || kind === 'prevod') upcoming += remainingThisMonth(r, today)
  }
  return { value: liquid - reserves - upcoming, liquid, reserves, upcoming }
}

export type Overview = {
  cashflow: MonthlyCashflow
  passive: number
  freedom: number | null // podíl (1 = 100 %), null když nejsou výdaje
  netWorth: NetWorth
  freeMoney: FreeMoney
  reserveMonths: number | null
}

/** Všechno pro Přehled najednou. Průměrné výdaje = plán z pravidelných plateb (transakce přijdou s importem). */
export function overview(data: CashflowData, view: View, today: Date): Overview {
  const cashflow = plannedCashflow(data, view)
  const passive = passiveIncome(data, view)
  const money = freeMoney(data, view, today)
  const hasExpenses = cashflow.expenses > 0
  return {
    cashflow,
    passive,
    freedom: hasExpenses ? passive / cashflow.expenses : null,
    netWorth: netWorth(data, view),
    freeMoney: money,
    reserveMonths: hasExpenses ? money.value / cashflow.expenses : null,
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
