// Rozvaha (SPEC.md, sekce 5.3): podle Kiyosakiho / účetně, s ručním přidáváním a úpravami.
import { useState } from 'react'
import { accounting, kiyosaki } from '../core/balance.ts'
import { formatChange, formatCzk, formatCzkValue, formatIsoDate, formatMoney, formatMonth, formatPercent, formatRate, plural } from '../core/format.ts'
import { rateOf, toCzk } from '../core/rates.ts'
import { receivables } from '../core/receivables.ts'
import { toFraction } from '../core/calc.ts'
import { envelopeOf, isTaxEnvelope } from '../core/envelopes.ts'
import { netWorthHistory } from '../core/history.ts'
import { neededCurrencies, priceKey } from '../core/market.ts'
import { stockKey } from '../data/market.ts'
import { isoDate } from '../core/edit.ts'
import type { Account, Asset, CashflowData, Liability, Reserve } from '../core/schema.ts'
import { AccountForm, AssetForm, LiabilityForm, RateForm, ReserveForm, StockKeyForm, TaxSettingsForm } from './BalanceForms.tsx'
import { QuantityCheck } from './Investments.tsx'
import { MonthChart } from './MonthChart.tsx'
import { ACCOUNT_KINDS, groupLabel, scopeLabel, timeTestText } from './forms.ts'
import { AddButton, Row, Segmented, type Commit } from './ui.tsx'
import { signClass } from './views.ts'

type Mode = 'kiyosaki' | 'ucetne'

type Editing =
  | { type: 'account'; item?: Account }
  | { type: 'asset'; item?: Asset; group?: Asset['group'] }
  | { type: 'liability'; item?: Liability }
  | { type: 'reserve'; item?: Reserve }
  | { type: 'rate'; currency: string }
  | { type: 'stockKey' }
  | { type: 'tax' }

type Props = { data: CashflowData; canEdit: boolean; commit: Commit; onRefreshMarket: () => Promise<void> }

const perMonth = (n: number) => `${formatCzk(n)}/měs`

export function BalanceSheet({ data, canEdit, commit, onRefreshMarket }: Props) {
  const [mode, setMode] = useState<Mode>('kiyosaki')
  const [editing, setEditing] = useState<Editing | null>(null)
  const add = (e: Editing) => () => setEditing(e)
  const edit = (e: Editing) => (canEdit ? add(e) : undefined)
  const close = () => setEditing(null)
  const form = { data, commit, onClose: close }

  return (
    <>
      {canEdit && <QuantityCheck data={data} commit={commit} />}
      <Segmented
        label="Pohled na rozvahu"
        options={[
          { id: 'kiyosaki', label: 'Podle Kiyosakiho' },
          { id: 'ucetne', label: 'Účetně' },
        ]}
        value={mode}
        onChange={setMode}
      />
      {mode === 'kiyosaki' ? <KiyosakiView data={data} edit={edit} add={add} canEdit={canEdit} /> : <AccountingView data={data} edit={edit} add={add} canEdit={canEdit} onRefreshMarket={onRefreshMarket} />}
      <NetWorthHistory data={data} />

      {editing?.type === 'account' && <AccountForm {...form} item={editing.item} />}
      {editing?.type === 'asset' && <AssetForm {...form} item={editing.item} group={editing.group} />}
      {editing?.type === 'liability' && <LiabilityForm {...form} item={editing.item} />}
      {editing?.type === 'reserve' && <ReserveForm {...form} item={editing.item} />}
      {editing?.type === 'rate' && <RateForm {...form} currency={editing.currency} />}
      {editing?.type === 'tax' && <TaxSettingsForm {...form} />}
      {editing?.type === 'stockKey' && <StockKeyForm onClose={close} onSaved={onRefreshMarket} />}
    </>
  )
}

/**
 * Vývoj čistého jmění ze měsíčních snímků (core/history.ts). Snímek se ukládá sám při každém
 * uložení dat, za měsíc zůstane poslední, takže graf se začne kreslit až druhý měsíc.
 */
