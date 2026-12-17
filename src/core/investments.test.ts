import { describe, expect, it } from 'vitest'
import { confirmQuantities, investmentPayments, quantityCheckDue, recordPurchase } from './investments.ts'
import { cashflowDataSchema, type CashflowData, type Transaction } from './schema.ts'

// Fiktivní účty, aktiva a platby.
const pay = (id: string, accountId: string, amount: number, category?: string): Transaction => ({
  id,
  date: '2026-12-03',
  amount,
  currency: 'CZK',
  accountId,
  scope: 'osobni',
  type: 'prevod',
  source: 'airbank-csv',
  category,
})

const data: CashflowData = cashflowDataSchema.parse({
  version: 1,
  settings: { rates: { USD: { rate: 20, date: '2026-12-08' } } },
  accounts: [
    { id: 'osobni', name: 'Osobní', scope: 'osobni', kind: 'bezny', currency: 'CZK', balance: 10000, updatedAt: null },
    { id: 'invest', name: 'Investiční', scope: 'osobni', kind: 'investicni', currency: 'CZK', balance: 0, updatedAt: null },
  ],
  assets: [
    { id: 'etf', name: 'Fiktivní ETF', group: 'roste', class: 'akcie', ticker: 'FIKT', quantity: 10, currency: 'USD', purchaseValue: 500, purchaseCurrency: 'USD', currentValue: 12000, monthlyCashflow: 0, liquid: true, priceSource: 'auto', updatedAt: null },
    { id: 'fond', name: 'Fiktivní fond', group: 'roste', class: 'jine', quantity: 2, currency: 'CZK', purchaseValue: 2000, currentValue: 2500, monthlyCashflow: 0, liquid: true, priceSource: 'rucne', updatedAt: null },
    { id: 'chata', name: 'Fiktivní chata', group: 'bere', class: 'nemovitost', currency: 'CZK', currentValue: 900000, monthlyCashflow: -1000, liquid: false, priceSource: 'rucne', updatedAt: null },
  ],
  transactions: [pay('a', 'osobni', -4000, 'investice'), pay('b', 'invest', 4000, 'investice'), pay('c', 'osobni', -300, 'jidlo')],
})

describe('Co jsi koupil?', () => {
  it('jen odchozí platby do Investic, ne příchozí strana na investičním účtu', () => {
    expect(investmentPayments(data, ['a', 'b', 'c']).map((t) => t.id)).toEqual(['a'])
    expect(investmentPayments(data, ['c'])).toEqual([])
  })

  it('k aktivu s automatickou cenou přičte kusy a nákupní cenu v jeho měně', () => {
    const next = recordPurchase(data, data.transactions[0], { assetId: 'etf', quantity: 2 }, '2026-12-09')
    expect(next.assets[0]).toMatchObject({ quantity: 12, purchaseValue: 700, currentValue: 12000 }) // 4000 Kč / 20 = 200 USD
  })

  it('u ručně oceněného přičte i hodnotu', () => {
    const next = recordPurchase(data, data.transactions[0], { assetId: 'fond', quantity: 1 }, '2026-12-09')
    expect(next.assets[1]).toMatchObject({ quantity: 3, purchaseValue: 6000, currentValue: 6500, updatedAt: '2026-12-09' })
  })

  it('nové aktivum je akcie s automatickou cenou', () => {
    const next = recordPurchase(data, data.transactions[0], { newAsset: { name: '', ticker: 'fikt2.dex', currency: 'EUR' }, quantity: 5 }, '2026-12-09')
    expect(next.assets.at(-1)).toMatchObject({ name: 'FIKT2.DEX', class: 'akcie', ticker: 'FIKT2.DEX', quantity: 5, currency: 'EUR', purchaseValue: 4000, currentValue: 4000, priceSource: 'auto' })
    expect(next.assets.at(-1)?.lots).toEqual([{ date: data.transactions[0].date, quantity: 5, price: 800 }])
  })
})

describe('kontrola kusů jednou za čtvrtletí', () => {
  it('v lednu, dubnu, červenci a říjnu, dokud se ten měsíc nepotvrdí', () => {
    expect(quantityCheckDue(data, new Date(2027, 0, 15))).toBe(true)
    expect(quantityCheckDue(data, new Date(2026, 11, 15))).toBe(false)
    const checked = confirmQuantities(data, { etf: 11 }, '2027-01-15')
    expect(checked.assets[0].quantity).toBe(11)
    expect(checked.settings.quantitiesCheckedAt).toBe('2027-01-15')
    expect(quantityCheckDue(checked, new Date(2027, 0, 20))).toBe(false)
    expect(quantityCheckDue(checked, new Date(2027, 3, 2))).toBe(true)
  })

  it('bez aktiv s kusy nic', () => {
    expect(quantityCheckDue({ ...data, assets: [] }, new Date(2027, 0, 15))).toBe(false)
  })
})
