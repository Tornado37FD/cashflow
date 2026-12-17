import { describe, expect, it } from 'vitest'
import {
  actualMonth,
  envelopeShare,
  freeMoney,
  futureValue,
  importRange,
  monthEnd,
  monthlyAmount,
  netWorth,
  oneOffImpact,
  overview,
  passiveIncome,
  plannedCashflow,
  priceWithoutVat,
  recurringImpact,
  remainingThisMonth,
  shiftMonth,
} from './calc.ts'
import { cashflowDataSchema, type CashflowData, type Recurring, type Scope, type Transaction } from './schema.ts'
import { STARTER_CATEGORIES } from './starter.ts'

// Fiktivní domácnost – žádná skutečná data.
const TODAY = new Date(2026, 11, 8) // 8. 12. 2026

const rec = (r: Partial<Recurring> & Pick<Recurring, 'id' | 'amount' | 'category' | 'scope'>): Recurring => ({
  name: r.id,
  frequency: 'mesicne',
  isSubscription: false,
  source: 'rucne',
  active: true,
  ...r,
})

const data: CashflowData = cashflowDataSchema.parse({
  version: 1,
  settings: {
    envelopes: [
      { name: 'DPH', percent: 21, reserveId: 'r-dph' },
      { name: 'Daně', percent: 15, reserveId: 'r-dane' },
      { name: 'Rezerva', percent: 0.1, reserveId: 'r-rez' }, // i zápis jako podíl
    ],
  },
  categories: STARTER_CATEGORIES,
  recurring: [
    rec({ id: 'faktura', amount: 100000, category: 'faktura', scope: 'firma' }),
    rec({ id: 'bonus', amount: 12000, frequency: 'rocne', category: 'Bonus', scope: 'osobni' }), // kategorie podle názvu
    rec({ id: 'uroky', amount: 600, frequency: 'ctvrtletne', category: 'uroky a odmeny', scope: 'osobni' }), // bez diakritiky
    rec({ id: 'najem', amount: 20000, category: 'bydleni', scope: 'osobni', nextDate: '2026-12-15' }),
    rec({ id: 'netflix', amount: -300, category: 'predplatne', scope: 'osobni', nextDate: '2026-11-20' }), // záporné znaménko, prošlé datum
    rec({ id: 'software', amount: 1200, frequency: 'rocne', category: 'naklady-firmy', scope: 'firma' }),
    rec({ id: 'investice', amount: 5000, category: 'investice', scope: 'osobni' }), // převod, bez data
    rec({ id: 'dph', amount: 21000, frequency: 'ctvrtletne', category: 'dph', scope: 'firma' }), // z rezerv
    rec({ id: 'posilovna', amount: 900, category: 'zabava-a-sport', scope: 'osobni', active: false }),
    rec({ id: 'zahada', amount: 100, frequency: 'tydne', category: 'Neexistuje', scope: 'osobni', nextDate: '2026-12-10' }),
  ],
  accounts: [
    { id: 'bezny', name: 'Běžný', scope: 'osobni', kind: 'bezny', currency: 'CZK', balance: 50000, updatedAt: null },
    { id: 'sporici', name: 'Spořicí', scope: 'osobni', kind: 'sporici', currency: 'CZK', balance: 100000, updatedAt: null },
    { id: 'firemni', name: 'Firemní', scope: 'firma', kind: 'bezny', currency: 'CZK', balance: 80000, updatedAt: null },
    { id: 'usd', name: 'Hotovost USD', scope: 'osobni', kind: 'hotovost', currency: 'USD', balance: 200, updatedAt: null },
  ],
  assets: [
    { id: 'akcie', name: 'Akcie', group: 'nosi', class: 'akcie', currency: 'CZK', currentValue: 300000, monthlyCashflow: 1500, liquid: true, priceSource: 'rucne', updatedAt: null },
    { id: 'auto', name: 'Auto', group: 'bere', class: 'auto', currency: 'CZK', currentValue: 200000, monthlyCashflow: -3000, liquid: false, priceSource: 'rucne', updatedAt: null },
    { id: 'zlato', name: 'Zlato', group: 'roste', class: 'kov', currency: 'CZK', currentValue: 50000, monthlyCashflow: 0, liquid: true, priceSource: 'rucne', updatedAt: null },
  ],
  liabilities: [{ id: 'hypo', name: 'Hypotéka', principal: 1000000, monthlyPayment: 15000 }],
  reserves: [
    { id: 'r-dph', name: 'DPH', scope: 'firma', amount: 30000 },
    { id: 'r-dane', name: 'Daně', scope: 'firma', amount: 40000 },
    { id: 'r-rez', name: 'Finanční rezerva', scope: 'osobni', amount: 60000 },
  ],
})

