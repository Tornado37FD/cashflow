// Stav dat aplikace: OneDrive je zdroj pravdy, IndexedDB jen kopie pro offline (jen ke čtení).
import { useCallback, useEffect, useState } from 'react'
import { parseCashflowData, serializeCashflowData, type CashflowData, type ParseResult } from '../core/schema.ts'
import { createEmptyData, withDefaultCategories } from '../core/starter.ts'
import { readCache, writeCache } from './cache.ts'
import { ConflictError, backupBeforeSave, loadDataFile, saveDataFile } from './onedrive.ts'

export type DataState =
  | { status: 'loading' }
  | { status: 'none' } // nepřihlášen a žádná lokální kopie
  | { status: 'missing' } // přihlášen, ale v OneDrivu ještě nic není
  | { status: 'invalid'; errors: string[] }
  | { status: 'error'; message: string }
  | {
      status: 'ready'
      data: CashflowData
      text: string // text souboru, jak je teď v OneDrivu (pro zálohu)
      eTag: string
      origin: 'onedrive' | 'cache'
      cachedAt?: string
    }

/** Ověří soubor a doplní výchozí kategorie, které v datech chybí (SPEC.md, sekce 8). */
function parse(text: string): ParseResult {
  const result = parseCashflowData(text)
  return result.ok ? { ok: true, data: withDefaultCategories(result.data) } : result
}

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : 'Něco se pokazilo. Zkus to znovu.'

/** signedIn: null = přihlášení se teprve zjišťuje. */
export function useCashflowData(signedIn: boolean | null) {
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [reloadToken, setReloadToken] = useState(0)

  useEffect(() => {
    if (signedIn === null) return
    let cancelled = false
    const set = (next: DataState) => {
      if (!cancelled) setState(next)
    }

    void (async () => {
      // 1) Hned ukázat lokální kopii, pokud je.
      const cached = await readCache()
      const parsedCache = cached ? parse(cached.text) : null
      const fromCache: DataState | null =
        cached && parsedCache?.ok
          ? { status: 'ready', data: parsedCache.data, text: cached.text, eTag: cached.eTag, origin: 'cache', cachedAt: cached.savedAt }
          : null
      if (fromCache) set(fromCache)

      if (!signedIn) {
        set(fromCache ?? { status: 'none' })
        return
      }

      // 2) Načíst aktuální verzi z OneDrivu.
      try {
        const remote = await loadDataFile()
        if (!remote) return set({ status: 'missing' })
        const parsed = parse(remote.text)
        if (!parsed.ok) return set({ status: 'invalid', errors: parsed.errors })
        await writeCache(remote.text, remote.eTag)
        set({ status: 'ready', data: parsed.data, text: remote.text, eTag: remote.eTag, origin: 'onedrive' })
      } catch (error) {
        // Bez signálu zůstane lokální kopie.
        set(fromCache ?? { status: 'error', message: errorMessage(error) })
      }
    })()

    return () => {
      cancelled = true
    }
  }, [signedIn, reloadToken])

  const reload = useCallback(() => {
    setState({ status: 'loading' })
    setReloadToken((n) => n + 1)
  }, [])

  /** Založí soubor v OneDrivu (první spuštění). Existující soubor nikdy nepřepíše. */
  const create = useCallback(
    async (data: CashflowData) => {
      const text = serializeCashflowData(data)
      try {
        const eTag = await saveDataFile(text, null)
        await writeCache(text, eTag)
        setState({ status: 'ready', data, text, eTag, origin: 'onedrive' })
      } catch (error) {
        if (error instanceof ConflictError) return reload() // mezitím vznikl jinde – načíst ten
        throw error
      }
    },
    [reload],
  )

  const createEmpty = useCallback(() => create(createEmptyData()), [create])

  /** Nahraje startovní data ze souboru. Vrátí chyby, když soubor neprojde kontrolou. */
  const createFromFile = useCallback(
    async (text: string): Promise<string[] | null> => {
      const parsed = parse(text)
      if (!parsed.ok) return parsed.errors
      await create(parsed.data)
      return null
    },
    [create],
  )

  /**
   * Uloží změněná data. Při změně z jiného zařízení vyhodí ConflictError (dialog řeší obrazovka).
   * force = přepsat verzi v OneDrivu bez ohledu na eTag.
   */
  const save = useCallback(
    async (data: CashflowData, force = false) => {
      if (state.status !== 'ready' || state.origin !== 'onedrive') {
        throw new Error('Ukládat jde jen s připojením k OneDrivu.')
      }
      const text = serializeCashflowData(data)
      await backupBeforeSave(state.text)
      let eTag: string
      if (force) {
        const remote = await loadDataFile()
        eTag = await saveDataFile(text, remote?.eTag ?? null)
      } else {
        eTag = await saveDataFile(text, state.eTag)
      }
      await writeCache(text, eTag)
      setState({ status: 'ready', data, text, eTag, origin: 'onedrive' })
    },
    [state],
  )

  return { state, reload, createEmpty, createFromFile, save }
}
