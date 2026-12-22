import { describe, expect, it } from 'vitest'
import { setEnvelope } from './envelopes.ts'
import { invoiceEffects, syncInvoices } from './invoices.ts'
import { cashflowDataSchema, type CashflowData, type Invoice, type Transaction } from './schema.ts'

// Fiktivní firma: dvě faktury, rezervy na DPH, daně a finanční rezervu.
const invoice = (id: string, subtotal: number, variableSymbol: string): Invoice => ({
  id,
  number: id,
  variableSymbol,
  client: 'Fiktivní odběratel',
  issuedOn: '2026-11-30',
  taxableDate: '2026-11-30',
  dueOn: '2026-12-14',
  subtotal,
  vat: subtotal * 0.21,
  total: subtotal * 1.21,
  currency: 'CZK',
  status: 'ceka',
  source: 'fakturoid-csv',
})

const pay = (id: string, date: string, amount: number, extra: Partial<Transaction> = {}): Transaction => ({
  id,
  date,
  amount,
  currency: 'CZK',
  accountId: 'firma',
  scope: 'firma',
  type: amount > 0 ? 'prijem' : 'vydaj',
  source: 'airbank-csv',
  // příchozí platba potvrzená ve frontě jako Faktura (core/suggest.ts)
  ...(amount > 0 ? { category: 'faktura' } : {}),
  ...extra,
})

const base: CashflowData = cashflowDataSchema.parse({
  version: 1,
  categories: [
    { id: 'faktura', name: 'Faktura', kind: 'prijem', scope: 'firma' },
    { id: 'dane-a-odvody', name: 'Daně a odvody', kind: 'rezerva', scope: 'firma' },
  ],
  accounts: [{ id: 'firma', name: 'Firemní', scope: 'firma', kind: 'bezny', currency: 'CZK', balance: 0, updatedAt: null }],
  reserves: [
    { id: 'dph', name: 'DPH k odvodu', scope: 'firma', amount: 0 },
    { id: 'dane', name: 'Daně a odvody', scope: 'firma', amount: 5000 },
    { id: 'polstar', name: 'Finanční rezerva', scope: 'firma', amount: 0 },
  ],
  invoices: [invoice('F1', 10000, '1001'), invoice('F2', 20000, '1002')],
})

const withEnvelopes = (data: CashflowData) => {
  let d = setEnvelope(data, 'dph', 21, undefined, '2026-12-09')
  d = setEnvelope(d, 'dane', 15, 'dane-a-odvody', '2026-12-09')
  return setEnvelope(d, 'polstar', 10, undefined, '2026-12-09')
}
const amounts = (d: CashflowData) => Object.fromEntries(d.reserves.filter((r) => r.id !== 'dph').map((r) => [r.id, r.amount]))

