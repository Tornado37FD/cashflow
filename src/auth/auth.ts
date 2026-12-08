// Přihlášení přes MSAL: auth code + PKCE, přesměrováním (na mobilu spolehlivější než popup).
import {
  InteractionRequiredAuthError,
  PublicClientApplication,
  type AccountInfo,
} from '@azure/msal-browser'
import { AUTH } from '../config.ts'
import { clearCache } from '../data/cache.ts'

// Kořen aplikace, např. https://tornado37fd.github.io/cashflow/ nebo http://localhost:5173/
const appUrl = new URL('.', window.location.href).href

// Značka „tady už se někdo přihlásil“ – jen podle ní zkoušíme tiché přihlášení.
const SIGNED_IN_FLAG = 'cashflow.signedIn'

export const msal = new PublicClientApplication({
  auth: {
    clientId: AUTH.clientId,
    authority: AUTH.authority,
    // MSAL 5 vrací odpověď přes samostatnou stránku redirect.html (redirect bridge).
    redirectUri: new URL('redirect.html', appUrl).href,
    postLogoutRedirectUri: appUrl,
  },
  // Tokeny v localStorage MSAL šifruje klíčem v session cookie.
  // Po zavření prohlížeče se zahodí a obnoví se tichým přihlášením níž.
  cache: { cacheLocation: 'localStorage' },
})

let initPromise: Promise<AccountInfo | null> | undefined

/** Spustí MSAL, zpracuje návrat z přihlášení a vrátí přihlášený účet (nebo null). */
export function initAuth(): Promise<AccountInfo | null> {
  initPromise ??= doInit()
  return initPromise
}

async function doInit(): Promise<AccountInfo | null> {
  await msal.initialize()
  const result = await msal.handleRedirectPromise()
  const account = result?.account ?? msal.getAllAccounts()[0] ?? null
  if (account) {
    msal.setActiveAccount(account)
    localStorage.setItem(SIGNED_IN_FLAG, '1')
    return account
  }
  if (localStorage.getItem(SIGNED_IN_FLAG)) {
    // Microsoft si tě pamatuje, takže to obvykle projde bez zadávání hesla.
    try {
      const sso = await msal.ssoSilent({ scopes: AUTH.scopes })
      msal.setActiveAccount(sso.account)
      return sso.account
    } catch {
      // Nevadí, ukáže se tlačítko Přihlásit se.
    }
  }
  return null
}

export function login(): Promise<void> {
  return msal.loginRedirect({ scopes: AUTH.scopes })
}

/** Odhlásí z Microsoftu a smaže lokální cache – data i přihlášení (SPEC.md, sekce 2). */
export async function logout(): Promise<void> {
  localStorage.removeItem(SIGNED_IN_FLAG)
  await clearCache()
  await msal.logoutRedirect({ account: msal.getActiveAccount() })
}

/** Přístupový token pro Microsoft Graph. Když je potřeba souhlas nebo nové přihlášení, přesměruje. */
export async function getAccessToken(): Promise<string> {
  const account = msal.getActiveAccount()
  if (!account) throw new Error('Nejsi přihlášený.')
  try {
    const result = await msal.acquireTokenSilent({ scopes: AUTH.scopes, account })
    return result.accessToken
  } catch (error) {
    if (error instanceof InteractionRequiredAuthError) {
      await msal.acquireTokenRedirect({ scopes: AUTH.scopes, account })
    }
    throw error
  }
}