const unknownWeekly = 100 * (52 / 12)

describe('monthlyAmount', () => {
  it('přepočte frekvence na měsíc a ignoruje znaménko', () => {
    expect(monthlyAmount({ amount: 1200, frequency: 'rocne' })).toBe(100)
    expect(monthlyAmount({ amount: 300, frequency: 'ctvrtletne' })).toBe(100)
    expect(monthlyAmount({ amount: -250, frequency: 'mesicne' })).toBe(250)
    expect(monthlyAmount({ amount: 12, frequency: 'tydne' })).toBe(52)
  })
})

describe('envelopeShare', () => {
  it('sečte obálky zapsané v procentech i jako podíl', () => {
    expect(envelopeShare(data)).toBeCloseTo(0.46)
  })
})

describe('plannedCashflow', () => {
  it('osobní: firemní příjem po obálkách, bez převodů, plateb z rezerv a neaktivních', () => {
    const c = plannedCashflow(data, 'osobni')
    expect(c.income).toBeCloseTo(101200)
    expect(c.envelopes).toBeCloseTo(46000)
    expect(c.expenses).toBeCloseTo(20300 + unknownWeekly)
    expect(c.free).toBeCloseTo(101200 - 46000 - 20300 - unknownWeekly)
  })

  it('firma: jen firemní příjmy a náklady', () => {
    const c = plannedCashflow(data, 'firma')
    expect(c).toEqual({ income: 100000, envelopes: 46000, expenses: 100, free: 53900 })
  })

  it('vše: osobní i firemní výdaje', () => {
    const c = plannedCashflow(data, 'vse')
    expect(c.expenses).toBeCloseTo(20400 + unknownWeekly)
    expect(c.free).toBeCloseTo(101200 - 46000 - 20400 - unknownWeekly)
  })
})

describe('passiveIncome', () => {
  it('pasivní kategorie + aktiva, která nosí, po dani 15 % (úroky už zdaněné jsou)', () => {
    // úroky 600 / 3 = 200 beze změny, akcie 1500 × 0,85 = 1275
    expect(passiveIncome(data, 'osobni')).toBeCloseTo(1475)
    expect(passiveIncome(data, 'vse')).toBeCloseTo(1475)
    expect(passiveIncome(data, 'firma')).toBe(0)
    expect(passiveIncome({ ...data, settings: { ...data.settings, passiveTaxRate: 0 } }, 'osobni')).toBeCloseTo(1700)
  })
})

describe('netWorth', () => {
  it('osobní: aktiva + osobní účty v Kč − závazky, osobní rezerva se neodečítá', () => {
    const n = netWorth(data, 'osobni')
    expect(n.value).toBe(550000 + 150000 - 1000000)
    expect(n.foreignAccounts.map((a) => a.id)).toEqual(['usd'])
  })

  it('vše: odečte firemní rezervy na DPH a daně', () => {
    expect(netWorth(data, 'vse').value).toBe(550000 + 230000 - 1000000 - 70000)
  })

  it('firma: firemní účty − rezervy na DPH a daně', () => {
    expect(netWorth(data, 'firma').value).toBe(80000 - 70000)
  })

  it('nezaplacené faktury jsou pohledávky ve Firmě a Vše, v Osobní ne', () => {
    const invoice = { id: 'f', number: '1', client: 'Fiktivní', issuedOn: '2026-11-30', taxableDate: '2026-11-30', dueOn: '2026-12-14', subtotal: 10000, vat: 2100, total: 12100, currency: 'CZK', source: 'rucne' as const }
    const withInvoices = { ...data, invoices: [{ ...invoice, status: 'ceka' as const }, { ...invoice, id: 'g', number: '2', status: 'zaplaceno' as const }] }
    expect(netWorth(withInvoices, 'firma')).toMatchObject({ receivables: 12100, value: 80000 + 12100 - 70000 })
    expect(netWorth(withInvoices, 'vse').receivables).toBe(12100)
    expect(netWorth(withInvoices, 'osobni')).toMatchObject({ receivables: 0, value: 550000 + 150000 - 1000000 })
  })
})

