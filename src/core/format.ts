// Formátování pro UI: cs-CZ, kladné i záporné částky vždy se znaménkem (SPEC.md, sekce 5).

const czk = new Intl.NumberFormat('cs-CZ', {
  style: 'currency',
  currency: 'CZK',
  maximumFractionDigits: 0,
  signDisplay: 'exceptZero',
})

const czkPlain = new Intl.NumberFormat('cs-CZ', {
  style: 'currency',
  currency: 'CZK',
  maximumFractionDigits: 0,
})

const percent = new Intl.NumberFormat('cs-CZ', { style: 'percent', maximumFractionDigits: 0 })
const oneDecimal = new Intl.NumberFormat('cs-CZ', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

/** Částka se znaménkem: +12 500 Kč, -3 490 Kč, 0 Kč. */
export function formatCzk(amount: number): string {
  return czk.format(amount)
}

/** Částka bez znaménka plus (hodnota, ne změna): 12 500 Kč, -3 490 Kč. */
export function formatCzkValue(amount: number): string {
  return czkPlain.format(amount)
}

/** Podíl jako procenta: 0,082 → 8 %. */
export function formatPercent(fraction: number): string {
  return percent.format(fraction)
}

/** Počet měsíců: 3,1 měs. */
export function formatMonths(months: number): string {
  return `${oneDecimal.format(months)} měs.`
}

const moneyFormats = new Map<string, Intl.NumberFormat>()

/** Částka v libovolné měně (účty v EUR/USD): 1 250 €, 200 US$. */
export function formatMoney(amount: number, currency: string): string {
  if (currency === 'CZK') return formatCzkValue(amount)
  let format = moneyFormats.get(currency)
  if (!format) {
    format = new Intl.NumberFormat('cs-CZ', { style: 'currency', currency, maximumFractionDigits: 2, minimumFractionDigits: 0 })
    moneyFormats.set(currency, format)
  }
  return format.format(amount)
}

const dayMonth = new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric' })
const dayMonthYear = new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric', year: 'numeric' })

/** Datum krátce: 15. 1., v jiném roce 15. 1. 2027. */
export function formatDate(date: Date, today: Date): string {
  return date.getFullYear() === today.getFullYear() ? dayMonth.format(date) : dayMonthYear.format(date)
}

/**
 * Částka z formuláře: „12 500“, „1 234,50“, „-300“, „99 Kč“ → číslo. Prázdné nebo nesmyslné → null.
 */
export function parseAmount(text: string): number | null {
  const cleaned = text
    .replace(/kč/gi, '')
    .replace(/[\s  ]/g, '')
    .replace(',', '.')
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return null
  return Number(cleaned)
}

/** Číslo do políčka formuláře: 1234.5 → „1234,5“. */
export function amountToInput(amount: number | undefined): string {
  return amount === undefined ? '' : String(amount).replace('.', ',')
}

const change = new Intl.NumberFormat('cs-CZ', { style: 'percent', maximumFractionDigits: 0, signDisplay: 'exceptZero' })

/** Změna v procentech se znaménkem: 0,2 → +20 %, -0,1 → -10 %. */
export function formatChange(fraction: number): string {
  return change.format(fraction)
}
