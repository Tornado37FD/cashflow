// Import CSV z Air Bank a faktur a nákladů z Fakturoidu (SPEC.md, sekce 5.5 a 6): výběr souborů,
// přiřazení k účtu, náhled, uložení s automatickým tříděním a fronta k roztřídění zbytku. Exporty
// z Fakturoidu se poznají podle hlavičky; faktury se spárují s platbami, DPH z faktur jde do rezervy
// a DPH z nákladů se z ní odečte (core/invoices.ts).
import { useRef, useState, type ChangeEvent } from 'react'
import { decodeText, readAirBankCsv, type BankFilePart } from '../core/airbank.ts'
import { findCategory } from '../core/calc.ts'
import { cashCountDue, countCash } from '../core/cash.ts'
import { detectRecurring } from '../core/detection.ts'
import { findCashAccount, isoDate } from '../core/edit.ts'
import { isFakturoidCsv, isFakturoidExpensesCsv, readFakturoidCsv, readFakturoidExpensesCsv } from '../core/fakturoid.ts'
import { dateToInput, formatAmount, formatCzk, formatCzkValue, formatDate, formatIsoDate, formatMoney, parseAmount, parseInputDate, plural, pluralForm } from '../core/format.ts'
import { applyImport, candidateAccounts, importedSummary, matchAccount, previewPart, type ImportItem, type PartPreview } from '../core/importer.ts'
import { defaultVatFrom, importExpenses, importInvoices, invoiceEffects, syncInvoices, type InvoiceEffects } from '../core/invoices.ts'
import { autoSort } from '../core/sorting.ts'
import { clearImported, importedCounts } from '../core/clearImport.ts'
import type { Account, CashflowData, Expense, Invoice } from '../core/schema.ts'
import { AccountForm } from './BalanceForms.tsx'
import { BankCategoriesCard, CategoriesCard } from './Categories.tsx'
import { ErrorList } from './ErrorList.tsx'
import { InvestStep } from './Investments.tsx'
import { SortQueue } from './SortQueue.tsx'
import { DateInput, Field, Row, type Commit } from './ui.tsx'
import { signClass } from './views.ts'

type Props = { data: CashflowData; canEdit: boolean; commit: Commit }

type Loaded = { key: string; part: BankFilePart }
type InvoiceFile = { fileName: string; invoices: Invoice[]; skipped: number }
type ExpenseFile = { fileName: string; expenses: Expense[] }
type Done = {
  payments: boolean // ukládaly se i platby z výpisu
  added: number
  sorted: number
  duplicates: number
  refreshed: number
  invoices: { added: number; updated: number } | null
  expenses: { added: number; updated: number } | null
  effects: InvoiceEffects
  newIds: string[] // nové platby (kvůli kroku Co jsi koupil?)
}

const PAYMENTS: [string, string, string] = ['platba', 'platby', 'plateb']
const NEW_PAYMENTS: [string, string, string] = ['nová platba', 'nové platby', 'nových plateb']
const INVOICES: [string, string, string] = ['faktura', 'faktury', 'faktur']
const NEW_INVOICES: [string, string, string] = ['nová faktura', 'nové faktury', 'nových faktur']
const CHANGED_INVOICES: [string, string, string] = ['změněná', 'změněné', 'změněných']
const EXPENSES: [string, string, string] = ['náklad', 'náklady', 'nákladů']
const NEW_EXPENSES: [string, string, string] = ['nový náklad', 'nové náklady', 'nových nákladů']
const CHANGED_EXPENSES: [string, string, string] = ['změněný', 'změněné', 'změněných']
const STATUS_LABEL: Record<Invoice['status'], string> = { ceka: 'čeká na zaplacení', zaplaceno: 'zaplacená', stornovano: 'stornovaná' }
const NEW_ACCOUNT = '__novy'
// Android u některých souborů CSV nehlásí typ text/csv – bez dalších typů by je nešlo vybrat.
const ACCEPT = '.csv,text/csv,text/comma-separated-values,application/csv,application/vnd.ms-excel,text/plain'

const toDate = (iso: string) => new Date(`${iso}T00:00`)
const shortDate = (iso: string) => formatDate(toDate(iso))
const isCurrency = (c: string): c is Account['currency'] => c === 'CZK' || c === 'EUR' || c === 'USD'

