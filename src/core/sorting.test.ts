import { describe, expect, it } from 'vitest'
import { applyImport } from './importer.ts'
import { readAirBankCsv } from './airbank.ts'
import { SAMPLE_CSV, SAMPLE_FILE } from './airbank.fixtures.ts'
import { cashflowDataSchema, type Account, type CashflowData, type Rule, type Transaction } from './schema.ts'
import { assignGroup, autoSort, forgetRule, groupCategories, ownTransferCategory, ruleMatches, splitGroup, undoAssignment, unsortedGroups } from './sorting.ts'
import { STARTER_CATEGORIES } from './starter.ts'

// Vymyšlené účty a platby.
const PERSONAL: Account = { id: 'os', name: 'Osobní', scope: 'osobni', kind: 'bezny', currency: 'CZK', balance: 0, accountNumber: '1111111111/3030', updatedAt: null }
const FIRM: Account = { id: 'fi', name: 'Podnikatelský', scope: 'firma', kind: 'bezny', currency: 'CZK', balance: 0, accountNumber: '2222222222/3030', updatedAt: null }
const INVEST: Account = { id: 'inv', name: 'Investiční', scope: 'osobni', kind: 'investicni', currency: 'CZK', balance: 0, accountNumber: '3333333333/3030', updatedAt: null }
const SAVINGS: Account = { id: 'sp', name: 'Spořicí', scope: 'osobni', kind: 'sporici', currency: 'CZK', balance: 0, accountNumber: '4444444444/3030', updatedAt: null }

let seq = 0
const tx = (accountId: string, amount: number, extra: Partial<Transaction> = {}): Transaction => ({
  id: `t${++seq}`,
  date: '2026-11-15',
  amount,
  currency: 'CZK',
  accountId,
  scope: accountId === 'fi' ? 'firma' : 'osobni',
  type: amount < 0 ? 'vydaj' : 'prijem',
  source: 'airbank-csv',
  ...extra,
})

const rule = (contains: string, category: string, extra: Partial<Rule> = {}): Rule => ({
  id: `r-${contains}`,
  field: 'protistrana',
  contains,
  category,
  scope: 'osobni',
  createdFrom: 'seed',
  ...extra,
})

const data = (transactions: Transaction[], rules: Rule[] = []): CashflowData =>
  cashflowDataSchema.parse({ version: 1, accounts: [PERSONAL, FIRM, INVEST, SAVINGS], categories: STARTER_CATEGORIES, rules, transactions })

const byId = (d: CashflowData, id: string) => d.transactions.find((t) => t.id === id)!

describe('převody mezi vlastními účty', () => {
  it('z podnikatelského na osobní je Výběr z firmy na obou stranách', () => {
    const out = tx('fi', -20000, { counterpartyAccount: '1111111111/3030' })
    const inc = tx('os', 20000, { counterpartyAccount: '2222222222/3030' })
    const d = data([out, inc])
    expect(ownTransferCategory(d, out)).toBe('vyber-z-firmy')
    expect(ownTransferCategory(d, inc)).toBe('vyber-z-firmy')
  })

  it('na investiční účet je Investice, na spořicí Mezi vlastními účty, cizí účet nic', () => {
    const d = data([])
    expect(ownTransferCategory(d, tx('os', -5000, { counterpartyAccount: '3333333333/3030' }))).toBe('investice')
    expect(ownTransferCategory(d, tx('os', 545.4, { counterpartyAccount: '4444444444/3030' }))).toBe('mezi-vlastnimi-ucty')
    expect(ownTransferCategory(d, tx('os', 1000, { counterpartyAccount: '1111111111/3030' }))).toBeUndefined() // sám na sebe ne
    expect(ownTransferCategory(d, tx('os', -100, { counterpartyAccount: '9999999999/0100' }))).toBeUndefined()
  })

  it('autoSort zařadí převod jako převod a scope nechá podle účtu', () => {
    const out = tx('fi', -20000, { counterpartyAccount: '1111111111/3030' })
    const { data: next, sorted } = autoSort(data([out]))
    expect(sorted).toEqual([out.id])
    expect(byId(next, out.id)).toMatchObject({ category: 'vyber-z-firmy', type: 'prevod', scope: 'firma' })
  })
})

