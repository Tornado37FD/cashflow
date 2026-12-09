// Obálky z příjmu (SPEC.md, sekce 8): z přijaté platby faktury se do firemních rezerv odloží procento
// ze základu bez DPH (daně a odvody, finanční rezerva). DPH ne, to plní rezervu už podle DUZP
// (core/invoices.ts). Platby v kategorii navázané na obálku (třeba Daně a odvody) rezervu snižují.
//
// syncEnvelopes se volá při každém uložení (přes syncInvoices). Faktura se do obálek rozdělí jednou
// (envelopesAdded), pozdější změna procent už ji nepřepočítá. U platby si pamatuje, o kolik rezervu
// snížila (reserveDeducted), takže sedí i přeřazení do jiné kategorie.
import { toFraction } from './calc.ts'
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

type Marker = { reserveId: string; amount: number }

/** Rozdělí nově zaplacené faktury do obálek a odečte platby z rezerv. `skipReserveId` = rezerva DPH. */
export function syncEnvelopes(data: CashflowData, skipReserveId: string | undefined): CashflowData {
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
