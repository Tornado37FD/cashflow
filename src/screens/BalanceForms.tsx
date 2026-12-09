// Formuláře Rozvahy: účet, aktivum, závazek, rezerva.
import { useState } from 'react'
import { assetMonthly, isoDate, newId, removeItem, upsertItem } from '../core/edit.ts'
import { amountToInput } from '../core/format.ts'
import { setRate } from '../core/rates.ts'
import type { Account, Asset, CashflowData, Liability, Reserve } from '../core/schema.ts'
import { ACCOUNT_KINDS, ASSET_CLASSES, ASSET_GROUPS, CURRENCIES, SCOPES, dropUndefined, optionalAmount, requireAmount, requireName } from './forms.ts'
import { Check, Field, FieldGroup, FormSheet, Segmented, type Commit } from './ui.tsx'

type Base = { data: CashflowData; commit: Commit; onClose: () => void }

function balanceHint(kind: Account['kind'], currency: Account['currency']): string | undefined {
  if (currency !== 'CZK') return 'Do součtů se přepočte kurzem, který zadáš v Rozvaze (Účetně › Kurzy).'
  if (kind === 'investicni') return 'Jen peníze na investičním účtu, akcie a ETF patří do aktiv. Počítá se do čistého jmění, ne do volných peněz.'
  return undefined
}

/** prefill = předvyplněný nový účet (z importu), onSaved = co se uložilo. */
export function AccountForm({ data, commit, onClose, item, prefill, onSaved }: Base & { item?: Account; prefill?: Partial<Account>; onSaved?: (account: Account) => void }) {
  const initial = item ?? prefill
  const [name, setName] = useState(initial?.name ?? '')
  const [scope, setScope] = useState(initial?.scope ?? 'osobni')
  const [kind, setKind] = useState(initial?.kind ?? 'bezny')
  const [currency, setCurrency] = useState(initial?.currency ?? 'CZK')
  const [balance, setBalance] = useState(amountToInput(item?.balance))
  const [accountNumber, setAccountNumber] = useState(initial?.accountNumber ?? '')

  const submit = async () => {
    const value = requireAmount(balance, 'Zůstatek')
    const changed = !item || item.balance !== value || item.currency !== currency
    const account: Account = dropUndefined({
      ...item,
      id: item?.id ?? newId('ucet'),
      name: requireName(name),
      scope,
      kind,
      currency,
      balance: value,
      accountNumber: accountNumber.trim() || undefined,
      updatedAt: changed ? isoDate(new Date()) : (item?.updatedAt ?? null),
    })
    await commit(upsertItem(data, 'accounts', account))
    onSaved?.(account)
  }

  return (
    <FormSheet
      title={item ? 'Upravit účet' : 'Nový účet'}
      onClose={onClose}
      onSubmit={submit}
      onDelete={item ? () => commit(removeItem(data, 'accounts', item.id)) : undefined}
    >
      <Field label="Název">
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Běžný účet" />
      </Field>
      <FieldGroup label="Čí">
        <Segmented label="Čí" options={SCOPES} value={scope} onChange={setScope} />
      </FieldGroup>
      <FieldGroup label="Druh">
        <Segmented label="Druh" options={ACCOUNT_KINDS} value={kind} onChange={setKind} />
      </FieldGroup>
      <FieldGroup label="Měna">
        <Segmented label="Měna" options={CURRENCIES} value={currency} onChange={setCurrency} />
      </FieldGroup>
      <Field label={`Zůstatek (${currency})`} hint={balanceHint(kind, currency)}>
        <input className="input num" inputMode="decimal" value={balance} onChange={(e) => setBalance(e.target.value)} placeholder="0" />
      </Field>
      {kind !== 'hotovost' && (
        <Field label="Číslo účtu (nepovinné)" hint="Podle něj import z banky pozná převody mezi tvými účty.">
          <input className="input num" value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} placeholder="123456789/3030" />
        </Field>
      )}
    </FormSheet>
  )
}

