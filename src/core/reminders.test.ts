import { describe, expect, it } from 'vitest'
import { importDue, upcomingRenewals } from './reminders.ts'
import { cashflowDataSchema, type CashflowData, type Recurring } from './schema.ts'

// Fiktivní platby a subskripce.
const sub = (id: string, nextDate: string, extra: Partial<Recurring> = {}): Recurring => ({
  id,
  name: id,
  amount: -1200,
  frequency: 'rocne',
  nextDate,
  category: 'predplatne',
  scope: 'osobni',
  isSubscription: true,
  source: 'rucne',
  active: true,
  ...extra,
})

const data: CashflowData = cashflowDataSchema.parse({
  version: 1,
  transactions: [{ id: 't', date: '2026-11-28', amount: -100, currency: 'CZK', accountId: 'a', scope: 'osobni', type: 'vydaj', source: 'airbank-csv' }],
  recurring: [
    sub('za-tyden', '2026-12-16'),
    sub('dnes', '2026-12-09'),
    sub('za-mesic', '2027-01-20'),
    sub('loni', '2025-12-20'), // posune se o rok na 20. 12. 2026
    sub('mesicni', '2026-12-10', { frequency: 'mesicne' }),
    sub('vypnuta', '2026-12-12', { active: false }),
    sub('neni-subskripce', '2026-12-12', { isSubscription: false }),
  ],
})

describe('připomínky', () => {
  it('stáhnout výpis: když se od začátku měsíce neimportovalo', () => {
    const today = new Date(2026, 11, 9)
    expect(importDue(data, today)).toBe(true)
    expect(importDue({ ...data, lastImport: { date: '2026-12-01', added: 1, sorted: 1 } }, today)).toBe(false)
    expect(importDue({ ...data, lastImport: { date: '2026-11-30', added: 1, sorted: 1 } }, today)).toBe(true)
    expect(importDue({ ...data, transactions: [] }, today)).toBe(false)
  })

  it('obnova roční subskripce do 14 dní, od nejbližší', () => {
    const renewals = upcomingRenewals(data, new Date(2026, 11, 9, 15, 30))
    expect(renewals.map((r) => [r.item.id, r.days])).toEqual([
      ['dnes', 0],
      ['za-tyden', 7],
      ['loni', 11],
    ])
  })
})

describe('daňové parametry', () => {
  it('v lednu připomenout, jinak jen když na letošek chybí', async () => {
    const { taxParamsCheck } = await import('./reminders.ts')
    expect(taxParamsCheck(new Date(2099, 0, 5), true)).toEqual({ year: 2099, missing: false })
    expect(taxParamsCheck(new Date(2099, 1, 5), true)).toBeNull()
    expect(taxParamsCheck(new Date(2099, 5, 5), false)).toEqual({ year: 2099, missing: true })
  })
})
