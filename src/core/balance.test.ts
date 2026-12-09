import { describe, expect, it } from 'vitest'
import { accounting, assetGain, kiyosaki } from './balance.ts'
import { cashflowDataSchema, type Asset } from './schema.ts'

// Fiktivní data – žádná skutečná.
const asset = (a: Partial<Asset> & Pick<Asset, 'id' | 'group' | 'currentValue'>): Asset => ({
  name: a.id,
  class: 'jine',
  currency: 'CZK',
  monthlyCashflow: 0,
  liquid: false,
  priceSource: 'rucne',
  updatedAt: null,
  ...a,
})

const data = cashflowDataSchema.parse({
  version: 1,
  accounts: [
    { id: 'bezny', name: 'Běžný', scope: 'osobni', kind: 'bezny', currency: 'CZK', balance: 10000, updatedAt: null },
    { id: 'eur', name: 'EUR', scope: 'osobni', kind: 'bezny', currency: 'EUR', balance: 500, updatedAt: null },
  ],
  assets: [
    asset({ id: 'byt', group: 'nosi', currentValue: 3000000, monthlyCashflow: 8000 }),
    asset({ id: 'etf', group: 'nosi', currentValue: 200000, monthlyCashflow: 500 }),
    asset({ id: 'zlato', group: 'roste', currentValue: 120000, purchaseValue: 100000 }),
    asset({ id: 'mince', group: 'roste', class: 'mince', currentValue: 45000, purchaseValue: 50000, metalValue: 40000, premium: 5000 }),
    asset({ id: 'btc', group: 'roste', currentValue: 90000, purchaseValue: 1000, purchaseCurrency: 'USD' }),
    asset({ id: 'auto', group: 'bere', currentValue: 300000, monthlyCashflow: -4000 }),
  ],
  liabilities: [
    { id: 'uver-auto', name: 'Úvěr na auto', principal: 150000, monthlyPayment: 6000, linkedAssetId: 'auto' },
    { id: 'hypo', name: 'Hypotéka', principal: 2000000, monthlyPayment: 15000, linkedAssetId: 'byt' },
    { id: 'karta', name: 'Kreditka', principal: 5000, monthlyPayment: 1000 },
  ],
  reserves: [
    { id: 'dph', name: 'DPH', scope: 'firma', amount: 30000 },
    { id: 'polstar', name: 'Polštář', scope: 'osobni', amount: 50000 },
  ],
})

describe('assetGain', () => {
  it('zisk i ztráta v procentech, bez nákupní ceny nebo bez kurzu null', () => {
    expect(assetGain(data, asset({ id: 'a', group: 'roste', currentValue: 120, purchaseValue: 100 }))).toEqual({ gain: 20, pct: 0.2 })
    expect(assetGain(data, asset({ id: 'b', group: 'roste', currentValue: 90, purchaseValue: 100 }))).toEqual({ gain: -10, pct: -0.1 })
    expect(assetGain(data, asset({ id: 'c', group: 'roste', currentValue: 90 }))).toBeNull()
    expect(assetGain(data, asset({ id: 'd', group: 'roste', currentValue: 90, purchaseValue: 10, purchaseCurrency: 'USD' }))).toBeNull()
  })

  it('nákupní cenu v cizí měně přepočte kurzem', () => {
    const withUsd = { ...data, settings: { ...data.settings, rates: { USD: { rate: 20, date: '2026-12-08' } } } }
    expect(assetGain(withUsd, asset({ id: 'd', group: 'roste', currentValue: 300, purchaseValue: 10, purchaseCurrency: 'USD' }))).toEqual({ gain: 100, pct: 0.5 })
  })
})

describe('kiyosaki', () => {
  const k = kiyosaki(data)

  it('nosí: součet měsíčního cashflow a hodnoty', () => {
    expect(k.income.assets.map((a) => a.id)).toEqual(['byt', 'etf'])
    expect(k.income.monthly).toBe(8500)
    expect(k.income.value).toBe(3200000)
  })

  it('roste: celkový zisk jen z aktiv s nákupní cenou v Kč', () => {
    expect(k.growth.value).toBe(255000)
    expect(k.growth.gain).toEqual({ gain: 15000, pct: 0.1 })
  })

  it('bere: úvěr na auto u auta, ostatní dluhy samostatně, vše záporně', () => {
    const [auto, hypo, karta] = k.drain.rows
    expect(auto).toMatchObject({ type: 'asset', debt: 150000, monthly: -4000 })
    expect(auto.type === 'asset' && auto.debts.map((l) => l.id)).toEqual(['uver-auto'])
    expect(hypo).toMatchObject({ type: 'liability', monthly: -15000 })
    expect(hypo.type === 'liability' && hypo.linkedAsset?.id).toBe('byt')
    expect(karta).toMatchObject({ type: 'liability', monthly: -1000 })
    expect(k.drain.monthly).toBe(-26000)
    expect(k.drain.value).toBe(300000)
    expect(k.drain.debt).toBe(2155000)
  })
})

describe('accounting', () => {
  it('majetek = účty v Kč + aktiva, čisté jmění odečte závazky a firemní rezervy', () => {
    const a = accounting(data)
    expect(a.property).toBe(10000 + 3755000)
    expect(a.netWorth.value).toBe(10000 + 3755000 - 2155000 - 30000)
    expect(a.netWorth.foreignAccounts.map((x) => x.id)).toEqual(['eur'])
  })
})
