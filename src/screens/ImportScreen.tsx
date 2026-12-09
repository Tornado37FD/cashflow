// Import CSV z Air Bank (SPEC.md, sekce 5.5 a 6): výběr souborů, přiřazení k účtu, náhled,
// uložení s automatickým tříděním a fronta k roztřídění zbytku.
import { useRef, useState, type ChangeEvent } from 'react'
import { decodeText, readAirBankCsv, type BankFilePart } from '../core/airbank.ts'
import { findCategory } from '../core/calc.ts'
import { cashCountDue, countCash } from '../core/cash.ts'
import { detectRecurring } from '../core/detection.ts'
import { findCashAccount, isoDate } from '../core/edit.ts'
import { formatAmount, formatCzkValue, formatDate, formatIsoDate, parseAmount, plural, pluralForm } from '../core/format.ts'
import { applyImport, candidateAccounts, importedSummary, matchAccount, previewPart, type ImportItem, type PartPreview } from '../core/importer.ts'
import { autoSort, unsortedGroups } from '../core/sorting.ts'
import type { Account, CashflowData } from '../core/schema.ts'
import { AccountForm } from './BalanceForms.tsx'
import { ErrorList } from './ErrorList.tsx'
import { SortQueue } from './SortQueue.tsx'
import { Field, Row, type Commit } from './ui.tsx'
import { signClass } from './views.ts'

type Props = { data: CashflowData; canEdit: boolean; commit: Commit }

type Loaded = { key: string; part: BankFilePart }
type Done = { added: number; sorted: number; duplicates: number }

const PAYMENTS: [string, string, string] = ['platba', 'platby', 'plateb']
const NEW_PAYMENTS: [string, string, string] = ['nová platba', 'nové platby', 'nových plateb']
const NEW_ACCOUNT = '__novy'
// Android u některých souborů CSV nehlásí typ text/csv – bez dalších typů by je nešlo vybrat.
const ACCEPT = '.csv,text/csv,text/comma-separated-values,application/csv,application/vnd.ms-excel,text/plain'

const toDate = (iso: string) => new Date(`${iso}T00:00`)
// Datum se nerozdělí na dva řádky („1. 12.“ zůstane pohromadě).
const NBSP = String.fromCharCode(0xa0)
const shortDate = (iso: string, today: Date) => formatDate(toDate(iso), today).replaceAll(' ', NBSP)
const isCurrency = (c: string): c is Account['currency'] => c === 'CZK' || c === 'EUR' || c === 'USD'

export function ImportScreen({ data, canEdit, commit }: Props) {
  const [today] = useState(() => new Date())
  const fileInput = useRef<HTMLInputElement>(null)
  const [files, setFiles] = useState<Loaded[] | null>(null)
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
    for (const file of list) {
      const result = readAirBankCsv(file.name, decodeText(await file.arrayBuffer()))
      if (result.ok) result.parts.forEach((part, i) => loaded.push({ key: `${file.name}#${i}`, part }))
      else errors.push(`${file.name}: ${result.error}`)
    }
    setFiles(loaded)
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

  const save = async () => {
    const items: ImportItem[] = withRows.flatMap((f) => {
      const account = accountOf(f)
      return account ? [{ part: f.part, account }] : []
    })
    setBusy(true)
    setError(null)
    try {
      const result = applyImport(data, items, isoDate(new Date()))
      await commit(result.data)
      setDone({ added: result.added, sorted: result.sorted, duplicates: result.duplicates })
      setFiles(null)
      setFileErrors([])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Uložení se nepovedlo. Zkus to znovu.')
    } finally {
      setBusy(false)
    }
  }

  const unsorted = data.transactions.filter((t) => !t.category).length
  const suggestions = done ? detectRecurring(data, today).length : 0

  // Před frontou zařadit, co jde samo (třeba platby z dřívějška, na které sedí nové pravidlo).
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
    setFileErrors([])
    setPicks({})
    setError(null)
  }

  return (
    <>
      {done && (
        <section className="card stack">
          <h2>Hotovo</h2>
          <p>
            {pluralForm(done.added, ['Uložena', 'Uloženy', 'Uloženo'])} {plural(done.added, NEW_PAYMENTS)}
            {done.added > 0 && `, z toho ${done.sorted} ${pluralForm(done.sorted, ['se roztřídila sama', 'se roztřídily samy', 'se roztřídilo samo'])}`}.
          </p>
          {done.duplicates > 0 && (
            <p className="muted">
              {plural(done.duplicates, ['platba už v datech byla', 'platby už v datech byly', 'plateb už v datech bylo'])}, nic se nezdvojilo.
            </p>
          )}
          <p className="hint">Přehled počítá ze skutečných plateb za poslední celý měsíc.</p>
          {suggestions > 0 && <p className="hint">Opakované platby k přidání do pravidelných: {suggestions}. Najdeš je v záložce Subskripce.</p>}
        </section>
      )}

      {done && canEdit && <CashStep data={data} commit={commit} today={today} />}

      {!files && unsorted > 0 && (
        <section className="card stack">
          <div className="card-head">
            <h2>K roztřídění</h2>
            <span className="card-head-side warn">{plural(unsorted, PAYMENTS)}</span>
          </div>
          <p className="muted">
            {plural(unsortedGroups(data).length, ['protistrana', 'protistrany', 'protistran'])}. Zařadíš je jedním klepnutím a aplikace si to může zapamatovat na příště.
          </p>
          {error && !files && <p className="warn">{error}</p>}
          <button className="btn btn-primary" disabled={busy || !canEdit} onClick={() => void startSorting()}>
            Roztřídit
          </button>
        </section>
      )}

      {!files && (
        <section className="card stack">
          <h2>Import z Air Bank</h2>
          <p className="muted">
            V internetovém bankovnictví otevři Historii plateb, vyber účet a období a dej Exportovat. Stažený soubor CSV pak vyber tady, klidně víc najednou.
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
              {dates.length > 0 && ` · ${shortDate(dates[0], today)} – ${shortDate(dates.at(-1)!, today)}`}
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
                    sub={[formatDate(toDate(t.date), today), t.category && findCategory(data.categories, t.category)?.name].filter(Boolean).join(' · ')}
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

      {files && (
        <section className="card stack">
          {error && <p className="warn">{error}</p>}
          {unassigned.length > 0 && <p className="hint">Nejdřív u každého souboru vyber účet.</p>}
          <button className="btn btn-primary" disabled={busy || !canEdit || unassigned.length > 0 || freshCount === 0} onClick={() => void save()}>
            {busy ? 'Ukládám…' : unassigned.length > 0 ? 'Uložit' : freshCount > 0 ? `Uložit ${plural(freshCount, NEW_PAYMENTS)}` : 'Nic nového k uložení'}
          </button>
          <button className="btn btn-ghost" disabled={busy} onClick={reset}>
            Zrušit
          </button>
        </section>
      )}

      {!files && <ImportedSummary data={data} today={today} />}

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

/** Co už je naimportované – ať je vidět, za jaké období a účty data jsou. */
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

  const last = account?.updatedAt ? `Naposledy ${formatCzkValue(account.balance)} (${formatIsoDate(account.updatedAt.slice(0, 10), today)}).` : undefined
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

function ImportedSummary({ data, today }: { data: CashflowData; today: Date }) {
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
            sub={`${plural(s.count, PAYMENTS)} · poslední ${formatDate(toDate(s.last), today)}`}
            value={s.unsorted > 0 ? `${s.unsorted} k roztřídění` : 'roztříděno'}
            valueClass={s.unsorted > 0 ? 'warn' : 'plus'}
          />
        ))}
      </div>
    </section>
  )
}