describe('pravidla', () => {
  it('protistrana bez ohledu na velikost písmen a diakritiku', () => {
    expect(ruleMatches(rule('potraviny', 'jidlo'), tx('os', -100, { counterparty: 'FIKTIVNÍ POTRAVINY Praha' }))).toBe(true)
    expect(ruleMatches(rule('potraviny', 'jidlo'), tx('os', -100, { counterparty: 'Kavárna' }))).toBe(false)
    expect(ruleMatches(rule('', 'jidlo'), tx('os', -100, { counterparty: 'Cokoli' }))).toBe(false)
  })

  it('zpráva a číslo protiúčtu', () => {
    expect(ruleMatches(rule('najem', 'bydleni', { field: 'zprava' }), tx('os', -100, { message: 'Nájem prosinec' }))).toBe(true)
    expect(ruleMatches(rule('5555555555', 'energie-a-sluzby', { field: 'ucet' }), tx('os', -100, { counterpartyAccount: '5555555555/0800' }))).toBe(true)
  })

  it('platí jen pro účty stejného scope; ruční opravy mají přednost před startovními', () => {
    const personal = tx('os', -300, { counterparty: 'Fiktivní e-shop' })
    const firm = tx('fi', -300, { counterparty: 'Fiktivní e-shop' })
    const rules = [rule('e-shop', 'ostatni'), rule('fiktivni e-shop', 'darky', { createdFrom: 'oprava', id: 'oprava' })]
    const { data: next, sorted } = autoSort(data([personal, firm], rules))
    expect(sorted).toEqual([personal.id])
    expect(byId(next, personal.id).category).toBe('darky')
    expect(byId(next, firm.id).category).toBeUndefined()
  })

  it('platby s kategorií nemění a bez změny vrátí stejná data', () => {
    const done = tx('os', -100, { counterparty: 'Fiktivní pekárna', category: 'ostatni' })
    const d = data([done], [rule('pekarna', 'jidlo')])
    expect(autoSort(d)).toEqual({ data: d, sorted: [] })
  })
})

describe('fronta k roztřídění', () => {
  it('seskupí podle protistrany, zvlášť příchozí a odchozí, nejčastější nahoře', () => {
    const d = data([
      tx('os', -100, { counterparty: 'Fiktivní kavárna', date: '2026-11-01' }),
      tx('os', -120, { counterparty: 'FIKTIVNÍ KAVÁRNA', date: '2026-11-08' }),
      tx('os', 50, { counterparty: 'Fiktivní kavárna' }),
      tx('os', -999, { counterparty: 'Fiktivní elektro' }),
      tx('os', -10, { counterpartyAccount: '7777777777/0100' }),
      tx('os', -5, { message: 'Bez protistrany' }),
      tx('os', -1, { counterparty: 'Hotovo', category: 'ostatni' }),
    ])
    const groups = unsortedGroups(d)
    expect(groups.map((g) => [g.title, g.transactions.length, g.total, g.incoming])).toEqual([
      ['Fiktivní kavárna', 2, -220, false],
      ['Fiktivní elektro', 1, -999, false],
      ['Fiktivní kavárna', 1, 50, true],
      ['7777777777/0100', 1, -10, false],
      ['Bez protistrany', 1, -5, false],
    ])
    expect(groups[0].transactions.map((t) => t.date)).toEqual(['2026-11-08', '2026-11-01'])
    expect(groups[0]).toMatchObject({ ruleField: 'protistrana', ruleText: 'Fiktivní kavárna', scope: 'osobni' })
    expect(groups[3]).toMatchObject({ ruleField: 'ucet', ruleText: '7777777777/0100' })
    expect(groups[4].ruleField).toBeUndefined()
  })

  it('kategorie k výběru: podle pohledu účtu a směru platby, převody vždy', () => {
    const d = data([tx('fi', -1000, { counterparty: 'Fiktivní dodavatel' }), tx('os', 500, { counterparty: 'Fiktivní banka' })])
    const [firmOut, personalIn] = unsortedGroups(d).sort((a, b) => a.total - b.total)
    const firm = groupCategories(d, firmOut)
    expect(firm.main.map((c) => c.id)).toEqual(['naklady-firmy', 'k-prefakturaci', 'dph', 'dane-a-odvody', 'investice', 'mezi-vlastnimi-ucty', 'vyber-z-firmy'])
    expect(firm.other.map((c) => c.id)).toContain('jidlo')
    const personal = groupCategories(d, personalIn)
    expect(personal.main.map((c) => c.id)).toEqual(['bonus', 'uroky-a-odmeny', 'ostatni-prijmy', 'investice', 'mezi-vlastnimi-ucty', 'vyber-z-firmy'])
  })

  it('assignGroup zařadí celou skupinu, s pravidlem i další platby, a jde vrátit', () => {
    const a = tx('os', -100, { counterparty: 'Fiktivní kavárna Praha' })
    const b = tx('os', -120, { counterparty: 'Fiktivní kavárna Praha' })
    const c = tx('os', -80, { counterparty: 'Fiktivní kavárna Brno' })
    const other = tx('os', -999, { counterparty: 'Fiktivní elektro' })
    const before = data([a, b, c, other])
    const group = unsortedGroups(before)[0]
    const result = assignGroup(before, group, 'jidlo', { field: 'protistrana', contains: ' Fiktivní kavárna ' }, () => 'pravidlo-1')
    expect(result.changed.sort()).toEqual([a.id, b.id, c.id].sort())
    expect(result.ruleId).toBe('pravidlo-1')
    expect(result.data.rules).toEqual([{ id: 'pravidlo-1', field: 'protistrana', contains: 'Fiktivní kavárna', category: 'jidlo', scope: 'osobni', createdFrom: 'oprava' }])
    expect(byId(result.data, c.id)).toMatchObject({ category: 'jidlo', type: 'vydaj', scope: 'osobni' })
    expect(byId(result.data, other.id).category).toBeUndefined()

    const undone = undoAssignment(result.data, result.changed, result.ruleId)
    expect(undone.rules).toEqual([])
    expect(undone.transactions).toEqual(before.transactions)
  })

  it('bez pravidla zařadí jen skupinu', () => {
    const a = tx('os', -100, { counterparty: 'Fiktivní kino' })
    const result = assignGroup(data([a]), unsortedGroups(data([a]))[0], 'zabava-a-sport')
    expect(result).toMatchObject({ changed: [a.id], ruleId: undefined })
    expect(result.data.rules).toEqual([])
  })

  it('firemní náklad z osobního účtu přepne platbu do firmy (ruční přepnutí)', () => {
    const a = tx('os', -2500, { counterparty: 'Fiktivní software' })
    const d = data([a])
    const result = assignGroup(d, unsortedGroups(d)[0], 'naklady-firmy', { field: 'protistrana', contains: 'Fiktivní software' })
    expect(byId(result.data, a.id)).toMatchObject({ category: 'naklady-firmy', scope: 'firma', type: 'vydaj' })
    // pravidlo patří k osobnímu účtu, ze kterého se platilo
    expect(result.data.rules[0].scope).toBe('osobni')
    // a vrácení vrátí i scope podle účtu
    expect(byId(undoAssignment(result.data, result.changed, result.ruleId), a.id)).toMatchObject({ scope: 'osobni', type: 'vydaj' })
  })
})

