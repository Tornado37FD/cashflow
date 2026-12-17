import { useCallback, useEffect, useRef, useState } from 'react'
import type { AccountInfo } from '@azure/msal-browser'
import { initAuth, login, logout } from './auth/auth.ts'
import type { View } from './core/calc.ts'
import { isoDate } from './core/edit.ts'
import { formatDate } from './core/format.ts'
import { takeSnapshot } from './core/history.ts'
import { syncInvoices } from './core/invoices.ts'
import type { CashflowData } from './core/schema.ts'
import { marketSignature } from './core/market.ts'
import { fetchMarket, markMarketChecked, marketCheckedToday } from './data/market.ts'
import { ConflictError } from './data/onedrive.ts'
import { useCashflowData } from './data/useCashflowData.ts'
import { BalanceSheet } from './screens/BalanceSheet.tsx'
import { BottomNav, type Tab } from './screens/BottomNav.tsx'
import { ErrorList } from './screens/ErrorList.tsx'
import { FirstRun } from './screens/FirstRun.tsx'
import { ImportScreen } from './screens/ImportScreen.tsx'
import { Overview } from './screens/Overview.tsx'
import { RecurringScreen } from './screens/RecurringScreen.tsx'
import { Sheet } from './screens/ui.tsx'

type AuthState = { status: 'loading' } | { status: 'signedOut'; error?: string } | { status: 'signedIn'; account: AccountInfo }

const time = new Intl.DateTimeFormat('cs-CZ', { hour: '2-digit', minute: '2-digit' })
const dateTime = { format: (d: Date) => `${formatDate(d)} ${time.format(d)}` }

const TITLES: Record<Tab, string> = { prehled: 'Cashflow', rozvaha: 'Rozvaha', subskripce: 'Pravidelné platby', import: 'Import' }

