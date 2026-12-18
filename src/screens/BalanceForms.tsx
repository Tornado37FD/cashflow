// Formuláře Rozvahy: účet, aktivum, závazek, rezerva.
import { useState } from 'react'
import { assetMonthly, isoDate, newId, removeItem, upsertItem } from '../core/edit.ts'
import { envelopeOf, estimatedTaxRate, setEnvelope } from '../core/envelopes.ts'
import { findCategory } from '../core/calc.ts'
import { amountToInput, formatCzkValue, formatIsoDate, formatPercent, parseLink } from '../core/format.ts'
import { METALS } from '../core/market.ts'
import { vatReserveOf } from '../core/invoices.ts'
import { setRate } from '../core/rates.ts'
import { setStockKey, stockKey } from '../data/market.ts'
import type { Account, Asset, CashflowData, Liability, Reserve } from '../core/schema.ts'
import { ACCOUNT_KINDS, ASSET_CLASSES, ASSET_GROUPS, CURRENCIES, SCOPES, dropUndefined, optionalAmount, optionalLink, requireAmount, requireDate, requireName, timeTestText } from './forms.ts'
import { Check, ConfirmButton, DateInput, Field, FieldGroup, FormSheet, Row, Segmented, type Commit, type Option } from './ui.tsx'
import { taxFreeFrom } from '../core/timetest.ts'
import type { TaxMode } from '../core/tax.ts'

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