describe('remainingThisMonth', () => {
  const base = rec({ id: 'x', amount: 1000, category: 'bydleni', scope: 'osobni' })

  it('platba později v měsíci se počítá, v příštím měsíci ne', () => {
    expect(remainingThisMonth({ ...base, nextDate: '2026-12-31' }, TODAY)).toBe(1000)
    expect(remainingThisMonth({ ...base, nextDate: '2027-01-02' }, TODAY)).toBe(0)
  })

  it('prošlé datum posune dopředu', () => {
    expect(remainingThisMonth({ ...base, nextDate: '2026-10-05' }, TODAY)).toBe(0) // další je 5. 1.
    expect(remainingThisMonth({ ...base, nextDate: '2026-10-25' }, TODAY)).toBe(1000) // další je 25. 12.
  })

  it('bez data: měsíční celá, ostatní nic', () => {
    expect(remainingThisMonth(base, TODAY)).toBe(1000)
    expect(remainingThisMonth({ ...base, frequency: 'rocne' }, TODAY)).toBe(0)
  })

  it('týdenní spočítá všechny zbývající výskyty', () => {
    expect(remainingThisMonth({ ...base, frequency: 'tydne', nextDate: '2026-12-10' }, TODAY)).toBe(4000)
  })

  it('platba 31. se v kratším měsíci posune na jeho konec', () => {
    const feb = new Date(2027, 1, 10)
    expect(remainingThisMonth({ ...base, nextDate: '2027-01-31' }, feb)).toBe(1000) // 28. 2.
  })
})

describe('freeMoney', () => {
  it('zůstatky v Kč − rezervy − výdaje a převody do konce měsíce', () => {
    const m = freeMoney(data, 'osobni', TODAY)
    expect(m.liquid).toBe(150000)
    expect(m.reserves).toBe(60000)
    expect(m.upcoming).toBe(20000 + 300 + 5000 + 400)
    expect(m.value).toBe(150000 - 60000 - 25700)
  })

  it('investiční účet do volných peněz nepatří, do čistého jmění ano', () => {
    const withInvestment: CashflowData = {
      ...data,
      accounts: [...data.accounts, { id: 'invest', name: 'Investiční', scope: 'osobni', kind: 'investicni', currency: 'CZK', balance: 70000, updatedAt: null }],
    }
    expect(freeMoney(withInvestment, 'osobni', TODAY).liquid).toBe(150000)
    expect(netWorth(withInvestment, 'osobni').accounts).toBe(220000)
  })
})

describe('overview', () => {
  it('spočítá finanční svobodu a rezervu v měsících', () => {
    const o = overview(data, 'osobni', TODAY)
    const expenses = 20300 + unknownWeekly
    expect(o.expenses).toBeCloseTo(expenses)
    expect(o.freedom).toBeCloseTo(1475 / expenses)
    expect(o.reserveMonths).toBeCloseTo(64300 / expenses)
    expect(o.basis).toEqual({ kind: 'plan' })
  })

  it('bez výdajů nevrací nesmyslná procenta', () => {
    const o = overview(cashflowDataSchema.parse({ version: 1 }), 'osobni', TODAY)
    expect(o.freedom).toBeNull()
    expect(o.reserveMonths).toBeNull()
    expect(o.cashflow.free).toBe(0)
  })
})

