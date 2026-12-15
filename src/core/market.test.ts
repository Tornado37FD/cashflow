import { describe, expect, it } from 'vitest'
import { applyPrices, applyRates, autoValue, ecbRatesToCzk, marketSignature, neededCurrencies, parseAlphaVantage, parseCoingecko, parseGoldApi, priceRequests, TROY_OUNCE, type Prices } from './market.ts'
import { cashflowDataSchema, type Asset, type CashflowData } from './schema.ts'

// Fiktivní účty a kurzy.
const data: CashflowData = cashflowDataSchema.parse({
  version: 1,
  accounts: [
    { id: 'czk', name: 'Běžný', scope: 'osobni', kind: 'bezny', currency: 'CZK', balance: 1000, updatedAt: null },
    { id: 'eur', name: 'Eurový', scope: 'firma', kind: 'bezny', currency: 'EUR', balance: 100, updatedAt: null },
  ],
  transactions: [{ id: 't', date: '2026-12-01', amount: -10, currency: 'USD', accountId: 'czk', scope: 'osobni', type: 'vydaj', source: 'airbank-csv' }],
})

const ECB = { amount: 1, base: 'EUR', date: '2026-12-08', rates: { CZK: 24.5, USD: 1.1 } }

describe('automatické kurzy ECB', () => {
  it('ví, které měny data potřebují, EUR a USD vždycky (jsou na Přehledu)', () => {
    expect(neededCurrencies(data)).toEqual(['EUR', 'USD'])
    expect(neededCurrencies({ ...data, accounts: [], transactions: [] })).toEqual(['EUR', 'USD'])
    const gbp = { ...data.transactions[0], currency: 'GBP' }
    expect(neededCurrencies({ ...data, accounts: [], transactions: [gbp] })).toEqual(['EUR', 'GBP', 'USD'])
  })

  it('přepočte odpověď se základem EUR na Kč za 1 jednotku', () => {
    expect(ecbRatesToCzk(ECB)).toEqual({ date: '2026-12-08', rates: { EUR: 24.5, USD: 22.273 } })
    expect(ecbRatesToCzk({ rates: {} })).toBeNull()
    expect(ecbRatesToCzk(null)).toBeNull()
  })

  it('zapíše kurzy, beze změny vrátí stejná data', () => {
    const fetched = ecbRatesToCzk(ECB)!
    const next = applyRates(data, fetched, ['EUR', 'USD'])
    expect(next.settings.rates).toEqual({
      EUR: { rate: 24.5, date: '2026-12-08', source: 'ecb' },
      USD: { rate: 22.273, date: '2026-12-08', source: 'ecb' },
    })
    expect(applyRates(next, fetched, ['EUR', 'USD'])).toBe(next)
  })

  it('novější ruční kurz nepřepíše, starší ano', () => {
    const fetched = ecbRatesToCzk(ECB)!
    const manual = (date: string) => ({ ...data, settings: { ...data.settings, rates: { EUR: { rate: 25, date, source: 'rucne' as const } } } })
    expect(applyRates(manual('2026-12-09'), fetched, ['EUR']).settings.rates?.EUR.rate).toBe(25)
    expect(applyRates(manual('2026-12-01'), fetched, ['EUR']).settings.rates?.EUR.rate).toBe(24.5)
  })
})

// Fiktivní aktiva.
const asset = (id: string, extra: Partial<Asset>): Asset => ({
  id,
  name: id,
  group: 'roste',
  class: 'jine',
  currency: 'CZK',
  currentValue: 0,
  monthlyCashflow: 0,
  liquid: true,
  priceSource: 'auto',
  updatedAt: null,
  ...extra,
})

