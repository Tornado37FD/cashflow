// Popisky a kontrola políček pro formuláře.
import { formatIsoDate, parseAmount, parseInputDate, parseLink } from '../core/format.ts'
import { timeTest } from '../core/timetest.ts'
import type { Account, Asset, Category, Recurring, Scope } from '../core/schema.ts'
import type { Option } from './ui.tsx'

export const SCOPES: Option<Scope>[] = [
  { id: 'osobni', label: 'Osobní' },
  { id: 'firma', label: 'Firma' },
]

export const scopeLabel = (scope: Scope) => (scope === 'firma' ? 'firma' : 'osobní')

export const ACCOUNT_KINDS: Option<Account['kind']>[] = [
  { id: 'bezny', label: 'Běžný' },
  { id: 'sporici', label: 'Spořicí' },
  { id: 'investicni', label: 'Investiční' },
  { id: 'hotovost', label: 'Hotovost' },
]

export const CURRENCIES: Option<Account['currency']>[] = [
  { id: 'CZK', label: 'CZK' },
  { id: 'EUR', label: 'EUR' },
  { id: 'USD', label: 'USD' },
]

export const ASSET_GROUPS: Option<Asset['group']>[] = [
  { id: 'nosi', label: 'Nosí' },
  { id: 'roste', label: 'Roste' },
  { id: 'bere', label: 'Bere' },
]

export const groupLabel: Record<Asset['group'], string> = {
  nosi: 'nosí peníze',
  roste: 'roste hodnotou',
  bere: 'bere peníze',
}

export const ASSET_CLASSES: Option<Asset['class']>[] = [
  { id: 'akcie', label: 'Akcie a fondy' },
  { id: 'krypto', label: 'Krypto' },
  { id: 'kov', label: 'Drahé kovy' },
  { id: 'mince', label: 'Sběratelské mince' },
  { id: 'penzijni', label: 'Penzijní spoření' },
  { id: 'nemovitost', label: 'Nemovitost' },
  { id: 'auto', label: 'Auto' },
  { id: 'pohledavka', label: 'Pohledávka' },
  { id: 'jine', label: 'Jiné' },
]

export const FREQUENCIES: Option<Recurring['frequency']>[] = [
  { id: 'mesicne', label: 'Měsíčně' },
  { id: 'ctvrtletne', label: 'Čtvrtletně' },
  { id: 'rocne', label: 'Ročně' },
  { id: 'tydne', label: 'Týdně' },
]

export const KIND_TITLES: Record<Category['kind'], string> = {
  vydaj: 'Výdaje',
  prijem: 'Příjmy',
  prevod: 'Převody a investice',
  rezerva: 'Platí se z rezerv',
}

/** Datum z políčka dd/mm/rrrr → 'RRRR-MM-DD', jinak srozumitelná chyba. */
export function requireDate(text: string, label: string): string {
  const iso = parseInputDate(text)
  if (!iso) throw new Error(`${label}: zadej datum ve tvaru dd/mm/rrrr, třeba 09/12/2026.`)
  return iso
}

/** Prázdné políčko = datum není (undefined). */
export function optionalDate(text: string, label: string): string | undefined {
  return text.trim() === '' ? undefined : requireDate(text, label)
}

export function requireName(name: string): string {
  const trimmed = name.trim()
  if (!trimmed) throw new Error('Vyplň název.')
  return trimmed
}

export function requireAmount(text: string, label: string): number {
  const value = parseAmount(text)
  if (value === null) throw new Error(`${label}: zadej číslo, třeba 12 500.`)
  return value
}

/** Prázdné políčko = hodnota není (undefined). */
export function optionalAmount(text: string, label: string): number | undefined {
  return text.trim() === '' ? undefined : requireAmount(text, label)
}

export function optionalLink(text: string): string | undefined {
  if (text.trim() === '') return undefined
  const link = parseLink(text)
  if (!link) throw new Error('Odkaz: vlož adresu stránky, třeba https://www.auportal.cz/…')
  return link
}

/** Odstraní nepovinná pole s hodnotou undefined, ať se do souboru neukládají. */
export function dropUndefined<T extends object>(item: T): T {
  const copy = { ...item }
  for (const key of Object.keys(copy) as (keyof T)[]) if (copy[key] === undefined) delete copy[key]
  return copy
}

const pieces = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 4 })

/** Časový test u akcie (core/timetest.ts) jednou větou: „bez daně 5 ks, další 4 ks od 11/05/2027“. */
export function timeTestText(asset: Asset, today: string): string | undefined {
  const t = timeTest(asset, today)
  if (!t) return undefined
  const parts = [`bez daně ${pieces.format(t.passed)} ks`]
  if (t.next) parts.push(`další ${pieces.format(t.next.quantity)} ks od ${formatIsoDate(t.next.date)}`)
  if (t.unknown > 0) parts.push(`${pieces.format(t.unknown)} ks bez data nákupu`)
  return parts.join(', ')
}
