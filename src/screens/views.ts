import type { View } from '../core/calc.ts'
import type { Option } from './ui.tsx'

export const VIEWS: Option<View>[] = [
  { id: 'osobni', label: 'Osobní' },
  { id: 'firma', label: 'Firma' },
  { id: 'vse', label: 'Vše' },
]

/** CSS třída podle znaménka částky. */
export const signClass = (n: number) => (n > 0 ? 'plus' : n < 0 ? 'minus' : '')
