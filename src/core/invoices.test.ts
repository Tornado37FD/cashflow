import { describe, expect, it } from 'vitest'
import { SAMPLE_EXPENSES_CSV, SAMPLE_INVOICES_CSV } from './fakturoid.fixtures.ts'
import { readFakturoidCsv, readFakturoidExpensesCsv } from './fakturoid.ts'
import { defaultVatFrom, importExpenses, importInvoices, invoiceEffects, invoiceForPayment, pairPayments, syncInvoices, syncVatReserve, vatReserveOf } from './invoices.ts'
import { confirmAllSuggestions, suggestion } from './suggest.ts'
import { receivables, receivablesTotal } from './receivables.ts'
import { cashflowDataSchema, type CashflowData, type Invoice, type Transaction } from './schema.ts'
import { STARTER_CATEGORIES } from './starter.ts'

// Fiktivní firma, odběratel a částky.
const parsed = readFakturoidCsv(SAMPLE_INVOICES_CSV)
if (!parsed.ok) throw new Error(parsed.error)
const INVOICES = parsed.invoices
const parsedExpenses = readFakturoidExpensesCsv(SAMPLE_EXPENSES_CSV)
if (!parsedExpenses.ok) throw new Error(parsedExpenses.error)
const EXPENSES = parsedExpenses.expenses

const base: CashflowData = cashflowDataSchema.parse({
  version: 1,
  accounts: [
    { id: 'firma', name: 'Podnikatelský', scope: 'firma', kind: 'bezny', currency: 'CZK', balance: 50000, updatedAt: null },
    { id: 'osobni', name: 'Osobní', scope: 'osobni', kind: 'bezny', currency: 'CZK', balance: 10000, updatedAt: null },
  ],
  reserves: [{ id: 'r-dph', name: 'DPH k odvodu', scope: 'firma', amount: 3000 }],
  categories: STARTER_CATEGORIES,
})

const pay = (id: string, date: string, amount: number, extra: Partial<Transaction> = {}): Transaction => ({
  id,
  date,
  amount,
  currency: 'CZK',
  accountId: 'firma',
  scope: 'firma',
  type: amount < 0 ? 'vydaj' : 'prijem',
  source: 'airbank-csv',
  counterparty: 'FIKTIVNI ODBERATEL SRO',
  // příchozí platba potvrzená ve frontě jako Faktura (core/suggest.ts)
  ...(amount > 0 ? { category: 'faktura' } : {}),
  ...extra,
})

const imported = (vatFrom?: string) => importInvoices(base, INVOICES, vatFrom).data
const byNumber = (data: CashflowData, number: string) => data.invoices.find((i) => i.number === number) as Invoice

describe('import faktur', () => {
  it('přidá nové, opakovaný import nic nezdvojí', () => {
    const first = importInvoices(base, INVOICES, '2026-11-01')
    expect([first.added, first.updated]).toEqual([3, 0])
    expect(first.data.settings.vatReserveFrom).toBe('2026-11-01')
    const again = importInvoices(first.data, INVOICES, '2026-10-01')
    expect([again.added, again.updated]).toEqual([0, 0])
    expect(again.data.invoices).toHaveLength(3)
    expect(again.data.settings.vatReserveFrom).toBe('2026-11-01') // začátek se nemění
  })

  it('aktualizuje podle čísla faktury, spárovanou zaplacenou nevrátí na čeká', () => {
    const paired = { ...imported(), invoices: imported().invoices.map((i) => (i.number === '2026101' ? { ...i, status: 'zaplaceno' as const, paidOn: '2026-12-10', paymentTransactionId: 'p1' } : i)) }
    const changed = INVOICES.map((i) => (i.number === '2026101' ? { ...i, dueOn: '2026-12-20' } : i))
    const result = importInvoices(paired, changed)
    expect(result.updated).toBe(1)
    expect(byNumber(result.data, '2026101')).toMatchObject({ dueOn: '2026-12-20', status: 'zaplaceno', paidOn: '2026-12-10', paymentTransactionId: 'p1' })
  })

  it('výchozí začátek DPH = první den minulého měsíce', () => {
    expect(defaultVatFrom('2026-12-09')).toBe('2026-11-01')
    expect(defaultVatFrom('2027-01-15')).toBe('2026-12-01')
  })
})

