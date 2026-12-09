import { describe, expect, it } from 'vitest'
import { actualMonth } from './calc.ts'
import { cashCountDue, countCash } from './cash.ts'
import { cashflowDataSchema, type Account, type CashflowData, type Transaction } from './schema.ts'
import { STARTER_CATEGORIES } from './starter.ts'

// Fiktivní peněženka – žádná skutečná data.
const TODAY = new Date(2026, 11, 9) // 9. 12. 2026
const ids = () => {
  let n = 0
  return (prefix: string) => `${prefix}-${++n}`
}

const wallet = (extra: Partial<Account> = {}): Account => ({
  id: 'penezenka',
  name: 'Hotovost CZK',
  scope: 'osobni',
  kind: 'hotovost',
  currency: 'CZK',
  balance: 3000,
  updatedAt: '2026-11-08',
  ...extra,
})

const atm: Transaction = { id: 'atm', date: '2026-11-20', amount: -2000, currency: 'CZK', accountId: 'bezny', category: 'hotovost', scope: 'osobni', type: 'vydaj', source: 'airbank-csv' }

const data = (accounts: Account[], transactions: Transaction[] = [atm]): CashflowData =>
  cashflowDataSchema.parse({ version: 1, categories: STARTER_CATEGORIES, accounts, transactions })

describe('countCash', () => {
  it('přibylo v peněžence: výdaj Hotovost se sníží', () => {
    const result = countCash(data([wallet()]), 3500, TODAY, ids())
    expect(result).toMatchObject({ previous: 3000, adjustment: 500 })
    expect(result.data.accounts[0]).toMatchObject({ balance: 3500, updatedAt: '2026-12-09' })
    expect(result.data.transactions.at(-1)).toMatchObject({
      id: 'dorovnani-1',
      date: '2026-12-09',
      amount: 500,
      accountId: 'penezenka',
      category: 'hotovost',
      type: 'vydaj',
      source: 'hotovost-dorovnani',
    })
  })

  it('ubylo víc, než se vybralo: výdaj Hotovost se zvýší', () => {
    const result = countCash(data([wallet()]), 1800, TODAY, ids())
    expect(result.adjustment).toBe(-1200)
    expect(actualMonth(result.data, 'osobni', '2026-12').expenses).toBe(1200)
  })

  it('sedí to: žádná transakce, jen nové datum', () => {
    const before = data([wallet()])
    const result = countCash(before, 3000, TODAY, ids())
    expect(result.adjustment).toBe(0)
    expect(result.data.transactions).toEqual(before.transactions)
    expect(result.data.accounts[0].updatedAt).toBe('2026-12-09')
  })

  it('hotově přijatá platba zapsaná tlačítkem + se nezapočítá dvakrát', () => {
    const cashIncome: Transaction = { id: 'r1', date: '2026-11-25', amount: 1000, currency: 'CZK', accountId: 'penezenka', category: 'ostatni-prijmy', scope: 'osobni', type: 'prijem', source: 'rucne' }
    const older: Transaction = { ...cashIncome, id: 'r0', date: '2026-11-01' } // před minulým dorovnáním
    const result = countCash(data([wallet()], [atm, older, cashIncome]), 4000, TODAY, ids())
    expect(result.adjustment).toBe(0)
  })

  it('poprvé jen uloží zůstatek, chybějící účet založí', () => {
    const first = countCash(data([wallet({ updatedAt: null })]), 2500, TODAY, ids())
    expect(first).toMatchObject({ previous: null, adjustment: null })
    expect(first.data.transactions).toHaveLength(1)
    expect(first.data.accounts[0]).toMatchObject({ balance: 2500, updatedAt: '2026-12-09' })

    const created = countCash(data([]), 700, TODAY, ids())
    expect(created.adjustment).toBeNull()
    expect(created.data.accounts).toEqual([{ id: 'hotovost-1', name: 'Hotovost CZK', scope: 'osobni', kind: 'hotovost', currency: 'CZK', balance: 700, updatedAt: '2026-12-09' }])
  })
})

describe('cashCountDue', () => {
  it('ptá se jednou za měsíc', () => {
    expect(cashCountDue(data([wallet()]), TODAY)).toBe(true)
    expect(cashCountDue(data([wallet({ updatedAt: '2026-12-01' })]), TODAY)).toBe(false)
    expect(cashCountDue(data([wallet({ updatedAt: null })]), TODAY)).toBe(true)
    expect(cashCountDue(data([]), TODAY)).toBe(true)
  })
})
