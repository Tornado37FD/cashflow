import { describe, expect, it } from 'vitest'
import { AIRBANK_HEADER } from './airbank.fixtures.ts'
import { fakturoidCsv, invoiceRow, SAMPLE_INVOICES_CSV } from './fakturoid.fixtures.ts'
import { isFakturoidCsv, readFakturoidCsv } from './fakturoid.ts'

describe('export z Fakturoidu', () => {
  it('pozná se podle hlavičky', () => {
    expect(isFakturoidCsv(SAMPLE_INVOICES_CSV)).toBe(true)
    expect(isFakturoidCsv(String.fromCharCode(0xfeff) + SAMPLE_INVOICES_CSV)).toBe(true)
    expect(isFakturoidCsv(AIRBANK_HEADER)).toBe(false)
    expect(isFakturoidCsv('')).toBe(false)
  })

  it('načte faktury, proformu přeskočí', () => {
    const result = readFakturoidCsv(SAMPLE_INVOICES_CSV)
    if (!result.ok) throw new Error(result.error)
    expect(result.skipped).toBe(1)
    expect(result.invoices.map((i) => [i.number, i.status])).toEqual([
      ['2026101', 'ceka'],
      ['2026100', 'zaplaceno'],
      ['2026099', 'stornovano'],
    ])
    expect(result.invoices[0]).toEqual({
      id: 'fakturoid:2026101',
      number: '2026101',
      variableSymbol: '2026101',
      client: 'Fiktivní odběratel s.r.o.',
      issuedOn: '2026-11-30',
      taxableDate: '2026-11-30',
      dueOn: '2026-12-14',
      subtotal: 10000,
      vat: 2100,
      total: 12100,
      currency: 'CZK',
      status: 'ceka',
      source: 'fakturoid-csv',
    })
    expect(result.invoices[1].paidOn).toBe('2026-11-10')
  })

  it('cizí měna s kurzem, chybějící DPH se dopočítá', () => {
    const result = readFakturoidCsv(
      fakturoidCsv([invoiceRow({ Number: 'E1', 'Issued on': '2026-11-05', 'Due on': '2026-11-19', Currency: 'EUR', 'Exchange rate': '25.1', Subtotal: '100,00', Total: '121,00' })]),
    )
    if (!result.ok) throw new Error(result.error)
    expect(result.invoices[0]).toMatchObject({ currency: 'EUR', exchangeRate: 25.1, vat: 21, taxableDate: '2026-11-05' })
  })

  it('export nákladů odmítne', () => {
    const expenses = SAMPLE_INVOICES_CSV.replaceAll('Client ', 'Supplier ')
    expect(isFakturoidCsv(expenses)).toBe(true)
    const result = readFakturoidCsv(expenses)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain('export nákladů')
  })

  it('srozumitelné chyby', () => {
    expect(readFakturoidCsv('')).toEqual({ ok: false, error: 'Soubor je prázdný.' })
    const bad = readFakturoidCsv(fakturoidCsv([invoiceRow({ Number: 'X1', 'Issued on': '2026-11-05', Total: 'hodně' })]))
    expect(bad).toEqual({ ok: false, error: 'Faktura X1: nerozumím částce „hodně“.' })
  })
})
