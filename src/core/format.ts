// Formátování částek pro UI: cs-CZ, kladné i záporné vždy se znaménkem (SPEC.md, sekce 5).

const czk = new Intl.NumberFormat('cs-CZ', {
  style: 'currency',
  currency: 'CZK',
  maximumFractionDigits: 0,
  signDisplay: 'exceptZero',
})

export function formatCzk(amount: number): string {
  return czk.format(amount)
}
