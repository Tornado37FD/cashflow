import { describe, expect, it } from 'vitest'
import { taxFreeFrom, timeTest } from './timetest.ts'
import type { Asset } from './schema.ts'

// Fiktivní ETF.
const etf = (extra: Partial<Asset>): Asset => ({
  id: 'etf',
  name: 'Fiktivní ETF',
  group: 'roste',
  class: 'akcie',
  currency: 'EUR',
  currentValue: 0,
  monthlyCashflow: 0,
  liquid: true,
  priceSource: 'auto',
  updatedAt: null,
  ...extra,
})

describe('časový test', () => {
  it('bez daně den po třech letech od nákupu, i přes přestupný rok', () => {
    expect(taxFreeFrom('2023-12-17')).toBe('2026-12-18')
    expect(taxFreeFrom('2024-02-29')).toBe('2027-03-02')
    expect(taxFreeFrom('2025-12-31')).toBe('2029-01-01')
  })

  it('kolik kusů test splnilo, kolik čeká a kdy je další na řadě', () => {
    const asset = etf({
      quantity: 12,
      lots: [
        { date: '2024-05-10', quantity: 3, price: 2000 },
        { date: '2022-01-10', quantity: 5, price: 1500 },
        { date: '2024-05-10', quantity: 1, price: 2100 },
        { date: '2026-01-10', quantity: 2, price: 2500 },
      ],
    })
    expect(timeTest(asset, '2026-12-17')).toEqual({ passed: 5, waiting: 6, unknown: 1, next: { date: '2027-05-11', quantity: 4 } })
  })

  it('jen akcie a fondy se zapsanými nákupy', () => {
    expect(timeTest(etf({ quantity: 3 }), '2026-12-17')).toBeNull()
    expect(timeTest(etf({ class: 'krypto', lots: [{ date: '2020-01-01', quantity: 1, price: 1 }] }), '2026-12-17')).toBeNull()
  })
})