function NetWorthHistory({ data }: { data: CashflowData }) {
  const [today] = useState(() => new Date())
  const points = netWorthHistory(data)
  const first = points[0]
  const last = points.at(-1)
  return (
    <section className="card stack">
      <p className="label">Vývoj čistého jmění</p>
      {points.length < 2 || !first || !last ? (
        <p className="hint">
          Graf se začne kreslit příští měsíc. Stav čistého jmění se ukládá sám, jednou za měsíc (platí poslední uložení v měsíci).
        </p>
      ) : (
        <>
          <MonthChart kind="line" points={points} format={formatCzkValue} monthLabel={(m) => formatMonth(m, today)} />
          <p className="hint num">
            Za {plural(points.length - 1, ['měsíc', 'měsíce', 'měsíců'])}{' '}
            <span className={signClass(last.value - first.value)}>{formatCzk(last.value - first.value)}</span>. Stav na konci každého měsíce, pohled Vše.
          </p>
        </>
      )}
    </section>
  )
}

type ViewProps = {
  data: CashflowData
  canEdit: boolean
  edit: (e: Editing) => (() => void) | undefined
  add: (e: Editing) => () => void
  onRefreshMarket?: () => Promise<void>
}

function CardHead({ title, value, valueClass, sub }: { title: string; value?: string; valueClass?: string; sub?: string }) {
  return (
    <div className="card-head">
      <h2>{title}</h2>
      {value !== undefined && (
        <span className="card-head-side num">
          <span className={valueClass}>{value}</span>
          {sub && <span className="row-sub">{sub}</span>}
        </span>
      )}
    </div>
  )
}

function KiyosakiView({ data, canEdit, edit, add }: ViewProps) {
  const [today] = useState(() => isoDate(new Date()))
  const k = kiyosaki(data)
  const worth = accounting(data).netWorth

  return (
    <>
      <section className="card stack">
        <CardHead title="Nosí ti peníze" value={perMonth(k.income.monthly)} valueClass={signClass(k.income.monthly)} />
        <div className="list">
          {k.income.assets.map((a) => (
            <Row key={a.id} title={a.name} sub={[`hodnota ${formatCzkValue(a.currentValue)}`, timeTestText(a, today)].filter(Boolean).join(' · ')} value={perMonth(a.monthlyCashflow)} valueClass={signClass(a.monthlyCashflow)} onClick={edit({ type: 'asset', item: a })} />
          ))}
          {k.income.assets.length === 0 && <p className="hint">Zatím nic. Sem patří třeba pronájem, dividendy nebo úroky.</p>}
        </div>
        {canEdit && <AddButton label="Přidat aktivum" onClick={add({ type: 'asset', group: 'nosi' })} />}
      </section>

      <section className="card stack">
        <CardHead
          title="Rostou hodnotou"
          value={formatCzkValue(k.growth.value)}
          sub={k.growth.gain ? `${formatChange(k.growth.gain.pct)} od nákupu` : undefined}
        />
        <div className="list">
          {k.growth.rows.map(({ asset: a, gain }) => (
            <Row
              key={a.id}
              title={a.name}
              sub={[growthSub(a), timeTestText(a, today)].filter(Boolean).join(' · ') || undefined}
              value={formatCzkValue(a.currentValue)}
              valueSub={gain ? <span className={signClass(gain.gain)}>{formatChange(gain.pct)}</span> : undefined}
              onClick={edit({ type: 'asset', item: a })}
            />
          ))}
          {k.growth.rows.length === 0 && <p className="hint">Zatím nic. Sem patří třeba zlato, krypto nebo akcie bez dividend.</p>}
        </div>
        {canEdit && <AddButton label="Přidat aktivum" onClick={add({ type: 'asset', group: 'roste' })} />}
      </section>

      <section className="card stack">
        <CardHead title="Berou ti peníze" value={perMonth(k.drain.monthly)} valueClass={signClass(k.drain.monthly)} />
        <div className="list">
          {k.drain.rows.map((r) =>
            r.type === 'asset' ? (
              <div key={r.asset.id}>
                <Row
                  title={r.asset.name}
                  sub={`hodnota ${formatCzkValue(r.asset.currentValue)}${r.debt > 0 ? ` · dluh ${formatCzkValue(r.debt)}` : ''}`}
                  value={perMonth(r.monthly)}
                  valueClass={signClass(r.monthly)}
                  onClick={edit({ type: 'asset', item: r.asset })}
                />
                {r.debts.map((l) => (
                  <Row key={l.id} nested title={l.name} sub={`dluh ${formatCzkValue(l.principal)}`} value={perMonth(-Math.abs(l.monthlyPayment))} valueClass="minus" onClick={edit({ type: 'liability', item: l })} />
                ))}
              </div>
            ) : (
              <Row
                key={r.liability.id}
                title={r.liability.name}
                sub={`dluh ${formatCzkValue(r.liability.principal)}${r.linkedAsset ? ` · ${r.linkedAsset.name}` : ''}`}
                value={perMonth(r.monthly)}
                valueClass={signClass(r.monthly)}
                onClick={edit({ type: 'liability', item: r.liability })}
              />
            ),
          )}
          {k.drain.rows.length === 0 && <p className="hint">Nic tě nestojí peníze. Paráda.</p>}
        </div>
        {canEdit && (
          <div className="add-row">
            <AddButton label="Aktivum" onClick={add({ type: 'asset', group: 'bere' })} />
            <AddButton label="Dluh" onClick={add({ type: 'liability' })} />
          </div>
        )}
      </section>

      <section className="card stack">
        <dl className="rows num">
          <div>
            <dt className="muted">Peníze na účtech</dt>
            <dd>{formatCzkValue(worth.accounts)}</dd>
          </div>
          {data.invoices.length > 0 && (
            <div>
              <dt className="muted">Pohledávky (nezaplacené faktury)</dt>
              <dd>{formatCzkValue(worth.receivables)}</dd>
            </div>
          )}
          <div>
            <dt>Čisté jmění</dt>
            <dd className={worth.value < 0 ? 'minus' : ''}>{formatCzkValue(worth.value)}</dd>
          </div>
        </dl>
        <p className="hint">Účty a rezervy najdeš v pohledu Účetně.</p>
      </section>
    </>
  )
}