/** Ručně zadaný kurz (SPEC.md, sekce 6: měnové účty), když automatický z ECB nesedí nebo chybí. */
export function RateForm({ data, commit, onClose, currency }: Base & { currency: string }) {
  const current = data.settings.rates?.[currency]?.rate
  const [rate, setRateText] = useState(amountToInput(current))

  const submit = async () => {
    const value = requireAmount(rate, 'Kurz')
    if (value <= 0) throw new Error('Kurz musí být větší než nula.')
    await commit(setRate(data, currency, value, isoDate(new Date())))
  }

  return (
    <FormSheet title={`Kurz ${currency}`} onClose={onClose} onSubmit={submit}>
      <Field label={`Kolik Kč stojí 1 ${currency}`} hint="Třeba kurz ČNB z cnb.cz. Platí pro všechny zůstatky a platby v této měně, dokud ECB nevydá novější kurz.">
        <input className="input input-big num" inputMode="decimal" value={rate} onChange={(e) => setRateText(e.target.value)} placeholder="0" data-autofocus />
      </Field>
    </FormSheet>
  )
}

export function AssetForm({ data, commit, onClose, item, group: initialGroup }: Base & { item?: Asset; group?: Asset['group'] }) {
  const [name, setName] = useState(item?.name ?? '')
  const [group, setGroup] = useState(item?.group ?? initialGroup ?? 'roste')
  const [assetClass, setAssetClass] = useState(item?.class ?? 'jine')
  const [value, setValue] = useState(amountToInput(item?.currentValue))
  const [purchase, setPurchase] = useState(amountToInput(item?.purchaseValue))
  const [monthly, setMonthly] = useState(item?.monthlyCashflow ? amountToInput(Math.abs(item.monthlyCashflow)) : '')
  const [metal, setMetal] = useState(amountToInput(item?.metalValue))
  const [premium, setPremium] = useState(amountToInput(item?.premium))
  const [liquid, setLiquid] = useState(item?.liquid ?? false)
  const purchaseCurrency = item?.purchaseCurrency && item.purchaseCurrency !== 'CZK' ? item.purchaseCurrency : 'Kč'

  const submit = async () => {
    const currentValue = requireAmount(value, 'Hodnota')
    const changed = !item || item.currentValue !== currentValue
    const coin = assetClass === 'mince'
    const asset: Asset = dropUndefined({
      ...item,
      id: item?.id ?? newId('aktivum'),
      name: requireName(name),
      group,
      class: assetClass,
      currency: item?.currency ?? 'CZK',
      currentValue,
      purchaseValue: optionalAmount(purchase, 'Nákupní cena'),
      monthlyCashflow: assetMonthly(group, optionalAmount(monthly, 'Měsíčně') ?? 0),
      metalValue: coin ? optionalAmount(metal, 'Cena kovu') : item?.metalValue,
      premium: coin ? optionalAmount(premium, 'Prémie') : item?.premium,
      liquid,
      priceSource: changed ? 'rucne' : (item?.priceSource ?? 'rucne'),
      updatedAt: changed ? isoDate(new Date()) : (item?.updatedAt ?? null),
    })
    await commit(upsertItem(data, 'assets', asset))
  }

  return (
    <FormSheet
      title={item ? 'Upravit aktivum' : 'Nové aktivum'}
      onClose={onClose}
      onSubmit={submit}
      onDelete={item ? () => commit(removeItem(data, 'assets', item.id)) : undefined}
    >
      <Field label="Název">
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="ETF, zlato, byt…" />
      </Field>
      <FieldGroup label="Podle Kiyosakiho">
        <Segmented label="Podle Kiyosakiho" options={ASSET_GROUPS} value={group} onChange={setGroup} />
      </FieldGroup>
      <p className="hint">
        {group === 'nosi' && 'Nosí ti peníze každý měsíc (nájem, dividendy, úroky).'}
        {group === 'roste' && 'Nic nenosí, ale roste hodnotou (zlato, krypto, akcie bez dividend).'}
        {group === 'bere' && 'Stojí tě peníze (auto, chata…).'}
      </p>
      <Field label="Druh">
        <select className="input" value={assetClass} onChange={(e) => setAssetClass(e.target.value as Asset['class'])}>
          {ASSET_CLASSES.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Současná hodnota (Kč)">
        <input className="input num" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} placeholder="0" />
      </Field>
      {group !== 'roste' && (
        <Field
          label={group === 'nosi' ? 'Kolik ti nosí měsíčně (Kč)' : 'Kolik tě stojí měsíčně (Kč)'}
          hint={group === 'bere' ? 'Bez splátky úvěru – ta patří k závazku.' : undefined}
        >
          <input className="input num" inputMode="decimal" value={monthly} onChange={(e) => setMonthly(e.target.value)} placeholder="0" />
        </Field>
      )}
      <Field label={`Nákupní cena celkem (${purchaseCurrency}, nepovinné)`} hint="Podle ní se počítá zisk nebo ztráta.">
        <input className="input num" inputMode="decimal" value={purchase} onChange={(e) => setPurchase(e.target.value)} />
      </Field>
      {assetClass === 'mince' && (
        <>
          <Field label="Cena kovu (Kč, nepovinné)">
            <input className="input num" inputMode="decimal" value={metal} onChange={(e) => setMetal(e.target.value)} />
          </Field>
          <Field label="Sběratelská prémie (Kč, nepovinné)">
            <input className="input num" inputMode="decimal" value={premium} onChange={(e) => setPremium(e.target.value)} />
          </Field>
        </>
      )}
      <Check label="Dá se rychle prodat" checked={liquid} onChange={setLiquid} />
    </FormSheet>
  )
}

