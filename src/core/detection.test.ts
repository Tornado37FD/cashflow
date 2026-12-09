import { describe, expect, it } from 'vitest'
import { detectRecurring, dismissSuggestion, suggestionKey, suggestionToRecurring } from './detection.ts'
import { cashflowDataSchema, type CashflowData, type Scope, type Transaction } from './schema.ts'
import { STARTER_CATEGORIES } from './starter.ts'

// Fiktivní platby – žádná skutečná data.
const TODAY = new Date(2026, 11, 9) // 9. 12. 2026

let n = 0
const pay = (counterparty: string, date: string, amount: number, category?: string, scope: Scope = 'osobni'): Transaction => ({
  id: `t${++n}`,
  date,
  amount: -amount,
  currency: 'CZK',
  accountId: scope === 'firma' ? 'firemni' : 'bezny',
  scope,
  type: 'vydaj',
  source: 'airbank-csv',
  counterparty,
  ...(category ? { category } : {}),
})

const transactions: Transaction[] = [
  // měsíční předplatné + jednou něco navíc u stejné protistrany
  pay('FIKTIVNI FILMY', '2026-09-05', 199, 'predplatne'),
  pay('FIKTIVNI FILMY', '2026-10-05', 199, 'predplatne'),
  pay('FIKTIVNI FILMY', '2026-11-05', 199, 'predplatne'),
  pay('FIKTIVNI FILMY', '2026-11-20', 1500, 'predplatne'),
  pay('FIKTIVNI FILMY', '2026-12-05', 199, 'predplatne'),
  // zdražení o 6 % je pořád ta samá platba
  pay('Fiktivní hudba', '2026-10-12', 169),
  pay('Fiktivní hudba', '2026-11-12', 179),
  // roční pojistka
  pay('FIKTIVNI POJISTOVNA', '2025-11-20', 12000, 'zdravi-a-pojisteni'),
  pay('FIKTIVNI POJISTOVNA', '2026-11-18', 12000, 'zdravi-a-pojisteni'),
  // firemní software
  pay('FIKTIVNI SOFTWARE', '2026-10-01', 500, undefined, 'firma'),
  pay('FIKTIVNI SOFTWARE', '2026-11-01', 500, undefined, 'firma'),
  // potraviny: dvě podobné částky po měsíci, ale spousta jiných nákupů mezi nimi
  pay('FIKTIVNI POTRAVINY', '2026-09-01', 450, 'jidlo'),
  pay('FIKTIVNI POTRAVINY', '2026-09-03', 120, 'jidlo'),
  pay('FIKTIVNI POTRAVINY', '2026-09-10', 800, 'jidlo'),
  pay('FIKTIVNI POTRAVINY', '2026-09-20', 300, 'jidlo'),
  pay('FIKTIVNI POTRAVINY', '2026-10-01', 460, 'jidlo'),
  // skončená služba (poslední platba před 3 měsíci)
  pay('STARA SLUZBA', '2026-08-01', 99),
  pay('STARA SLUZBA', '2026-09-01', 99),
  // nepravidelné
  pay('NAHODNY OBCHOD', '2026-09-01', 500),
  pay('NAHODNY OBCHOD', '2026-09-15', 500),
  // už jsou v pravidelných platbách: podle částky a kategorie, podle názvu
  pay('Jan Pronajímatel', '2026-10-15', 18000, 'bydleni'),
  pay('Jan Pronajímatel', '2026-11-15', 18000, 'bydleni'),
  pay('POSILOVNA FIKTIVNI', '2026-10-03', 900),
  pay('POSILOVNA FIKTIVNI', '2026-11-03', 900),
  // bankomat a převod mezi vlastními účty se nenabízí
  pay('BANKOMAT', '2026-10-10', 2000, 'hotovost'),
  pay('BANKOMAT', '2026-11-10', 2000, 'hotovost'),
  pay('Spořicí účet', '2026-10-20', 5000, 'mezi-vlastnimi-ucty'),
  pay('Spořicí účet', '2026-11-20', 5000, 'mezi-vlastnimi-ucty'),
]

