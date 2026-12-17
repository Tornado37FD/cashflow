// Orientační odhad daně z příjmů a odvodů OSVČ (SPEC.md, sekce 4 – Daně a odvody OSVČ).
// Všude, kde se ukazuje, patří popisek „orientačně, ověř s účetní“. Parametry podle roku
// jsou v src/tax/<rok>.ts. Počítá se OSVČ s hlavní činností a jen se slevou na poplatníka.
// Čisté funkce bez UI.
import type { TaxParams } from '../tax/params.ts'
import { findCategory } from './calc.ts'
import { deductions } from './deductions.ts'
import { rateOf } from './rates.ts'
import type { CashflowData } from './schema.ts'

export type TaxMode = 'pausal60' | 'skutecne'

export type TaxInput = {
  income: number // roční příjmy (obrat bez DPH)
  expenses: number // roční skutečné náklady bez DPH (použijí se jen u 'skutecne')
  deductions?: number // nezdanitelné části základu (penzijní, DIP, životní pojištění)
}

export type TaxEstimate = {
  income: number
  expenses: number // uplatněné výdaje (paušál, nebo skutečné)
  profit: number
  taxBase: number // základ po odpočtech, zaokrouhlený na stovky dolů
  incomeTax: number // po slevě na poplatníka
  social: number // sociální pojištění za rok
  health: number // zdravotní pojištění za rok
  total: number
  effectiveRate: number | null // total / income, bez příjmů null
}

const round = (n: number) => Math.round(n)

/** Roční daň a odvody OSVČ z ročních příjmů a výdajů. */
export function estimateTax(params: TaxParams, mode: TaxMode, input: TaxInput): TaxEstimate {
  const income = Math.max(input.income, 0)
  const expenses = mode === 'pausal60' ? Math.min(income * params.flatRate, params.flatExpenseCap) : Math.max(input.expenses, 0)
  const profit = Math.max(income - expenses, 0)

  const taxBase = Math.floor(Math.max(profit - (input.deductions ?? 0), 0) / 100) * 100
  const lower = Math.min(taxBase, params.higherTaxThreshold)
  const grossTax = lower * params.incomeTaxRate + Math.max(taxBase - params.higherTaxThreshold, 0) * params.higherTaxRate
  const incomeTax = round(Math.max(grossTax - params.taxpayerCredit, 0))

  // Odvody aspoň z minimálních záloh, sociální nejvýš z maximálního vyměřovacího základu.
  const socialBase = Math.min(profit * params.socialBaseShare, params.socialMaxBase)
  const social = round(Math.max(socialBase * params.socialRate, params.socialMinAdvance * 12))
  const health = round(Math.max(profit * params.healthBaseShare * params.healthRate, params.healthMinAdvance * 12))

  const total = incomeTax + social + health
  return { income, expenses, profit, taxBase, incomeTax, social, health, total, effectiveRate: income > 0 ? total / income : null }
}

/**
 * O kolik by roční náklad `cost` (bez DPH) snížil daň a odvody. U paušálu nic: výdaje jsou
 * paušálem, skutečné náklady daň ani odvody nemění.
 */
export function expenseSaving(params: TaxParams, mode: TaxMode, input: TaxInput, cost: number): number {
  if (mode === 'pausal60' || cost <= 0) return 0
  const before = estimateTax(params, mode, input).total
  const after = estimateTax(params, mode, { ...input, expenses: input.expenses + cost }).total
  return Math.max(before - after, 0)
}

const inCzk = (data: CashflowData, amount: number, currency: string, exchangeRate?: number) =>
  amount * (currency === 'CZK' ? 1 : (exchangeRate ?? rateOf(data, currency) ?? 0))

/** Příjmy a náklady bez DPH od začátku roku (podle DUZP, stornované faktury ne). */
export function yearToDate(data: CashflowData, year: number): { income: number; expenses: number } {
  const prefix = `${year}-`
  let income = 0
  let expenses = 0
  for (const i of data.invoices) {
    if (i.status !== 'stornovano' && i.taxableDate.startsWith(prefix)) income += inCzk(data, i.subtotal, i.currency, i.exchangeRate)
  }
  for (const e of data.expenses) {
    if (e.taxableDate.startsWith(prefix)) expenses += inCzk(data, e.total - e.vat, e.currency, e.exchangeRate)
  }
  return { income, expenses }
}

/**
 * Odhad za celý rok: obrat a náklady od začátku roku přepočtené na 12 měsíců (počítá se i běžný
 * měsíc). Odpočty (penzijní, DIP, životní) jen skutečně zaplacené, nejvýš do limitu.
 */
export function annualEstimate(data: CashflowData, params: TaxParams, today: Date): TaxEstimate {
  const year = today.getFullYear()
  const ytd = yearToDate(data, year)
  const scale = 12 / (today.getMonth() + 1)
  const deducted = deductions(data, year, params.deductionLimit).counted
  return estimateTax(params, data.settings.taxMode, { income: ytd.income * scale, expenses: ytd.expenses * scale, deductions: deducted })
}

export type TaxStatus = {
  year: number
  paramsYear: number // rok parametrů (jiný než `year`, když na letošek ještě nejsou)
  estimate: TaxEstimate
  paid: number // zálohy zaplacené od začátku roku (platby v kategorii „Daně a odvody“)
  remaining: number // odhad − zálohy (záporné = přeplatek)
}

/** Zálohy na daň a odvody zaplacené v roce: platby v kategorii „Daně a odvody“ v Kč. */
export function taxPaid(data: CashflowData, year: number): number {
  const category = findCategory(data.categories, 'dane-a-odvody')?.id
  if (!category) return 0
  let paid = 0
  for (const t of data.transactions) {
    if (t.category === category && t.date.startsWith(`${year}-`)) paid -= t.amount * (rateOf(data, t.currency) ?? 0)
  }
  return paid
}

/** Karta „Daně a odvody“ (SPEC.md, sekce 4): odhad za rok, zaplacené zálohy, kolik zbývá. */
export function taxStatus(data: CashflowData, params: TaxParams, today: Date): TaxStatus {
  const year = today.getFullYear()
  const estimate = annualEstimate(data, params, today)
  const paid = Math.round(taxPaid(data, year))
  return { year, paramsYear: params.year, estimate, paid, remaining: estimate.total - paid }
}
