import { describe, expect, it } from 'vitest'
import { readAirBankCsv, type BankFilePart } from './airbank.ts'
import { AIRBANK_HEADER, SAMPLE_CSV, SAMPLE_FILE, airbankLine } from './airbank.fixtures.ts'
import { applyImport, candidateAccounts, importedSummary, importStatus, matchAccount, previewPart, transactionId } from './importer.ts'
import { cashflowDataSchema, type Account } from './schema.ts'
import { STARTER_CATEGORIES } from './starter.ts'

const account = (id: string, extra: Partial<Account> = {}): Account => ({
  id,
  name: `Účet ${id}`,
  scope: 'osobni',
  kind: 'bezny',
  currency: 'CZK',
  balance: 0,
  updatedAt: null,
  ...extra,
})

const DAY = '2026-12-10'

const data = (accounts: Account[]) => cashflowDataSchema.parse({ version: 1, accounts, categories: STARTER_CATEGORIES })

function samplePart(): BankFilePart {
  const result = readAirBankCsv(SAMPLE_FILE, SAMPLE_CSV)
  if (!result.ok) throw new Error(result.error)
  return result.parts[0]
}

describe('přiřazení souboru k účtu', () => {
  it('podle čísla účtu (i zapsaného bez kódu banky)', () => {
    const d = data([account('a'), account('b', { accountNumber: '1234567895' })])
    expect(matchAccount(d, samplePart())?.id).toBe('b')
  })

  it('bez shody nabídne účty ve stejné měně, které ještě číslo nemají', () => {
    const d = data([
      account('bez-cisla'),
      account('jine-cislo', { accountNumber: '9999999999/3030' }),
      account('eur', { currency: 'EUR' }),
      account('hotovost', { kind: 'hotovost' }),
    ])
    expect(matchAccount(d, samplePart())).toBeUndefined()
    expect(candidateAccounts(d, samplePart()).map((a) => a.id)).toEqual(['bez-cisla'])
  })
})

describe('previewPart a applyImport', () => {
  it('převede platby na transakce: scope podle účtu, bankomat rovnou do Hotovosti', () => {
    const firm = account('firma', { scope: 'firma' })
    const preview = previewPart(data([firm]), samplePart(), firm)
    expect(preview).toMatchObject({ duplicates: 0, from: '2026-12-03', to: '2026-12-09' })
    expect(preview.fresh.map((t) => [t.date, t.amount, t.type, t.scope, t.category])).toEqual([
      ['2026-12-09', 15000, 'prijem', 'firma', undefined],
      ['2026-12-07', -199, 'vydaj', 'firma', undefined],
      ['2026-12-05', -1234.5, 'vydaj', 'firma', undefined],
      ['2026-12-03', -2050, 'vydaj', 'firma', 'hotovost'],
    ])
    expect(preview.fresh[0]).toMatchObject({ accountId: 'firma', currency: 'CZK', source: 'airbank-csv', importFile: SAMPLE_FILE, counterparty: 'Jan Testovací' })
  })

  it('stejný soubor nahraný dvakrát nic nezdvojí', () => {
    const a = account('a')
    const first = applyImport(data([a]), [{ part: samplePart(), account: a }], DAY)
    expect(first).toMatchObject({ added: 4, sorted: 1, duplicates: 0 })
    const second = applyImport(first.data, [{ part: samplePart(), account: a }], DAY)
    expect(second).toMatchObject({ added: 0, duplicates: 4 })
    expect(second.data.transactions).toHaveLength(4)
  })

  it('stejný soubor vybraný dvakrát najednou se taky nezdvojí', () => {
    const a = account('a')
    const result = applyImport(data([a]), [
      { part: samplePart(), account: a },
      { part: samplePart(), account: a },
    ], DAY)
    expect(result).toMatchObject({ added: 4, duplicates: 4 })
  })

  it('stejné referenční číslo na dvou účtech jsou dvě platby (převod mezi vlastními účty)', () => {
    const row = samplePart().rows[0]
    expect(transactionId('a', row)).not.toBe(transactionId('b', row))
    expect(transactionId('a', row)).toBe(transactionId('a', { ...row }))
  })

  it('účtu bez čísla doplní číslo ze souboru, jiná data nemění', () => {
    const a = account('a')
    const other = account('b')
    const before = data([a, other])
    const result = applyImport(before, [{ part: samplePart(), account: a }], DAY)
    expect(result.data.accounts).toEqual([{ ...a, accountNumber: '1234567895/3030' }, other])
    expect(before.accounts[0].accountNumber).toBeUndefined()
    expect(before.transactions).toHaveLength(0)
  })

  it('transakce ukládá od nejstarší', () => {
    const a = account('a')
    const { data: next } = applyImport(data([a]), [{ part: samplePart(), account: a }], DAY)
    expect(next.transactions.map((t) => t.date)).toEqual(['2026-12-03', '2026-12-05', '2026-12-07', '2026-12-09'])
  })

  it('zapamatuje si poslední import pro kartu na Přehledu', () => {
    const a = account('a')
    const { data: next } = applyImport(data([a]), [{ part: samplePart(), account: a }], DAY)
    expect(next.lastImport).toEqual({ date: DAY, added: 4, sorted: 1 })
  })
})