export function ImportScreen({ data, canEdit, commit }: Props) {
  const [today] = useState(() => new Date())
  const fileInput = useRef<HTMLInputElement>(null)
  const [files, setFiles] = useState<Loaded[] | null>(null)
  const [invoiceFile, setInvoiceFile] = useState<InvoiceFile | null>(null)
  const [expenseFile, setExpenseFile] = useState<ExpenseFile | null>(null)
  const [vatFrom, setVatFrom] = useState(() => dateToInput(defaultVatFrom(isoDate(today))))
  const [fileErrors, setFileErrors] = useState<string[]>([])
  const [picks, setPicks] = useState<Record<string, string>>({})
  const [newAccountFor, setNewAccountFor] = useState<Loaded | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<Done | null>(null)
  // Otevřená fronta k roztřídění; číslo = kolik se při otevření zařadilo samo.
  const [sorting, setSorting] = useState<number | null>(null)

  const onFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const list = [...(event.target.files ?? [])]
    event.target.value = '' // stejný soubor půjde vybrat znovu
    if (list.length === 0) return
    const loaded: Loaded[] = []
    const errors: string[] = []
    let invoices: InvoiceFile | null = null
    let expenses: ExpenseFile | null = null
    for (const file of list) {
      const text = decodeText(await file.arrayBuffer())
      // Náklady dřív než faktury: hlavičku faktur má export nákladů taky (Number, Total…).
      if (isFakturoidExpensesCsv(text)) {
        const result = readFakturoidExpensesCsv(text)
        if (!result.ok) errors.push(`${file.name}: ${result.error}`)
        else if (expenses) expenses = { fileName: `${expenses.fileName}, ${file.name}`, expenses: [...expenses.expenses, ...result.expenses] }
        else expenses = { fileName: file.name, expenses: result.expenses }
        continue
      }
      if (isFakturoidCsv(text)) {
        const result = readFakturoidCsv(text)
        if (!result.ok) errors.push(`${file.name}: ${result.error}`)
        else if (invoices) invoices = { fileName: `${invoices.fileName}, ${file.name}`, invoices: [...invoices.invoices, ...result.invoices], skipped: invoices.skipped + result.skipped }
        else invoices = { fileName: file.name, invoices: result.invoices, skipped: result.skipped }
        continue
      }
      const result = readAirBankCsv(file.name, text)
      if (result.ok) result.parts.forEach((part, i) => loaded.push({ key: `${file.name}#${i}`, part }))
      else errors.push(`${file.name}: ${result.error}`)
    }
    setFiles(loaded)
    setInvoiceFile(invoices)
    setExpenseFile(expenses)
    setFileErrors(errors)
    setPicks({})
    setError(null)
    setDone(null)
  }

  // Účet každé části: podle čísla účtu, jinak co uživatel vybral.
  const accountOf = (f: Loaded) => matchAccount(data, f.part) ?? data.accounts.find((a) => a.id === picks[f.key])
  const seen = new Set<string>()
  const previews = new Map<string, PartPreview>()
  for (const f of files ?? []) {
    const account = accountOf(f)
    if (account) previews.set(f.key, previewPart(data, f.part, account, seen))
  }
  const withRows = (files ?? []).filter((f) => f.part.rows.length > 0)
  const unassigned = withRows.filter((f) => !accountOf(f))
  const freshCount = [...previews.values()].reduce((sum, p) => sum + p.fresh.length, 0)
  const refreshCount = new Set([...previews.values()].flatMap((p) => p.refresh.map((r) => r.id))).size
  const invoicePreview = invoiceFile ? importInvoices(data, invoiceFile.invoices) : null
  const invoiceCount = invoicePreview ? invoicePreview.added + invoicePreview.updated : 0
  const expensePreview = expenseFile ? importExpenses(data, expenseFile.expenses) : null
  const expenseCount = expensePreview ? expensePreview.added + expensePreview.updated : 0
  const saveParts = [
    freshCount > 0 && plural(freshCount, NEW_PAYMENTS),
    refreshCount > 0 && `kategorie z Air Bank u ${plural(refreshCount, ['čekající platby', 'čekajících plateb', 'čekajících plateb'])}`,
    invoiceCount > 0 && plural(invoiceCount, INVOICES),
    expenseCount > 0 && plural(expenseCount, EXPENSES),
  ].filter(Boolean)

  const save = async () => {
    const items: ImportItem[] = withRows.flatMap((f) => {
      const account = accountOf(f)
      return account ? [{ part: f.part, account }] : []
    })
    // Začátek pro DPH se volí jen při prvním importu faktur nebo nákladů.
    const vatStart = (invoiceFile || expenseFile) && !data.settings.vatReserveFrom ? parseInputDate(vatFrom) : undefined
    if (vatStart === null) return setError('DPH do rezervy: zadej datum ve tvaru dd/mm/rrrr, třeba 01/11/2026.')
    setBusy(true)
    setError(null)
    try {
      let next = data
      const payments = items.length > 0 ? applyImport(data, items, isoDate(new Date())) : null
      if (payments) next = payments.data
      const invoices = invoiceFile ? importInvoices(next, invoiceFile.invoices, vatStart) : null
      if (invoices) next = invoices.data
      const expenses = expenseFile ? importExpenses(next, expenseFile.expenses, vatStart) : null
      if (expenses) next = expenses.data
      // Spárování a rezerva DPH se dělají i při ukládání, tady kvůli zprávě, co se změnilo.
      const synced = syncInvoices(next, new Date())
      await commit(synced)
      const oldIds = new Set(data.transactions.map((t) => t.id))
      setDone({
        payments: payments !== null,
        added: payments?.added ?? 0,
        sorted: payments?.sorted ?? 0,
        duplicates: payments?.duplicates ?? 0,
        refreshed: payments?.refreshed ?? 0,
        invoices: invoices && { added: invoices.added, updated: invoices.updated },
        expenses: expenses && { added: expenses.added, updated: expenses.updated },
        effects: invoiceEffects(data, synced),
        newIds: synced.transactions.filter((t) => !oldIds.has(t.id)).map((t) => t.id),
      })
      setFiles(null)
      setInvoiceFile(null)
      setExpenseFile(null)
      setFileErrors([])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Uložení se nepovedlo. Zkus to znovu.')
    } finally {
      setBusy(false)
    }
  }

  const unsorted = data.transactions.filter((t) => !t.category).length
  const suggestions = done ? detectRecurring(data, today).length : 0

  // Před frontou zařadit, co jde samo (třeba výdaje s nově spárovanou kategorií z Air Bank).
  const startSorting = async () => {
    setBusy(true)
    setError(null)
    try {
      const auto = autoSort(data)
      if (auto.sorted.length > 0) await commit(auto.data)
      setSorting(auto.sorted.length)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Uložení se nepovedlo. Zkus to znovu.')
    } finally {
      setBusy(false)
    }
  }

  const reset = () => {
    setFiles(null)
    setInvoiceFile(null)
    setExpenseFile(null)
    setFileErrors([])
    setPicks({})
    setError(null)
  }

  return (
    <>
      {done && (
        <section className="card stack">
          <h2>Hotovo</h2>
          {done.payments && (
            <p>
              {pluralForm(done.added, ['Uložena', 'Uloženy', 'Uloženo'])} {plural(done.added, NEW_PAYMENTS)}
              {done.added > 0 && `, z toho ${done.sorted} ${pluralForm(done.sorted, ['se roztřídila sama', 'se roztřídily samy', 'se roztřídilo samo'])}`}.
            </p>
          )}
          {done.duplicates > 0 && (
            <p className="muted">
              {plural(done.duplicates, ['platba už v datech byla', 'platby už v datech byly', 'plateb už v datech bylo'])}, nic se nezdvojilo.
            </p>
          )}
          {done.refreshed > 0 && (
            <p>
              Kategorie z Air Bank doplněná u {plural(done.refreshed, ['čekající platby', 'čekajících plateb', 'čekajících plateb'])}. Co šlo, se rovnou zařadilo.
            </p>
          )}
          {done.invoices && (
            <p>
              Faktury: {[plural(done.invoices.added, NEW_INVOICES), done.invoices.updated > 0 && `${done.invoices.updated} ${pluralForm(done.invoices.updated, CHANGED_INVOICES)}`].filter(Boolean).join(', ')}.
            </p>
          )}
          {done.expenses && (
            <p>
              Náklady: {[plural(done.expenses.added, NEW_EXPENSES), done.expenses.updated > 0 && `${done.expenses.updated} ${pluralForm(done.expenses.updated, CHANGED_EXPENSES)}`].filter(Boolean).join(', ')}.
            </p>
          )}
          {done.effects.paid.length > 0 && (
            <p>
              Podle výpisu {pluralForm(done.effects.paid.length, ['je zaplacená faktura', 'jsou zaplacené faktury', 'je zaplacených faktur'])}{' '}
              {done.effects.paid.map((i) => i.number).join(', ')}. Platba je v kategorii Faktura.
            </p>
          )}
          {done.effects.vatChange !== 0 && <p>Rezerva DPH k odvodu: {formatCzk(done.effects.vatChange)}.</p>}
          {done.effects.reserves.map((r) => (
            <p key={r.name}>
              {r.name}: {formatCzk(r.change)}.
            </p>
          ))}
          {done.payments && <p className="hint">Přehled počítá ze skutečných plateb za poslední celý měsíc.</p>}
          {suggestions > 0 && <p className="hint">Opakované platby k přidání do pravidelných: {suggestions}. Najdeš je v záložce Subskripce.</p>}
        </section>
      )}

      {done?.payments && canEdit && <InvestStep data={data} commit={commit} ids={done.newIds} />}
      {done?.payments && canEdit && <CashStep data={data} commit={commit} today={today} />}

      {!files && unsorted > 0 && (
        <section className="card stack">
          <div className="card-head">
            <h2>K roztřídění</h2>
            <span className="card-head-side warn">{plural(unsorted, PAYMENTS)}</span>
          </div>
          <p className="muted">
            Výdaje bez kategorie z Air Bank a příchozí platby. U příchozích je předvybraný návrh, stačí ho potvrdit.
          </p>
          {error && !files && <p className="warn">{error}</p>}
          <button className="btn btn-primary" disabled={busy || !canEdit} onClick={() => void startSorting()}>
            Roztřídit
          </button>
        </section>
      )}

      {!files && (
        <section className="card stack">
          <h2>Import z Air Bank a Fakturoidu</h2>
          <p className="muted">
            V internetovém bankovnictví otevři Historii plateb, vyber účet a období a dej Exportovat. Stažený soubor CSV pak vyber tady, klidně víc najednou.
          </p>
          <p className="muted">
            Fakturoid: Faktury › Export › CSV a kvůli odpočtu DPH i Náklady › Export › CSV. Soubory vyber klidně spolu s výpisy.
          </p>
          <button className="btn btn-primary" disabled={!canEdit} onClick={() => fileInput.current?.click()}>
            Vybrat soubory CSV
          </button>
          {!canEdit && <p className="hint">Import jde jen s připojením k OneDrivu.</p>}
        </section>
      )}
      <input ref={fileInput} type="file" accept={ACCEPT} multiple hidden onChange={(e) => void onFiles(e)} />

      {fileErrors.length > 0 && (
        <section className="card stack">
          <ErrorList title="Tyhle soubory nejde načíst:" errors={fileErrors} />
        </section>
      )}

      {files?.map((f) => {
        const account = accountOf(f)
        const matched = matchAccount(data, f.part)
        const preview = previews.get(f.key)
        const candidates = candidateAccounts(data, f.part)
        const { part } = f
        const counts = [
          preview && plural(preview.fresh.length, NEW_PAYMENTS),
          preview && preview.duplicates > 0 && `${preview.duplicates} už v datech`,
          !preview && plural(part.rows.length, PAYMENTS),
          part.pending > 0 && plural(part.pending, ['nezaúčtovaná přeskočena, načte se příště', 'nezaúčtované přeskočeny, načtou se příště', 'nezaúčtovaných přeskočeno, načtou se příště']),
        ].filter(Boolean)
        const dates = part.rows.map((r) => r.date).sort()
        return (
          <section key={f.key} className="card stack">
            <div className="card-head">
              <h2>{account?.name ?? 'Ke kterému účtu patří?'}</h2>
              {part.currency !== 'CZK' && <span className="card-head-side">{part.currency}</span>}
            </div>
            <p className="hint">
              {part.fileName}
              {dates.length > 0 && ` · ${shortDate(dates[0])} – ${shortDate(dates.at(-1)!)}`}
            </p>
            {part.rows.length === 0 ? (
              <p className="muted">V souboru nejsou žádné zaúčtované platby.</p>
            ) : (
              <p>{counts.join(' · ')}</p>
            )}

            {!matched && part.rows.length > 0 && (
              <Field
                label="Účet"
                hint={part.accountNumber ? `Číslo účtu ${part.accountNumber} si zapamatuju, příště se soubor přiřadí sám.` : undefined}
              >
                <select
                  className="input"
                  value={picks[f.key] ?? ''}
                  onChange={(e) => {
                    if (e.target.value === NEW_ACCOUNT) setNewAccountFor(f)
                    else setPicks({ ...picks, [f.key]: e.target.value })
                  }}
                >
                  <option value="" disabled>
                    Vyber účet…
                  </option>
                  {candidates.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                  <option value={NEW_ACCOUNT}>+ Nový účet…</option>
                </select>
              </Field>
            )}

            {preview && preview.fresh.length > 0 && (
              <div className="list">
                {preview.fresh.slice(0, 3).map((t) => (
                  <Row
                    key={t.id}
                    title={t.counterparty ?? t.message ?? (t.amount < 0 ? 'Odchozí platba' : 'Příchozí platba')}
                    sub={[formatDate(toDate(t.date)), t.category && findCategory(data.categories, t.category)?.name].filter(Boolean).join(' · ')}
                    value={formatAmount(t.amount, t.currency)}
                    valueClass={signClass(t.amount)}
                  />
                ))}
                {preview.fresh.length > 3 && <p className="hint">…a {plural(preview.fresh.length - 3, ['další', 'další', 'dalších'])}</p>}
              </div>
            )}
          </section>
        )
      })}

      {invoiceFile && invoicePreview && (
        <InvoicePreview data={data} file={invoiceFile} added={invoicePreview.added} updated={invoicePreview.updated} vatFrom={vatFrom} onVatFrom={setVatFrom} />
      )}

      {expenseFile && expensePreview && (
        <ExpensePreview
          file={expenseFile}
          added={expensePreview.added}
          updated={expensePreview.updated}
          vatField={!data.settings.vatReserveFrom && !invoiceFile}
          vatFrom={vatFrom}
          onVatFrom={setVatFrom}
        />
      )}

      {files && (
        <section className="card stack">
          {error && <p className="warn">{error}</p>}
          {unassigned.length > 0 && <p className="hint">Nejdřív u každého souboru vyber účet.</p>}
          <button className="btn btn-primary" disabled={busy || !canEdit || unassigned.length > 0 || saveParts.length === 0} onClick={() => void save()}>
            {busy ? 'Ukládám…' : unassigned.length > 0 ? 'Uložit' : saveParts.length > 0 ? `Uložit ${saveParts.join(' a ')}` : 'Nic nového k uložení'}
          </button>
          <button className="btn btn-ghost" disabled={busy} onClick={reset}>
            Zrušit
          </button>
        </section>
      )}

      {!files && <ImportedSummary data={data} />}
      {!files && <BankCategoriesCard data={data} canEdit={canEdit} commit={commit} />}
      {!files && <CategoriesCard data={data} canEdit={canEdit} commit={commit} />}
      {!files && canEdit && <ClearImport data={data} commit={commit} onCleared={() => setDone(null)} />}

      {sorting !== null && <SortQueue data={data} commit={commit} autoSorted={sorting} onClose={() => setSorting(null)} />}

      {newAccountFor && (
        <AccountForm
          data={data}
          commit={commit}
          onClose={() => setNewAccountFor(null)}
          prefill={{
            accountNumber: newAccountFor.part.accountNumber,
            currency: isCurrency(newAccountFor.part.currency) ? newAccountFor.part.currency : 'CZK',
          }}
          onSaved={(account) => setPicks((p) => ({ ...p, [newAccountFor.key]: account.id }))}
        />
      )}
    </>
  )
}

