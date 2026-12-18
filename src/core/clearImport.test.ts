import { describe, expect, it } from 'vitest'
import { clearImported, importedCounts } from './clearImport.ts'
import { cashflowDataSchema } from './schema.ts'

// Fiktivní data: rezerva DPH 25 000 (z toho 5 000 ručně), daně 9 000 (z toho 1 000 ručně).
const data = cashflowDataSchema.parse({
  version: 1,
  accounts: [{ id: 'a', name: 'Fiktivní účet', scope: 'firma', kind: 'bezny', currency: 'CZK', balance: 50000, updatedAt: null, accountNumber: '1111111111/3030' }],
  assets: [{ id: 'x', name: 'Fiktivní ETF', group: 'roste', class: 'akcie', currency: 'CZK', currentValue: 1000, monthlyCashflow: 0, liquid: true, priceSource: 'rucne', updatedAt: null }],
  reserves: [
    { id: 'dph', name: 'DPH k odvodu', scope: 'firma', amount: 25000 },
    { id: 'dane', name: 'Daně a odvody', scope: 'firma', amount: 9000 },
  ],
  rules: [{ id: 'r', field: 'protistrana', contains: 'Fiktivní', category: 'jidlo', scope: 'osobni', createdFrom: 'oprava' }],
  transactions: [
    { id: 'p1', date: '2099-01-10', amount: 121000, currency: 'CZK', accountId: 'a', scope: 'firma', type: 'prijem', source: 'airbank-csv', category: 'faktura' },
    { id: 'p2', date: '2099-01-15', amount: -2000, currency: 'CZK', accountId: 'a', scope: 'firma', type: 'vydaj', source: 'airbank-csv', category: 'dane-a-odvody', reserveDeducted: { reserveId: 'dane', amount: -2000 } },
    { id: 'm', date: '2099-01-20', amount: -500, currency: 'CZK', accountId: 'a', scope: 'firma', type: 'vydaj', source: 'rucne' },
  ],
  invoices: [
    { id: 'i1', number: 'F1', client: 'Klient', issuedOn: '2099-01-01', taxableDate: '2099-01-01', dueOn: '2099-01-15', subtotal: 100000, vat: 21000, total: 121000, currency: 'CZK', status: 'zaplaceno', paymentTransactionId: 'p1', source: 'fakturoid-csv', vatReserved: 21000, envelopesAdded: { dane: 10000 } },
    { id: 'i2', number: 'R1', client: 'Klient', issuedOn: '2099-01-01', taxableDate: '2099-01-01', dueOn: '2099-01-15', subtotal: 1000, vat: 0, total: 1000, currency: 'CZK', status: 'zaplaceno', paymentTransactionId: 'p1', source: 'rucne' },
  ],
  expenses: [{ id: 'e1', number: 'N1', supplier: 'Dodavatel', issuedOn: '2099-01-05', taxableDate: '2099-01-05', subtotal: 5000, vat: 1050, total: 6050, currency: 'CZK', source: 'fakturoid-csv', vatReserved: -1000 }],
  lastImport: { date: '2099-01-21', added: 2, sorted: 2 },
})

describe('smazání importu', () => {
  it('spočítá, co se smaže', () => {
    expect(importedCounts(data)).toEqual({ payments: 2, invoices: 1, expenses: 1 })
  })

  it('smaže importované doklady, vrátí rezervy na ruční část, zbytek nechá', () => {
    const next = clearImported(data)
    expect(next.transactions.map((t) => t.id)).toEqual(['m'])
    expect(next.invoices).toEqual([expect.objectContaining({ id: 'i2', paymentTransactionId: null })])
    expect(next.expenses).toEqual([])
    expect(next.reserves.map((r) => r.amount)).toEqual([5000, 1000])
    expect(next.lastImport).toBeUndefined()
    expect(next.accounts).toEqual(data.accounts)
    expect(next.assets).toEqual(data.assets)
    expect(next.rules).toEqual(data.rules)
  })
})
