// Fiktivní export faktur z Fakturoidu pro testy. Hlavička je skutečná, hodnoty vymyšlené.
export const FAKTUROID_HEADER =
  'Id,Proforma,Partial proforma,Number,Variable symbol,Your name,Your street,Your street2,Your city,Your zip,Your country,Your registration no,Your vat no,Client name,Client street,Client street2,Client city,Client zip,Client country,Client registration no,Client vat no,Subject,Generator,Related,Token,Status,Order number,Issued on,Taxable fulfillment due,Due,Due on,Sent at,Paid on,Reminder sent at,Cancelled at,Bank account,Iban,Swift bic,Payment method,Currency,Exchange rate,Language,Transferred tax liability,Subtotal,Total,Native subtotal,Native total,Remaining amount,Remaining native amount,Vat,Client email,Client phone,Tax document,Payment method human,Rounding adjustment,Client delivery name,Client delivery street,Client delivery city,Client delivery zip,Client delivery country'

const COLUMNS = FAKTUROID_HEADER.split(',')
const EOL = String.fromCharCode(13, 10)

const cell = (v: string) => (v.includes(',') || v.includes('"') ? `"${v.replaceAll('"', '""')}"` : v)

/** Řádek exportu: neuvedené sloupce prázdné, jinak výchozí hodnoty jako ve skutečném exportu. */
export function invoiceRow(values: Record<string, string>): string {
  const row: Record<string, string> = {
    Id: '1001',
    Proforma: 'false',
    'Partial proforma': 'false',
    'Your name': 'Fiktivní dodavatel',
    'Client name': 'Fiktivní odběratel s.r.o.',
    'Client city': 'Praha',
    Status: 'sent',
    'Order number': '',
    Due: '14',
    'Bank account': '123456789/3030',
    'Payment method': 'bank',
    Currency: 'CZK',
    'Exchange rate': '1.0',
    Language: 'cz',
    'Transferred tax liability': 'false',
    'Tax document': 'false',
    'Payment method human': 'Banka',
    'Rounding adjustment': '0,0',
    ...values,
  }
  return COLUMNS.map((c) => cell(row[c] ?? '')).join(',')
}

export const fakturoidCsv = (rows: string[]) => [FAKTUROID_HEADER, ...rows].join(EOL) + EOL

// Čekající, zaplacená, stornovaná a zálohová faktura.
export const SAMPLE_INVOICES_CSV = fakturoidCsv([
  invoiceRow({
    Number: '2026101',
    'Variable symbol': '2026101',
    'Issued on': '2026-11-30',
    'Taxable fulfillment due': '2026-11-30',
    'Due on': '2026-12-14',
    'Sent at': '2026-11-30 10:00:00 +0100',
    Subtotal: '10000,00',
    Total: '12100,00',
    Vat: '2100.0',
  }),
  invoiceRow({
    Id: '1000',
    Number: '2026100',
    'Variable symbol': '2026100',
    Status: 'paid',
    'Issued on': '2026-10-31',
    'Taxable fulfillment due': '2026-10-31',
    'Due on': '2026-11-14',
    'Paid on': '2026-11-10',
    Subtotal: '8000,00',
    Total: '9680,00',
    Vat: '1680.0',
  }),
  invoiceRow({
    Id: '999',
    Number: '2026099',
    Status: 'cancelled',
    'Issued on': '2026-11-15',
    'Taxable fulfillment due': '2026-11-15',
    'Due on': '2026-11-29',
    'Cancelled at': '2026-11-16 09:00:00 +0100',
    Subtotal: '500,00',
    Total: '605,00',
    Vat: '105.0',
  }),
  invoiceRow({
    Id: '998',
    Proforma: 'true',
    Number: 'Z2026001',
    'Issued on': '2026-11-20',
    'Due on': '2026-11-27',
    Subtotal: '1000,00',
    Total: '1210,00',
    Vat: '210.0',
  }),
])

// Hlavička exportu nákladů (jen názvy sloupců ze skutečného exportu), řádky jsou vymyšlené.
export const FAKTUROID_EXPENSES_HEADER =
  'Id,Number,Variable symbol,Document type,Supplier name,Supplier street,Supplier city,Supplier zip,Supplier country,Supplier registration no,Supplier vat no,Subject,Tax deductible,Status,Payment method,Received on,Issued on,Taxable fulfillment due,Due on,Paid on,Bank account,Iban,Swift bic,Currency,Exchange rate,Transferred tax liability,Subtotal,Total,Native subtotal,Native total,Paid amount,Payment method human,Rounding adjustment'

const EXPENSE_COLUMNS = FAKTUROID_EXPENSES_HEADER.split(',')

/** Řádek exportu nákladů: neuvedené sloupce prázdné, jinak výchozí hodnoty jako ve skutečném exportu. */
export function expenseRow(values: Record<string, string>): string {
  const row: Record<string, string> = {
    'Document type': 'invoice',
    'Supplier name': 'Fiktivní elektro s.r.o.',
    'Supplier city': 'Brno',
    'Supplier country': 'CZ',
    'Tax deductible': 'true',
    Status: 'paid',
    'Payment method': 'card',
    Currency: 'CZK',
    'Exchange rate': '1.0',
    'Transferred tax liability': 'false',
    'Payment method human': 'Kartou',
    'Rounding adjustment': '0,0',
    ...values,
  }
  return EXPENSE_COLUMNS.map((c) => cell(row[c] ?? '')).join(',')
}

export const fakturoidExpensesCsv = (rows: string[]) => [FAKTUROID_EXPENSES_HEADER, ...rows].join(EOL) + EOL

const dates = (date: string) => ({ 'Received on': date, 'Issued on': date, 'Taxable fulfillment due': date, 'Due on': date, 'Paid on': date })

// Faktura, účtenka, zaokrouhlení, daňově neuznatelný, přenesená daňová povinnost a doklad v eurech.
export const SAMPLE_EXPENSES_CSV = fakturoidExpensesCsv([
  expenseRow({ Id: '9001', Number: 'N2026001', ...dates('2026-11-20'), Subtotal: '1000,0', Total: '1210,0' }),
  expenseRow({ Id: '9002', Number: 'N2026002', 'Document type': 'bill', 'Supplier name': 'Fiktivní pumpa a.s.', ...dates('2026-12-03'), Subtotal: '826,45', Total: '1000,0' }),
  expenseRow({ Id: '9003', Number: 'N2026003', ...dates('2026-10-28'), Subtotal: '413,2', Total: '500,0', 'Rounding adjustment': '0,03' }),
  expenseRow({ Id: '9004', Number: 'N2026004', 'Supplier name': 'Fiktivní restaurace s.r.o.', 'Tax deductible': 'false', ...dates('2026-11-12'), Subtotal: '1000,0', Total: '1210,0' }),
  expenseRow({ Id: '9005', Number: 'N2026005', 'Supplier name': 'Fiktivní služba Ltd.', Currency: 'EUR', 'Exchange rate': '25.0', 'Transferred tax liability': 'true', ...dates('2026-11-15'), Subtotal: '20,0', Total: '20,0' }),
  expenseRow({ Id: '9006', Number: 'N2026006', 'Supplier name': 'Fiktivní e-shop GmbH', Currency: 'EUR', 'Exchange rate': '25.0', ...dates('2026-11-25'), Subtotal: '100,0', Total: '121,0' }),
])