export default function App() {
  const [auth, setAuth] = useState<AuthState>({ status: 'loading' })
  const signedIn = auth.status === 'loading' ? null : auth.status === 'signedIn'
  const { state, reload, createEmpty, createFromFile, save } = useCashflowData(signedIn)
  const [tab, setTab] = useState<Tab>('prehled')
  const [view, setView] = useState<View>('osobni')
  // Změna, kterou nešlo uložit, protože se data mezitím změnila na jiném zařízení.
  const [conflict, setConflict] = useState<CashflowData | null>(null)

  useEffect(() => {
    initAuth()
      .then((account) => setAuth(account ? { status: 'signedIn', account } : { status: 'signedOut' }))
      .catch(() => setAuth({ status: 'signedOut', error: 'Přihlášení se nepovedlo. Zkus to znovu.' }))
  }, [])

  const commit = useCallback(
    async (changed: CashflowData) => {
      // Před uložením spárovat platby s fakturami, dorovnat rezervu DPH (core/invoices.ts)
      // a přepsat snímek tohoto měsíce pro graf čistého jmění (core/history.ts).
      const now = new Date()
      const next = takeSnapshot(syncInvoices(changed, now), now)
      try {
        await save(next)
      } catch (error) {
        if (error instanceof ConflictError) return setConflict(next)
        throw error
      }
    },
    [save],
  )

  // Kurzy a ceny aktiv (core/market.ts): jednou denně a hned po změně aktiv s automatickou cenou,
  // jen když jde ukládat. Zapíšou se do dat platných po stažení (mezitím se mohla změnit).
  const latest = useRef<CashflowData | null>(null)
  useEffect(() => {
    latest.current = state.status === 'ready' ? state.data : null
  })
  const refreshing = useRef(false)
  const refreshMarket = useCallback(async () => {
    const data = latest.current
    if (!data || refreshing.current) return
    refreshing.current = true
    try {
      const update = await fetchMarket(data)
      const current = latest.current
      if (!update || !current) return
      markMarketChecked(isoDate(new Date()))
      const next = update(current)
      if (next !== current) await commit(next)
    } finally {
      refreshing.current = false
    }
  }, [commit])
  const online = state.status === 'ready' && state.origin === 'onedrive'
  const signature = state.status === 'ready' ? marketSignature(state.data) : ''
  const lastSignature = useRef<string | null>(null)
  useEffect(() => {
    if (!online) return
    const changed = lastSignature.current !== null && lastSignature.current !== signature
    lastSignature.current = signature
    if (changed || !marketCheckedToday(isoDate(new Date()))) void refreshMarket().catch(() => undefined)
  }, [online, signature, refreshMarket])

  const openTab = (next: Tab) => {
    setTab(next)
    window.scrollTo(0, 0)
  }

  const ready = state.status === 'ready'
  const canEdit = ready && state.origin === 'onedrive'
  const mainClass = ['app', ready && 'with-nav', ready && tab === 'prehled' && canEdit && 'with-fab'].filter(Boolean).join(' ')

  return (
    <main className={mainClass}>
      <header className="topbar">
        <h1>{ready ? TITLES[tab] : 'Cashflow'}</h1>
        {auth.status === 'signedIn' && (
          <button className="btn btn-ghost" onClick={() => void logout()}>
            Odhlásit se
          </button>
        )}
        {auth.status === 'signedOut' && ready && (
          <button className="btn btn-ghost" onClick={() => void login()}>
            Přihlásit se
          </button>
        )}
      </header>

      {(auth.status === 'loading' || state.status === 'loading') && <p className="muted">Načítám…</p>}

      {state.status === 'none' && (
        <section className="card stack">
          <p>Přihlas se svým osobním účtem Microsoft.</p>
          <p className="muted">Aplikace uvidí jen svou vlastní složku v OneDrivu, nic jiného.</p>
          {auth.status === 'signedOut' && auth.error && <p className="warn">{auth.error}</p>}
          <button className="btn btn-primary" onClick={() => void login()}>
            Přihlásit se
          </button>
        </section>
      )}

      {state.status === 'missing' && <FirstRun createEmpty={createEmpty} createFromFile={createFromFile} />}

      {state.status === 'invalid' && (
        <section className="card stack">
          <ErrorList title="Soubor cashflow-data.json v OneDrivu má chyby:" errors={state.errors} />
          <p className="muted">Oprav ho ve složce Aplikace/Cashflow v OneDrivu a načti znovu.</p>
          <button className="btn btn-ghost" onClick={reload}>
            Načíst znovu
          </button>
        </section>
      )}

      {state.status === 'error' && (
        <section className="card stack">
          <p className="warn">{state.message}</p>
          <button className="btn btn-ghost" onClick={reload}>
            Zkusit znovu
          </button>
        </section>
      )}

      {state.status === 'ready' && (
        <>
          {state.origin === 'cache' && (
            <p className="notice warn">
              {signedIn ? 'Bez spojení s OneDrivem' : 'Nejsi přihlášený'} – zobrazuji uloženou kopii
              {state.cachedAt ? ` z ${dateTime.format(new Date(state.cachedAt))}` : ''}. Změny teď nejdou uložit.
            </p>
          )}
          {tab === 'prehled' && (
            <Overview data={state.data} view={view} onViewChange={setView} canEdit={canEdit} commit={commit} onOpenImport={() => openTab('import')} />
          )}
          {tab === 'rozvaha' && <BalanceSheet data={state.data} canEdit={canEdit} commit={commit} onRefreshMarket={refreshMarket} />}
          {tab === 'subskripce' && <RecurringScreen data={state.data} view={view} onViewChange={setView} canEdit={canEdit} commit={commit} />}
          {tab === 'import' && <ImportScreen data={state.data} canEdit={canEdit} commit={commit} />}
          <BottomNav tab={tab} onChange={openTab} />
        </>
      )}

      {conflict && (
        <ConflictDialog
          onReload={() => {
            setConflict(null)
            reload()
          }}
          onOverwrite={async () => {
            await save(conflict, true)
            setConflict(null)
          }}
        />
      )}
    </main>
  )
}

/** Data se mezitím změnila na jiném zařízení (SPEC.md, sekce 2 – eTag). */
function ConflictDialog({ onReload, onOverwrite }: { onReload: () => void; onOverwrite: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const overwrite = async () => {
    setBusy(true)
    setError(null)
    try {
      await onOverwrite()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Uložení se nepovedlo.')
      setBusy(false)
    }
  }

  return (
    // Zavření bez volby (Zpět, Esc) = načíst novější verzi, ať se nic nepřepíše omylem.
    <Sheet title="Data se mezitím změnila" onClose={onReload} center>
      <div className="stack">
        <p className="muted">Na jiném zařízení se mezitím uložila novější verze. Co s tím?</p>
        {error && <p className="warn">{error}</p>}
        <button type="button" className="btn btn-primary" disabled={busy} onClick={onReload}>
          Načíst novější verzi
        </button>
        <p className="hint">Tvoje poslední změna se zahodí.</p>
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void overwrite()}>
          {busy ? 'Ukládám…' : 'Přepsat mou verzí'}
        </button>
        <p className="hint">Změny z druhého zařízení se přepíšou.</p>
      </div>
    </Sheet>
  )
}
