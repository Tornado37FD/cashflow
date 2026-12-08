import { describe, expect, it } from 'vitest'
import { parseCashflowData, serializeCashflowData } from './schema.ts'
import { STARTER_CATEGORIES, createEmptyData } from './starter.ts'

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
