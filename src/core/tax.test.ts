import { describe, expect, it } from 'vitest'
import type { TaxParams } from '../tax/params.ts'
import { annualEstimate, estimateTax, expenseSaving, yearToDate } from './tax.ts'
import { cashflowDataSchema, type CashflowData } from './schema.ts'

// Fiktivní parametry s kulatými čísly (ne skutečné hodnoty žádného roku), ať jde výpočet ověřit z hlavy.
const P: TaxParams = {
  year: 2099,
  flatRate: 0.6,
  flatExpenseCap: 1_000_000,
  incomeTaxRate: 0.15,
  higherTaxRate: 0.23,
  higherTaxThreshold: 1_000_000,
  taxpayerCredit: 30_000,
  socialRate: 0.3,
  socialBaseShare: 0.5,
  socialMinAdvance: 4_000,
  socialMaxBase: 2_000_000,
  healthRate: 0.1,
  healthBaseShare: 0.5,
  healthMinAdvance: 3_000,
  deductionLimit: 48_000,
}

describe('odhad daně a odvodů OSVČ', () => {
  it('paušál: zisk 40 %, daň po slevě, odvody z poloviny zisku, aspoň minimum', () => {
    const e = estimateTax(P, 'pausal60', { income: 1_000_000, expenses: 999_999 })
    // zisk 400 000; daň 60 000 − 30 000; SP 200 000 × 0,3; ZP 200 000 × 0,1 = 20 000 < minimum 36 000
    expect(e).toMatchObject({ expenses: 600_000, profit: 400_000, incomeTax: 30_000, social: 60_000, health: 36_000, total: 126_000 })
    expect(e.effectiveRate).toBeCloseTo(0.126)
  })

  it('malý příjem: daň nula díky slevě, odvody z minimálních záloh', () => {
    const e = estimateTax(P, 'pausal60', { income: 100_000, expenses: 0 })
    expect(e).toMatchObject({ incomeTax: 0, social: 48_000, health: 36_000 })
  })

  it('strop paušálu, vyšší sazba nad hranicí a strop sociálního', () => {
    const e = estimateTax(P, 'pausal60', { income: 3_000_000, expenses: 0 })
    expect(e).toMatchObject({ expenses: 1_000_000, profit: 2_000_000, incomeTax: 350_000, social: 300_000, health: 100_000 })
    expect(estimateTax(P, 'skutecne', { income: 5_000_000, expenses: 0 }).social).toBe(600_000)
  })

  it('odpočty snižují základ daně, ten se zaokrouhlí na stovky dolů', () => {
    expect(estimateTax(P, 'pausal60', { income: 1_000_000, expenses: 0, deductions: 48_000 }).incomeTax).toBe(22_800)
    expect(estimateTax(P, 'skutecne', { income: 400_099, expenses: 0 }).taxBase).toBe(400_000)
  })

  it('bez příjmů nemá efektivní sazbu', () => {
    expect(estimateTax(P, 'pausal60', { income: 0, expenses: 0 }).effectiveRate).toBeNull()
  })
})

describe('úspora z firemního nákladu', () => {
  it('u paušálu nic, u skutečných výdajů daň + SP + ZP z mezní sazby', () => {
    const input = { income: 1_000_000, expenses: 200_000 }
    expect(expenseSaving(P, 'pausal60', input, 10_000)).toBe(0)
    // 10 000 × 0,15 + 10 000 × 0,5 × 0,3 + 10 000 × 0,5 × 0,1
    expect(expenseSaving(P, 'skutecne', input, 10_000)).toBe(3_500)
    // ZP na minimu (zisk 600 000 → 30 000 < 36 000): na něm se neušetří nic
    expect(expenseSaving(P, 'skutecne', { income: 1_000_000, expenses: 400_000 }, 10_000)).toBe(3_000)
  })
})

