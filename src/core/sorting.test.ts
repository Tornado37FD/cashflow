import { describe, expect, it } from 'vitest'
import { applyImport } from './importer.ts'
import { readAirBankCsv } from './airbank.ts'
import { SAMPLE_CSV, SAMPLE_FILE } from './airbank.fixtures.ts'
import { cashflowDataSchema, type Account, type CashflowData, type Transaction } from './schema.ts'
import { assignGroup, autoSort, bankCategoryFor, groupCategories, ownTransferCategory, queueReason, queueSummary, sameCounterpartyGroup, splitGroup, undoAssignment, unsortedGroups } from './sorting.ts'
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

const data = (transactions: Transaction[], map: Record<string, string> = {}): CashflowData =>
  cashflowDataSchema.parse({ version: 1, settings: { airbankCategoryMap: map }, accounts: [PERSONAL, FIRM, INVEST, SAVINGS], categories: STARTER_CATEGORIES, transactions })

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

  it('autoSort zařadí odchozí převod jako převod a scope nechá podle účtu', () => {
    const out = tx('fi', -20000, { counterpartyAccount: '1111111111/3030' })
    const { data: next, sorted } = autoSort(data([out]))
    expect(sorted).toEqual([out.id])
    expect(byId(next, out.id)).toMatchObject({ category: 'vyber-z-firmy', type: 'prevod', scope: 'firma' })
  })
})

describe('kategorie z Air Bank', () => {
  it('stejný název bez ohledu na velikost písmen a diakritiku, jiný přes airbankCategoryMap', () => {
    const d = data([], { 'Nákupy potravin': 'jidlo' })
    expect(bankCategoryFor(d, 'JIDLO')?.id).toBe('jidlo')
    expect(bankCategoryFor(d, 'nakupy potravin')?.id).toBe('jidlo')
    expect(bankCategoryFor(d, 'Neznámá')).toBeUndefined()
    expect(bankCategoryFor(d, undefined)).toBeUndefined()
  })

  it('výdaje zařadí samy, příchozí platby nikdy (ani převod, ani s kategorií z Air Bank)', () => {
    const food = tx('os', -300, { counterparty: 'Fiktivní pekárna', bankCategory: 'Jídlo' })
    const unknown = tx('os', -100, { counterparty: 'Fiktivní kino', bankCategory: 'Kultura' })
    const bonus = tx('os', 5000, { counterparty: 'Fiktivní zaměstnavatel', bankCategory: 'Bonus' })
    const transferIn = tx('os', 20000, { counterpartyAccount: '2222222222/3030' })
    const { data: next, sorted } = autoSort(data([food, unknown, bonus, transferIn]))
    expect(sorted).toEqual([food.id])
    expect(byId(next, food.id)).toMatchObject({ category: 'jidlo', type: 'vydaj' })
  })

  it('platby s kategorií nemění a bez změny vrátí stejná data', () => {
    const done = tx('os', -100, { counterparty: 'Fiktivní pekárna', category: 'ostatni', bankCategory: 'Jídlo' })
    const d = data([done])
    expect(autoSort(d)).toEqual({ data: d, sorted: [] })
  })
})

