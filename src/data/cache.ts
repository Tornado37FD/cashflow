// Lokální kopie dat v IndexedDB pro běh bez signálu. Při odhlášení se maže (SPEC.md, sekce 2).

const DB_NAME = 'cashflow'
const STORE = 'cache'
const KEY = 'data'

export type CachedData = { text: string; eTag: string; savedAt: string }

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb()
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = run(db.transaction(STORE, mode).objectStore(STORE))
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  } finally {
    db.close()
  }
}

export async function readCache(): Promise<CachedData | null> {
  try {
    return ((await withStore('readonly', (store) => store.get(KEY))) as CachedData | undefined) ?? null
  } catch {
    return null
  }
}

export async function writeCache(text: string, eTag: string): Promise<void> {
  const value: CachedData = { text, eTag, savedAt: new Date().toISOString() }
  await withStore('readwrite', (store) => store.put(value, KEY))
}

export function clearCache(): Promise<void> {
  return new Promise((resolve) => {
    const request = indexedDB.deleteDatabase(DB_NAME)
    request.onsuccess = request.onerror = request.onblocked = () => resolve()
  })
}
