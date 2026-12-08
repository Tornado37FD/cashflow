// Soubory ve vlastní složce aplikace v OneDrivu (Apps/Cashflow, česky Aplikace/Cashflow).
import { backupFileName, backupsToDelete } from '../core/backup.ts'
import { GraphError, graphFetch } from './graph.ts'

const APP = '/me/drive/special/approot'
const DATA_FILE = 'cashflow-data.json'
const BACKUP_DIR = 'zalohy'
const JSON_HEADERS = { 'Content-Type': 'application/json' }

export type RemoteFile = { text: string; eTag: string }

/** Soubor v OneDrivu se mezitím změnil (jiné zařízení), nebo už existuje. */
export class ConflictError extends Error {
  constructor() {
    super('Data v OneDrivu se mezitím změnila na jiném zařízení.')
  }
}

/** Načte cashflow-data.json. Když v OneDrivu ještě není, vrátí null. */
export async function loadDataFile(): Promise<RemoteFile | null> {
  const meta = await graphFetch(`${APP}:/${DATA_FILE}`)
  if (meta.status === 404) return null
  if (!meta.ok) throw new GraphError(meta.status, 'Načtení dat z OneDrivu')
  const item = (await meta.json()) as { eTag: string; '@microsoft.graph.downloadUrl': string }
  // Odkaz ke stažení je předem ověřený – volá se bez tokenu.
  const content = await fetch(item['@microsoft.graph.downloadUrl'], { cache: 'no-store' })
  if (!content.ok) throw new GraphError(content.status, 'Stažení dat z OneDrivu')
  return { text: await content.text(), eTag: item.eTag }
}

/**
 * Uloží cashflow-data.json a vrátí nový eTag.
 * S eTagem přepíše jen tu verzi, kterou známe (If-Match). Bez eTagu soubor jen založí, existující nepřepíše.
 */
export async function saveDataFile(text: string, eTag: string | null): Promise<string> {
  const path = eTag
    ? `${APP}:/${DATA_FILE}:/content`
    : `${APP}:/${DATA_FILE}:/content?@microsoft.graph.conflictBehavior=fail`
  const headers: Record<string, string> = { ...JSON_HEADERS }
  if (eTag) headers['If-Match'] = eTag
  const response = await graphFetch(path, { method: 'PUT', headers, body: text })
  if (response.status === 412 || response.status === 409) throw new ConflictError()
  if (!response.ok) throw new GraphError(response.status, 'Uložení dat do OneDrivu')
  const item = (await response.json()) as { eTag: string }
  return item.eTag
}

let lastBackupDay: string | undefined

/**
 * Před prvním uložením dne zazálohuje dosavadní verzi do zalohy/ a promaže zálohy nad 30.
 * Chyba zálohy uložení neblokuje.
 */
export async function backupBeforeSave(previousText: string, now = new Date()): Promise<void> {
  const name = backupFileName(now)
  if (lastBackupDay === name) return
  try {
    const exists = await graphFetch(`${APP}:/${BACKUP_DIR}/${name}`)
    if (exists.status === 404) {
      await uploadBackup(name, previousText)
      await pruneBackups()
    } else if (!exists.ok) {
      throw new GraphError(exists.status, 'Kontrola zálohy')
    }
    lastBackupDay = name
  } catch (error) {
    console.warn('Záloha se nepovedla:', error)
  }
}

async function uploadBackup(name: string, text: string): Promise<void> {
  const put = () =>
    graphFetch(`${APP}:/${BACKUP_DIR}/${name}:/content?@microsoft.graph.conflictBehavior=fail`, {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: text,
    })
  let response = await put()
  if (response.status === 404) {
    // Složka zalohy/ ještě neexistuje.
    await graphFetch(`${APP}/children`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ name: BACKUP_DIR, folder: {}, '@microsoft.graph.conflictBehavior': 'fail' }),
    })
    response = await put()
  }
  if (!response.ok && response.status !== 409) throw new GraphError(response.status, 'Uložení zálohy')
}

async function pruneBackups(): Promise<void> {
  const response = await graphFetch(`${APP}:/${BACKUP_DIR}:/children?$select=name&$top=200`)
  if (!response.ok) return
  const { value } = (await response.json()) as { value: { name: string }[] }
  for (const name of backupsToDelete(value.map((item) => item.name))) {
    await graphFetch(`${APP}:/${BACKUP_DIR}/${name}`, { method: 'DELETE' })
  }
}
