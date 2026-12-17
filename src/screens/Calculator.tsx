// Kalkulačka „Můžu si to dovolit?“ (SPEC.md, sekce 4). Čísla počítá core/calc.ts.
import { useState } from 'react'
import { futureValue, oneOffImpact, overview, priceWithoutVat, recurringImpact, type Tone } from '../core/calc.ts'
import { formatCzk, formatCzkValue, formatMonths, formatPercent, parseAmount } from '../core/format.ts'
import type { CashflowData } from '../core/schema.ts'
import { annualEstimate, expenseSaving } from '../core/tax.ts'
import { taxParamsFor } from '../tax/index.ts'
import type { QuickPrefill } from './QuickEntryForm.tsx'
import type { RecurringPrefill } from './RecurringForm.tsx'
import { Check, Field, Segmented, Sheet } from './ui.tsx'

type Mode = 'mesicne' | 'rocne' | 'jednorazove'

type Props = {
  data: CashflowData
  canEdit: boolean
  onClose: () => void
  onAddRecurring: (prefill: RecurringPrefill) => void
  onAddOneOff: (prefill: QuickPrefill) => void
}

const TONE_CLASS: Record<Tone, string> = { ok: 'plus', warn: 'warn', bad: 'minus' }
const round2 = (n: number) => Math.round(n * 100) / 100