describe('recurringImpact', () => {
  const base = { freeCashflow: 10000, passive: 1000, expenses: 20000 }

  it('ročně se přepočte na měsíc', () => {
    const r = recurringImpact({ ...base, amount: 600, period: 'rocne' })
    expect(r.monthly).toBe(50)
    expect(r.yearly).toBe(600)
    expect(r.newCashflow).toBe(9950)
    expect(r.verdict.label).toBe('V pohodě')
  })

  it('verdikty podle podílu z volného cashflow', () => {
    expect(recurringImpact({ ...base, amount: 299, period: 'mesicne' }).verdict.label).toBe('V pohodě')
    expect(recurringImpact({ ...base, amount: 500, period: 'mesicne' }).verdict.label).toBe('Zvaž to')
    expect(recurringImpact({ ...base, amount: 1000, period: 'mesicne' }).verdict.label).toBe('Zatíží ti cashflow')
  })

  it('při záporném cashflow nedává smysl', () => {
    const r = recurringImpact({ ...base, freeCashflow: -100, amount: 100, period: 'mesicne' })
    expect(r.share).toBeNull()
    expect(r.verdict).toEqual({ label: 'Nedává smysl', tone: 'bad' })
  })

  it('spočítá novou finanční svobodu', () => {
    expect(recurringImpact({ ...base, amount: 5000, period: 'mesicne' }).newFreedom).toBeCloseTo(1000 / 25000)
  })
})

describe('oneOffImpact', () => {
  it('verdikt podle toho, kolik měsíců volného cashflow nákup sní', () => {
    const base = { freeCashflow: 10000, freeMoney: 40000 }
    expect(oneOffImpact({ ...base, amount: 5000 }).verdict.label).toBe('Vejde se do jednoho měsíce')
    expect(oneOffImpact({ ...base, amount: 25000 }).verdict.label).toBe('Vejde se do tří měsíců')
    expect(oneOffImpact({ ...base, amount: 50000 })).toEqual({
      months: 5,
      reserveAfter: -10000,
      verdict: { label: 'Sáhne na rezervu', tone: 'bad' },
    })
    expect(oneOffImpact({ freeCashflow: 0, freeMoney: 40000, amount: 1 }).verdict.label).toBe('Sáhne na rezervu')
  })
})

describe('futureValue', () => {
  it('jednorázová částka za 10 let', () => {
    expect(futureValue({ amount: 100000, kind: 'jednorazove', rate: 0.07 })).toBeCloseTo(196715.14, 1)
  })

  it('měsíční částka za 10 let', () => {
    expect(futureValue({ amount: 1000, kind: 'mesicne', rate: 0.07 })).toBeCloseTo(173084.81, 1)
    expect(futureValue({ amount: 1000, kind: 'mesicne', rate: 0 })).toBe(120000)
  })
})

describe('priceWithoutVat', () => {
  it('odečte DPH ze ceny s DPH', () => {
    expect(priceWithoutVat(1210, 0.21)).toBeCloseTo(1000)
  })
})

// ---- Skutečnost z výpisu ----

const tx = (id: string, date: string, amount: number, accountId: string, scope: Scope, category?: string, extra: Partial<Transaction> = {}): Transaction => ({
  id,
  date,
  amount,
  currency: 'CZK',
  accountId,
  scope,
  type: amount < 0 ? 'vydaj' : 'prijem',
  source: 'airbank-csv',
  ...(category ? { category } : {}),
  ...extra,
})

const withTransactions = (transactions: Transaction[]): CashflowData => ({
  ...data,
  accounts: [
    ...data.accounts,
    { id: 'penezenka', name: 'Hotovost CZK', scope: 'osobni', kind: 'hotovost', currency: 'CZK', balance: 0, updatedAt: null },
    { id: 'eur', name: 'EUR', scope: 'osobni', kind: 'bezny', currency: 'EUR', balance: 0, updatedAt: null },
  ],
  transactions,
})

