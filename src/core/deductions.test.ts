import { describe, expect, it } from 'vitest'
import { deductions, deductionsCardDue } from './deductions.ts'
import { cashflowDataSchema, type CashflowData, type Transaction } from './schema.ts'

// Fiktivní aktiva a platby.
const asset = (id: string, extra: object) => ({ id, name: id, group: 'roste', class: 'penzijni', currency: 'CZK', currentValue: 0, monthlyCashflow: 0, liquid: false, priceSource: 'rucne', updatedAt: null, ...extra })
const tx = (id: string, date: string, amount: number, extra: Partial<Transaction>): Transaction => ({ id, date, amount, currency: 'CZK', accountId: 'b', scope: 'osobni', type: 'prevod', source: 'airbank-csv', ...extra })

const data: CashflowData = cashflowDataSchema.parse({
  version: 1,
  assets: [
    asset('penzijni', { taxDeduction: 'penzijni_dip_zivotni', contributionMatch: '1111222233/0800' }),
    asset('zivotni', { class: 'jine', taxDeduction: 'penzijni_dip_zivotni', contributionMatch: 'Fiktivní pojišťovna' }),
    asset('akcie', { class: 'akcie' }),
  ],
  transactions: [
    ...Array.from({ length: 10 }, (_, i) => tx(`p${i}`, `2099-${String(i + 1).padStart(2, '0')}-10`, -3_000, { counterpartyAccount: '000000-1111222233/0800' })),
    tx('z1', '2099-03-01', -12_000, { counterparty: 'FIKTIVNI POJISTOVNA a.s.' }),
    tx('vratka', '2099-04-01', 500, { counterparty: 'Fiktivní pojišťovna' }),
    tx('lonska', '2098-12-10', -3_000, { counterpartyAccount: '1111222233/0800' }),
    tx('jina', '2099-05-10', -9_000, { counterparty: 'Obchod' }),
  ],
})

describe('odpočty', () => {
  it('sečte letošní platby příjemcům podle čísla účtu nebo názvu, proti limitu', () => {
    const d = deductions(data, 2099, 48_000)
    expect(d.items.map((i) => [i.asset.id, i.paid])).toEqual([
      ['penzijni', 30_000],
      ['zivotni', 12_000],
    ])
    expect(d).toMatchObject({ total: 42_000, counted: 42_000, remaining: 6_000 })
    expect(deductions(data, 2099, 40_000)).toMatchObject({ counted: 40_000, remaining: 0 })
  })

  it('karta jen od října a jen s aktivy na odpočet', () => {
    expect(deductionsCardDue(data, new Date(2099, 8, 30))).toBe(false)
    expect(deductionsCardDue(data, new Date(2099, 9, 1))).toBe(true)
    expect(deductionsCardDue({ ...data, assets: [] }, new Date(2099, 11, 1))).toBe(false)
  })
})
