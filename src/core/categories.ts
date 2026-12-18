// Správa kategorií plateb: přidat, upravit, smazat (SPEC.md, sekce 4 – Nastavení). Čisté funkce bez UI.
//
// Výchozí kategorie (core/starter.ts) jdou jen přejmenovat: aplikace je při načtení doplní zpět
// a některé (DPH, Faktura, Hotovost…) používá i výpočet. Vlastní kategorie jde smazat, jen když ji
// nic nepoužívá (platby, pravidla, pravidelné platby, obálky).
import { findCategory } from './calc.ts'
import { newId } from './edit.ts'
import type { CashflowData, Category } from './schema.ts'
import { normalize } from './sorting.ts'
import { STARTER_CATEGORIES } from './starter.ts'

export const isStarterCategory = (c: Category) => STARTER_CATEGORIES.some((s) => s.id === c.id)

/** Kolikrát je kategorie použitá (platby, pravidla, pravidelné platby, obálky). */
export function categoryUsage(data: CashflowData, id: string): number {
  const is = (ref: string | undefined) => ref !== undefined && findCategory(data.categories, ref)?.id === id
  return (
    data.transactions.filter((t) => is(t.category)).length +
    data.rules.filter((r) => is(r.category)).length +
    data.recurring.filter((r) => is(r.category)).length +
    data.settings.envelopes.filter((e) => is(e.categoryId)).length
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
  if (used > 0) throw new Error(`Kategorie se používá (${used}×), nejdřív platby a pravidla přeřaď jinam.`)
  return { ...data, categories: data.categories.filter((c) => c.id !== id) }
}

