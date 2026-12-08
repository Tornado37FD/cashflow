import { useEffect, useState } from 'react'
import type { AccountInfo } from '@azure/msal-browser'
import { initAuth, login, logout } from './auth/auth.ts'
import { graphGet } from './graph.ts'

type AuthState =
  | { status: 'loading' }
  | { status: 'signedOut'; error?: string }
  | { status: 'signedIn'; account: AccountInfo }

// Dočasná obrazovka pro krok 4 (přihlášení). Nahradí ji Přehled.
export default function App() {
  const [auth, setAuth] = useState<AuthState>({ status: 'loading' })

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
      </header>

      {auth.status === 'loading' && <p className="muted">Načítám…</p>}

      {auth.status === 'signedOut' && (
        <section className="card stack">
          <p>Přihlas se svým osobním účtem Microsoft.</p>
          <p className="muted">Aplikace uvidí jen svou vlastní složku v OneDrivu, nic jiného.</p>
          {auth.error && <p className="warn">{auth.error}</p>}
          <button className="btn btn-primary" onClick={() => void login()}>
            Přihlásit se
          </button>
        </section>
      )}

      {auth.status === 'signedIn' && <SignedIn account={auth.account} />}
    </main>
  )
}

function SignedIn({ account }: { account: AccountInfo }) {
  const [graph, setGraph] = useState<'checking' | 'ok' | 'error'>('checking')

  useEffect(() => {
    graphGet('/me?$select=id')
      .then(() => setGraph('ok'))
      .catch(() => setGraph('error'))
  }, [])

  return (
    <section className="card stack">
      <p>
        Přihlášen jako <strong>{account.name || account.username}</strong>
      </p>
      {graph === 'checking' && <p className="muted">Ověřuji spojení s Microsoftem…</p>}
      {graph === 'ok' && <p className="plus">✓ Spojení s Microsoft Graph funguje.</p>}
      {graph === 'error' && <p className="warn">Spojení s Microsoft Graph selhalo.</p>}
      <p className="muted">Další krok: data v OneDrivu.</p>
    </section>
  )
}
