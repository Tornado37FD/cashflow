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

const rateFormat = new Intl.NumberFormat('cs-CZ', { minimumFractionDigits: 2, maximumFractionDigits: 3 })

/** Kurz: 25,10 (Kč za 1 EUR). */
export function formatRate(rate: number): string {
  return rateFormat.format(rate)
}

/** Počet měsíců: 3,1 měs. */
export function formatMonths(months: number): string {
  return `${oneDecimal.format(months)} měs.`
}

const moneyFormats = new Map<string, Intl.NumberFormat>()

/** Částka v libovolné měně (účty v EUR/USD): 1 250 €, 12,50 €, 200 US$. */
export function formatMoney(amount: number, currency: string): string {
  if (currency === 'CZK') return formatCzkValue(amount)
  // Celé částky bez haléřů, jinak vždy dvě desetinná místa (12,50 €, ne 12,5 €).
  const decimals = Number.isInteger(amount) ? 0 : 2
  const key = `${currency}-${decimals}`
  let format = moneyFormats.get(key)
  if (!format) {
    format = new Intl.NumberFormat('cs-CZ', { style: 'currency', currency, maximumFractionDigits: 2, minimumFractionDigits: decimals })
    moneyFormats.set(key, format)
  }
  return format.format(amount)
}

const dayMonth = new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric' })
const dayMonthYear = new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric', year: 'numeric' })

/** Datum krátce: 15. 1., v jiném roce 15. 1. 2027. */
export function formatDate(date: Date, today: Date): string {
  return date.getFullYear() === today.getFullYear() ? dayMonth.format(date) : dayMonthYear.format(date)
}

/** Datum 'RRRR-MM-DD' krátce, viz formatDate. */
export function formatIsoDate(iso: string, today: Date): string {
  const date = new Date(`${iso}T00:00`)
  return Number.isNaN(date.getTime()) ? iso : formatDate(date, today)
}

const MONTHS = ['leden', 'únor', 'březen', 'duben', 'květen', 'červen', 'červenec', 'srpen', 'září', 'říjen', 'listopad', 'prosinec']

/** Měsíc 'RRRR-MM' slovem: „listopad“, v jiném roce „prosinec 2026“. */
export function formatMonth(month: string, today: Date): string {
  const [year, m] = month.split('-').map(Number)
  const name = MONTHS[m - 1] ?? month
  return year === today.getFullYear() ? name : `${name} ${year}`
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

/** Tvar slova podle počtu: tvary pro 1, 2–4 a 5+ (i 0). */
export function pluralForm(count: number, [one, few, many]: [string, string, string]): string {
  const n = Math.abs(count)
  return n === 1 ? one : n >= 2 && n <= 4 ? few : many
}

/** Počet s tvarem slova: 1 platba, 3 platby, 5 plateb. */
export function plural(count: number, forms: [string, string, string]): string {
  return `${count} ${pluralForm(count, forms)}`
}

/** Změna zůstatku v měně účtu se znaménkem: +15 000 Kč, -12,50 €. */
export function formatAmount(amount: number, currency: string): string {
  if (currency === 'CZK') return formatCzk(amount)
  return `${amount > 0 ? '+' : ''}${formatMoney(amount, currency)}`
}