export function Calculator({ data, canEdit, onClose, onAddRecurring, onAddOneOff }: Props) {
  const [today] = useState(() => new Date())
  const [amountText, setAmountText] = useState('')
  const [mode, setMode] = useState<Mode>('mesicne')
  const [business, setBusiness] = useState(false)

  const { vatPayer, vatRate, assumedReturn } = data.settings
  const parsed = parseAmount(amountText)
  const entered = parsed !== null && parsed > 0 ? parsed : null
  const amount = entered === null ? null : business && vatPayer ? priceWithoutVat(entered, vatRate) : entered
  const base = overview(data, business ? 'firma' : 'osobni', today)
  const free = base.cashflow.free

  const recurring =
    amount !== null && mode !== 'jednorazove'
      ? recurringImpact({ amount, period: mode, freeCashflow: free, passive: base.passive, expenses: base.expenses })
      : null
  const oneOff = amount !== null && mode === 'jednorazove' ? oneOffImpact({ amount, freeCashflow: free, freeMoney: base.freeMoney.value }) : null
  const verdict = recurring?.verdict ?? oneOff?.verdict
  const invested =
    amount === null
      ? null
      : futureValue({
          amount: mode === 'jednorazove' ? amount : mode === 'rocne' ? amount / 12 : amount,
          kind: mode === 'jednorazove' ? 'jednorazove' : 'mesicne',
          rate: assumedReturn,
        })

  // Firemní náklad a daň z příjmů (SPEC.md, sekce 4): u paušálu se ušetří jen DPH.
  const pausal = data.settings.taxMode === 'pausal60'
  const yearlyCost = amount === null ? 0 : mode === 'mesicne' ? amount * 12 : amount
  const taxSaving = (() => {
    if (!business || pausal || amount === null) return 0
    const params = taxParamsFor(today.getFullYear()).params
    const estimate = annualEstimate(data, params, today)
    return expenseSaving(params, 'skutecne', { income: estimate.income, expenses: estimate.expenses }, yearlyCost)
  })()

  const add = () => {
    if (amount === null) return
    const scope = business ? 'firma' : 'osobni'
    if (mode === 'jednorazove') {
      onAddOneOff({ paidFrom: 'ucet', amount: round2(amount), categoryId: business ? 'naklady-firmy' : undefined })
    } else {
      onAddRecurring({ amount: round2(amount), frequency: mode, scope, category: business ? 'naklady-firmy' : 'predplatne', isSubscription: true })
    }
  }

  return (
    <Sheet title="Můžu si to dovolit?" onClose={onClose}>
      <div className="stack">
        <Field label="Kolik to stojí (Kč)">
          <input
            className="input input-big num"
            inputMode="decimal"
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
            placeholder="0"
            data-autofocus
          />
        </Field>
        <Segmented
          label="Jak často"
          options={[
            { id: 'mesicne', label: 'Měsíčně' },
            { id: 'rocne', label: 'Ročně' },
            { id: 'jednorazove', label: 'Jednorázově' },
          ]}
          value={mode}
          onChange={setMode}
        />
        <Check label="Firemní náklad" checked={business} onChange={setBusiness} />
        {business && entered !== null && vatPayer && (
          <p className="hint num">
            Bez DPH {formatCzkValue(amount ?? 0)} (orientačně, ověř s účetní). Počítá se do firmy, ne do osobního cashflow.
          </p>
        )}
        {business && entered !== null && pausal && (
          <p className="hint">
            Máš výdaje paušálem 60 %, takže ušetříš {vatPayer ? 'jen DPH' : 'nic'}. Daň z příjmů ani sociální a zdravotní pojištění se firemním nákladem
            nesníží.
          </p>
        )}
        {business && entered !== null && !pausal && taxSaving > 0 && (
          <p className="hint num">
            Na dani a odvodech ušetříš zhruba {formatCzkValue(taxSaving)} {mode === 'jednorazove' ? '' : 'ročně '}(mezní sazba{' '}
            {formatPercent(taxSaving / yearlyCost)}). Orientačně, ověř s účetní. Výpočty níž počítají s celou cenou bez DPH.
          </p>
        )}
        {business && !vatPayer && <p className="hint">Počítá se do firmy, ne do osobního cashflow.</p>}

        {verdict && (
          <section className="result stack">
            <p className={`pill ${TONE_CLASS[verdict.tone]}`}>{verdict.label}</p>
            {recurring && (
              <dl className="rows num">
                <div>
                  <dt className="muted">Nové volné cashflow</dt>
                  <dd className={recurring.newCashflow < 0 ? 'minus' : ''}>{formatCzk(recurring.newCashflow)}</dd>
                </div>
                <div>
                  <dt className="muted">Ročně tě to stojí</dt>
                  <dd className="minus">{formatCzk(-recurring.yearly)}</dd>
                </div>
                <div>
                  <dt className="muted">Podíl z volného cashflow</dt>
                  <dd>{recurring.share === null ? '—' : formatPercent(recurring.share)}</dd>
                </div>
                {!business && base.freedom !== null && recurring.newFreedom !== null && (
                  <div>
                    <dt className="muted">Finanční svoboda</dt>
                    <dd>
                      {formatPercent(base.freedom)} → {formatPercent(recurring.newFreedom)}
                    </dd>
                  </div>
                )}
              </dl>
            )}
            {oneOff && (
              <dl className="rows num">
                <div>
                  <dt className="muted">Sní volného cashflow</dt>
                  <dd>{oneOff.months === null ? '—' : formatMonths(oneOff.months)}</dd>
                </div>
                <div>
                  <dt className="muted">Volné peníze po nákupu</dt>
                  <dd className={oneOff.reserveAfter < 0 ? 'minus' : ''}>{formatCzkValue(oneOff.reserveAfter)}</dd>
                </div>
              </dl>
            )}
            {free <= 0 && <p className="hint">Volné cashflow je teď nulové nebo záporné.</p>}
          </section>
        )}

        {invested !== null && (
          <p className="hint num">
            Kdybys to místo toho investoval: za 10 let zhruba {formatCzkValue(invested)}. Orientační předpoklad, výnos{' '}
            {formatPercent(assumedReturn)} ročně.
          </p>
        )}

        {canEdit && (
          <button type="button" className="btn btn-primary" disabled={amount === null} onClick={add}>
            Přidat do výdajů
          </button>
        )}
      </div>
    </Sheet>
  )
}
