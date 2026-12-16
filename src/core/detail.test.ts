import { describe, expect, it } from 'vitest'
import { cashflowDetail } from './detail.ts'
import { cashflowDataSchema, type CashflowData, type Scope, type Transaction } from './schema.ts'
import { STARTER_CATEGORIES } from './starter.ts'

// Fiktivní účty a platby za listopad.
const tx = (id: string, amount: number, accountId: string, scope: Scope, category?: string, extra: Partial<Transaction> = {}): Transaction => ({
  id,
  date: '2026-11-10',
  amount,
  currency: 'CZK',
  accountId,
  scope,
  type: amount < 0 ? 'vydaj' : 'prijem',
  source: 'airbank-csv',
  ...(category ? { category } : {}),
  ...extra,
})

const data: CashflowData = cashflowDataSchema.parse({
  version: 1,
  categories: STARTER_CATEGORIES,
  accounts: [
    { id: 'bezny', name: 'Běžný', scope: 'osobni', kind: 'bezny', currency: 'CZK', balance: 0, updatedAt: null },
    { id: 'sporici', name: 'Spořicí', scope: 'osobni', kind: 'sporici', currency: 'CZK', balance: 0, updatedAt: null },
    { id: 'firemni', name: 'Firemní', scope: 'firma', kind: 'bezny', currency: 'CZK', balance: 0, updatedAt: null },
  ],
  transactions: [
    tx('faktura', 50000, 'firemni', 'firma', 'faktura'),
    tx('vyber-firma', -20000, 'firemni', 'firma', 'vyber-z-firmy', { type: 'prevod' }),
    tx('vyber-osobni', 20000, 'bezny', 'osobni', 'vyber-z-firmy', { type: 'prevod' }),
    tx('najem', -15000, 'bezny', 'osobni', 'bydleni'),
    tx('nakup', -1000, 'bezny', 'osobni', 'jidlo'),
    tx('nakup-2', -500, 'bezny', 'osobni', 'jidlo'),
    tx('vratka', 200, 'bezny', 'osobni', 'jidlo', { type: 'vydaj' }),
    tx('na-sporici', -5000, 'bezny', 'osobni', 'mezi-vlastnimi-ucty', { type: 'prevod' }),
    tx('ze-beznemu', 5000, 'sporici', 'osobni', 'mezi-vlastnimi-ucty', { type: 'prevod' }),
    tx('neznamy-odchozi', -3000, 'bezny', 'osobni'),
    tx('neznamy-prichozi', 2500, 'bezny', 'osobni'),
    tx('dph', -8000, 'firemni', 'firma', 'dph'),
    tx('z-kalkulacky', -999, 'bezny', 'osobni', 'cestovani', { source: 'rucne' }),
    tx('jiny-mesic', -700, 'bezny', 'osobni', 'jidlo', { date: '2026-10-31' }),
  ],
})

const keys = (groups: { key: string }[]) => groups.map((g) => g.key)
const sum = (groups: { total: number }[]) => groups.reduce((total, g) => total + g.total, 0)

describe('detail příjmů a výdajů', () => {
  it('osobní: po kategoriích, neroztříděné zvlášť, převody a ruční výdaj z účtu se nepočítají', () => {
    const d = cashflowDetail(data, 'osobni', '2026-11')
    expect(d.income.map((g) => [g.key, g.total])).toEqual([
      ['vyber-z-firmy', 20000],
      ['neroztridene', 2500],
    ])
    expect(d.expenses.map((g) => [g.key, g.total])).toEqual([
      ['bydleni', 15000],
      ['neroztridene', 3000],
      ['jidlo', 1300],
    ])
    expect(d.expenses.find((g) => g.key === 'neroztridene')?.unsorted).toBe(true)
    expect(keys(d.skipped)).toEqual(['mezi-vlastnimi-ucty', 'rucne'])
  })

  it('součty sedí na volné cashflow', () => {
    for (const view of ['osobni', 'firma', 'vse'] as const) {
      const d = cashflowDetail(data, view, '2026-11')
      expect(sum(d.income)).toBe(d.cashflow.income)
      expect(sum(d.expenses)).toBe(d.cashflow.expenses)
    }
  })

  it('platby ve skupině od největší částky', () => {
    const jidlo = cashflowDetail(data, 'osobni', '2026-11').expenses.find((g) => g.key === 'jidlo')
    expect(jidlo?.entries.map((e) => e.t.id)).toEqual(['nakup', 'nakup-2', 'vratka'])
  })

  it('vše: výběr z firmy i DPH mezi nezapočtenými, faktura v příjmech', () => {
    const d = cashflowDetail(data, 'vse', '2026-11')
    expect(keys(d.income)).toEqual(['faktura', 'neroztridene'])
    expect(keys(d.skipped).sort()).toEqual(['dph', 'mezi-vlastnimi-ucty', 'rucne', 'vyber-z-firmy'])
  })
})