const METAL_NAMES: Record<(typeof METALS)[number], string> = { XAU: 'Zlato', XAG: 'Stříbro', XPT: 'Platina', XPD: 'Palladium' }
const UNITS = [
  { id: 'g', label: 'Gramy' },
  { id: 'oz', label: 'Trojské unce' },
] as const
// Druhy aktiv, u kterých jde cenu stahovat (core/market.ts).
const PRICED: Asset['class'][] = ['akcie', 'krypto', 'kov', 'mince']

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
  const [link, setLink] = useState(item?.link ?? '')
  const openLink = parseLink(link)
  const [deduction, setDeduction] = useState(item?.taxDeduction === 'penzijni_dip_zivotni')
  const [contributionMatch, setContributionMatch] = useState(item?.contributionMatch ?? '')
  const [lots, setLots] = useState(item?.lots ?? [])
  const [today] = useState(() => isoDate(new Date()))
  // Automatická cena (SPEC.md, sekce 9): kusy × cena z internetu, jinak hodnota ručně.
  const [auto, setAuto] = useState(item?.priceSource === 'auto')
  const [ticker, setTicker] = useState(item?.ticker ?? '')
  const [quantity, setQuantity] = useState(amountToInput(item?.quantity))
  const [unit, setUnit] = useState<'g' | 'oz'>(item?.unit === 'oz' ? 'oz' : 'g')
  const [priceCurrency, setPriceCurrency] = useState<Account['currency']>(item?.currency === 'EUR' || item?.currency === 'CZK' ? item.currency : 'USD')
  const purchaseCurrency = item?.purchaseCurrency && item.purchaseCurrency !== 'CZK' ? item.purchaseCurrency : 'Kč'
  const metalClass = assetClass === 'kov' || assetClass === 'mince'
  const isAuto = auto && PRICED.includes(assetClass)
  const metalTicker = (METALS as readonly string[]).includes(ticker.toUpperCase()) ? ticker.toUpperCase() : 'XAU'

  const submit = async () => {
    const coin = assetClass === 'mince'
    const pieces = isAuto ? requireAmount(quantity, metalClass ? 'Hmotnost' : 'Počet kusů') : optionalAmount(quantity, 'Počet kusů')
    if (isAuto && !(pieces && pieces > 0)) throw new Error(metalClass ? 'Hmotnost: zadej, kolik kovu máš.' : 'Počet kusů: zadej, kolik kusů máš.')
    const code = isAuto ? (metalClass ? metalTicker : ticker.trim().toUpperCase()) : ticker.trim() || undefined
    if (isAuto && !code) throw new Error(assetClass === 'krypto' ? 'Symbol: zadej třeba BTC.' : 'Ticker: zadej třeba AAPL.')
    // U automatické ceny hodnotu dopočítá stažení cen hned po uložení.
    const currentValue = isAuto ? (item?.currentValue ?? 0) : requireAmount(value, 'Hodnota')
    const changed = !item || item.currentValue !== currentValue
    const asset: Asset = dropUndefined({
      ...item,
      id: item?.id ?? newId('aktivum'),
      name: requireName(name),
      group,
      class: assetClass,
      currency: isAuto && assetClass === 'akcie' ? priceCurrency : (item?.currency ?? 'CZK'),
      ticker: code,
      quantity: pieces,
      unit: metalClass && pieces ? unit : item?.unit,
      currentValue,
      purchaseValue: optionalAmount(purchase, 'Nákupní cena'),
      monthlyCashflow: assetMonthly(group, optionalAmount(monthly, 'Měsíčně') ?? 0),
      metalValue: coin && !isAuto ? optionalAmount(metal, 'Cena kovu') : item?.metalValue,
      premium: coin ? optionalAmount(premium, 'Prémie') : item?.premium,
      liquid,
      link: optionalLink(link),
      taxDeduction: deduction ? 'penzijni_dip_zivotni' : undefined,
      contributionMatch: deduction ? contributionMatch.trim() || undefined : undefined,
      lots: assetClass === 'akcie' && lots.length > 0 ? lots : undefined,
      priceSource: isAuto ? 'auto' : 'rucne',
      updatedAt: isAuto ? (item?.updatedAt ?? null) : changed ? isoDate(new Date()) : (item?.updatedAt ?? null),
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
      {PRICED.includes(assetClass) && <Check label="Cenu stahovat z internetu" checked={auto} onChange={setAuto} />}
      {isAuto && assetClass === 'akcie' && (
        <>
          <Field label="Ticker" hint="Jak ho zná Alpha Vantage: AAPL, u evropských burz s příponou, třeba VWCE.DEX (Xetra).">
            <input className="input" value={ticker} onChange={(e) => setTicker(e.target.value)} placeholder="AAPL" autoCapitalize="characters" />
          </Field>
          <FieldGroup label="Měna ceny">
            <Segmented label="Měna ceny" options={CURRENCIES} value={priceCurrency} onChange={setPriceCurrency} />
          </FieldGroup>
          {!stockKey() && <p className="hint warn">Bez klíče se ceny akcií nestahují. Zadáš ho v Rozvaze › Účetně › Kurzy a ceny.</p>}
        </>
      )}
      {isAuto && assetClass === 'krypto' && (
        <Field label="Symbol" hint="BTC, ETH, SOL… Ceny z CoinGecko.">
          <input className="input" value={ticker} onChange={(e) => setTicker(e.target.value)} placeholder="BTC" autoCapitalize="characters" />
        </Field>
      )}
      {isAuto && metalClass && (
        <>
          <Field label="Kov">
            <select className="input" value={metalTicker} onChange={(e) => setTicker(e.target.value)}>
              {METALS.map((m) => (
                <option key={m} value={m}>
                  {METAL_NAMES[m]}
                </option>
              ))}
            </select>
          </Field>
          <FieldGroup label="Jednotka">
            <Segmented label="Jednotka" options={[...UNITS]} value={unit} onChange={setUnit} />
          </FieldGroup>
        </>
      )}
      {isAuto && (
        <Field label={metalClass ? `Hmotnost ryzího kovu (${unit === 'oz' ? 'trojské unce' : 'g'})` : 'Počet kusů'} hint={metalClass ? 'Spotová cena z gold-api.com, přepočet kurzem USD.' : undefined}>
          <input className="input num" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} placeholder="0" />
        </Field>
      )}
      {isAuto ? (
        <p className="hint">
          {item?.updatedAt ? `Hodnota ${formatCzkValue(item.currentValue)} podle ceny z ${formatIsoDate(item.updatedAt)}. ` : ''}Cena se stáhne po uložení a pak jednou denně.
        </p>
      ) : (
        <Field label="Současná hodnota (Kč)">
          <input className="input num" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} placeholder="0" />
        </Field>
      )}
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
          {!isAuto && (
            <Field label="Cena kovu (Kč, nepovinné)">
              <input className="input num" inputMode="decimal" value={metal} onChange={(e) => setMetal(e.target.value)} />
            </Field>
          )}
          <Field label="Sběratelská prémie (Kč, nepovinné)">
            <input className="input num" inputMode="decimal" value={premium} onChange={(e) => setPremium(e.target.value)} />
          </Field>
        </>
      )}
      <Field
        label="Odkaz (nepovinné)"
        hint={assetClass === 'mince' ? 'Třeba stránka mince na AuPortalu. Do hodnoty patří výkupní cena, ne prodejní.' : 'Stránka, kde hodnotu zkontroluješ.'}
      >
        <input className="input" type="url" inputMode="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" autoComplete="off" spellCheck={false} />
      </Field>
      {openLink && (
        <a className="btn btn-ghost" href={openLink} target="_blank" rel="noopener noreferrer">
          Otevřít odkaz
        </a>
      )}
      {assetClass === 'akcie' && <LotsEditor lots={lots} onChange={setLots} summary={item ? timeTestText({ ...item, lots }, today) : undefined} />}
      <Check label="Dá se rychle prodat" checked={liquid} onChange={setLiquid} />
      <Check label="Odečítám z daní (penzijní spoření, DIP, životní pojištění)" checked={deduction} onChange={setDeduction} />
      {deduction && (
        <Field label="Komu platíš příspěvky" hint="Číslo účtu nebo název příjemce, jak ho máš ve výpisu. Podle toho aplikace sečte letošní příspěvky.">
          <input className="input" value={contributionMatch} onChange={(e) => setContributionMatch(e.target.value)} placeholder="123456789/0800" autoComplete="off" />
        </Field>
      )}
    </FormSheet>
  )
}