/** Náhled exportu z Fakturoidu: kolik faktur je nových a změněných, při prvním importu začátek pro DPH. */
function InvoicePreview(props: { data: CashflowData; file: InvoiceFile; added: number; updated: number; vatFrom: string; onVatFrom: (date: string) => void }) {
  const { data, file, added, updated } = props
  const latest = [...file.invoices].sort((a, b) => b.issuedOn.localeCompare(a.issuedOn)).slice(0, 3)
  const counts = [added > 0 && plural(added, NEW_INVOICES), updated > 0 && `${updated} ${pluralForm(updated, CHANGED_INVOICES)}`].filter(Boolean)
  return (
    <section className="card stack">
      <h2>Faktury z Fakturoidu</h2>
      <p className="hint">{file.fileName}</p>
      <p>{counts.length > 0 ? counts.join(' · ') : `Nic nového, ${plural(file.invoices.length, INVOICES)} už v datech.`}</p>
      {file.skipped > 0 && <p className="hint">Zálohové faktury se přeskočí ({file.skipped}), daňový doklad k nim vzniká až po zaplacení.</p>}
      {!data.settings.vatReserveFrom && <VatFromField value={props.vatFrom} onChange={props.onVatFrom} />}
      <div className="list">
        {latest.map((i) => (
          <Row
            key={i.id}
            title={`Faktura ${i.number}`}
            sub={[i.client, formatDate(toDate(i.issuedOn)), STATUS_LABEL[i.status]].filter(Boolean).join(' · ')}
            value={formatMoney(i.total, i.currency)}
            valueClass={i.status === 'stornovano' ? 'muted' : ''}
          />
        ))}
        {file.invoices.length > 3 && <p className="hint">…a {plural(file.invoices.length - 3, ['další', 'další', 'dalších'])}</p>}
      </div>
    </section>
  )
}

