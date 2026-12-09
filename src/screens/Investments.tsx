// Investice (SPEC.md, sekce 9): krok „Co jsi koupil?“ po importu a čtvrtletní „Zkontroluj kusy
// podle výpisu“. Výpočty jsou v core/investments.ts.
import { useState } from 'react'
import { isoDate } from '../core/edit.ts'
import { amountToInput, formatIsoDate, formatMoney, parseAmount } from '../core/format.ts'
import { confirmQuantities, countedAssets, investableAssets, investmentPayments, quantityCheckDue, recordPurchase } from '../core/investments.ts'
import type { Account, CashflowData } from '../core/schema.ts'
import { CURRENCIES } from './forms.ts'
import { Field, FieldGroup, Segmented, type Commit } from './ui.tsx'

const NEW = '__nove'
const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Uložení se nepovedlo. Zkus to znovu.')

/** Po importu: k platbám do Investic nepovinně připsat, co se koupilo (kusy a nákupní cena). */
export function InvestStep({ data, commit, ids }: { data: CashflowData; commit: Commit; ids: string[] }) {
  const [handled, setHandled] = useState<string[]>([])
  const assets = investableAssets(data)
  const [target, setTarget] = useState(assets[0]?.id ?? NEW)
  const [quantity, setQuantity] = useState('')
  const [ticker, setTicker] = useState('')
  const [name, setName] = useState('')
  const [currency, setCurrency] = useState<Account['currency']>('USD')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const all = investmentPayments(data, ids)
  const payment = all.find((t) => !handled.includes(t.id))
  if (!payment) return null

  const next = () => {
    setHandled([...handled, payment.id])
    setQuantity('')
    setTicker('')
    setName('')
    setError(null)
  }

  const save = async () => {
    const pieces = parseAmount(quantity)
    if (pieces === null || pieces <= 0) return setError('Počet kusů: zadej, kolik jsi koupil.')
    if (target === NEW && !ticker.trim()) return setError('Ticker: zadej třeba AAPL nebo VWCE.DEX.')
    setBusy(true)
    setError(null)
    try {
      const purchase = target === NEW ? { newAsset: { name, ticker, currency }, quantity: pieces } : { assetId: target, quantity: pieces }
      await commit(recordPurchase(data, payment, purchase, isoDate(new Date())))
      next()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card stack">
      <div className="card-head">
        <h2>Co jsi koupil?</h2>
        {all.length > 1 && <span className="card-head-side muted">{`${handled.length + 1} z ${all.length}`}</span>}
      </div>
      <p className="num">
        {formatMoney(Math.abs(payment.amount), payment.currency)} do Investic {formatIsoDate(payment.date)}
      </p>
      <p className="hint">Nepovinné. Připíšu kusy a nákupní cenu k aktivu. Když to přeskočíš, platba zůstane jako Investice.</p>
      <Field label="Aktivum">
        <select className="input" value={target} onChange={(e) => setTarget(e.target.value)}>
          {assets.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
          <option value={NEW}>+ Nové (akcie nebo fond)</option>
        </select>
      </Field>
      {target === NEW && (
        <>
          <Field label="Ticker" hint="Jak ho zná Alpha Vantage: AAPL, u evropských burz s příponou, třeba VWCE.DEX (Xetra).">
            <input className="input" value={ticker} onChange={(e) => setTicker(e.target.value)} placeholder="AAPL" autoCapitalize="characters" />
          </Field>
          <FieldGroup label="Měna ceny">
            <Segmented label="Měna ceny" options={CURRENCIES} value={currency} onChange={setCurrency} />
          </FieldGroup>
          <Field label="Název (nepovinné)">
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Celosvětové ETF" />
          </Field>
        </>
      )}
      <Field label="Počet kusů">
        <input className="input num" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} placeholder="0" />
      </Field>
      {error && <p className="warn">{error}</p>}
      <button className="btn btn-primary" disabled={busy} onClick={() => void save()}>
        {busy ? 'Ukládám…' : 'Uložit'}
      </button>
      <button className="btn btn-ghost" disabled={busy} onClick={next}>
        Přeskočit
      </button>
    </section>
  )
}

/** Jednou za čtvrtletí (leden, duben, červenec, říjen): potvrdit nebo opravit počty kusů podle výpisu. */
export function QuantityCheck({ data, commit }: { data: CashflowData; commit: Commit }) {
  const [today] = useState(() => new Date())
  const [hidden, setHidden] = useState(false)
  const assets = countedAssets(data)
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(assets.map((a) => [a.id, amountToInput(a.quantity)])))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (hidden || !quantityCheckDue(data, today)) return null

  const save = async () => {
    const quantities: Record<string, number> = {}
    for (const a of assets) {
      const value = parseAmount(values[a.id] ?? '')
      if (value === null || value < 0) return setError(`${a.name}: zadej počet kusů.`)
      quantities[a.id] = value
    }
    setBusy(true)
    setError(null)
    try {
      await commit(confirmQuantities(data, quantities, isoDate(today)))
    } catch (e) {
      setError(errorText(e))
      setBusy(false)
    }
  }

  return (
    <section className="card stack">
      <h2>Zkontroluj kusy podle výpisu</h2>
      <p className="hint">Výpis z majetkového účtu Air Bank chodí v lednu, dubnu, červenci a říjnu. Oprav, co nesedí, a potvrď.</p>
      {assets.map((a) => (
        <Field key={a.id} label={a.unit ? `${a.name} (${a.unit === 'oz' ? 'trojské unce' : 'g'})` : a.name}>
          <input className="input num" inputMode="decimal" value={values[a.id] ?? ''} onChange={(e) => setValues({ ...values, [a.id]: e.target.value })} />
        </Field>
      ))}
      {error && <p className="warn">{error}</p>}
      <button className="btn btn-primary" disabled={busy} onClick={() => void save()}>
        {busy ? 'Ukládám…' : 'Potvrdit'}
      </button>
      <button className="btn btn-ghost" disabled={busy} onClick={() => setHidden(true)}>
        Teď ne
      </button>
    </section>
  )
}
