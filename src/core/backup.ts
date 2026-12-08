// Denní zálohy v OneDrive: zalohy/cashflow-data-RRRR-MM-DD.json, drží se posledních 30 (SPEC.md, sekce 2).

export const BACKUPS_TO_KEEP = 30
const BACKUP_NAME = /^cashflow-data-\d{4}-\d{2}-\d{2}\.json$/

/** Název zálohy podle místního data, např. cashflow-data-2026-12-08.json. */
export function backupFileName(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `cashflow-data-${y}-${m}-${d}.json`
}

/** Které zálohy smazat, aby zůstalo jen `keep` nejnovějších. Cizí soubory ve složce nechá být. */
export function backupsToDelete(names: string[], keep = BACKUPS_TO_KEEP): string[] {
  return names
    .filter((name) => BACKUP_NAME.test(name))
    .sort()
    .reverse()
    .slice(keep)
}
