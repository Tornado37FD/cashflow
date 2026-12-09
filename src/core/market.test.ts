import { describe, expect, it } from 'vitest'
import { applyRates, ecbRatesToCzk, neededCurrencies } from './market.ts'
import { cashflowDataSchema, type CashflowData } from './schema.ts'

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
  it('ví, které měny data potřebují', () => {
    expect(neededCurrencies(data)).toEqual(['EUR', 'USD'])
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