describe('obálky z příjmu', () => {
  it('nastavení: procento, kategorie a začátek od 1. dne měsíce; bez procenta i kategorie se smaže', () => {
    const d = withEnvelopes(base)
    expect(d.settings.envelopes).toEqual([
      { name: 'DPH k odvodu', percent: 21, reserveId: 'dph' },
      { name: 'Daně a odvody', percent: 15, reserveId: 'dane', categoryId: 'dane-a-odvody' },
      { name: 'Finanční rezerva', percent: 10, reserveId: 'polstar' },
    ])
    expect(d.settings.envelopesFrom).toBe('2026-12-01')
    expect(setEnvelope(d, 'polstar', 0, undefined, '2027-01-05').settings.envelopes.map((e) => e.reserveId)).toEqual(['dph', 'dane'])
    expect(setEnvelope(d, 'polstar', 0, undefined, '2027-01-05').settings.envelopesFrom).toBe('2026-12-01')
  })

  it('zaplacená faktura: procenta ze základu bez DPH do rezerv, DPH ne; jen jednou', () => {
    const paid = syncInvoices({ ...withEnvelopes(base), transactions: [pay('p1', '2026-12-05', 12100, { variableSymbol: '1001' })] })
    expect(amounts(paid)).toEqual({ dane: 6500, polstar: 1000 })
    expect(paid.invoices[0].envelopesAdded).toEqual({ dane: 1500, polstar: 1000 })
    expect(syncInvoices(paid)).toBe(paid)
    // Pozdější změna procent zaplacenou fakturu nepřepočítá.
    expect(amounts(syncInvoices(setEnvelope(paid, 'polstar', 20, undefined, '2026-12-10')))).toEqual({ dane: 6500, polstar: 1000 })
  })

  it('platba zaplacená před začátkem obálek se nedělí', () => {
    const paid = syncInvoices({ ...withEnvelopes(base), transactions: [pay('p1', '2026-11-28', 12100, { variableSymbol: '1001' })] })
    expect(amounts(paid)).toEqual({ dane: 5000, polstar: 0 })
  })

  it('platba daní rezervu sníží, po přeřazení jinam se to vrátí', () => {
    const tax = pay('t1', '2026-12-20', -2000, { category: 'dane-a-odvody' })
    const paid = syncInvoices({ ...withEnvelopes(base), transactions: [tax] })
    expect(amounts(paid)).toEqual({ dane: 3000, polstar: 0 })
    expect(syncInvoices(paid)).toBe(paid)
    const moved = syncInvoices({ ...paid, transactions: paid.transactions.map((t) => ({ ...t, category: undefined })) })
    expect(amounts(moved)).toEqual({ dane: 5000, polstar: 0 })
    expect(moved.transactions[0].reserveDeducted).toBeUndefined()
  })

  it('souhrn importu ukáže změnu obálek', () => {
    const before = withEnvelopes(base)
    const after = syncInvoices({ ...before, transactions: [pay('p1', '2026-12-05', 24200, { variableSymbol: '1002' })] })
    expect(invoiceEffects(before, after).reserves).toEqual([
      { name: 'Daně a odvody', change: 3000 },
      { name: 'Finanční rezerva', change: 2000 },
    ])
  })
})

describe('obálka na daně a odvody podle odhadu', () => {
  it('procento z efektivní sazby (parametry 2026), finanční rezerva zůstává pevná', () => {
    // obrat 960 000 Kč bez DPH, paušál: daň 26 760 + SP 61 670 + ZP minimum 39 672 = 128 102 → 13,3 %
    const big = { ...invoice('F9', 960_000, '1009'), issuedOn: '2026-01-10', taxableDate: '2026-01-10' }
    const data = { ...withEnvelopes(base), invoices: [big], transactions: [pay('p9', '2026-12-05', 960_000 * 1.21, { variableSymbol: '1009' })] }
    const synced = syncInvoices(data, new Date(2026, 11, 15))
    expect(synced.settings.envelopes.find((e) => e.reserveId === 'dane')?.percent).toBe(13.3)
    expect(synced.settings.envelopes.find((e) => e.reserveId === 'polstar')?.percent).toBe(10)
    expect(amounts(synced)).toEqual({ dane: 5000 + 127_680, polstar: 96_000 })
    expect(syncInvoices(synced, new Date(2026, 11, 15))).toBe(synced)
  })

  it('s malým obratem (minimální zálohy převáží) procento nemění', () => {
    // obrat 50 000 Kč: minimální zálohy SP + ZP za rok jsou víc než polovina obratu
    const small = { ...invoice('F8', 50_000, '1008'), issuedOn: '2026-01-10', taxableDate: '2026-01-10' }
    const data = { ...withEnvelopes(base), invoices: [small], transactions: [pay('p8', '2026-12-05', 50_000 * 1.21, { variableSymbol: '1008' })] }
    expect(syncInvoices(data, new Date(2026, 11, 15)).settings.envelopes.find((e) => e.reserveId === 'dane')?.percent).toBe(15)
  })

  it('bez obratu procento nemění', () => {
    const data = { ...withEnvelopes(base), invoices: [] }
    expect(syncInvoices(data, new Date(2026, 11, 15)).settings.envelopes.find((e) => e.reserveId === 'dane')?.percent).toBe(15)
  })
})
