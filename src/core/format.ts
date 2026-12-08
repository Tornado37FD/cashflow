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
