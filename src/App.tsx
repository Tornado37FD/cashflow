import { useEffect, useState } from 'react'
import type { AccountInfo } from '@azure/msal-browser'
import { initAuth, login, logout } from './auth/auth.ts'
import { useCashflowData } from './data/useCashflowData.ts'
import { DataSummary } from './screens/DataSummary.tsx'
import { ErrorList } from './screens/ErrorList.tsx'
import { FirstRun } from './screens/FirstRun.tsx'

type AuthState = { status: 'loading' } | { status: 'signedOut'; error?: string } | { status: 'signedIn'; account: AccountInfo }

export default function App() {
  const [auth, setAuth] = useState<AuthState>({ status: 'loading' })
  const signedIn = auth.status === 'loading' ? null : auth.status === 'signedIn'
  const { state, reload, createEmpty, createFromFile } = useCashflowData(signedIn)

  useEffect(() => {
    initAuth()
      .then((account) => setAuth(account ? { status: 'signedIn', account } : { status: 'signedOut' }))
      .catch(() => setAuth({ status: 'signedOut', error: 'Přihlášení se nepovedlo. Zkus to znovu.' }))
  }, [])

  return (
    <main className="app">
      <header className="topbar">
        <h1>Cashflow</h1>
        {auth.status === 'signedIn' && (
          <button className="btn btn-ghost" onClick={() => void logout()}>
            Odhlásit se
          </button>
        )}
        {auth.status === 'signedOut' && state.status === 'ready' && (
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
        <DataSummary data={state.data} origin={state.origin} cachedAt={state.cachedAt} signedIn={signedIn === true} />
      )}
    </main>
  )
}