describe('fronta k roztřídění', () => {
  it('výdaje seskupí podle protistrany, nejčastější nahoře, příchozí platby každou zvlášť na konci', () => {
    const d = data([
      tx('os', -100, { counterparty: 'Fiktivní kavárna', date: '2026-11-01' }),
      tx('os', -120, { counterparty: 'FIKTIVNÍ KAVÁRNA', date: '2026-11-08' }),
      tx('os', 50, { counterparty: 'Fiktivní kavárna' }),
      tx('os', 60, { counterparty: 'Fiktivní kavárna' }),
      tx('os', -999, { counterparty: 'Fiktivní elektro' }),
      tx('os', -10, { counterpartyAccount: '7777777777/0100' }),
      tx('os', -5, { message: 'Bez protistrany' }),
      tx('os', -1, { counterparty: 'Hotovo', category: 'ostatni' }),
    ])
    const groups = unsortedGroups(d)
    expect(groups.map((g) => [g.title, g.transactions.length, g.total, g.incoming])).toEqual([
      ['Fiktivní kavárna', 2, -220, false],
      ['Fiktivní elektro', 1, -999, false],
      ['7777777777/0100', 1, -10, false],
      ['Bez protistrany', 1, -5, false],
      ['Fiktivní kavárna', 1, 60, true],
      ['Fiktivní kavárna', 1, 50, true],
    ])
    expect(groups[0].transactions.map((t) => t.date)).toEqual(['2026-11-08', '2026-11-01'])
    expect(groups[0].scope).toBe('osobni')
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

  it('assignGroup zařadí celou skupinu a jde vrátit', () => {
    const a = tx('os', -100, { counterparty: 'Fiktivní kavárna' })
    const b = tx('os', -120, { counterparty: 'Fiktivní kavárna' })
    const other = tx('os', -999, { counterparty: 'Fiktivní elektro' })
    const before = data([a, b, other])
    const group = unsortedGroups(before)[0]
    const result = assignGroup(before, group, 'jidlo')
    expect(result.changed.sort()).toEqual([a.id, b.id].sort())
    expect(byId(result.data, a.id)).toMatchObject({ category: 'jidlo', type: 'vydaj', scope: 'osobni' })
    expect(byId(result.data, other.id).category).toBeUndefined()
    expect(undoAssignment(result.data, result.changed).transactions).toEqual(before.transactions)
  })

  it('firemní náklad z osobního účtu přepne platbu do firmy (ruční přepnutí)', () => {
    const a = tx('os', -2500, { counterparty: 'Fiktivní software' })
    const d = data([a])
    const result = assignGroup(d, unsortedGroups(d)[0], 'naklady-firmy')
    expect(byId(result.data, a.id)).toMatchObject({ category: 'naklady-firmy', scope: 'firma', type: 'vydaj' })
    expect(byId(undoAssignment(result.data, result.changed), a.id)).toMatchObject({ scope: 'osobni', type: 'vydaj' })
  })

  it('výdaje od jedné protistrany jde rozdělit a zařadit každý zvlášť', () => {
    const d = data([tx('os', -1000, { counterparty: 'Fiktivní Jan' }), tx('os', -2000, { counterparty: 'Fiktivní Jan' })])
    const [group] = unsortedGroups(d)
    const parts = splitGroup(group)
    expect(parts.map((p) => [p.transactions.length, p.total])).toEqual([
      [1, group.transactions[0].amount],
      [1, group.transactions[1].amount],
    ])
    const assigned = assignGroup(d, parts[0], 'darky')
    expect(assigned.data.transactions.filter((t) => t.category).map((t) => t.id)).toEqual([parts[0].transactions[0].id])
  })
})

describe('import s tříděním', () => {
  it('příchozí převod z podnikatelského účtu čeká na potvrzení, bankomat se zařadí sám', () => {
    const csv = SAMPLE_CSV
    const result = readAirBankCsv(SAMPLE_FILE, csv)
    if (!result.ok) throw new Error(result.error)
    // ve vzorku přišlo 15 000 Kč z účtu 1111111111/3030 – tady je to podnikatelský účet
    const own: Account = { ...PERSONAL, id: 'novy', accountNumber: undefined }
    const firm: Account = { ...FIRM, accountNumber: '1111111111/3030' }
    const d = cashflowDataSchema.parse({ version: 1, accounts: [own, firm], categories: STARTER_CATEGORIES })
    const imported = applyImport(d, [{ part: result.parts[0], account: own }], '2026-12-10')
    expect(imported).toMatchObject({ added: 4, sorted: 1 }) // jen bankomat
    expect(imported.data.transactions.find((t) => t.amount === 15000)?.category).toBeUndefined()
  })
})

describe('důvody ve frontě a souhrn', () => {
  it('příchozí, bez kategorie v Air Bank, neznámá kategorie', () => {
    const inc = tx('os', 1000, { bankCategory: 'Jídlo' })
    const none = tx('os', -100)
    const unknown1 = tx('os', -200, { bankCategory: 'Kultura' })
    const unknown2 = tx('os', -300, { bankCategory: 'kultura ' })
    const other = tx('os', -50, { bankCategory: 'Zvířata' })
    const done = tx('os', -10, { category: 'jidlo' })
    const d = data([inc, none, unknown1, unknown2, other, done])
    expect(queueReason(d, inc)).toBe('prichozi')
    expect(queueReason(d, none)).toBe('bez-kategorie')
    expect(queueReason(d, unknown1)).toBe('nezname')
    expect(queueSummary(d)).toEqual({
      counts: { prichozi: 1, 'bez-kategorie': 1, nezname: 3 },
      unknown: [
        { name: 'Kultura', count: 2 },
        { name: 'Zvířata', count: 1 },
      ],
    })
  })

  it('stejná protistrana naráz: všechny čekající příchozí od ní, jen ve stejném pohledu', () => {
    const a = tx('os', 1000, { counterparty: 'Fiktivní Novák', date: '2026-11-01' })
    const b = tx('os', 2000, { counterparty: 'fiktivní novák', date: '2026-11-20' })
    const firm = tx('fi', 3000, { counterparty: 'Fiktivní Novák' })
    const sorted = tx('os', 500, { counterparty: 'Fiktivní Novák', category: 'ostatni-prijmy' })
    const lone = tx('os', 700, { counterparty: 'Fiktivní Svoboda' })
    const d = data([a, b, firm, sorted, lone])
    const groups = unsortedGroups(d)
    const groupOf = (t: Transaction) => groups.find((g) => g.transactions[0].id === t.id)!
    const merged = sameCounterpartyGroup(d, groupOf(a))!
    expect(merged.transactions.map((t) => t.id)).toEqual([b.id, a.id])
    expect(merged.total).toBe(3000)
    expect(sameCounterpartyGroup(d, groupOf(lone))).toBeUndefined()
    const { data: next } = assignGroup(d, merged, 'ostatni-prijmy')
    expect(unsortedGroups(next).map((g) => g.transactions[0].id).sort()).toEqual([firm.id, lone.id].sort())
  })
})