type Lot = NonNullable<Asset['lots']>[number]
const pieces = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 4 })

/** Nákupy akcie kvůli časovému testu (core/timetest.ts). Z „Co jsi koupil?“ se zapisují samy. */
function LotsEditor({ lots, onChange, summary }: { lots: Lot[]; onChange: (lots: Lot[]) => void; summary?: string }) {
  const [date, setDate] = useState('')
  const [quantity, setQuantity] = useState('')
  const [price, setPrice] = useState('')
  const [error, setError] = useState<string | null>(null)
  const sorted = [...lots].sort((a, b) => a.date.localeCompare(b.date))

  const add = () => {
    try {
      const lot = { date: requireDate(date, 'Datum nákupu'), quantity: requireAmount(quantity, 'Kusy'), price: requireAmount(price, 'Cena za kus') }
      if (lot.quantity <= 0) throw new Error('Kusy: zadej, kolik kusů jsi koupil.')
      onChange([...lots, lot])
      setDate('')
      setQuantity('')
      setPrice('')
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nákup se nepovedlo přidat.')
    }
  }

  return (
    <FieldGroup label="Nákupy (časový test)">
      {sorted.length > 0 && (
        <div className="list">
          {sorted.map((l) => (
            <Row
              key={`${l.date}-${l.quantity}-${l.price}`}
              title={`${formatIsoDate(l.date)} · ${pieces.format(l.quantity)} ks`}
              sub={`bez daně od ${formatIsoDate(taxFreeFrom(l.date))}`}
              value={`${formatCzkValue(l.price)}/ks`}
              valueSub={<ConfirmButton small onConfirm={() => onChange(lots.filter((x) => x !== l))} />}
            />
          ))}
        </div>
      )}
      {summary && <p className="hint">{summary}.</p>}
      <DateInput value={date} onChange={setDate} />
      <input className="input num" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} placeholder="Kusy" />
      <input className="input num" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Cena za kus (Kč)" />
      {error && <p className="warn">{error}</p>}
      <button type="button" className="btn-add" onClick={add}>
        + Přidat nákup
      </button>
      <p className="hint">Prodej je bez daně, když od nákupu uplynou víc než 3 roky. Nákupy z kroku „Co jsi koupil?“ se zapíšou samy.</p>
    </FieldGroup>
  )
}

const TAX_MODES: Option<TaxMode>[] = [
  { id: 'pausal60', label: 'Paušál 60 %' },
  { id: 'skutecne', label: 'Skutečné náklady' },
]

/** Daně OSVČ (SPEC.md, sekce 4): výdaje paušálem, nebo skutečné, a daň z pasivního příjmu. */
export function TaxSettingsForm({ data, commit, onClose }: Base) {
  const [taxMode, setTaxMode] = useState(data.settings.taxMode)
  const [passive, setPassive] = useState(amountToInput(Math.round(data.settings.passiveTaxRate * 1000) / 10))

  const submit = async () => {
    const percent = requireAmount(passive, 'Daň z pasivního příjmu')
    if (percent < 0 || percent >= 100) throw new Error('Daň z pasivního příjmu: zadej procenta od 0 do 99.')
    await commit({ ...data, settings: { ...data.settings, taxMode, passiveTaxRate: percent / 100 } })
  }

  return (
    <FormSheet title="Daně OSVČ" onClose={onClose} onSubmit={submit}>
      <FieldGroup label="Výdaje v daňovém přiznání">
        <Segmented label="Výdaje v daňovém přiznání" options={TAX_MODES} value={taxMode} onChange={setTaxMode} />
      </FieldGroup>
      <p className="hint">Podle toho kalkulačka ukáže, jestli firemní náklad sníží i daň a odvody. Orientačně, ověř s účetní.</p>
      <Field label="Daň z pasivního příjmu (%)" hint="O kolik se ve finanční svobodě sníží dividendy, nájem a cashflow aktiv, která nosí. Úroky z účtů chodí už zdaněné.">
        <input className="input num" inputMode="decimal" value={passive} onChange={(e) => setPassive(e.target.value)} placeholder="15" />
      </Field>
    </FormSheet>
  )
}

