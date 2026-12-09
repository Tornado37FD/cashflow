// Prázdná data pro „Začít s prázdnými daty“: jen startovní kategorie (SPEC.md, sekce 8).
import { findCategory } from './calc.ts'
import { cashflowDataSchema, type CashflowData, type Category } from './schema.ts'

const cat = (id: string, name: string, kind: Category['kind'], scope: Category['scope'], passive?: boolean): Category =>
  passive ? { id, name, kind, scope, passive } : { id, name, kind, scope }

export const STARTER_CATEGORIES: Category[] = [
  // Výdaje osobní
  cat('bydleni', 'Bydlení', 'vydaj', 'osobni'),
  cat('energie-a-sluzby', 'Energie a služby', 'vydaj', 'osobni'),
  cat('jidlo', 'Jídlo', 'vydaj', 'osobni'),
  cat('doprava', 'Doprava', 'vydaj', 'osobni'),
  cat('predplatne', 'Předplatné', 'vydaj', 'osobni'),
  cat('zabava-a-sport', 'Zábava a sport', 'vydaj', 'osobni'),
  cat('cestovani', 'Cestování', 'vydaj', 'osobni'),
  cat('zdravi-a-pojisteni', 'Zdraví a pojištění', 'vydaj', 'osobni'),
  cat('darky', 'Dárky', 'vydaj', 'osobni'),
  cat('hotovost', 'Hotovost', 'vydaj', 'osobni'),
  cat('ostatni', 'Ostatní', 'vydaj', 'osobni'),
  // Firma
  cat('naklady-firmy', 'Náklady firmy', 'vydaj', 'firma'),
  cat('k-prefakturaci', 'K přefakturaci', 'vydaj', 'firma'),
  // Daně a odvody – platí se z rezerv, nejsou spotřební výdaj
  cat('dph', 'DPH', 'rezerva', 'firma'),
  cat('dane-a-odvody', 'Daně a odvody', 'rezerva', 'firma'),
  // Převody
  cat('investice', 'Investice', 'prevod', 'osobni'),
  cat('mezi-vlastnimi-ucty', 'Mezi vlastními účty', 'prevod', 'osobni'),
  cat('vyber-z-firmy', 'Výběr z firmy', 'prevod', 'firma'), // z podnikatelského účtu na osobní
  // Příjmy
  cat('faktura', 'Faktura', 'prijem', 'firma'),
  cat('bonus', 'Bonus', 'prijem', 'osobni'),
  cat('uroky-a-odmeny', 'Úroky a odměny', 'prijem', 'osobni', true),
  cat('ostatni-prijmy', 'Ostatní příjmy', 'prijem', 'osobni'),
]

export function createEmptyData(): CashflowData {
  // Výchozí nastavení a prázdné seznamy doplní schéma.
  return cashflowDataSchema.parse({
    version: 1,
    meta: { source: 'prazdna-data' },
    categories: STARTER_CATEGORIES,
  })
}

/**
 * Doplní výchozí kategorie, které v datech chybí (např. „Výběr z firmy“ ve startovních datech není).
 * Hledá podle id i názvu, takže vlastní kategorie se stejným názvem se nezdvojí. Ostatní data nemění.
 */
export function withDefaultCategories(data: CashflowData): CashflowData {
  const missing = STARTER_CATEGORIES.filter((c) => !findCategory(data.categories, c.id) && !findCategory(data.categories, c.name))
  return missing.length === 0 ? data : { ...data, categories: [...data.categories, ...missing] }
}