/** Od kterého DUZP počítat DPH v rezervě. Volí se jen poprvé (settings.vatReserveFrom). */
function VatFromField({ value, onChange }: { value: string; onChange: (date: string) => void }) {
  return (
    <Field label="Rezerva DPH počítá doklady s DUZP od" hint="DPH ze starších faktur a nákladů beru jako vyrovnané. Volí se jen při prvním importu.">
      <DateInput value={value} onChange={onChange} />
    </Field>
  )
}

/** Náhled exportu nákladů: kolik je nových a změněných a u kterých se DPH neodečte. */
function ExpensePreview(props: { file: ExpenseFile; added: number; updated: number; vatField: boolean; vatFrom: string; onVatFrom: (date: string) => void }) {
  const { file, added, updated } = props
  const latest = [...file.expenses].sort((a, b) => b.taxableDate.localeCompare(a.taxableDate)).slice(0, 3)
  const counts = [added > 0 && plural(added, NEW_EXPENSES), updated > 0 && `${updated} ${pluralForm(updated, CHANGED_EXPENSES)}`].filter(Boolean)
  const withoutVat = file.expenses.filter((e) => e.vat === 0).length
  return (
    <section className="card stack">
      <h2>Náklady z Fakturoidu</h2>
      <p className="hint">{file.fileName}</p>
      <p>{counts.length > 0 ? counts.join(' · ') : `Nic nového, ${plural(file.expenses.length, EXPENSES)} už v datech.`}</p>
      <p className="hint">DPH z nákladů se podle DUZP odečte z rezervy DPH k odvodu. Do cashflow se nepočítají, platby za ně jsou ve výpisu.</p>
      {withoutVat > 0 && <p className="hint">Bez odpočtu DPH: {withoutVat} (bez DPH, daňově neuznatelné nebo přenesená daňová povinnost).</p>}
      {props.vatField && <VatFromField value={props.vatFrom} onChange={props.onVatFrom} />}
      <div className="list">
        {latest.map((e) => (
          <Row
            key={e.id}
            title={e.supplier || `Náklad ${e.number}`}
            sub={[formatDate(toDate(e.taxableDate)), e.vat ? `DPH ${formatMoney(e.vat, e.currency)}` : 'bez odpočtu DPH'].join(' · ')}
            value={formatMoney(e.total, e.currency)}
          />
        ))}
        {file.expenses.length > 3 && <p className="hint">…a {plural(file.expenses.length - 3, ['další', 'další', 'dalších'])}</p>}
      </div>
    </section>
  )
}

