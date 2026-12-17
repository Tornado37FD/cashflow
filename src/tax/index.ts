// Daňové parametry podle roku. Pro rok bez souboru se vezme nejbližší známý rok a `exact` je false
// (aplikace pak upozorní, že je potřeba doplnit parametry na nový rok).
import { TAX_2026 } from './2026.ts'
import { TAX_2027 } from './2027.ts'
import type { TaxParams } from './params.ts'

export type { TaxParams } from './params.ts'

const ALL: TaxParams[] = [TAX_2026, TAX_2027]

export function taxParamsFor(year: number): { params: TaxParams; exact: boolean } {
  const exact = ALL.find((p) => p.year === year)
  if (exact) return { params: exact, exact: true }
  const earlier = ALL.filter((p) => p.year < year)
  const params = earlier.length > 0 ? earlier[earlier.length - 1] : ALL[0]
  return { params, exact: false }
}
