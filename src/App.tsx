import { useEffect, useState } from 'react'
import type { AccountInfo } from '@azure/msal-browser'
import { initAuth, login, logout } from './auth/auth.ts'
import type { View } from './core/calc.ts'
import { useCashflowData } from './data/useCashflowData.ts'
import { BottomNav, type Tab } from './screens/BottomNav.tsx'
import { ComingSoon } from './screens/ComingSoon.tsx'
import { ErrorList } from './screens/ErrorList.tsx'
import { FirstRun } from './screens/FirstRun.tsx'
import { Overview } from './screens/Overview.tsx'

type AuthState = { status: 'loading' } | { status: 'signedOut'; error?: string } | { status: 'signedIn'; account: AccountInfo }

const dateTime = new Intl.DateTimeFormat('cs-CZ', { dateStyle: 'medium', timeStyle: 'short' })

export default function App() {
  const [auth, setAuth] = useState<AuthState>({ status: 'loading' })
  const signedIn = auth.status === 'loading' ? null : auth.status === 'signedIn'
  const { state, reload, createEmpty, createFromFile } = useCashflowData(signedIn)
  const [tab, setTab] = useState<Tab>('prehled')
  const [view, setView] = useState<View>('osobni')

  useEffect(() => {
    initAuth()
      .then((account) => setAuth(account ? { status: 'signedIn', account } : { status: 'signedOut' }))
      .catch(() => setAuth({ status: 'signedOut', error: 'Přihlášení se nepovedlo. Zkus to znovu.' }))
  }, [])

  const ready = state.status === 'ready'

  return (
    <main className={ready ? 'app with-nav' : 'app'}>
      <header className="topbar">
        <h1>Cashflow</h1>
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
          {tab === 'prehled' && <Overview data={state.data} view={view} onViewChange={setView} />}
          {tab === 'rozvaha' && <ComingSoon title="Rozvaha" step={9} />}
          {tab === 'subskripce' && <ComingSoon title="Pravidelné platby" step={10} />}
          <BottomNav tab={tab} onChange={setTab} />
        </>
      )}
    </main>
  )
}
