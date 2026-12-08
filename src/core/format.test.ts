import { describe, expect, it } from 'vitest'
import { formatCzk, formatCzkValue, formatMonths, formatPercent } from './format.ts'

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

describe('formatCzkValue', () => {
  it('hodnotu ukáže bez plus, zápornou s minus', () => {
    expect(plain(formatCzkValue(250000))).toBe('250 000 Kč')
    expect(plain(formatCzkValue(-300000))).toBe('-300 000 Kč')
  })
})

describe('formatPercent', () => {
  it('ukáže celá procenta', () => {
    expect(plain(formatPercent(0.082))).toBe('8 %')
    expect(plain(formatPercent(1.25))).toBe('125 %')
  })
})

describe('formatMonths', () => {
  it('ukáže jedno desetinné místo s čárkou', () => {
    expect(plain(formatMonths(3.1013))).toBe('3,1 měs.')
    expect(plain(formatMonths(2))).toBe('2,0 měs.')
  })
})