const withAssets: CashflowData = {
  ...data,
  settings: { ...data.settings, rates: { USD: { rate: 20, date: '2026-12-08', source: 'ecb' }, EUR: { rate: 25, date: '2026-12-08', source: 'ecb' } } },
  assets: [
    asset('btc', { class: 'krypto', ticker: 'btc', quantity: 0.5 }),
    asset('zlato', { class: 'kov', ticker: 'XAU', quantity: TROY_OUNCE, unit: 'g' }),
    asset('mince', { class: 'mince', ticker: 'xag', quantity: 2, unit: 'oz', premium: 300 }),
    asset('etf', { class: 'akcie', ticker: 'fikt.dex', quantity: 10, currency: 'EUR' }),
    asset('rucne', { class: 'krypto', ticker: 'ETH', quantity: 1, priceSource: 'rucne', currentValue: 5000 }),
    asset('byt', { class: 'nemovitost', priceSource: 'rucne', currentValue: 3000000 }),
  ],
}

const PRICES: Prices = { crypto: { bitcoin: 2000000 }, metals: { XAU: 3000, XAG: 40 }, stocks: { 'FIKT.DEX': 100 } }

describe('ceny aktiv', () => {
  it('ví, co stáhnout, a přidá potřebné měny', () => {
    expect(priceRequests(withAssets)).toEqual({ crypto: ['bitcoin'], metals: ['XAG', 'XAU'], stocks: ['FIKT.DEX'] })
    expect(neededCurrencies({ ...data, accounts: [], transactions: [], assets: withAssets.assets })).toEqual(['EUR', 'USD'])
  })

  it('čte odpovědi API', () => {
    expect(parseCoingecko({ bitcoin: { czk: 2000000 }, divne: { czk: 'x' } })).toEqual({ bitcoin: 2000000 })
    expect(parseGoldApi({ currency: 'USD', price: 3000.5, symbol: 'XAU' })).toBe(3000.5)
    expect(parseGoldApi({ currency: 'EUR', price: 1 })).toBeNull()
    expect(parseAlphaVantage({ 'Global Quote': { '05. price': '100.5000' } })).toBe(100.5)
    expect(parseAlphaVantage({ Information: 'limit' })).toBeNull()
  })

  it('hodnota v Kč: kusy × cena × kurz, kov podle gramů nebo uncí, mince s prémií', () => {
    const value = (id: string) => autoValue(withAssets, withAssets.assets.find((a) => a.id === id)!, PRICES)
    expect(value('btc')).toEqual({ currentValue: 1000000 })
    expect(value('zlato')).toEqual({ currentValue: 60000 }) // 1 unce × 3000 USD × 20 Kč
    expect(value('mince')).toEqual({ currentValue: 1900, metalValue: 1600 }) // 2 × 40 × 20 + 300
    expect(value('etf')).toEqual({ currentValue: 25000 })
    expect(value('rucne')).toBeNull()
    expect(autoValue(withAssets, withAssets.assets[0], { crypto: {}, metals: {}, stocks: {} })).toBeNull()
  })

  it('zapíše hodnoty a datum, ruční aktiva nechá, beze změny stejná data', () => {
    const next = applyPrices(withAssets, PRICES, '2026-12-09')
    expect(next.assets.map((a) => [a.id, a.currentValue, a.updatedAt])).toEqual([
      ['btc', 1000000, '2026-12-09'],
      ['zlato', 60000, '2026-12-09'],
      ['mince', 1900, '2026-12-09'],
      ['etf', 25000, '2026-12-09'],
      ['rucne', 5000, null],
      ['byt', 3000000, null],
    ])
    expect(applyPrices(next, PRICES, '2026-12-09')).toBe(next)
  })

  it('podpis se mění jen se změnou toho, co se stahuje', () => {
    const before = marketSignature(withAssets)
    expect(marketSignature(applyPrices(withAssets, PRICES, '2026-12-09'))).toBe(before)
    const more = { ...withAssets, assets: withAssets.assets.map((a) => (a.id === 'btc' ? { ...a, quantity: 1 } : a)) }
    expect(marketSignature(more)).not.toBe(before)
  })
})
