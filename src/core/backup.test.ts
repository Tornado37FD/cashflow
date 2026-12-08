import { describe, expect, it } from 'vitest'
import { backupFileName, backupsToDelete } from './backup.ts'

describe('backupFileName', () => {
  it('použije místní datum s nulami', () => {
    expect(backupFileName(new Date(2026, 0, 5, 23, 59))).toBe('cashflow-data-2026-01-05.json')
  })
})

describe('backupsToDelete', () => {
  const day = (n: number) => backupFileName(new Date(2026, 0, n))

  it('nechá nejnovějších 30 a vrátí ty starší', () => {
    const names = Array.from({ length: 33 }, (_, i) => day(i + 1))
    expect(backupsToDelete(names).sort()).toEqual([day(1), day(2), day(3)])
  })

  it('při 30 a méně zálohách nic nemaže', () => {
    expect(backupsToDelete([day(1), day(2)])).toEqual([])
  })

  it('cizí soubory ve složce ignoruje', () => {
    expect(backupsToDelete(['poznamka.txt', day(1), day(2)], 1)).toEqual([day(1)])
  })
})