// Listopad 2026 (poslední celý měsíc k 8. 12.), říjen celý, září od 12. 9., prosinec rozjetý.
const NOVEMBER: Transaction[] = [
  tx('faktura', '2026-11-05', 100000, 'firemni', 'firma', 'faktura'),
  tx('vyber-firma', '2026-11-10', -30000, 'firemni', 'firma', 'vyber-z-firmy', { type: 'prevod' }),
  tx('vyber-osobni', '2026-11-10', 30000, 'bezny', 'osobni', 'vyber-z-firmy', { type: 'prevod' }),
  tx('najem', '2026-11-15', -20000, 'bezny', 'osobni', 'bydleni'),
  tx('nakup', '2026-11-16', -1500, 'bezny', 'osobni', 'jidlo'),
  tx('vratka', '2026-11-17', 300, 'bezny', 'osobni', 'jidlo', { type: 'vydaj' }),
  tx('bankomat', '2026-11-18', -2000, 'bezny', 'osobni', 'hotovost'),
  tx('investice', '2026-11-20', -5000, 'bezny', 'osobni', 'investice', { type: 'prevod' }),
  tx('kino', '2026-11-21', -500, 'penezenka', 'osobni', 'zabava-a-sport', { source: 'rucne' }),
  tx('kino-z-hotovosti', '2026-11-21', 500, 'penezenka', 'osobni', 'hotovost', { source: 'rucne', type: 'vydaj' }),
  tx('z-kalkulacky', '2026-11-22', -9999, 'bezny', 'osobni', 'cestovani', { source: 'rucne' }),
  tx('dph', '2026-11-25', -21000, 'firemni', 'firma', 'dph'),
  tx('software', '2026-11-26', -1000, 'firemni', 'firma', 'naklady-firmy'),
  tx('neroztridena', '2026-11-27', -400, 'bezny', 'osobni'),
  tx('eur-platba', '2026-11-28', -10, 'eur', 'osobni', 'jidlo', { currency: 'EUR' }),
  tx('uroky', '2026-11-30', 50, 'bezny', 'osobni', 'uroky-a-odmeny'),
  tx('dorovnani', '2026-11-30', 200, 'penezenka', 'osobni', 'hotovost', { source: 'hotovost-dorovnani', type: 'vydaj' }),
]
const OTHER_MONTHS: Transaction[] = [
  tx('zari', '2026-09-12', -5000, 'bezny', 'osobni', 'jidlo'),
  tx('rijen-vyber', '2026-10-10', 30000, 'bezny', 'osobni', 'vyber-z-firmy', { type: 'prevod' }),
  tx('rijen-najem', '2026-10-15', -10000, 'bezny', 'osobni', 'bydleni'),
  tx('rijen-uroky', '2026-10-31', 40, 'bezny', 'osobni', 'uroky-a-odmeny'),
  tx('prosinec', '2026-12-03', -700, 'bezny', 'osobni', 'jidlo'),
]
const actual = withTransactions([...OTHER_MONTHS, ...NOVEMBER])

describe('měsíce', () => {
  it('posun přes konec roku a poslední den měsíce', () => {
    expect(shiftMonth('2026-11', 1)).toBe('2026-12')
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2026-01', -2)).toBe('2025-11')
    expect(monthEnd('2026-11')).toBe('2026-11-30')
    expect(monthEnd('2028-02')).toBe('2028-02-29')
  })

  it('rozsah výpisu jen z importovaných plateb', () => {
    expect(importRange(actual)).toEqual({ from: '2026-09-12', to: '2026-12-03' })
    expect(importRange(withTransactions([tx('r', '2026-11-01', -1, 'penezenka', 'osobni', 'jidlo', { source: 'rucne' })]))).toBeNull()
  })
})

describe('actualMonth', () => {
  it('osobní: výběr z firmy je příjem, vratka a přesun z hotovosti výdaj sníží', () => {
    const m = actualMonth(actual, 'osobni', '2026-11')
    expect(m.income).toBe(30050)
    expect(m.envelopes).toBe(0)
    // nájem 20000 + jídlo 1500 − 300 + bankomat 2000 + kino 500 − 500 + neroztříděná 400 − dorovnání 200
    expect(m.expenses).toBe(23400)
    expect(m.free).toBe(6650)
    expect(m).toMatchObject({ month: '2026-11', passive: 50, unsorted: 1, foreign: 1 })
  })

  it('firma: faktura po obálkách − náklady, výběr z firmy ani DPH z rezervy nejsou náklad', () => {
    const m = actualMonth(actual, 'firma', '2026-11')
    expect(m).toMatchObject({ income: 100000, envelopes: 46000, expenses: 1000, free: 53000, passive: 0, unsorted: 0, foreign: 0 })
  })

  it('vše: výběr z firmy se vyruší', () => {
    const m = actualMonth(actual, 'vse', '2026-11')
    expect(m).toMatchObject({ income: 100050, envelopes: 46000, expenses: 24400, free: 29650 })
  })

  it('ruční výdaj z účtu (z kalkulačky) se nepočítá, přijde s výpisem', () => {
    const fromCalculator = NOVEMBER.filter((t) => t.id === 'z-kalkulacky')
    expect(actualMonth(withTransactions(fromCalculator), 'osobni', '2026-11').expenses).toBe(0)
  })
})

