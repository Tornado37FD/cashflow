// Rozvaha (SPEC.md, sekce 5.3): pohled podle Kiyosakiho a účetní pohled.
import { netWorth, type NetWorth } from './calc.ts'
import { rateOf } from './rates.ts'
import type { Account, Asset, CashflowData, Liability, Reserve } from './schema.ts'

const sum = (values: number[]) => values.reduce((total, v) => total + v, 0)

export type Gain = { gain: number; pct: number } | null

/** Zisk/ztráta vůči nákupní ceně. Nákupní cena v cizí měně se přepočte dnešním kurzem, bez kurzu null. */
export function assetGain(data: CashflowData, a: Asset): Gain {
  if (a.purchaseValue === undefined || a.purchaseValue <= 0) return null
  const rate = rateOf(data, a.purchaseCurrency ?? 'CZK')
  if (rate === null) return null
  const purchase = a.purchaseValue * rate
  const gain = a.currentValue - purchase
  return { gain, pct: gain / purchase }
}

export type DrainRow =
  | { type: 'asset'; asset: Asset; debts: Liability[]; debt: number; monthly: number }
  | { type: 'liability'; liability: Liability; linkedAsset?: Asset; monthly: number }

export type Kiyosaki = {
  /** Nosí ti peníze */
  income: { assets: Asset[]; monthly: number; value: number }
  /** Rostou hodnotou */
  growth: { rows: { asset: Asset; gain: Gain }[]; value: number; gain: Gain }
  /** Berou ti peníze: aktiva s náklady (i s úvěrem, který k nim patří) a ostatní dluhy */
  drain: { rows: DrainRow[]; monthly: number; value: number; debt: number }
}

/**
 * Tři skupiny podle Kiyosakiho. Do skupiny „bere“ patří aktiva s náklady a všechny dluhy.
 * Dluh navázaný na aktivum ze skupiny „bere“ (např. úvěr na auto) se ukáže u něj, ostatní dluhy
 * jsou samostatné řádky. Měsíční částky ve skupině „bere“ jsou záporné: u aktiva jen jeho vlastní
 * náklady, splátky mají dluhy zvlášť a v součtu skupiny je obojí.
 */
export function kiyosaki(data: CashflowData): Kiyosaki {
  const incomeAssets = data.assets.filter((a) => a.group === 'nosi')
  const growthAssets = data.assets.filter((a) => a.group === 'roste')
  const drainAssets = data.assets.filter((a) => a.group === 'bere')
  const drainIds = new Set(drainAssets.map((a) => a.id))

  const growthRows = growthAssets.map((asset) => ({ asset, gain: assetGain(data, asset) }))
  const withGain = growthRows.filter((r) => r.gain !== null)
  const purchase = sum(withGain.map((r) => r.asset.purchaseValue ?? 0))
  const totalGain = sum(withGain.map((r) => r.gain?.gain ?? 0))

  const rows: DrainRow[] = drainAssets.map((asset) => {
    const debts = data.liabilities.filter((l) => l.linkedAssetId === asset.id)
    return {
      type: 'asset',
      asset,
      debts,
      debt: sum(debts.map((l) => l.principal)),
      monthly: -Math.abs(asset.monthlyCashflow),
    }
  })
  for (const liability of data.liabilities) {
    if (liability.linkedAssetId && drainIds.has(liability.linkedAssetId)) continue
    const linkedAsset = data.assets.find((a) => a.id === liability.linkedAssetId)
    rows.push({ type: 'liability', liability, linkedAsset, monthly: -Math.abs(liability.monthlyPayment) })
  }

  return {
    income: {
      assets: incomeAssets,
      monthly: sum(incomeAssets.map((a) => a.monthlyCashflow)),
      value: sum(incomeAssets.map((a) => a.currentValue)),
    },
    growth: {
      rows: growthRows,
      value: sum(growthAssets.map((a) => a.currentValue)),
      gain: purchase > 0 ? { gain: totalGain, pct: totalGain / purchase } : null,
    },
    drain: {
      rows,
      monthly: sum(rows.map((r) => r.monthly)) - sum(rows.flatMap((r) => (r.type === 'asset' ? r.debts.map((l) => Math.abs(l.monthlyPayment)) : []))),
      value: sum(drainAssets.map((a) => a.currentValue)),
      debt: sum(data.liabilities.map((l) => l.principal)),
    },
  }
}

export type Accounting = {
  accounts: Account[] // všechny účty, i v cizí měně
  assets: Asset[]
  property: number // majetek = účty + pohledávky + aktiva
  liabilities: Liability[]
  reserves: Reserve[]
  netWorth: NetWorth
}

/** Účetní pohled: majetek, závazky, rezervy a čisté jmění (stejné jako na Přehledu v pohledu Vše). */
export function accounting(data: CashflowData): Accounting {
  const worth = netWorth(data, 'vse')
  return {
    accounts: data.accounts,
    assets: data.assets,
    property: worth.accounts + worth.receivables + worth.assets,
    liabilities: data.liabilities,
    reserves: data.reserves,
    netWorth: worth,
  }
}
