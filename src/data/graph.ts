// Volání Microsoft Graph s přihlašovacím tokenem.
import { getAccessToken } from '../auth/auth.ts'

const GRAPH = 'https://graph.microsoft.com/v1.0'

export class GraphError extends Error {
  readonly status: number
  constructor(status: number, what: string) {
    super(`${what} se nepovedlo (Microsoft Graph vrátil chybu ${status}).`)
    this.status = status
  }
}

export async function graphFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const token = await getAccessToken()
  const headers = new Headers(init.headers)
  headers.set('Authorization', `Bearer ${token}`)
  return fetch(GRAPH + path, { ...init, headers, cache: 'no-store' })
}