const data: CashflowData = cashflowDataSchema.parse({
  version: 1,
  categories: STARTER_CATEGORIES,
  recurring: [
    { id: 'najem', name: 'Nájem', amount: 18000, frequency: 'mesicne', category: 'bydleni', scope: 'osobni', isSubscription: false, source: 'rucne', active: true },
    { id: 'posilovna', name: 'Posilovna', amount: 850, frequency: 'mesicne', category: 'zabava-a-sport', scope: 'osobni', isSubscription: true, source: 'rucne', active: false },
  ],
  transactions,
})

describe('detectRecurring', () => {
  it('najde měsíční i roční platby, seřazené od nejdražší za měsíc', () => {
    expect(detectRecurring(data, TODAY).map((s) => [s.name, s.frequency, s.amount, s.count])).toEqual([
      ['FIKTIVNI POJISTOVNA', 'rocne', 12000, 2],
      ['FIKTIVNI SOFTWARE', 'mesicne', 500, 2],
      ['FIKTIVNI FILMY', 'mesicne', 199, 4],
      ['Fiktivní hudba', 'mesicne', 179, 2],
    ])
  })

  it('odhadne příští platbu, kategorii, subskripci a pohled', () => {
    const [insurance, software, films] = detectRecurring(data, TODAY)
    expect(films).toMatchObject({ key: 'osobni|fiktivni filmy', nextDate: '2027-01-05', category: 'predplatne', isSubscription: true, last: '2026-12-05', scope: 'osobni' })
    expect(insurance).toMatchObject({ nextDate: '2027-11-18', category: 'zdravi-a-pojisteni', isSubscription: false })
    expect(software).toMatchObject({ scope: 'firma', nextDate: '2027-01-01' })
    expect(software.category).toBeUndefined()
  })

  it('bez výpisu nic', () => {
    expect(detectRecurring(cashflowDataSchema.parse({ version: 1 }), TODAY)).toEqual([])
  })

  it('skrytá protistrana se už nenabídne', () => {
    const hidden = dismissSuggestion(data, suggestionKey('osobni', 'Fiktivní Filmy'))
    expect(detectRecurring(hidden, TODAY).map((s) => s.name)).not.toContain('FIKTIVNI FILMY')
    expect(dismissSuggestion(hidden, 'osobni|fiktivni filmy').dismissedRecurring).toEqual(['osobni|fiktivni filmy'])
    expect(data.dismissedRecurring).toBeUndefined()
  })

  it('po přidání do pravidelných plateb zmizí', () => {
    const [insurance] = detectRecurring(data, TODAY)
    const added: CashflowData = { ...data, recurring: [...data.recurring, { id: 'x', active: true, ...suggestionToRecurring(insurance) }] }
    expect(detectRecurring(added, TODAY).map((s) => s.name)).not.toContain('FIKTIVNI POJISTOVNA')
  })
})

describe('suggestionToRecurring', () => {
  it('převezme návrh, neroztříděnou firemní platbu dá do Nákladů firmy', () => {
    const [insurance, software] = detectRecurring(data, TODAY)
    expect(suggestionToRecurring(insurance)).toEqual({
      name: 'FIKTIVNI POJISTOVNA',
      amount: 12000,
      frequency: 'rocne',
      nextDate: '2027-11-18',
      category: 'zdravi-a-pojisteni',
      scope: 'osobni',
      isSubscription: false,
      source: 'detekovano',
    })
    expect(suggestionToRecurring(software)).toMatchObject({ category: 'naklady-firmy', isSubscription: false, scope: 'firma' })
  })
})

describe('opakované platby v cizí měně', () => {
  const eur = (date: string): Transaction => ({ ...pay('FIKTIVNI HRA', date, 9.99), currency: 'EUR', accountId: 'eur' })
  const withEur: CashflowData = { ...data, transactions: [...transactions, eur('2026-10-20'), eur('2026-11-20')] }

  it('bez kurzu se nenabídnou, s kurzem v Kč', () => {
    expect(detectRecurring(withEur, TODAY).map((s) => s.name)).not.toContain('FIKTIVNI HRA')
    const rated: CashflowData = { ...withEur, settings: { ...withEur.settings, rates: { EUR: { rate: 25, date: '2026-12-09' } } } }
    expect(detectRecurring(rated, TODAY).find((s) => s.name === 'FIKTIVNI HRA')).toMatchObject({ amount: 249.75, frequency: 'mesicne' })
  })
})