/** Klíč k Alpha Vantage pro ceny akcií. Ukládá se jen v tomhle zařízení (SPEC.md, sekce 9). */
export function StockKeyForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => Promise<void> }) {
  const [key, setKey] = useState(stockKey())
  const submit = async () => {
    setStockKey(key.trim())
    await onSaved().catch(() => undefined)
  }
  return (
    <FormSheet title="Klíč pro ceny akcií" onClose={onClose} onSubmit={submit}>
      <Field label="Klíč Alpha Vantage" hint="Zdarma na alphavantage.co (Get free API key, stačí e-mail). Uloží se jen v tomhle zařízení, ne do dat na OneDrivu. Prázdné = smazat.">
        <input className="input" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" spellCheck={false} />
      </Field>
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
  const envelope = item ? envelopeOf(data, item.id) : undefined
  const [name, setName] = useState(item?.name ?? '')
  const [scope, setScope] = useState(item?.scope ?? 'firma')
  const [amount, setAmount] = useState(amountToInput(item?.amount))
  // Obálka z příjmu (core/envelopes.ts): procento ze zaplacených faktur a kategorie plateb, které rezervu snižují.
  const [percent, setPercent] = useState(amountToInput(envelope?.percent))
  const [categoryId, setCategoryId] = useState(envelope?.categoryId ?? '')
  const isVat = item ? vatReserveOf(data)?.id === item.id : name.toUpperCase().includes('DPH')
  const payCategories = data.categories.filter((c) => c.kind === 'rezerva' && c.scope === 'firma' && c.id !== 'dph')
  // Obálka na daně a odvody bere procento z odhadu (core/envelopes.ts), ručně se nezadává.
  const [today] = useState(() => new Date())
  const taxEnvelope = scope === 'firma' && !isVat && categoryId !== '' && categoryId === findCategory(data.categories, 'dane-a-odvody')?.id
  const estimated = taxEnvelope ? estimatedTaxRate(data, today) : null
  const manualPercent = scope === 'firma' && (!taxEnvelope || estimated === null)

  const submit = async () => {
    const reserve: Reserve = { ...item, id: item?.id ?? newId('rezerva'), name: requireName(name), scope, amount: requireAmount(amount, 'Částka') }
    const share = scope !== 'firma' ? 0 : manualPercent ? (optionalAmount(percent, 'Procento') ?? 0) : (estimated ?? 0)
    if (share < 0 || share > 100) throw new Error('Procento: zadej číslo od 0 do 100.')
    const category = scope === 'firma' && !isVat ? categoryId || undefined : undefined
    await commit(setEnvelope(upsertItem(data, 'reserves', reserve), reserve.id, share, category, isoDate(new Date())))
  }

  return (
    <FormSheet
      title={item ? 'Upravit rezervu' : 'Nová rezerva'}
      onClose={onClose}
      onSubmit={submit}
      onDelete={item ? () => commit(setEnvelope(removeItem(data, 'reserves', item.id), item.id, 0, undefined, isoDate(new Date()))) : undefined}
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
      {manualPercent && (
        <Field
          label="Odkládat z přijatých faktur (%)"
          hint={
            isVat
              ? 'Rezervu DPH plní faktury podle DUZP. Procento tu jen sníží volné cashflow o DPH z příjmů.'
              : 'Ze základu bez DPH každé zaplacené faktury se tolik procent přičte do rezervy. O tolik je menší i volné cashflow.'
          }
        >
          <input className="input num" inputMode="decimal" value={percent} onChange={(e) => setPercent(e.target.value)} placeholder="0" />
        </Field>
      )}
      {scope === 'firma' && !isVat && payCategories.length > 0 && (
        <Field label="Rezervu snižují platby v kategorii">
          <select className="input" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">Žádné</option>
            {payCategories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      {taxEnvelope && (
        <p className="hint">
          Z přijatých faktur se odkládá podle odhadu daně a odvodů
          {estimated !== null
            ? `, teď ${formatPercent(estimated / 100)} ze základu bez DPH. Odhad se upraví sám s každou fakturou.`
            : '. Z letošních faktur na odhad zatím není dost dat, do té doby platí procento výše.'}{' '}
          Orientačně, ověř s účetní.
        </p>
      )}
      <p className="hint">
        Rezervy jsou peníze na účtech, které nejsou volné. Firemní (DPH, daně) se odečítají i od čistého jmění, osobní jen od
        volných peněz.
      </p>
    </FormSheet>
  )
}
