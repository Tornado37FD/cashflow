import { describe, expect, it } from 'vitest'
import { describePath, parseCashflowData, serializeCashflowData } from './schema.ts'

// Jen fiktivní data.
const minimal = { version: 1 }

const withAccount = {
  version: 1,
  accounts: [
    {
      id: 'ucet-1',
      name: 'Testovací účet',
      scope: 'osobni',
      kind: 'bezny',
      currency: 'CZK',
      balance: 1000,
      updatedAt: null,
    },
  ],
}

describe('parseCashflowData', () => {
  it('pravidla třídění ze starších dat zahodí', () => {
    const result = parseCashflowData(JSON.stringify({ ...minimal, rules: [{ id: 'r', field: 'protistrana', contains: 'x', category: 'jidlo', scope: 'osobni', createdFrom: 'seed' }] }))
    expect(result.ok && 'rules' in result.data).toBe(false)
    expect(result.ok && result.data.settings.airbankCategoryMap).toEqual({})
  })

  it('načte minimální soubor a doplní chybějící části', () => {
    const result = parseCashflowData(JSON.stringify(minimal))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data.accounts).toEqual([])
    expect(result.data.budgets).toEqual({})
    expect(result.data.invoices).toEqual([])
    expect(result.data.settings).toMatchObject({ baseCurrency: 'CZK', assumedReturn: 0.07, vatRate: 0.21, vatPayer: true })
  })

  it('zachová neznámá pole na všech úrovních', () => {
    const input = {
      ...withAccount,
      budouciPole: { cokoliv: 1 },
      accounts: [{ ...withAccount.accounts[0], poznamkaNavic: 'ahoj' }],
    }
    const result = parseCashflowData(JSON.stringify(input))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const reloaded = JSON.parse(serializeCashflowData(result.data))
    expect(reloaded.budouciPole).toEqual({ cokoliv: 1 })
    expect(reloaded.accounts[0].poznamkaNavic).toBe('ahoj')
  })

  it('neplatný JSON ohlásí srozumitelně', () => {
    expect(parseCashflowData('{ tohle není json')).toEqual({ ok: false, errors: ['Soubor není platný JSON.'] })
  })

  it('chybný typ ohlásí česky i s místem v souboru', () => {
    const input = { ...withAccount, accounts: [{ ...withAccount.accounts[0], balance: 'tisíc' }] }
    const result = parseCashflowData(JSON.stringify(input))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors).toHaveLength(1)
    expect(result.errors[0]).toMatch(/^Účty › položka 1 › balance: Neplatný vstup/)
  })

  it('chybějící povinné pole ohlásí lidsky', () => {
    const { balance: _vynechano, ...bezZustatku } = withAccount.accounts[0]
    const result = parseCashflowData(JSON.stringify({ ...withAccount, accounts: [bezZustatku] }))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors).toEqual(['Účty › položka 1 › balance: chybí povinná hodnota (číslo)'])
  })

  it('neznámou hodnotu výčtu ohlásí s povolenými možnostmi', () => {
    const input = { ...withAccount, accounts: [{ ...withAccount.accounts[0], kind: 'kreditka' }] }
    const result = parseCashflowData(JSON.stringify(input))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors[0]).toContain('bezny')
  })

  it('odmítne jinou verzi souboru', () => {
    const result = parseCashflowData(JSON.stringify({ version: 2 }))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors[0]).toMatch(/^Verze:/)
  })

  it('dlouhý seznam chyb zkrátí', () => {
    const accounts = Array.from({ length: 15 }, () => ({ id: 'x' }))
    const result = parseCashflowData(JSON.stringify({ version: 1, accounts }))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors).toHaveLength(11)
    expect(result.errors[10]).toMatch(/^…a dalších \d+ chyb\.$/)
  })
})

describe('describePath', () => {
  it('přeloží sekci a očísluje položky od jedničky', () => {
    expect(describePath(['assets', 0, 'currentValue'])).toBe('Aktiva › položka 1 › currentValue')
    expect(describePath([])).toBe('Soubor')
  })
})

describe('účty', () => {
  it('zná investiční účet a zachová číslo účtu', () => {
    const input = { ...withAccount, accounts: [{ ...withAccount.accounts[0], kind: 'investicni', accountNumber: '123456789/3030' }] }
    const result = parseCashflowData(JSON.stringify(input))
    expect(result.ok && result.data.accounts[0]).toMatchObject({ kind: 'investicni', accountNumber: '123456789/3030' })
  })
})

describe('faktury', () => {
  // Fiktivní faktura.
  const invoice = {
    id: 'fakturoid:2026-0042',
    number: '2026-0042',
    variableSymbol: '20260042',
    client: 'Fiktivní odběratel s.r.o.',
    issuedOn: '2026-11-30',
    taxableDate: '2026-11-30',
    dueOn: '2026-12-14',
    subtotal: 100000,
    vat: 21000,
    total: 121000,
    currency: 'CZK',
    status: 'ceka',
    paidOn: null,
    source: 'fakturoid-csv',
  }

  it('načte vystavenou fakturu a zachová ji při uložení', () => {
    const result = parseCashflowData(JSON.stringify({ version: 1, invoices: [invoice] }))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data.invoices).toEqual([invoice])
    expect(JSON.parse(serializeCashflowData(result.data)).invoices).toEqual([invoice])
  })

  it('neznámý stav faktury ohlásí s místem v souboru', () => {
    const result = parseCashflowData(JSON.stringify({ version: 1, invoices: [{ ...invoice, status: 'zaplatit' }] }))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors[0]).toMatch(/^Faktury › položka 1 › status:/)
  })
})
