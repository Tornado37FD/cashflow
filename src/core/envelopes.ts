// Obálky z příjmu (SPEC.md, sekce 8): z přijaté platby faktury se do firemních rezerv odloží procento
// ze základu bez DPH (daně a odvody, finanční rezerva). DPH ne, to plní rezervu už podle DUZP
// (core/invoices.ts). Platby v kategorii navázané na obálku (třeba Daně a odvody) rezervu snižují.
//
// syncEnvelopes se volá při každém uložení (přes syncInvoices). Faktura se do obálek rozdělí jednou
// (envelopesAdded), pozdější změna procent už ji nepřepočítá. U platby si pamatuje, o kolik rezervu
// snížila (reserveDeducted), takže sedí i přeřazení do jiné kategorie.
//
// Obálka, kterou snižují platby v kategorii „Daně a odvody“, bere procento z odhadu daně a odvodů
// (core/tax.ts, efektivní sazba). Při každém uložení se přepíše, dřív rozdělené faktury zůstanou.
import { taxParamsFor } from '../tax/index.ts'
import { findCategory, toFraction } from './calc.ts'
import { annualEstimate } from './tax.ts'
import { rateOf } from './rates.ts'
import { invoiceCzk } from './receivables.ts'
import type { CashflowData, Envelope } from './schema.ts'

const round2 = (n: number) => Math.round(n * 100) / 100

/** Obálka navázaná na rezervu. */
export function envelopeOf(data: CashflowData, reserveId: string): Envelope | undefined {
  return data.settings.envelopes.find((e) => e.reserveId === reserveId)
}

/**
 * Nastaví obálku rezervy: procento z přijatých faktur a kategorii plateb, které ji snižují.
 * Bez procenta i kategorie obálku smaže. První obálka určí, od kterého měsíce se počítá.
 */
export function setEnvelope(data: CashflowData, reserveId: string, percent: number, categoryId: string | undefined, today: string): CashflowData {
  const reserve = data.reserves.find((r) => r.id === reserveId)
  const others = data.settings.envelopes.filter((e) => e.reserveId !== reserveId)
  const old = envelopeOf(data, reserveId)
  const envelope: Envelope | null = reserve && (percent > 0 || categoryId) ? { ...old, name: reserve.name, percent, reserveId, categoryId } : null
  if (envelope && !categoryId) delete envelope.categoryId
  const envelopes = envelope ? [...others, envelope] : others
  const envelopesFrom = data.settings.envelopesFrom ?? (envelope ? `${today.slice(0, 7)}-01` : undefined)
  return { ...data, settings: { ...data.settings, envelopes, envelopesFrom } }
}

/** Obálka na daně a odvody: snižují ji platby v kategorii „Daně a odvody“, procento je z odhadu. */
export function isTaxEnvelope(data: CashflowData, e: Envelope): boolean {
  const category = findCategory(data.categories, 'dane-a-odvody')?.id
  return category !== undefined && e.categoryId === category
}

/** Nad tuhle sazbu odhad nedává smysl: v datech je jen část letošních faktur a minimální zálohy převáží. */
export const MAX_TAX_RATE = 0.5

/**
 * Odhadovaná efektivní sazba daně a odvodů v procentech (13,3 = 13,3 %), jako ostatní obálky.
 * Bez obratu nebo s nesmyslně vysokou sazbou null, obálka si pak nechá dosavadní procento.
 */
export function estimatedTaxRate(data: CashflowData, today: Date): number | null {
  const rate = annualEstimate(data, taxParamsFor(today.getFullYear()).params, today).effectiveRate
  if (rate === null || rate > MAX_TAX_RATE) return null
  // Aspoň 1 %: menší číslo by toFraction (core/calc.ts) četl jako podíl.
  return Math.max(Math.round(rate * 1000) / 10, 1)
}

/** Nastaví obálce na daně a odvody procento podle odhadu. Beze změny vrátí stejná data. */
export function withEstimatedTaxRate(data: CashflowData, today: Date): CashflowData {
  const envelope = data.settings.envelopes.find((e) => isTaxEnvelope(data, e))
  const percent = envelope ? estimatedTaxRate(data, today) : null
  if (!envelope || percent === null || envelope.percent === percent) return data
  const envelopes = data.settings.envelopes.map((e) => (e === envelope ? { ...e, percent } : e))
  return { ...data, settings: { ...data.settings, envelopes } }
}

type Marker = { reserveId: string; amount: number }

/**
 * Rozdělí nově zaplacené faktury do obálek a odečte platby z rezerv. `skipReserveId` = rezerva DPH.
 * S `today` nejdřív aktualizuje procento obálky na daně a odvody podle odhadu.
 */
export function syncEnvelopes(input: CashflowData, skipReserveId: string | undefined, today?: Date): CashflowData {
  const data = today ? withEstimatedTaxRate(input, today) : input
  const from = data.settings.envelopesFrom ?? ''
  const active = data.settings.envelopes.filter((e) => e.reserveId !== skipReserveId && data.reserves.some((r) => r.id === e.reserveId))
  const deltas = new Map<string, number>()
  const add = (reserveId: string, amount: number) => deltas.set(reserveId, (deltas.get(reserveId) ?? 0) + amount)
  let changed = false

  const paidOn = new Map(data.transactions.map((t) => [t.id, t.date]))
  const filling = active.filter((e) => toFraction(e.percent) > 0)
  const invoices = data.invoices.map((i) => {
    const date = i.paymentTransactionId ? paidOn.get(i.paymentTransactionId) : undefined
    if (i.envelopesAdded || filling.length === 0 || !from || !date || date < from || i.status === 'stornovano') return i
    const base = invoiceCzk(data, i, i.subtotal)
    const added: Record<string, number> = {}
    for (const e of filling) {
      added[e.reserveId] = round2(base * toFraction(e.percent))
      add(e.reserveId, added[e.reserveId])
    }
    changed = true
    return { ...i, envelopesAdded: added }
  })

  const transactions = data.transactions.map((t) => {
    const envelope = from && t.amount < 0 && t.date >= from ? active.find((e) => e.categoryId && e.categoryId === t.category) : undefined
    const rate = rateOf(data, t.currency)
    const target: Marker | undefined = envelope && rate ? { reserveId: envelope.reserveId, amount: round2(t.amount * rate) } : undefined
    const current = t.reserveDeducted
    if (current?.reserveId === target?.reserveId && current?.amount === target?.amount) return t
    if (envelope && !rate) return t // bez kurzu počkat
    if (current) add(current.reserveId, -current.amount)
    if (target) add(target.reserveId, target.amount)
    changed = true
    const next = { ...t, reserveDeducted: target }
    if (!target) delete next.reserveDeducted
    return next
  })

  if (!changed) return data
  const reserves = data.reserves.map((r) => {
    const delta = round2(deltas.get(r.id) ?? 0)
    return delta === 0 ? r : { ...r, amount: round2(r.amount + delta) }
  })
  return { ...data, invoices, transactions, reserves }
}
