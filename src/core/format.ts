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

const compact = new Intl.NumberFormat('cs-CZ', { notation: 'compact', maximumFractionDigits: 1 })

/** Krátce pro osu grafu: 20 tis., 1,2 mil. */
export function formatCompact(value: number): string {
  return compact.format(value)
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

const pad2 = (n: number) => String(n).padStart(2, '0')

/** Datum dd/mm/rrrr: 09/12/2026. */
export function formatDate(date: Date): string {
  return `${pad2(date.getDate())}/${pad2(date.getMonth() + 1)}/${date.getFullYear()}`
}

/** Datum 'RRRR-MM-DD' jako dd/mm/rrrr. Co není datum, vrátí beze změny. */
export function formatIsoDate(iso: string): string {
  const date = new Date(`${iso.slice(0, 10)}T00:00`)
  return Number.isNaN(date.getTime()) ? iso : formatDate(date)
}

/** Datum do políčka formuláře: '2026-12-09' → '09/12/2026', bez data ''. */
export function dateToInput(iso: string | null | undefined): string {
  return iso ? formatIsoDate(iso) : ''
}

/** Při psaní data doplní lomítka: „0912“ → „09/12“, „09122026“ → „09/12/2026“. */
export function maskDate(text: string): string {
  const digits = text.replace(/[^0-9]/g, '').slice(0, 8)
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join('/')
}

/** Datum z formuláře: „09/12/2026“ (i 9.12.2026 nebo 09122026) → 'RRRR-MM-DD'. Nesmysl → null. */
export function parseInputDate(text: string): string | null {
  const parts = text.trim().split(/[^0-9]+/).filter(Boolean)
  const [d, m, y] = parts.length === 1 && parts[0].length === 8 ? [parts[0].slice(0, 2), parts[0].slice(2, 4), parts[0].slice(4)] : parts
  if (parts.length > 3 || !d || !m || !y || y.length !== 4) return null
  const day = Number(d)
  const month = Number(m)
  const year = Number(y)
  const date = new Date(year, month - 1, day)
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null
  return `${year}-${pad2(month)}-${pad2(day)}`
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

/** Odkaz na web: jen http(s), bez mezer okolo; „auportal.cz/…“ doplní o https://. Jinak null. */
export function parseLink(text: string): string | null {
  const trimmed = text.trim()
  if (!trimmed || /\s/.test(trimmed)) return null
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`
  try {
    const url = new URL(withScheme)
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.hostname.includes('.') ? url.href : null
  } catch {
    return null
  }
}
