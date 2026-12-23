import { describe, expect, it } from 'vitest'
import { categoryUsage, removeCategory, saveCategory } from './categories.ts'
import { cashflowDataSchema } from './schema.ts'
import { STARTER_CATEGORIES } from './starter.ts'

// Fiktivní data se startovními kategoriemi a jednou platbou za jídlo.
const base = cashflowDataSchema.parse({
  version: 1,
  categories: STARTER_CATEGORIES,
  transactions: [{ id: 't', date: '2099-01-02', amount: -100, currency: 'CZK', accountId: 'a', category: 'jidlo', scope: 'osobni', type: 'vydaj', source: 'rucne' }],
})

describe('správa kategorií', () => {
  it('přidá vlastní kategorii, hlídá prázdný a stejný název', () => {
    const next = saveCategory(base, { name: ' Domácí mazlíčci ', kind: 'vydaj', scope: 'osobni' })
    expect(next.categories.at(-1)).toMatchObject({ name: 'Domácí mazlíčci', kind: 'vydaj', scope: 'osobni' })
    expect(() => saveCategory(base, { name: '  ', kind: 'vydaj', scope: 'osobni' })).toThrow('Vyplň název')
    expect(() => saveCategory(base, { name: 'jidlo', kind: 'vydaj', scope: 'osobni' })).toThrow('už existuje')
  })

  it('výchozí kategorii jen přejmenuje, druh a scope zůstanou', () => {
    const next = saveCategory(base, { name: 'Potraviny', kind: 'prijem', scope: 'firma' }, 'jidlo')
    expect(next.categories.find((c) => c.id === 'jidlo')).toEqual({ id: 'jidlo', name: 'Potraviny', kind: 'vydaj', scope: 'osobni' })
  })

  it('pasivní jde jen u příjmu', () => {
    const next = saveCategory(base, { name: 'Nájem od nájemníka', kind: 'prijem', scope: 'osobni', passive: true })
    expect(next.categories.at(-1)?.passive).toBe(true)
    const id = next.categories.at(-1)!.id
    expect(saveCategory(next, { name: 'Nájem od nájemníka', kind: 'vydaj', scope: 'osobni', passive: true }, id).categories.at(-1)?.passive).toBeUndefined()
  })

  it('smaže jen vlastní nepoužitou kategorii', () => {
    const withOwn = saveCategory(base, { name: 'Zahrada', kind: 'vydaj', scope: 'osobni' })
    const own = withOwn.categories.at(-1)!
    expect(removeCategory(withOwn, own.id).categories).toHaveLength(base.categories.length)
    expect(() => removeCategory(withOwn, 'ostatni')).toThrow('Výchozí')
    const used = { ...withOwn, transactions: [{ ...withOwn.transactions[0], category: own.id }] }
    expect(categoryUsage(used, own.id)).toBe(1)
    expect(() => removeCategory(used, own.id)).toThrow('používá (1×)')
  })
})

describe('párování kategorií z Air Bank', () => {
  it('ukáže kategorie z výpisu a jinak pojmenovanou spáruje, nezařazené výdaje se hned zařadí', async () => {
    const { bankCategories, setBankCategory } = await import('./categories.ts')
    const t = (id: string, amount: number, bankCategory: string) => ({ id, date: '2099-01-02', amount, currency: 'CZK', accountId: 'a', bankCategory, scope: 'osobni' as const, type: 'vydaj' as const, source: 'airbank-csv' as const })
    const data = { ...base, transactions: [t('a', -100, 'Potraviny'), t('b', -50, 'Potraviny'), t('c', -20, 'Jídlo')] }
    expect(bankCategories(data)).toEqual([
      { name: 'Potraviny', count: 2, sameName: false, categoryId: undefined },
      { name: 'Jídlo', count: 1, sameName: true, categoryId: 'jidlo' },
    ])
    const mapped = setBankCategory(data, 'Potraviny', 'jidlo')
    expect(mapped.settings.airbankCategoryMap).toEqual({ Potraviny: 'jidlo' })
    expect(mapped.transactions.filter((x) => x.category === 'jidlo').map((x) => x.id)).toEqual(['a', 'b', 'c'])
    expect(setBankCategory(mapped, 'potraviny', undefined).settings.airbankCategoryMap).toEqual({})
  })

  it('propojit kategorii ve frontě a vrátit zpět', async () => {
    const { linkBankCategory, undoLink } = await import('./categories.ts')
    const t = (id: string, amount: number, bankCategory: string) => ({ id, date: '2099-01-02', amount, currency: 'CZK', accountId: 'a', bankCategory, scope: 'osobni' as const, type: 'vydaj' as const, source: 'airbank-csv' as const })
    const data = { ...base, transactions: [t('a', -100, 'Kultura'), t('b', -50, 'kultura'), t('c', -20, 'Zvířata')] }
    const linked = linkBankCategory(data, 'Kultura', 'zabava-a-sport')
    expect(linked.changed).toEqual(['a', 'b'])
    const back = undoLink(linked.data, 'Kultura', linked.changed)
    expect(back.settings.airbankCategoryMap).toEqual({})
    expect(back.transactions.every((x) => !x.category)).toBe(true)
  })
})
