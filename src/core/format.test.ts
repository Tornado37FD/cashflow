import { describe, expect, it } from 'vitest'
import { formatCzk } from './format.ts'

// Intl v cs-CZ odděluje tisíce i měnu nezlomitelnou mezerou – pro čitelnost testu ji nahradíme obyčejnou.
const plain = (s: string) => s.replace(/\s/g, ' ')

describe('formatCzk', () => {
  it('kladnou částku ukáže se znaménkem plus', () => {
    expect(plain(formatCzk(12500))).toBe('+12 500 Kč')
  })

  it('zápornou částku ukáže se znaménkem minus', () => {
    expect(plain(formatCzk(-3490))).toBe('-3 490 Kč')
  })

  it('nulu ukáže bez znaménka', () => {
    expect(plain(formatCzk(0))).toBe('0 Kč')
  })

  it('zaokrouhlí na celé koruny', () => {
    expect(plain(formatCzk(1234.6))).toBe('+1 235 Kč')
  })
})