describe('import s tříděním', () => {
  it('převod z podnikatelského účtu se při importu zařadí sám', () => {
    const csv = SAMPLE_CSV
    const result = readAirBankCsv(SAMPLE_FILE, csv)
    if (!result.ok) throw new Error(result.error)
    // ve vzorku přišlo 15 000 Kč z účtu 1111111111/3030 – tady je to podnikatelský účet
    const own: Account = { ...PERSONAL, id: 'novy', accountNumber: undefined }
    const firm: Account = { ...FIRM, accountNumber: '1111111111/3030' }
    const d = cashflowDataSchema.parse({ version: 1, accounts: [own, firm], categories: STARTER_CATEGORIES })
    const imported = applyImport(d, [{ part: result.parts[0], account: own }], '2026-12-10')
    expect(imported).toMatchObject({ added: 4, sorted: 2 }) // výběr z firmy + bankomat
    expect(imported.data.transactions.find((t) => t.amount === 15000)).toMatchObject({ category: 'vyber-z-firmy', type: 'prevod', scope: 'osobni' })
  })
})

describe('zapomenout pravidlo a třídit po jedné', () => {
  it('pravidlo zmizí a jeho platby se vrátí k roztřídění, ručně zařazené zůstanou', () => {
    const r = rule('9999999999/0100', 'bonus', { field: 'ucet', createdFrom: 'oprava' })
    const a = tx('os', 1000, { counterpartyAccount: '9999999999/0100' })
    const b = tx('os', 2000, { counterpartyAccount: '9999999999/0100' })
    const c = tx('os', -500, { counterpartyAccount: '9999999999/0100', category: 'darky', type: 'vydaj' })
    const sorted = autoSort(data([a, b, c], [r])).data
    expect(byId(sorted, a.id).category).toBe('bonus')
    const next = forgetRule(sorted, r.id)
    expect(next.rules).toEqual([])
    expect([a, b, c].map((t) => byId(next, t.id).category)).toEqual([undefined, undefined, 'darky'])
  })

  it('skupinu rozdělí na jednotlivé platby bez pravidla', () => {
    const d = data([tx('os', 1000, { counterparty: 'Fiktivní Jan' }), tx('os', 2000, { counterparty: 'Fiktivní Jan' })])
    const [group] = unsortedGroups(d)
    const parts = splitGroup(group)
    expect(parts.map((p) => [p.transactions.length, p.total, p.ruleField])).toEqual([
      [1, group.transactions[0].amount, undefined],
      [1, group.transactions[1].amount, undefined],
    ])
    const assigned = assignGroup(d, parts[0], 'bonus')
    expect(assigned.data.transactions.filter((t) => t.category).map((t) => t.id)).toEqual([parts[0].transactions[0].id])
  })
})
