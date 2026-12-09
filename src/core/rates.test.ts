import { describe, expect, it } from 'vitest'
import { foreignCurrencies, rateOf, setRate, toCzk } from './rates.ts'
import { cashflowDataSchema } from './schema.ts'

// Fiktivní účty a kurzy.
const data = cashflowDataSchema.parse({
  version: 1,
  accounts: [
    { id: 'czk', name: 'Běžný', scope: 'osobni', kind: 'bezny', currency: 'CZK', balance: 1000, updatedAt: null },
    { id: 'usd', name: 'USD', scope: 'osobni', kind: 'bezny', currency: 'USD', balance: 100, updatedAt: null },
  ],
  transactions: [{ id: 't', date: '2026-11-01', amount: -5, currency: 'EUR', accountId: 'x', scope: 'osobni', type: 'vydaj', source: 'airbank-csv' }],
})

describe('kurzy', () => {
  it('CZK = 1, bez zadaného kurzu nic', () => {
    expect(rateOf(data, 'CZK')).toBe(1)
    expect(rateOf(data, 'EUR')).toBeNull()
    expect(toCzk(data, 10, 'EUR')).toBeNull()
  })

  it('uloží ruční kurz s datem a přepočte částku', () => {
    const next = setRate(data, 'EUR', 25.1, '2026-12-09')
    expect(next.settings.rates).toEqual({ EUR: { rate: 25.1, date: '2026-12-09', source: 'rucne' } })
    expect(toCzk(next, 10, 'EUR')).toBeCloseTo(251)
    expect(data.settings.rates).toBeUndefined()
    expect(setRate(next, 'USD', 23, '2026-12-10').settings.rates).toEqual({ EUR: { rate: 25.1, date: '2026-12-09', source: 'rucne' }, USD: { rate: 23, date: '2026-12-10', source: 'rucne' } })
  })

  it('nulový nebo záporný kurz se nebere', () => {
    expect(rateOf(setRate(data, 'EUR', 0, '2026-12-09'), 'EUR')).toBeNull()
  })

  it('cizí měny z účtů i plateb', () => {
    expect(foreignCurrencies(data)).toEqual(['EUR', 'USD'])
  })
})