describe('párování s platbami', () => {
  it('nepotvrzenou platbu nepáruje, jen ji navrhne jako fakturu', () => {
    const t = pay('p1', '2026-12-12', 12000, { variableSymbol: '2026101', counterparty: 'Někdo jiný', category: undefined })
    const data = { ...imported(), transactions: [t] }
    expect(pairPayments(data)).toBe(data)
    expect(invoiceForPayment(data, t)?.number).toBe('2026101')
    expect(suggestion(data, t)).toMatchObject({ category: { id: 'faktura' }, reason: 'faktura 2026101' })
  })

  it('návrh pro příchozí platbu: převod z vlastního účtu, kategorie z Air Bank, jinak nic', () => {
    const accounts = [
      { ...base.accounts[0], accountNumber: '2222222222/3030' },
      { ...base.accounts[1], accountNumber: '1111111111/3030' },
    ]
    const data = { ...imported(), accounts }
    const transfer = pay('t', '2026-12-12', 5000, { accountId: 'osobni', scope: 'osobni', counterpartyAccount: '2222222222/3030', category: undefined })
    expect(suggestion(data, transfer)).toMatchObject({ category: { id: 'vyber-z-firmy' }, reason: 'převod z vlastního účtu' })
    const bonus = pay('b', '2026-12-12', 777, { accountId: 'osobni', scope: 'osobni', bankCategory: 'bonus', category: undefined })
    expect(suggestion(data, bonus)).toMatchObject({ category: { id: 'bonus' }, reason: 'podle kategorie v Air Bank' })
    expect(suggestion(data, pay('x', '2026-12-12', 3, { accountId: 'osobni', scope: 'osobni', category: undefined }))).toBeUndefined()
    expect(suggestion(data, pay('y', '2026-12-12', -3))).toBeUndefined()
  })

  it('potvrdit všechny návrhy zařadí jen platby s návrhem', () => {
    const invoice = pay('p1', '2026-12-12', 12000, { variableSymbol: '2026101', category: undefined })
    const bonus = pay('b', '2026-12-12', 777, { accountId: 'osobni', scope: 'osobni', bankCategory: 'bonus', category: undefined })
    const none = pay('x', '2026-12-12', 3, { accountId: 'osobni', scope: 'osobni', category: undefined })
    const { data, changed } = confirmAllSuggestions({ ...imported(), transactions: [invoice, bonus, none] })
    expect(changed.sort()).toEqual(['b', 'p1'])
    expect(data.transactions.map((t) => t.category)).toEqual(['faktura', 'bonus', undefined])
    expect(pairPayments(data).invoices.find((i) => i.number === '2026101')?.status).toBe('zaplaceno')
  })

  it('platba vrácená do fronty fakturu uvolní a znovu se navrhne', () => {
    const t = pay('p1', '2026-12-12', 12000, { variableSymbol: '2026101' })
    const paired = pairPayments({ ...imported(), transactions: [t] })
    expect(paired.invoices.find((i) => i.number === '2026101')?.paymentTransactionId).toBe('p1')
    const undone = { ...paired, transactions: [{ ...t, category: undefined }] }
    const released = pairPayments(undone)
    expect(released.invoices.find((i) => i.number === '2026101')?.paymentTransactionId).toBeNull()
    expect(suggestion(released, released.transactions[0])).toMatchObject({ reason: 'faktura 2026101' })
  })

  it('potvrzenou platbu spáruje podle variabilního symbolu', () => {
    const data = { ...imported(), transactions: [pay('p1', '2026-12-12', 12000, { variableSymbol: '2026101', counterparty: 'Někdo jiný' })] }
    const next = pairPayments(data)
    expect(byNumber(next, '2026101')).toMatchObject({ status: 'zaplaceno', paidOn: '2026-12-12', paymentTransactionId: 'p1' })
  })

  it('bez VS podle částky a protistrany, nejstarší čekající faktura první', () => {
    const data = { ...imported(), transactions: [pay('p0', '2026-11-29', 12100), pay('p1', '2026-12-10', 12100)] }
    const next = pairPayments(data)
    expect(byNumber(next, '2026101').paymentTransactionId).toBe('p1') // p0 je před vystavením
  })

  it('fakturu zaplacenou ve Fakturoidu spáruje s platbou kolem data úhrady', () => {
    const data = { ...imported(), transactions: [pay('p1', '2026-11-11', 9680)] }
    const next = pairPayments(data)
    expect(byNumber(next, '2026100')).toMatchObject({ paidOn: '2026-11-10', paymentTransactionId: 'p1' })
  })

  it('nepáruje cizí protistranu, osobní účet, odchozí ani už zařazenou mimo příjmy', () => {
    const data = {
      ...imported(),
      transactions: [
        pay('a', '2026-12-10', 12100, { counterparty: 'Úplně jiná firma' }),
        pay('b', '2026-12-10', 12100, { accountId: 'osobni', scope: 'osobni' }),
        pay('c', '2026-12-10', -12100),
        pay('d', '2026-12-10', 12100, { category: 'mezi-vlastnimi-ucty', type: 'prevod' }),
      ],
    }
    expect(pairPayments(data)).toBe(data)
  })
})