/**
 * Krok Hotovost na konci importu (SPEC.md, sekce 7): nepovinné „Kolik máš teď v peněžence?“,
 * jednou za měsíc. Rozdíl proti minule dorovná výdaj Hotovost (core/cash.ts).
 */
function CashStep({ data, commit, today }: { data: CashflowData; commit: Commit; today: Date }) {
  const [due] = useState(() => cashCountDue(data, today))
  const [amountText, setAmountText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<string | null>(null)
  const [skipped, setSkipped] = useState(false)
  if (!due || skipped) return null

  const account = findCashAccount(data)
  const amount = parseAmount(amountText)
  const valid = amount !== null && amount >= 0

  const save = async () => {
    if (!valid) return
    setBusy(true)
    setError(null)
    try {
      const count = countCash(data, amount, today)
      await commit(count.data)
      const { adjustment } = count
      setResult(
        adjustment === null
          ? `Zůstatek ${formatCzkValue(amount)} je uložený. Rozdíl se začne počítat při příštím dorovnání.`
          : adjustment === 0
            ? `Sedí to, zůstatek ${formatCzkValue(amount)} je uložený.`
            : adjustment > 0
              ? `Uloženo. Výdaj Hotovost se snížil o ${formatCzkValue(adjustment)}, v peněžence zbylo víc.`
              : `Uloženo. Výdaj Hotovost se zvýšil o ${formatCzkValue(-adjustment)}, z peněženky ubylo víc, než přišlo z bankomatu.`,
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Uložení se nepovedlo. Zkus to znovu.')
    } finally {
      setBusy(false)
    }
  }

  if (result) {
    return (
      <section className="card stack">
        <h2>Hotovost</h2>
        <p>{result}</p>
      </section>
    )
  }

  const last = account?.updatedAt ? `Naposledy ${formatCzkValue(account.balance)} (${formatIsoDate(account.updatedAt.slice(0, 10))}).` : undefined
  return (
    <section className="card stack">
      <h2>Hotovost</h2>
      <Field label="Kolik máš teď v peněžence?" hint={last}>
        <input className="input input-big num" inputMode="decimal" value={amountText} onChange={(e) => setAmountText(e.target.value)} placeholder="0" />
      </Field>
      <p className="hint">Nepovinné. Výběry z bankomatu už se počítají jako výdaj, tímhle se jen dorovná, kolik z nich zbylo.</p>
      {error && <p className="warn">{error}</p>}
      <button type="button" className="btn btn-primary" disabled={busy || !valid} onClick={() => void save()}>
        {busy ? 'Ukládám…' : 'Uložit'}
      </button>
      <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setSkipped(true)}>
        Přeskočit
      </button>
    </section>
  )
}

/** Co už je naimportované – ať je vidět, za jaké období a účty data jsou. */
function ImportedSummary({ data }: { data: CashflowData }) {
  const summary = importedSummary(data)
  if (summary.length === 0) return null
  return (
    <section className="card stack">
      <p className="label">Naimportováno</p>
      <div className="list">
        {summary.map((s) => (
          <Row
            key={s.account.id}
            title={s.account.name}
            sub={`${plural(s.count, PAYMENTS)} · poslední ${formatDate(toDate(s.last))}`}
            value={s.unsorted > 0 ? `${s.unsorted} k roztřídění` : 'roztříděno'}
            valueClass={s.unsorted > 0 ? 'warn' : 'plus'}
          />
        ))}
      </div>
    </section>
  )
}

/** Smazat importované výpisy, faktury a náklady (core/clearImport.ts). Účty a aktiva zůstanou. */
function ClearImport({ data, commit, onCleared }: { data: CashflowData; commit: Commit; onCleared: () => void }) {
  const [armed, setArmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const counts = importedCounts(data)
  if (counts.payments + counts.invoices + counts.expenses === 0) return null
  const what = [
    counts.payments > 0 && plural(counts.payments, PAYMENTS),
    counts.invoices > 0 && plural(counts.invoices, ['faktura', 'faktury', 'faktur']),
    counts.expenses > 0 && plural(counts.expenses, ['náklad', 'náklady', 'nákladů']),
  ].filter(Boolean).join(', ')

  const clear = async () => {
    setBusy(true)
    setError(null)
    try {
      await commit(clearImported(data))
      setArmed(false)
      onCleared()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Smazání se nepovedlo. Zkus to znovu.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card stack">
      <h2>Smazat importovaná data</h2>
      <p className="muted">
        Smaže platby z výpisů a faktury a náklady z Fakturoidu ({what}). Účty, aktiva, rezervy, kategorie a pravidelné platby zůstanou. Z rezerv se odečte jen to, co do nich přidal import.
      </p>
      {error && <p className="warn">{error}</p>}
      <button type="button" className="btn btn-danger" disabled={busy} onClick={() => (armed ? void clear() : setArmed(true))} onBlur={() => setArmed(false)}>
        {busy ? 'Mažu…' : armed ? 'Opravdu smazat? Nejde to vrátit' : 'Smazat importovaná data'}
      </button>
    </section>
  )
}
