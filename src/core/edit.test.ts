import { describe, expect, it } from 'vitest'
import { OFFSET_SUFFIX, addQuickEntry, assetMonthly, isoDate, keepSign, manualEntries, newId, removeItem, upsertItem } from './edit.ts'
import { cashflowDataSchema, type CashflowData } from './schema.ts'
import { STARTER_CATEGORIES } from './starter.ts'

// Fiktivní data – žádná skutečná.
const base = (): CashflowData =>
  cashflowDataSchema.parse({
    version: 1,
    categories: STARTER_CATEGORIES,
    accounts: [
      { id: 'bezny', name: 'Běžný', scope: 'osobni', kind: 'bezny', currency: 'CZK', balance: 1000, updatedAt: null },
      { id: 'firemni', name: 'Firemní', scope: 'firma', kind: 'bezny', currency: 'CZK', balance: 2000, updatedAt: null },
    ],
    assets: [
      { id: 'auto', name: 'Auto', group: 'bere', class: 'auto', currency: 'CZK', currentValue: 100, monthlyCashflow: -10, liquid: false, priceSource: 'rucne', updatedAt: null },
    ],
    liabilities: [{ id: 'uver', name: 'Úvěr', principal: 50, monthlyPayment: 5, linkedAssetId: 'auto' }],
  })

let counter = 0
const ids = (prefix: string) => `${prefix}-${++counter}`

describe('upsertItem a removeItem', () => {
  it('přidá novou položku a nahradí existující podle id, originál nezmění', () => {
    const data = base()
    const added = upsertItem(data, 'reserves', { id: 'r1', name: 'DPH', scope: 'firma', amount: 10 })
    expect(added.reserves).toHaveLength(1)
    const changed = upsertItem(added, 'reserves', { id: 'r1', name: 'DPH', scope: 'firma', amount: 20 })
    expect(changed.reserves).toEqual([{ id: 'r1', name: 'DPH', scope: 'firma', amount: 20 }])
    expect(data.reserves).toHaveLength(0)
  })

  it('smazání aktiva zruší odkaz závazku, závazek zůstane', () => {
    const next = removeItem(base(), 'assets', 'auto')
    expect(next.assets).toHaveLength(0)
    expect(next.liabilities).toHaveLength(1)
    expect(next.liabilities[0].linkedAssetId).toBeUndefined()
  })
})

describe('pomocníci formulářů', () => {
  it('keepSign zachová záporný zápis z dat, nové je kladné', () => {
    expect(keepSign(-300, 450)).toBe(-450)
    expect(keepSign(300, 450)).toBe(450)
    expect(keepSign(undefined, -450)).toBe(450)
  })

  it('assetMonthly podle skupiny', () => {
    expect(assetMonthly('nosi', -1500)).toBe(1500)
    expect(assetMonthly('bere', 3000)).toBe(-3000)
    expect(assetMonthly('roste', 999)).toBe(0)
  })

  it('isoDate a newId', () => {
    expect(isoDate(new Date(2026, 0, 5))).toBe('2026-01-05')
    expect(newId('ucet')).toMatch(/^ucet-[0-9a-f]{8}$/)
  })
})

describe('addQuickEntry', () => {
  it('výdaj z hotovosti: výdaj v kategorii + přesun z Hotovosti, chybějící účet Hotovost CZK se založí', () => {
    const next = addQuickEntry(
      base(),
      { kind: 'vydaj', amount: 5000, categoryId: 'cestovani', date: '2026-12-08', note: ' Dovolená ', paidFrom: 'hotovost' },
      ids,
    )
    const cash = next.accounts.find((a) => a.kind === 'hotovost')
    expect(cash).toMatchObject({ name: 'Hotovost CZK', currency: 'CZK', balance: 0, scope: 'osobni' })
    expect(next.transactions).toHaveLength(2)
    const [main, offset] = next.transactions
    expect(main).toMatchObject({ amount: -5000, category: 'cestovani', type: 'vydaj', source: 'rucne', accountId: cash?.id, message: 'Dovolená', scope: 'osobni' })
    expect(offset).toMatchObject({ id: main.id + OFFSET_SUFFIX, amount: 5000, category: 'hotovost', type: 'vydaj' })
    // součet výdajů se nezměnil, jen se přesunul
    expect(main.amount + offset.amount).toBe(0)
  })

  it('příjem v hotovosti je jedna transakce, existující účet Hotovost se použije', () => {
    const data = upsertItem(base(), 'accounts', { id: 'cash', name: 'Peněženka', scope: 'osobni', kind: 'hotovost', currency: 'CZK', balance: 0, updatedAt: null })
    const next = addQuickEntry(data, { kind: 'prijem', amount: 800, categoryId: 'Ostatní příjmy', date: '2026-12-08', paidFrom: 'hotovost' }, ids)
    expect(next.accounts).toHaveLength(3)
    expect(next.transactions).toEqual([expect.objectContaining({ amount: 800, category: 'ostatni-prijmy', type: 'prijem', accountId: 'cash' })])
  })

  it('jednorázový výdaj z účtu: bez přesunu, účet podle scope', () => {
    const next = addQuickEntry(base(), { kind: 'vydaj', amount: 12000, categoryId: 'naklady-firmy', date: '2026-12-08', paidFrom: 'ucet' }, ids)
    expect(next.transactions).toHaveLength(1)
    expect(next.transactions[0]).toMatchObject({ amount: -12000, scope: 'firma', accountId: 'firemni' })
    expect(next.accounts).toHaveLength(2)
  })

  it('smazání ručního výdaje smaže i jeho přesun a manualEntries přesuny neukazuje', () => {
    const data = addQuickEntry(base(), { kind: 'vydaj', amount: 100, categoryId: 'jidlo', date: '2026-12-08', paidFrom: 'hotovost' }, ids)
    const list = manualEntries(data, '2026-12', 'osobni')
    expect(list).toHaveLength(1)
    expect(manualEntries(data, '2026-11', 'osobni')).toHaveLength(0)
    expect(manualEntries(data, '2026-12', 'firma')).toHaveLength(0)
    expect(removeItem(data, 'transactions', list[0].id).transactions).toHaveLength(0)
  })
})

describe('jednorázový výdaj a investiční účet', () => {
  it('výdaj z účtu se nikdy nepřiřadí investičnímu účtu', () => {
    const data = cashflowDataSchema.parse({
      version: 1,
      categories: STARTER_CATEGORIES,
      accounts: [
        { id: 'invest', name: 'Investiční', scope: 'osobni', kind: 'investicni', currency: 'CZK', balance: 5000, updatedAt: null },
        { id: 'bezny', name: 'Běžný', scope: 'osobni', kind: 'bezny', currency: 'CZK', balance: 1000, updatedAt: null },
      ],
    })
    const next = addQuickEntry(data, { kind: 'vydaj', amount: 100, categoryId: 'jidlo', date: '2026-12-09', paidFrom: 'ucet' }, ids)
    expect(next.transactions[0].accountId).toBe('bezny')
  })
})