describe('rezerva DPH k odvodu', () => {
  it('bez zvoleného začátku se nemění', () => {
    const data = imported()
    expect(syncVatReserve(data)).toBe(data)
  })

  it('přičte DPH z faktur s DUZP od začátku, ne stornované, a jen jednou', () => {
    const data = syncVatReserve(imported('2026-11-01'))
    expect(vatReserveOf(data)?.amount).toBe(3000 + 2100) // říjnová faktura je před začátkem, storno se nepočítá
    expect(syncVatReserve(data)).toBe(data)
    // Storno faktury DPH z rezervy zase odečte.
    const cancelled = { ...data, invoices: data.invoices.map((i) => (i.number === '2026101' ? { ...i, status: 'stornovano' as const } : i)) }
    expect(vatReserveOf(syncVatReserve(cancelled))?.amount).toBe(3000)
  })

  it('platba DPH vyrovná faktury s DUZP před svým měsícem, i s odpočtem z nákladů', () => {
    // Listopadová faktura (DPH 2100) a prosincová (DPH 420). Za listopad se platí jen 1500,
    // protože 600 je odpočet DPH z nákladů.
    const december: Invoice = { ...byNumber(imported(), '2026101'), id: 'fakturoid:2026102', number: '2026102', taxableDate: '2026-12-05', vat: 420 }
    const start = { ...imported('2026-11-01'), invoices: [...imported('2026-11-01').invoices, december] }
    const payments = [pay('dph-10', '2026-11-25', -900, { category: 'dph', type: 'vydaj' }), pay('dph-11', '2026-12-24', -1500, { category: 'dph', type: 'vydaj' })]
    const data = syncVatReserve({ ...start, transactions: payments })
    // Platba v listopadu je ještě za říjen (ten je před začátkem), prosincová vyrovná listopad.
    expect(vatReserveOf(data)?.amount).toBe(3000 + 420)
    expect(syncVatReserve(data)).toBe(data)
    // Bez platby za listopad je jeho DPH zpátky v rezervě.
    const undone = { ...data, transactions: data.transactions.map((t) => (t.id === 'dph-11' ? { ...t, category: undefined } : t)) }
    expect(vatReserveOf(syncVatReserve(undone))?.amount).toBe(3000 + 2100 + 420)
  })

  it('starší značku u platby DPH vrátí a smaže', () => {
    const old = syncVatReserve(imported('2026-11-01')) // rezerva 5100
    const migrated = {
      ...old,
      reserves: old.reserves.map((r) => ({ ...r, amount: r.amount - 1500 })), // stará verze odečetla zaplacenou částku
      transactions: [pay('dph-11', '2026-12-24', -1500, { category: 'dph', type: 'vydaj', vatReserved: -1500 })],
    }
    const data = syncVatReserve(migrated)
    expect(vatReserveOf(data)?.amount).toBe(3000)
    expect(data.transactions[0].vatReserved).toBeUndefined()
  })

  it('odečte DPH z nákladů podle DUZP, platba DPH vyrovná i je', () => {
    const imported = importExpenses(importInvoices(base, INVOICES, '2026-11-01').data, EXPENSES)
    expect([imported.added, imported.updated]).toEqual([6, 0])
    expect(importExpenses(imported.data, EXPENSES).added).toBe(0)
    const data = syncVatReserve(imported.data)
    // + faktura 2100; − 210, − 173,55 (prosinec), − 21 € × 25 = 525. Říjnový náklad je před začátkem,
    // neuznatelný a přenesená daňová povinnost mají DPH 0.
    expect(vatReserveOf(data)?.amount).toBe(3000 + 2100 - 210 - 173.55 - 525)
    expect(syncVatReserve(data)).toBe(data)
    // Platba za listopad vyrovná listopadovou fakturu i náklady, prosincová účtenka zůstane.
    const paid = syncVatReserve({ ...data, transactions: [pay('dph-11', '2026-12-24', -1365, { category: 'dph', type: 'vydaj' })] })
    expect(vatReserveOf(paid)?.amount).toBe(3000 - 173.55)
  })

  it('náklady samy začátek pro DPH nastaví, jen když chybí', () => {
    expect(importExpenses(base, EXPENSES, '2026-11-01').data.settings.vatReserveFrom).toBe('2026-11-01')
    const set = { ...base, settings: { ...base.settings, vatReserveFrom: '2026-10-01' } }
    expect(importExpenses(set, EXPENSES, '2026-11-01').data.settings.vatReserveFrom).toBe('2026-10-01')
  })

  it('chybějící rezervu založí', () => {
    const data = syncVatReserve({ ...imported('2026-11-01'), reserves: [] }, () => 'nova')
    expect(data.reserves).toEqual([{ id: 'nova', name: 'DPH k odvodu', scope: 'firma', amount: 2100 }])
  })

  it('účinky importu: spárované faktury a změna rezervy', () => {
    const before = imported('2026-11-01')
    const after = syncInvoices({ ...before, transactions: [pay('p1', '2026-12-12', 12100, { variableSymbol: '2026101' })] })
    const effects = invoiceEffects(base, after)
    expect(effects.paid.map((i) => i.number)).toEqual(['2026101'])
    expect(effects.vatChange).toBe(2100)
  })
})

describe('pohledávky', () => {
  it('nezaplacené faktury, po splatnosti zvlášť', () => {
    const data = imported()
    expect(receivablesTotal(data)).toBe(12100)
    expect(receivables(data, '2026-12-14')).toMatchObject({ total: 12100, overdueTotal: 0 })
    const late = receivables(data, '2026-12-15')
    expect(late.overdue.map((i) => i.number)).toEqual(['2026101'])
    expect(late.overdueTotal).toBe(12100)
  })
})
