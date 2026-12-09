import { describe, expect, it } from 'vitest'
import { amountToInput, dateToInput, formatAmount, formatCompact, formatCzk, formatCzkValue, formatDate, formatIsoDate, formatMoney, formatMonth, formatMonths, formatPercent, formatRate, maskDate, parseAmount, parseInputDate, parseLink, plural } from './format.ts'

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

describe('parseAmount', () => {
  it('přečte české zápisy částek', () => {
    expect(parseAmount('12 500')).toBe(12500)
    expect(parseAmount('1 234,50')).toBe(1234.5)
    expect(parseAmount('-300')).toBe(-300)
    expect(parseAmount(' 99 Kč ')).toBe(99)
    expect(parseAmount('0,5')).toBe(0.5)
  })

  it('prázdné a nesmyslné vstupy vrátí null', () => {
    expect(parseAmount('')).toBeNull()
    expect(parseAmount('abc')).toBeNull()
    expect(parseAmount('1,2,3')).toBeNull()
    expect(parseAmount('--5')).toBeNull()
  })

  it('amountToInput je opak parseAmount', () => {
    expect(amountToInput(1234.5)).toBe('1234,5')
    expect(amountToInput(undefined)).toBe('')
    expect(parseAmount(amountToInput(-42.25))).toBe(-42.25)
  })
})

describe('formatDate a formatMoney', () => {
  it('datum vždy jako dd/mm/rrrr', () => {
    expect(formatDate(new Date(2026, 11, 15))).toBe('15/12/2026')
    expect(formatDate(new Date(2027, 0, 5))).toBe('05/01/2027')
  })
  it('cizí měna se ukáže ve své měně', () => {
    expect(formatMoney(1250, 'EUR').replace(/\s/g, ' ')).toBe('1 250 €')
    expect(formatMoney(1000, 'CZK').replace(/\s/g, ' ')).toBe('1 000 Kč')
    expect(formatMoney(-12.5, 'EUR').replace(/\s/g, ' ')).toBe('-12,50 €')
  })
})

describe('plural', () => {
  it('česky skloňuje podle počtu', () => {
    const forms: [string, string, string] = ['platba', 'platby', 'plateb']
    expect([0, 1, 2, 4, 5, 22].map((n) => plural(n, forms))).toEqual(['0 plateb', '1 platba', '2 platby', '4 platby', '5 plateb', '22 plateb'])
  })
})

describe('formatAmount', () => {
  it('se znaménkem v měně účtu', () => {
    const plain = (s: string) => s.replace(/\s/g, ' ')
    expect(plain(formatAmount(15000, 'CZK'))).toBe('+15 000 Kč')
    expect(plain(formatAmount(-12.5, 'EUR'))).toBe('-12,50 €')
    expect(plain(formatAmount(100, 'EUR'))).toBe('+100 €')
  })
})

describe('formatMonth a formatIsoDate', () => {
  const today = new Date(2026, 11, 9)

  it('měsíc slovem, rok jen když je jiný', () => {
    expect(formatMonth('2026-11', today)).toBe('listopad')
    expect(formatMonth('2026-09', today)).toBe('září')
    expect(formatMonth('2025-12', today)).toBe('prosinec 2025')
  })

  it('datum z RRRR-MM-DD, nesmysl vrátí, jak je', () => {
    expect(formatIsoDate('2026-11-30')).toBe('30/11/2026')
    expect(formatIsoDate('2026-11-30T10:00:00Z')).toBe('30/11/2026')
    expect(formatIsoDate('zítra')).toBe('zítra')
  })
})

describe('formatRate', () => {
  it('kurz se dvěma až třemi desetinnými místy', () => {
    expect(formatRate(25.1)).toBe('25,10')
    expect(formatRate(23.456)).toBe('23,456')
  })
})

describe('datum ve formuláři (dd/mm/rrrr)', () => {
  it('do políčka a zpět', () => {
    expect(dateToInput('2026-12-09')).toBe('09/12/2026')
    expect(dateToInput(null)).toBe('')
    expect(parseInputDate('09/12/2026')).toBe('2026-12-09')
    expect(parseInputDate('9.12.2026')).toBe('2026-12-09')
    expect(parseInputDate('09122026')).toBe('2026-12-09')
  })

  it('nesmysl je null', () => {
    expect(parseInputDate('')).toBeNull()
    expect(parseInputDate('31/02/2026')).toBeNull()
    expect(parseInputDate('09/12/26')).toBeNull()
    expect(parseInputDate('12/2026')).toBeNull()
    expect(parseInputDate('1/2/3/2026')).toBeNull()
  })

  it('lomítka se při psaní doplní sama', () => {
    expect(maskDate('0')).toBe('0')
    expect(maskDate('091')).toBe('09/1')
    expect(maskDate('09122026')).toBe('09/12/2026')
    expect(maskDate('09/12/20261')).toBe('09/12/2026')
    expect(maskDate('09/1')).toBe('09/1')
  })
})

describe('formatCompact', () => {
  it('krátce pro osu grafu', () => {
    const plain = (t: string) => t.replace(/[^0-9a-zA-Zá-ž,. -]/g, ' ')
    expect(plain(formatCompact(20000))).toBe('20 tis.')
    expect(plain(formatCompact(1250000))).toBe('1,3 mil.')
    expect(formatCompact(0)).toBe('0')
  })
})

describe('parseLink', () => {
  it('bere jen odkazy na web, bez https doplní', () => {
    expect(parseLink(' https://www.example.cz/mince/1 ')).toBe('https://www.example.cz/mince/1')
    expect(parseLink('example.cz/mince')).toBe('https://example.cz/mince')
    expect(parseLink('javascript:alert(1)')).toBeNull()
    expect(parseLink('mince stribro')).toBeNull()
    expect(parseLink('nic')).toBeNull()
    expect(parseLink('')).toBeNull()
  })
})