export function LiabilityForm({ data, commit, onClose, item }: Base & { item?: Liability }) {
  const [name, setName] = useState(item?.name ?? '')
  const [principal, setPrincipal] = useState(amountToInput(item?.principal))
  const [payment, setPayment] = useState(amountToInput(item?.monthlyPayment))
  const [linked, setLinked] = useState(item?.linkedAssetId ?? '')

  const submit = async () => {
    const liability: Liability = dropUndefined({
      ...item,
      id: item?.id ?? newId('zavazek'),
      name: requireName(name),
      principal: requireAmount(principal, 'Dluh'),
      monthlyPayment: optionalAmount(payment, 'Splátka') ?? 0,
      linkedAssetId: linked || undefined,
    })
    await commit(upsertItem(data, 'liabilities', liability))
  }

  return (
    <FormSheet
      title={item ? 'Upravit závazek' : 'Nový závazek'}
      onClose={onClose}
      onSubmit={submit}
      onDelete={item ? () => commit(removeItem(data, 'liabilities', item.id)) : undefined}
    >
      <Field label="Název">
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Hypotéka, úvěr na auto…" />
      </Field>
      <Field label="Zbývá splatit (Kč)">
        <input className="input num" inputMode="decimal" value={principal} onChange={(e) => setPrincipal(e.target.value)} placeholder="0" />
      </Field>
      <Field label="Splátka měsíčně (Kč)">
        <input className="input num" inputMode="decimal" value={payment} onChange={(e) => setPayment(e.target.value)} placeholder="0" />
      </Field>
      <Field label="Patří k aktivu (nepovinné)">
        <select className="input" value={linked} onChange={(e) => setLinked(e.target.value)}>
          <option value="">—</option>
          {data.assets.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </Field>
    </FormSheet>
  )
}

export function ReserveForm({ data, commit, onClose, item }: Base & { item?: Reserve }) {
  const [name, setName] = useState(item?.name ?? '')
  const [scope, setScope] = useState(item?.scope ?? 'firma')
  const [amount, setAmount] = useState(amountToInput(item?.amount))

  const submit = async () => {
    const reserve: Reserve = { ...item, id: item?.id ?? newId('rezerva'), name: requireName(name), scope, amount: requireAmount(amount, 'Částka') }
    await commit(upsertItem(data, 'reserves', reserve))
  }

  return (
    <FormSheet
      title={item ? 'Upravit rezervu' : 'Nová rezerva'}
      onClose={onClose}
      onSubmit={submit}
      onDelete={item ? () => commit(removeItem(data, 'reserves', item.id)) : undefined}
    >
      <Field label="Název">
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="DPH, daně, finanční rezerva…" />
      </Field>
      <FieldGroup label="Čí">
        <Segmented label="Čí" options={SCOPES} value={scope} onChange={setScope} />
      </FieldGroup>
      <Field label="Částka (Kč)">
        <input className="input num" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" />
      </Field>
      <p className="hint">
        Rezervy jsou peníze na účtech, které nejsou volné. Firemní (DPH, daně) se odečítají i od čistého jmění, osobní jen od
        volných peněz.
      </p>
    </FormSheet>
  )
}