function growthSub(a: Asset): string | undefined {
  if (a.class === 'mince' && (a.metalValue !== undefined || a.premium !== undefined)) {
    const parts = []
    if (a.metalValue !== undefined) parts.push(`kov ${formatCzkValue(a.metalValue)}`)
    if (a.premium !== undefined) parts.push(`prémie ${formatCzkValue(a.premium)}`)
    return parts.join(' · ')
  }
  if (a.purchaseValue !== undefined) return `nákup ${formatMoney(a.purchaseValue, a.purchaseCurrency ?? 'CZK')}`
  return undefined
}

// „splatnost 24. 11.“ se nerozdělí na dva řádky.
const NBSP = String.fromCharCode(0xa0)
const dueText = (iso: string) => `splatnost ${formatIsoDate(iso)}`.replaceAll(' ', NBSP)

/** Pohledávky = nezaplacené vystavené faktury (SPEC.md, sekce 5.3). */
function Receivables({ data, today }: { data: CashflowData; today: Date }) {
  const r = receivables(data, isoDate(today))
  const late = new Set(r.overdue.map((i) => i.id))
  return (
    <>
      <h3 className="subhead">Pohledávky</h3>
      <div className="list">
        {r.invoices.map((i) => (
          <Row
            key={i.id}
            title={`Faktura ${i.number}`}
            sub={`${i.client ? `${i.client} · ` : ''}${dueText(i.dueOn)}${late.has(i.id) ? ' · po splatnosti' : ''}`}
            value={formatMoney(i.total, i.currency)}
            valueClass={late.has(i.id) ? 'warn' : ''}
          />
        ))}
        {r.invoices.length === 0 && <p className="hint">Všechny faktury jsou zaplacené.</p>}
      </div>
    </>
  )
}

