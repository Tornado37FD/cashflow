// Detail příjmů a výdajů za měsíc z výpisu (Přehled): co se do volného cashflow započítalo,
// po kategoriích, a co ne (převody, investice, platby z rezerv). Stejné platby jako actualMonth,
// takže součty sedí na kartu Volné cashflow. Čisté funkce bez UI.
import { actualMonth, monthEntries, type ActualMonth, type MonthEntry, type View } from './calc.ts'
import type { CashflowData } from './schema.ts'

export type DetailGroup = {
  key: string
  name: string
  total: number // v Kč: příjmy a nezapočtené se znaménkem, výdaje kladně
  unsorted: boolean // neroztříděné platby (počítají se podle znaménka)
  entries: MonthEntry[] // od největší částky
}

export type CashflowDetail = {
  cashflow: ActualMonth
  income: DetailGroup[] // od největší
  expenses: DetailGroup[] // od největší
  skipped: DetailGroup[] // nepočítá se, od nejvíc plateb
}

const SKIP_NAMES: Record<NonNullable<MonthEntry['skip']>, string> = {
  rucne: 'Zadáno ručně z účtu (přijde s výpisem)',
  kurz: 'V cizí měně bez kurzu',
}

const UNSORTED = 'neroztridene'

function groupKey(e: MonthEntry): { key: string; name: string } {
  if (e.skip) return { key: e.skip, name: SKIP_NAMES[e.skip] }
  if (!e.t.category) return { key: UNSORTED, name: 'Neroztříděné' }
  return { key: e.t.category, name: e.category?.name ?? e.t.category }
}

function grouped(entries: MonthEntry[], sign: 1 | -1): DetailGroup[] {
  const groups = new Map<string, DetailGroup>()
  for (const e of entries) {
    const { key, name } = groupKey(e)
    let group = groups.get(key)
    if (!group) {
      group = { key, name, total: 0, unsorted: key === UNSORTED, entries: [] }
      groups.set(key, group)
    }
    group.total += sign * e.czk
    group.entries.push(e)
  }
  for (const g of groups.values()) g.entries.sort((a, b) => Math.abs(b.czk) - Math.abs(a.czk) || b.t.date.localeCompare(a.t.date))
  return [...groups.values()]
}

/** Detail volného cashflow za měsíc ('RRRR-MM') v pohledu. */
export function cashflowDetail(data: CashflowData, view: View, month: string): CashflowDetail {
  const entries = monthEntries(data, view, month)
  const byTotal = (a: DetailGroup, b: DetailGroup) => b.total - a.total
  return {
    cashflow: actualMonth(data, view, month),
    income: grouped(entries.filter((e) => e.counts === 'prijem'), 1).sort(byTotal),
    expenses: grouped(entries.filter((e) => e.counts === 'vydaj'), -1).sort(byTotal),
    skipped: grouped(entries.filter((e) => e.counts === null), 1).sort((a, b) => b.entries.length - a.entries.length),
  }
}