describe('overview ze skutečnosti', () => {
  it('cashflow za poslední celý měsíc, výdaje a pasivní příjem jako průměr celých měsíců', () => {
    const o = overview(actual, 'osobni', TODAY)
    expect(o.cashflow.free).toBe(6650)
    // září začíná až 12. 9., do průměru se nebere: (listopad 23400 + říjen 10000) / 2
    expect(o.expenses).toBe(16700)
    expect(o.passive).toBe((50 + 40) / 2 + 1275)
    expect(o.freedom).toBeCloseTo(1320 / 16700)
    expect(o.reserveMonths).toBeCloseTo(64300 / 16700)
    expect(o.basis).toEqual({ kind: 'vypis', month: '2026-11', months: 2, unsorted: 1, foreign: 1 })
  })

  it('výpis jen za část měsíce: průměr z něj a upozornění, odkud kam sahá', () => {
    const partial = withTransactions([tx('a', '2026-11-05', -1000, 'bezny', 'osobni', 'jidlo'), tx('b', '2026-11-20', -500, 'bezny', 'osobni', 'jidlo')])
    const o = overview(partial, 'osobni', TODAY)
    expect(o.expenses).toBe(1500)
    expect(o.basis).toEqual({ kind: 'vypis', month: '2026-11', months: 1, partialFrom: '2026-11-05', partialTo: '2026-11-20', unsorted: 0, foreign: 0 })
  })

  it('bez výpisu za poslední celý měsíc zůstává plán', () => {
    const december = withTransactions([tx('a', '2026-12-03', -700, 'bezny', 'osobni', 'jidlo')])
    const o = overview(december, 'osobni', TODAY)
    expect(o.cashflow).toEqual(plannedCashflow(data, 'osobni'))
    expect(o.basis).toEqual({ kind: 'plan', missingMonth: '2026-11' })
  })
})

describe('účty a platby v cizí měně', () => {
  const withRates = (rates: Record<string, number>): CashflowData => {
    let d = withTransactions([...OTHER_MONTHS, ...NOVEMBER])
    d = { ...d, accounts: d.accounts.map((a) => (a.id === 'eur' ? { ...a, balance: 1000 } : a)) }
    return { ...d, settings: { ...d.settings, rates: Object.fromEntries(Object.entries(rates).map(([c, rate]) => [c, { rate, date: '2026-12-09' }])) } }
  }

  it('bez kurzu se nezapočítají', () => {
    const d = withRates({})
    expect(netWorth(d, 'osobni').foreignAccounts.map((a) => a.id)).toEqual(['usd', 'eur'])
    expect(actualMonth(d, 'osobni', '2026-11').foreign).toBe(1)
  })

  it('s kurzem se přepočtou do čistého jmění, volných peněz i skutečnosti', () => {
    const d = withRates({ EUR: 25, USD: 20 })
    const worth = netWorth(d, 'osobni')
    expect(worth.foreignAccounts).toEqual([])
    expect(worth.accounts).toBe(150000 + 4000 + 25000) // + 200 USD hotovost + 1000 EUR
    expect(freeMoney(d, 'osobni', TODAY).liquid).toBe(150000 + 4000 + 25000)
    const m = actualMonth(d, 'osobni', '2026-11')
    expect(m.foreign).toBe(0)
    expect(m.expenses).toBe(23400 + 250) // −10 EUR za jídlo
  })
})
