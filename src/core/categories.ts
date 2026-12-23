// Správa kategorií plateb: přidat, upravit, smazat (SPEC.md, sekce 4 – Nastavení). Čisté funkce bez UI.
//
// Výchozí kategorie (core/starter.ts) jdou jen přejmenovat: aplikace je při načtení doplní zpět
// a některé (DPH, Faktura, Hotovost…) používá i výpočet. Vlastní kategorie jde smazat, jen když ji
// nic nepoužívá (platby, pravidelné platby, obálky, párování kategorií z Air Bank).
import { findCategory } from './calc.ts'
import { newId } from './edit.ts'
import type { CashflowData, Category } from './schema.ts'
import { autoSort, bankCategoryFor, normalize, undoAssignment, type Assignment } from './sorting.ts'
import { STARTER_CATEGORIES } from './starter.ts'

export const isStarterCategory = (c: Category) => STARTER_CATEGORIES.some((s) => s.id === c.id)

/** Kolikrát je kategorie použitá (platby, pravidelné platby, obálky, párování z Air Bank). */
export function categoryUsage(data: CashflowData, id: string): number {
  const is = (ref: string | undefined) => ref !== undefined && findCategory(data.categories, ref)?.id === id
  return (
    data.transactions.filter((t) => is(t.category)).length +
    data.recurring.filter((r) => is(r.category)).length +
    data.settings.envelopes.filter((e) => is(e.categoryId)).length +
    Object.values(data.settings.airbankCategoryMap).filter(is).length
  )
}

export type CategoryInput = Pick<Category, 'name' | 'kind' | 'scope' | 'passive'>

/** Uloží novou (bez `id`) nebo upravenou kategorii. U výchozí se mění jen název. */
export function saveCategory(data: CashflowData, input: CategoryInput, id?: string): CashflowData {
  const name = input.name.trim()
  if (!name) throw new Error('Vyplň název.')
  if (data.categories.some((c) => c.id !== id && normalize(c.name) === normalize(name))) throw new Error(`Kategorie „${name}“ už existuje.`)
  const old = id ? data.categories.find((c) => c.id === id) : undefined
  if (id && !old) throw new Error('Kategorie už neexistuje.')
  const passive = input.kind === 'prijem' && input.passive ? true : undefined
  const next: Category = old && isStarterCategory(old) ? { ...old, name } : { ...old, id: old?.id ?? newId('kat'), name, kind: input.kind, scope: input.scope }
  if (!old || !isStarterCategory(old)) {
    if (passive) next.passive = true
    else delete next.passive
  }
  const categories = old ? data.categories.map((c) => (c.id === id ? next : c)) : [...data.categories, next]
  return { ...data, categories }
}

/** Smaže vlastní kategorii, kterou nic nepoužívá. Jinak srozumitelná chyba. */
export function removeCategory(data: CashflowData, id: string): CashflowData {
  const category = data.categories.find((c) => c.id === id)
  if (!category) return data
  if (isStarterCategory(category)) throw new Error('Výchozí kategorie se nedá smazat, jen přejmenovat.')
  const used = categoryUsage(data, id)
  if (used > 0) throw new Error(`Kategorie se používá (${used}×), nejdřív platby přeřaď jinam.`)
  return { ...data, categories: data.categories.filter((c) => c.id !== id) }
}


export type BankCategory = { name: string; count: number; categoryId?: string; sameName: boolean }

/** „Kategorie plateb“ z Air Bank, které jsou v datech, a ke které kategorii v aplikaci patří. */
export function bankCategories(data: CashflowData): BankCategory[] {
  const counts = new Map<string, { name: string; count: number }>()
  for (const t of data.transactions) {
    const name = t.bankCategory?.trim()
    if (!name) continue
    const entry = counts.get(normalize(name)) ?? { name, count: 0 }
    entry.count++
    counts.set(normalize(name), entry)
  }
  return [...counts.values()]
    .map(({ name, count }) => {
      const sameName = data.categories.some((c) => normalize(c.name) === normalize(name))
      return { name, count, sameName, categoryId: bankCategoryFor(data, name)?.id }
    })
    .sort((a, b) => b.count - a.count)
}

/** Spáruje kategorii z Air Bank s kategorií v aplikaci (bez `categoryId` párování zruší). Nezařazené výdaje se hned zařadí. */
export function setBankCategory(data: CashflowData, name: string, categoryId: string | undefined): CashflowData {
  const map = Object.fromEntries(Object.entries(data.settings.airbankCategoryMap).filter(([k]) => normalize(k) !== normalize(name)))
  if (categoryId) map[name] = categoryId
  return autoSort({ ...data, settings: { ...data.settings, airbankCategoryMap: map } }).data
}

/**
 * „Propojit kategorii“ ve frontě: spáruje kategorii z Air Bank a zařadí všechny čekající výdaje s ní.
 * Vrací id zařazených plateb. Zpět přes undoLink.
 */
export function linkBankCategory(data: CashflowData, name: string, categoryId: string): Assignment {
  const next = setBankCategory(data, name, categoryId)
  const before = new Map(data.transactions.map((t) => [t.id, t.category]))
  const changed = next.transactions.filter((t) => t.category && !before.get(t.id)).map((t) => t.id)
  return { data: next, changed }
}

/** Vrátí propojení zpět: platby do fronty a párování kategorie z Air Bank pryč. */
export function undoLink(data: CashflowData, name: string, changed: string[]): CashflowData {
  return setBankCategory(undoAssignment(data, changed), name, undefined)
}