describe('obrat od začátku roku', () => {
  const data: CashflowData = cashflowDataSchema.parse({
    version: 1,
    invoices: [
      { id: 'a', number: '1', client: 'Fiktivní', issuedOn: '2099-01-05', taxableDate: '2099-01-05', dueOn: '2099-01-19', subtotal: 100_000, vat: 21_000, total: 121_000, currency: 'CZK', status: 'zaplaceno', source: 'rucne' },
      { id: 'b', number: '2', client: 'Fiktivní', issuedOn: '2099-02-05', taxableDate: '2099-02-05', dueOn: '2099-02-19', subtotal: 1_000, vat: 0, total: 1_000, currency: 'EUR', exchangeRate: 25, status: 'ceka', source: 'rucne' },
      { id: 'c', number: '3', client: 'Fiktivní', issuedOn: '2099-03-05', taxableDate: '2099-03-05', dueOn: '2099-03-19', subtotal: 50_000, vat: 0, total: 50_000, currency: 'CZK', status: 'stornovano', source: 'rucne' },
      { id: 'd', number: '4', client: 'Fiktivní', issuedOn: '2098-12-05', taxableDate: '2098-12-05', dueOn: '2098-12-19', subtotal: 70_000, vat: 0, total: 70_000, currency: 'CZK', status: 'zaplaceno', source: 'rucne' },
    ],
    expenses: [{ id: 'n', number: 'N1', supplier: 'Fiktivní', issuedOn: '2099-02-01', taxableDate: '2099-02-01', total: 12_100, vat: 2_100, currency: 'CZK', source: 'fakturoid-csv' }],
  })

  it('faktury bez DPH podle DUZP, stornované a loňské ne, cizí měna kurzem z faktury', () => {
    expect(yearToDate(data, 2099)).toEqual({ income: 125_000, expenses: 10_000 })
  })

  it('na celý rok podle uplynulých měsíců včetně běžného', () => {
    // březen: 125 000 × 4 = 500 000, paušál → zisk 200 000, daň 0, SP 48 000, ZP 36 000
    const e = annualEstimate(data, P, new Date(2099, 2, 15))
    expect(e).toMatchObject({ income: 500_000, profit: 200_000, incomeTax: 0, total: 84_000 })
  })
})

describe('parametry podle roku', () => {
  it('známý rok přesně, jinak nejbližší starší (nebo nejstarší) s upozorněním', async () => {
    const { taxParamsFor } = await import('../tax/index.ts')
    expect(taxParamsFor(2027)).toMatchObject({ params: { year: 2027 }, exact: true })
    expect(taxParamsFor(2030)).toMatchObject({ params: { year: 2027 }, exact: false })
    expect(taxParamsFor(2020)).toMatchObject({ params: { year: 2026 }, exact: false })
  })
})

describe('karta Daně a odvody', () => {
  it('odhad za rok minus zálohy zaplacené letos v kategorii Daně a odvody', async () => {
    const { taxStatus } = await import('./tax.ts')
    const { STARTER_CATEGORIES } = await import('./starter.ts')
    const tx = (id: string, date: string, amount: number, category: string) => ({ id, date, amount, currency: 'CZK', accountId: 'f', scope: 'firma', type: 'vydaj', source: 'airbank-csv', category })
    const data: CashflowData = cashflowDataSchema.parse({
      version: 1,
      categories: STARTER_CATEGORIES,
      invoices: [
        { id: 'a', number: '1', client: 'Fiktivní', issuedOn: '2099-01-05', taxableDate: '2099-01-05', dueOn: '2099-01-19', subtotal: 125_000, vat: 0, total: 125_000, currency: 'CZK', status: 'zaplaceno', source: 'rucne' },
      ],
      transactions: [
        tx('sp', '2099-02-08', -4_000, 'dane-a-odvody'),
        tx('zp', '2099-02-08', -3_000, 'dane-a-odvody'),
        tx('lonsky', '2098-12-08', -4_000, 'dane-a-odvody'),
        tx('dph', '2099-02-25', -9_000, 'dph'),
      ],
    })
    // březen: obrat 500 000 za rok → odhad 84 000 (viz výš), zaplaceno 7 000
    expect(taxStatus(data, P, new Date(2099, 2, 15))).toMatchObject({ year: 2099, paramsYear: 2099, paid: 7_000, remaining: 77_000, estimate: { total: 84_000 } })
  })
})