const kindLabel = (kind: Account['kind']) => ACCOUNT_KINDS.find((o) => o.id === kind)?.label.toLowerCase() ?? kind

function AccountingView({ data, canEdit, edit, add, onRefreshMarket }: ViewProps) {
  const [today] = useState(() => new Date())
  const [refreshing, setRefreshing] = useState(false)
  const autoAssets = data.assets.filter((asset) => priceKey(asset))
  const hasStocks = data.assets.some((asset) => asset.class === 'akcie' && asset.priceSource === 'auto')
  const refresh = async () => {
    setRefreshing(true)
    await onRefreshMarket?.().catch(() => undefined)
    setRefreshing(false)
  }
  const a = accounting(data)
  const w = a.netWorth
  const firmReserves = a.reserves.filter((r) => r.scope === 'firma')
  const currencies = neededCurrencies(data) // i USD pro ceny kovů
  const inCzk = (acc: Account) => (acc.currency === 'CZK' ? null : toCzk(data, acc.balance, acc.currency))

  return (
    <>
      <section className="card stack">
        <CardHead title="Majetek" value={formatCzkValue(a.property)} />
        <h3 className="subhead">Účty</h3>
        <div className="list">
          {a.accounts.map((acc) => {
            const czk = inCzk(acc)
            return (
              <Row
                key={acc.id}
                title={acc.name}
                sub={`${scopeLabel(acc.scope)} · ${kindLabel(acc.kind)}${rateOf(data, acc.currency) === null ? ' · nezapočteno, chybí kurz' : ''}`}
                value={formatMoney(acc.balance, acc.currency)}
                valueClass={acc.balance < 0 ? 'minus' : ''}
                valueSub={czk === null ? undefined : `≈ ${formatCzkValue(czk)}`}
                onClick={edit({ type: 'account', item: acc })}
              />
            )
          })}
          {a.accounts.length === 0 && <p className="hint">Zatím žádný účet.</p>}
        </div>
        {canEdit && <AddButton label="Přidat účet" onClick={add({ type: 'account' })} />}
        {(currencies.length > 0 || autoAssets.length > 0 || hasStocks) && (
          <>
            <h3 className="subhead">Kurzy a ceny</h3>
            <div className="list">
              {currencies.map((currency) => {
                const entry = data.settings.rates?.[currency]
                const rate = rateOf(data, currency)
                return (
                  <Row
                    key={currency}
                    title={rate === null ? currency : `1 ${currency} = ${formatRate(rate)} Kč`}
                    sub={
                      rate === null
                        ? 'Chybí kurz, bez něj se částky v této měně nezapočítají.'
                        : entry && (entry.source === 'ecb' ? `ECB ${formatIsoDate(entry.date)}` : `zadáno ručně ${formatIsoDate(entry.date)}`)
                    }
                    value={canEdit ? (rate === null ? 'Zadat' : 'Změnit') : undefined}
                    valueClass={rate === null ? 'warn' : 'muted'}
                    onClick={edit({ type: 'rate', currency })}
                  />
                )
              })}
              {hasStocks && (
                <Row
                  title="Klíč pro ceny akcií"
                  sub={stockKey() ? 'Alpha Vantage, uložený jen v tomhle zařízení' : 'Bez klíče se ceny akcií nestahují.'}
                  value={canEdit ? (stockKey() ? 'Změnit' : 'Zadat') : undefined}
                  valueClass={stockKey() ? 'muted' : 'warn'}
                  onClick={edit({ type: 'stockKey' })}
                />
              )}
            </div>
            <p className="hint">Kurzy ECB a ceny aktiv se stahují samy jednou denně. Ručně zadaný kurz platí, dokud ECB nevydá novější.</p>
            {canEdit && (
              <button className="btn btn-ghost" disabled={refreshing} onClick={() => void refresh()}>
                {refreshing ? 'Stahuju…' : 'Stáhnout ceny a kurzy teď'}
              </button>
            )}
          </>
        )}
        {data.invoices.length > 0 && <Receivables data={data} today={today} />}
        <h3 className="subhead">Aktiva</h3>
        <div className="list">
          {a.assets.map((asset) => (
            <Row
              key={asset.id}
              title={asset.name}
              sub={[groupLabel[asset.group], priceKey(asset) && (asset.updatedAt ? `cena${NBSP}${formatIsoDate(asset.updatedAt)}` : 'cena se stahuje')].filter(Boolean).join(' · ')}
              value={formatCzkValue(asset.currentValue)}
              onClick={edit({ type: 'asset', item: asset })}
            />
          ))}
          {a.assets.length === 0 && <p className="hint">Zatím žádné aktivum.</p>}
        </div>
        {canEdit && <AddButton label="Přidat aktivum" onClick={add({ type: 'asset' })} />}
      </section>

      <section className="card stack">
        <CardHead title="Závazky" value={formatCzk(-w.liabilities)} valueClass={signClass(-w.liabilities)} />
        <div className="list">
          {a.liabilities.map((l) => (
            <Row key={l.id} title={l.name} sub={`splátka ${formatCzkValue(Math.abs(l.monthlyPayment))}/měs`} value={formatCzkValue(l.principal)} onClick={edit({ type: 'liability', item: l })} />
          ))}
          {a.liabilities.length === 0 && <p className="hint">Žádné dluhy.</p>}
        </div>
        {canEdit && <AddButton label="Přidat závazek" onClick={add({ type: 'liability' })} />}
      </section>

      <section className="card stack">
        <CardHead title="Rezervy" value={formatCzkValue(a.reserves.reduce((s, r) => s + r.amount, 0))} />
        <div className="list">
          {a.reserves.map((r) => (
            <Row
              key={r.id}
              title={r.name}
              sub={[scopeLabel(r.scope), envelopeOf(data, r.id) && `${formatPercent(toFraction(envelopeOf(data, r.id)!.percent))} z faktur${isTaxEnvelope(data, envelopeOf(data, r.id)!) ? ' podle odhadu' : ''}`].filter(Boolean).join(' · ')}
              value={formatCzkValue(r.amount)}
              onClick={edit({ type: 'reserve', item: r })}
            />
          ))}
          {a.reserves.length === 0 && <p className="hint">Zatím žádná rezerva.</p>}
        </div>
        {canEdit && <AddButton label="Přidat rezervu" onClick={add({ type: 'reserve' })} />}
        {firmReserves.length > 0 && <p className="hint">Od čistého jmění se odečítají firemní rezervy (DPH, daně).</p>}
        <div className="list">
          <Row
            title="Daně OSVČ"
            sub={`výdaje ${data.settings.taxMode === 'pausal60' ? 'paušálem 60 %' : 'skutečné'} · pasivní příjem po dani ${formatPercent(data.settings.passiveTaxRate)}`}
            value={canEdit ? 'Změnit' : undefined}
            valueClass="muted"
            onClick={edit({ type: 'tax' })}
          />
        </div>
      </section>

      <section className="card stack">
        <p className="label">Čisté jmění</p>
        <p className={`big num ${w.value < 0 ? 'minus' : ''}`}>{formatCzkValue(w.value)}</p>
        <dl className="rows num">
          <div>
            <dt className="muted">Majetek</dt>
            <dd className="plus">{formatCzk(a.property)}</dd>
          </div>
          <div>
            <dt className="muted">Závazky</dt>
            <dd className={signClass(-w.liabilities)}>{formatCzk(-w.liabilities)}</dd>
          </div>
          <div>
            <dt className="muted">Rezervy na DPH a daně</dt>
            <dd className={signClass(-w.obligations)}>{formatCzk(-w.obligations)}</dd>
          </div>
        </dl>
        {w.foreignAccounts.length > 0 && (
          <p className="hint">Bez účtů v {[...new Set(w.foreignAccounts.map((acc) => acc.currency))].join(' a ')}, chybí kurz. Zadáš ho výš v části Kurzy.</p>
        )}
      </section>
    </>
  )
}