describe('importStatus', () => {
  it('bez importu nic, jinak poslední import, nejnovější platba a kolik čeká', () => {
    const a = account('a')
    expect(importStatus(data([a]))).toBeNull()
    const { data: next } = applyImport(data([a]), [{ part: samplePart(), account: a }], DAY)
    expect(importStatus(next)).toEqual({ last: { date: DAY, added: 4, sorted: 1 }, to: '2026-12-09', unsorted: 3 })
  })

  it('import z dřívějška bez záznamu o posledním importu', () => {
    const a = account('a')
    const { data: next } = applyImport(data([a]), [{ part: samplePart(), account: a }], DAY)
    delete next.lastImport
    expect(importStatus(next)).toEqual({ last: undefined, to: '2026-12-09', unsorted: 3 })
  })
})

describe('importedSummary', () => {
  it('po účtech: počet, poslední datum, kolik čeká na roztřídění; ruční zápisy nepočítá', () => {
    const a = account('a')
    const { data: next } = applyImport(data([a]), [{ part: samplePart(), account: a }], DAY)
    next.transactions.push({ id: 'r1', date: '2026-12-20', amount: -100, currency: 'CZK', accountId: 'a', scope: 'osobni', type: 'vydaj', source: 'rucne' })
    expect(importedSummary(next)).toEqual([{ account: next.accounts[0], count: 4, last: '2026-12-09', unsorted: 3 }])
  })
})

describe('kategorie z Air Bank', () => {
  it('platbu zařadí do kategorie se stejným názvem, pravidlo má přednost', () => {
    const line = (ref: string, counterparty: string, category: string) =>
      airbankLine({ 'Datum provedení': '08/12/2026', 'Kategorie plateb': category, 'Měna účtu': 'CZK', 'Částka v měně účtu': '-100,00', 'Název protistrany': counterparty, 'Referenční číslo': ref, 'Zaúčtováno': 'Ano' })
    const csv = [AIRBANK_HEADER, line('1', 'Fiktivní pekárna', 'jídlo'), line('2', 'Fiktivní kino', 'Neznámá skupina'), line('3', 'Fiktivní e-shop', 'Jídlo')].join('\n')
    const parsed = readAirBankCsv(SAMPLE_FILE, csv)
    if (!parsed.ok) throw new Error(parsed.error)
    const a = account('a')
    const d = { ...data([a]), rules: [{ id: 'r', field: 'protistrana' as const, contains: 'e-shop', category: 'darky', scope: 'osobni' as const, createdFrom: 'oprava' as const }] }
    const result = applyImport(d, [{ part: parsed.parts[0], account: a }], DAY)
    const byName = Object.fromEntries(result.data.transactions.map((t) => [t.counterparty, t.category]))
    expect(byName).toEqual({ 'Fiktivní pekárna': 'jidlo', 'Fiktivní kino': undefined, 'Fiktivní e-shop': 'darky' })
    expect(result.data.transactions[0].bankCategory).toBeDefined()
  })
})
