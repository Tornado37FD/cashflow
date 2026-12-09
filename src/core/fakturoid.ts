// Čtení CSV exportu faktur z Fakturoidu (SPEC.md, sekce 6 – Vystavené faktury z Fakturoidu).
// Čisté funkce bez UI.
//
// Export (Faktury › Export › CSV): oddělovač „,“, anglické názvy sloupců, data 2026-11-30,
// částky někdy „10000,00“ (v uvozovkách), jindy 2100.0. Zálohové faktury (proformy) se přeskočí,
// daňový doklad k nim vzniká až po zaplacení.
import { detectDelimiter, parseBankAmount, parseBankDate, parseCsv } from './airbank.ts'
import type { Invoice } from './schema.ts'

export type InvoiceFileResult = { ok: true; invoices: Invoice[]; skipped: number } | { ok: false; error: string }

// Sloupce, které import používá (malými písmeny, pořadí nehraje roli).
const COLUMNS = {
  number: 'number',
  variableSymbol: 'variable symbol',
  client: 'client name',
  status: 'status',
  issuedOn: 'issued on',
  taxableDate: 'taxable fulfillment due',
  dueOn: 'due on',
  paidOn: 'paid on',
  cancelledAt: 'cancelled at',
  currency: 'currency',
  exchangeRate: 'exchange rate',
  subtotal: 'subtotal',
  total: 'total',
  vat: 'vat',
  proforma: 'proforma',
  partialProforma: 'partial proforma',
} as const

type Column = keyof typeof COLUMNS

const BOM = String.fromCharCode(0xfeff)

function table(text: string): string[][] {
  const clean = text.startsWith(BOM) ? text.slice(1) : text
  return parseCsv(clean, detectDelimiter(clean))
}

const headerNames = (header: string[]) => header.map((h) => h.trim().toLowerCase())

/** Je to export faktur z Fakturoidu? Pozná se podle hlavičky. */
export function isFakturoidCsv(text: string): boolean {
  const names = headerNames(table(text)[0] ?? [])
  return names.includes(COLUMNS.number) && names.includes(COLUMNS.taxableDate) && names.includes(COLUMNS.total)
}

/** Stav z Fakturoidu: paid = zaplaceno, cancelled a uncollectible = stornováno, jinak čeká. */
function statusOf(status: string, cancelledAt: string): Invoice['status'] {
  const s = status.trim().toLowerCase()
  if (s === 'cancelled' || s === 'uncollectible' || cancelledAt) return 'stornovano'
  if (s === 'paid') return 'zaplaceno'
  return 'ceka'
}

const round2 = (n: number) => Math.round(n * 100) / 100

/** Přečte export faktur z Fakturoidu. Vrací faktury, nebo srozumitelnou chybu. */
export function readFakturoidCsv(text: string): InvoiceFileResult {
  const [header, ...lines] = table(text)
  if (!header) return { ok: false, error: 'Soubor je prázdný.' }
  const names = headerNames(header)
  const index = {} as Record<Column, number>
  for (const [key, name] of Object.entries(COLUMNS) as [Column, string][]) index[key] = names.indexOf(name)
  if (index.number < 0 || index.total < 0 || index.issuedOn < 0) {
    return { ok: false, error: 'Tohle nevypadá jako export faktur z Fakturoidu: chybí sloupec „Number“, „Issued on“ nebo „Total“.' }
  }
  // Export nákladů (přijatých faktur) má dodavatele místo odběratele. Načíst ho jako vystavené
  // faktury by z nákladů udělalo pohledávky a přidalo DPH do rezervy.
  if (index.client < 0 || names.some((n) => n.startsWith('supplier'))) {
    return { ok: false, error: 'Tohle je export nákladů, ne vystavených faktur. Náklady aplikace nenačítá, jejich platby už má z výpisu Air Bank.' }
  }

  const invoices: Invoice[] = []
  let skipped = 0
  for (const [i, cells] of lines.entries()) {
    const get = (key: Column) => (index[key] >= 0 ? (cells[index[key]] ?? '').trim() : '')
    const lineNo = i + 2
    if (get('proforma') === 'true' || get('partialProforma') === 'true') {
      skipped++
      continue
    }
    const number = get('number')
    if (!number) return { ok: false, error: `Řádek ${lineNo}: chybí číslo faktury.` }

    const issuedOn = parseBankDate(get('issuedOn'))
    if (!issuedOn) return { ok: false, error: `Faktura ${number}: nerozumím datu vystavení „${get('issuedOn')}“.` }
    const amount = (key: Column) => {
      const value = parseBankAmount(get(key))
      if (value === null) throw new Error(`Faktura ${number}: nerozumím částce „${get(key)}“.`)
      return value
    }
    let subtotal: number, total: number, vat: number, rate: number
    try {
      total = amount('total')
      subtotal = get('subtotal') ? amount('subtotal') : total
      vat = get('vat') ? amount('vat') : round2(total - subtotal)
      rate = get('exchangeRate') ? amount('exchangeRate') : 1
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }

    const currency = get('currency').toUpperCase() || 'CZK'
    const invoice: Invoice = {
      id: `fakturoid:${number}`,
      number,
      client: get('client'),
      issuedOn,
      // Neplátce DPH nemá DUZP, pak platí datum vystavení. Bez splatnosti taky.
      taxableDate: parseBankDate(get('taxableDate')) ?? issuedOn,
      dueOn: parseBankDate(get('dueOn')) ?? issuedOn,
      subtotal,
      vat,
      total,
      currency,
      status: statusOf(get('status'), get('cancelledAt')),
      source: 'fakturoid-csv',
    }
    if (get('variableSymbol')) invoice.variableSymbol = get('variableSymbol')
    const paidOn = parseBankDate(get('paidOn'))
    if (invoice.status === 'zaplaceno' && paidOn) invoice.paidOn = paidOn
    if (currency !== 'CZK' && rate > 0 && rate !== 1) invoice.exchangeRate = rate
    invoices.push(invoice)
  }
  return { ok: true, invoices, skipped }
}
