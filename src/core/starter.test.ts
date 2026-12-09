import { describe, expect, it } from 'vitest'
import { cashflowDataSchema, parseCashflowData, serializeCashflowData } from './schema.ts'
import { STARTER_CATEGORIES, createEmptyData, withDefaultCategories } from './starter.ts'

describe('createEmptyData', () => {
  it('projde schématem a jde uložit i znovu načíst', () => {
    const data = createEmptyData()
    const reloaded = parseCashflowData(serializeCashflowData(data))
    expect(reloaded).toEqual({ ok: true, data })
  })

  it('obsahuje startovní kategorie a jinak je prázdná', () => {
    const data = createEmptyData()
    expect(data.categories).toHaveLength(STARTER_CATEGORIES.length)
    expect(data.accounts).toEqual([])
    expect(data.transactions).toEqual([])
    expect(data.settings.vatRate).toBe(0.21)
  })
})

describe('STARTER_CATEGORIES', () => {
  it('má unikátní id', () => {
    const ids = STARTER_CATEGORIES.map((c) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('pasivní příjem jsou jen Úroky a odměny', () => {
    expect(STARTER_CATEGORIES.filter((c) => c.passive).map((c) => c.name)).toEqual(['Úroky a odměny'])
  })

  it('daně a DPH nejsou spotřební výdaj', () => {
    const kinds = STARTER_CATEGORIES.filter((c) => c.id === 'dph' || c.id === 'dane-a-odvody').map((c) => c.kind)
    expect(kinds).toEqual(['rezerva', 'rezerva'])
  })
})

describe('Výběr z firmy', () => {
  it('je převod z firmy, ne výdaj ani příjem', () => {
    expect(STARTER_CATEGORIES.find((c) => c.id === 'vyber-z-firmy')).toEqual({ id: 'vyber-z-firmy', name: 'Výběr z firmy', kind: 'prevod', scope: 'firma' })
  })

  it('withDefaultCategories doplní chybějící výchozí kategorie, existující nezdvojí', () => {
    // Startovní data bez Výběru z firmy, jedna kategorie pod vlastním id a jedna vlastní navíc.
    const own = [
      ...STARTER_CATEGORIES.filter((c) => c.id !== 'vyber-z-firmy' && c.id !== 'jidlo'),
      { id: 'potraviny', name: 'jidlo', kind: 'vydaj' as const, scope: 'osobni' as const },
      { id: 'pes', name: 'Pes', kind: 'vydaj' as const, scope: 'osobni' as const },
    ]
    const old = cashflowDataSchema.parse({ version: 1, categories: own })
    const upgraded = withDefaultCategories(old)
    expect(upgraded.categories).toHaveLength(own.length + 1)
    expect(upgraded.categories.at(-1)?.id).toBe('vyber-z-firmy')
    expect(upgraded.categories.filter((c) => c.name.toLowerCase().startsWith('j'))).toHaveLength(1)
    expect(withDefaultCategories(upgraded)).toBe(upgraded)
  })

  it('úplná data nechá beze změny', () => {
    const data = createEmptyData()
    expect(withDefaultCategories(data)).toBe(data)
  })
})
