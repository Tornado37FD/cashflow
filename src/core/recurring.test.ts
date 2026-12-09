import { describe, expect, it } from 'vitest'
import { nextDue } from './calc.ts'
import { recurringList } from './recurring.ts'
import { cashflowDataSchema, type Recurring } from './schema.ts'
import { STARTER_CATEGORIES } from './starter.ts'

// Fiktivní platby – žádná skutečná data.
const TODAY = new Date(2026, 11, 8) // 8. 12. 2026

const rec = (r: Partial<Recurring> & Pick<Recurring, 'id' | 'amount' | 'category' | 'scope'>): Recurring => ({
  name: r.id,
  frequency: 'mesicne',
  isSubscription: false,
  source: 'rucne',
  active: true,
  ...r,
})

const data = cashflowDataSchema.parse({
  version: 1,
  categories: STARTER_CATEGORIES,
  recurring: [
    rec({ id: 'najem', amount: 20000, category: 'bydleni', scope: 'osobni', nextDate: '2026-12-15' }),
    rec({ id: 'streaming', amount: -300, category: 'predplatne', scope: 'osobni', isSubscription: true, source: 'detekovano' }),
    rec({ id: 'domena', amount: 1200, frequency: 'rocne', category: 'predplatne', scope: 'osobni', isSubscription: true, nextDate: '2026-03-01' }),
    rec({ id: 'software', amount: 600, category: 'naklady-firmy', scope: 'firma', isSubscription: true }),
    rec({ id: 'faktura', amount: 90000, category: 'faktura', scope: 'firma' }),
    rec({ id: 'investice', amount: 5000, category: 'investice', scope: 'osobni' }),
    rec({ id: 'posilovna', amount: 900, category: 'zabava-a-sport', scope: 'osobni', active: false }),
  ],
})

describe('nextDue', () => {
  it('posune prošlé datum o frekvenci, bez data vrátí null', () => {
    expect(nextDue({ nextDate: '2026-12-15', frequency: 'mesicne' }, TODAY)).toEqual(new Date(2026, 11, 15))
    expect(nextDue({ nextDate: '2026-11-20', frequency: 'mesicne' }, TODAY)).toEqual(new Date(2026, 11, 20))
    expect(nextDue({ nextDate: '2026-03-01', frequency: 'rocne' }, TODAY)).toEqual(new Date(2027, 2, 1))
    expect(nextDue({ nextDate: '2026-12-08', frequency: 'tydne' }, TODAY)).toEqual(TODAY)
    expect(nextDue({ nextDate: null, frequency: 'mesicne' }, TODAY)).toBeNull()
  })
})

describe('recurringList', () => {
  it('osobní pohled: skupiny podle druhu, seřazené od nejdražší, neaktivní zvlášť', () => {
    const list = recurringList(data, 'osobni', TODAY)
    expect(list.groups.map((g) => g.title)).toEqual(['Výdaje', 'Převody a investice'])
    expect(list.groups[0].rows.map((r) => r.item.id)).toEqual(['najem', 'streaming', 'domena'])
    expect(list.groups[0].rows[2]).toMatchObject({ monthly: 100, yearly: 1200 })
    expect(list.inactive.map((r) => r.item.id)).toEqual(['posilovna'])
    expect(list.expenses).toBe(20400)
    expect(list.subscriptions).toBe(400)
    expect(list.income).toBe(0)
  })

  it('firemní pohled ukáže jen firemní platby', () => {
    const list = recurringList(data, 'firma', TODAY)
    expect(list.groups.map((g) => g.title)).toEqual(['Výdaje', 'Příjmy'])
    expect(list.expenses).toBe(600)
    expect(list.income).toBe(90000)
  })
})
