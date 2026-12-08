// Volání Microsoft Graph s přihlašovacím tokenem.
import { getAccessToken } from './auth/auth.ts'

const GRAPH = 'https://graph.microsoft.com/v1.0'

export async function graphGet<T>(path: string): Promise<T> {
  const token = await getAccessToken()
  const response = await fetch(GRAPH + path, { headers: { Authorization: `Bearer ${token}` } })
  if (!response.ok) throw new Error(`Microsoft Graph vrátil chybu ${response.status}.`)
  return (await response.json()) as T
}
