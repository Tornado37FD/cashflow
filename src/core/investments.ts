// Investice (SPEC.md, sekce 9): po importu „Co jsi koupil?“ k platbám na investiční účet a jednou
// za čtvrtletí „Zkontroluj kusy podle výpisu“. Čisté funkce bez UI.
import { newId } from './edit.ts'
import { rateOf } from './rates.ts'
import type { Asset, CashflowData, Transaction } from './schema.ts'

const round2 = (n: number) => Math.round(n * 100) / 100

/** Nové platby na investiční účet (kategorie Investice, odchozí z jiného než investičního účtu). */
export function investmentPayments(data: CashflowData, ids: Iterable<string>): Transaction[] {
  const wanted = new Set(ids)
  const investmentAccounts = new Set(data.accounts.filter((a) => a.kind === 'investicni').map((a) => a.id))
  return data.transactions.filter((t) => wanted.has(t.id) && t.category === 'investice' && t.amount < 0 && !investmentAccounts.has(t.accountId))
}

/** Aktiva, do kterých jde nákup připsat (ne ta, co peníze berou). */
export function investableAssets(data: CashflowData): Asset[] {
  return data.assets.filter((a) => a.group !== 'bere')
}

export type Purchase =
  | { assetId: string; quantity: number }
  | { newAsset: { name: string; ticker: string; currency: string }; quantity: number }

/**
 * Připíše nákup k aktivu: přičte kusy a nákupní cenu (částka platby, v měně nákupní ceny).
 * U ručně oceněného aktiva přičte částku i k hodnotě, automatickou cenu dopočítá stažení cen.
 * Nové aktivum je akcie/fond s automatickou cenou. U akcií a fondů se nákup zapíše i do `lots`
 * kvůli časovému testu (core/timetest.ts).
 */
export function recordPurchase(data: CashflowData, payment: Transaction, purchase: Purchase, today: string): CashflowData {
  const paidCzk = Math.abs(payment.amount) * (rateOf(data, payment.currency) ?? 0)
  const lot = { date: payment.date, quantity: purchase.quantity, price: round2(paidCzk / purchase.quantity) }
  if ('newAsset' in purchase) {
    const { name, ticker, currency } = purchase.newAsset
    const asset: Asset = {
      id: newId('aktivum'),
      name: name.trim() || ticker.trim().toUpperCase(),
      group: 'roste',
      class: 'akcie',
      ticker: ticker.trim().toUpperCase(),
      quantity: purchase.quantity,
      currency,
      purchaseValue: round2(paidCzk),
      currentValue: Math.round(paidCzk),
      monthlyCashflow: 0,
      liquid: true,
      priceSource: 'auto',
      updatedAt: today,
      lots: [lot],
    }
    return { ...data, assets: [...data.assets, asset] }
  }
  const assets = data.assets.map((a) => {
    if (a.id !== purchase.assetId) return a
    const purchaseRate = rateOf(data, a.purchaseCurrency ?? 'CZK')
    const next: Asset = { ...a, quantity: round2((a.quantity ?? 0) + purchase.quantity) }
    if (a.class === 'akcie') next.lots = [...(a.lots ?? []), lot]
    if (purchaseRate) next.purchaseValue = round2((a.purchaseValue ?? 0) + paidCzk / purchaseRate)
    if (a.priceSource !== 'auto') {
      next.currentValue = Math.round(a.currentValue + paidCzk)
      next.updatedAt = today
    }
    return next
  })
  return { ...data, assets }
}

const QUARTER_MONTHS = [1, 4, 7, 10] // výpis z majetkového účtu Air Bank chodí v lednu, dubnu, červenci a říjnu

/** Aktiva s počtem kusů (ta jde podle výpisu zkontrolovat). */
export function countedAssets(data: CashflowData): Asset[] {
  return data.assets.filter((a) => a.quantity !== undefined && a.quantity > 0)
}

/** Je čas zkontrolovat kusy? V lednu, dubnu, červenci a říjnu, pokud se ten měsíc ještě nekontrolovalo. */
export function quantityCheckDue(data: CashflowData, today: Date): boolean {
  if (!QUARTER_MONTHS.includes(today.getMonth() + 1) || countedAssets(data).length === 0) return false
  const monthStart = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-01`
  return (data.settings.quantitiesCheckedAt ?? '') < monthStart
}

/** Uloží zkontrolované počty kusů a datum kontroly. */
export function confirmQuantities(data: CashflowData, quantities: Record<string, number>, today: string): CashflowData {
  const assets = data.assets.map((a) => (a.id in quantities && quantities[a.id] !== a.quantity ? { ...a, quantity: quantities[a.id] } : a))
  return { ...data, assets, settings: { ...data.settings, quantitiesCheckedAt: today } }
}
