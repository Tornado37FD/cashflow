import { describe, expect, it } from 'vitest'
import { cashflowHistory, netWorthHistory, snapshotOf, takeSnapshot } from './history.ts'
import { cashflowDataSchema, type CashflowData, type Transaction } from './schema.ts'
import { STARTER_CATEGORIES } from './starter.ts'

// Fiktivní účty a platby.
const TODAY = new Date(2026, 11, 9)

const pay = (id: string, date: string, amount: number, category: string): Transaction => ({
  id,
  date,
  amount,
  currency: 'CZK',
  accountId: 'osobni',
  scope: 'osobni',
  type: amount < 0 ? 'vydaj' : 'prijem',
  source: 'airbank-csv',
  category,
})

const data: CashflowData = cashflowDataSchema.parse({
  version: 1,
  accounts: [{ id: 'osobni', name: 'Osobní', scope: 'osobni', kind: 'bezny', currency: 'CZK', balance: 100000, updatedAt: null }],
  categories: STARTER_CATEGORIES,
  transactions: [
    pay('a', '2026-08-20', 5000, 'bonus'), // srpen začíná v půlce měsíce – vynechá se
    pay('b', '2026-09-01', 30000, 'bonus'),
    pay('c', '2026-09-10', -10000, 'jidlo'),
    pay('d', '2026-10-05', 30000, 'bonus'),
    pay('e', '2026-10-15', -40000, 'jidlo'),
    pay('f', '2026-11-05', 30000, 'bonus'),
    pay('g', '2026-12-02', -500, 'jidlo'), // prosinec ještě není celý
  ],
})

describe('měsíční snímky', () => {
  it('snímek = čísla z Přehledu v pohledu Vše', () => {
    expect(snapshotOf(data, TODAY)).toEqual({ month: '2026-12', netWorth: 100000, freeCashflow: 30000, freedomPct: 0, reserveMonths: 6 }) // 100 000 / průměr výdajů za 3 měsíce (16 667)
  })

  it('přepíše jen aktuální měsíc a nic nemění, když je stejný', () => {
    const first = takeSnapshot(data, TODAY)
    expect(first.snapshots.map((s) => s.month)).toEqual(['2026-12'])
    expect(takeSnapshot(first, TODAY)).toBe(first)
    const richer = { ...first, accounts: first.accounts.map((a) => ({ ...a, balance: 120000 })) }
    const updated = takeSnapshot(richer, TODAY)
    expect(updated.snapshots).toHaveLength(1)
    expect(updated.snapshots[0].netWorth).toBe(120000)
    const january = takeSnapshot(updated, new Date(2027, 0, 3))
    expect(january.snapshots.map((s) => s.month)).toEqual(['2026-12', '2027-01'])
  })

  it('vývoj čistého jmění ze snímků, seřazený, posledních N', () => {
    const withOld: CashflowData = {
      ...data,
      snapshots: [
        { month: '2026-11', netWorth: 90000, freeCashflow: 0, freedomPct: 0, reserveMonths: 0 },
        { month: '2026-09', netWorth: 80000, freeCashflow: 0, freedomPct: 0, reserveMonths: 0 },
        { month: '2026-10', netWorth: 85000, freeCashflow: 0, freedomPct: 0, reserveMonths: 0 },
      ],
    }
    expect(netWorthHistory(withOld, 2)).toEqual([
      { month: '2026-10', value: 85000 },
      { month: '2026-11', value: 90000 },
    ])
  })
})

describe('volné cashflow po měsících', () => {
  it('celé měsíce z výpisu, bez načatého prvního a aktuálního', () => {
    const months = cashflowHistory(data, 'osobni', TODAY)
    expect(months.map((m) => [m.month, m.free])).toEqual([
      ['2026-09', 20000],
      ['2026-10', -10000],
      ['2026-11', 30000],
    ])
    expect(cashflowHistory(data, 'osobni', TODAY, 2).map((m) => m.month)).toEqual(['2026-10', '2026-11'])
  })

  it('bez výpisu nic', () => {
    expect(cashflowHistory({ ...data, transactions: [] }, 'osobni', TODAY)).toEqual([])
  })
})
