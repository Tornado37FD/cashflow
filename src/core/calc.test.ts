import { describe, expect, it } from 'vitest'
import {
  envelopeShare,
  freeMoney,
  futureValue,
  monthlyAmount,
  netWorth,
  oneOffImpact,
  overview,
  passiveIncome,
  plannedCashflow,
  priceWithoutVat,
  recurringImpact,
  remainingThisMonth,
} from './calc.ts'
import { cashflowDataSchema, type CashflowData, type Recurring } from './schema.ts'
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
  it('pasivní kategorie + aktiva, která nosí', () => {
    expect(passiveIncome(data, 'osobni')).toBeCloseTo(1700)
    expect(passiveIncome(data, 'vse')).toBeCloseTo(1700)
    expect(passiveIncome(data, 'firma')).toBe(0)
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
    expect(o.freedom).toBeCloseTo(1700 / expenses)
    expect(o.reserveMonths).toBeCloseTo(64300 / expenses)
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
