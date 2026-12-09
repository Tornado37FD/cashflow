import { describe, expect, it } from 'vitest'
import {
  accountNumberFromFileName,
  decodeText,
  detectDelimiter,
  parseBankAmount,
  parseBankDate,
  parseCsv,
  readAirBankCsv,
  sameAccountNumber,
} from './airbank.ts'
import { AIRBANK_HEADER, airbankLine, SAMPLE_CSV, SAMPLE_FILE } from './airbank.fixtures.ts'


describe('parseCsv', () => {
  it('zvládne uvozovky, "" uvnitř hodnoty, středník v hodnotě i prázdné buňky', () => {
    expect(parseCsv('"a";"b ""c""";;"d;e"\r\n"1";;"2";"3"\r\n', ';')).toEqual([
      ['a', 'b "c"', '', 'd;e'],
      ['1', '', '2', '3'],
    ])
  })

  it('zalomení řádku v hodnotě nerozdělí řádek a prázdné řádky vynechá', () => {
    expect(parseCsv('a,"x\ny"\n\nb,c', ',')).toEqual([
      ['a', 'x\ny'],
      ['b', 'c'],
    ])
  })

  it('detectDelimiter pozná středník i čárku podle hlavičky', () => {
    expect(detectDelimiter(AIRBANK_HEADER)).toBe(';')
    expect(detectDelimiter('"Datum","Částka"\n"1;2","3"')).toBe(',')
  })
})

describe('formáty z výpisu', () => {
  it('parseBankDate: den/měsíc/rok i další české zápisy', () => {
    expect(parseBankDate('09/12/2026')).toBe('2026-12-09')
    expect(parseBankDate('07/12/2026 00:00:00')).toBe('2026-12-07')
    expect(parseBankDate('9. 1. 2027')).toBe('2027-01-09')
    expect(parseBankDate('2026-12-09')).toBe('2026-12-09')
    expect(parseBankDate('12/31/2026')).toBeNull()
    expect(parseBankDate('')).toBeNull()
  })

  it('parseBankAmount: desetinná čárka, mezery, tečky po tisících', () => {
    expect(parseBankAmount('15000,00')).toBe(15000)
    expect(parseBankAmount('-212,00')).toBe(-212)
    expect(parseBankAmount('1 234,50')).toBe(1234.5)
    expect(parseBankAmount('-1.234,50')).toBe(-1234.5)
    expect(parseBankAmount('15000.00')).toBe(15000)
    expect(parseBankAmount('')).toBe(0)
    expect(parseBankAmount('abc')).toBeNull()
  })

  it('číslo účtu z názvu souboru', () => {
    expect(accountNumberFromFileName(SAMPLE_FILE)).toBe('1234567895/3030')
    expect(accountNumberFromFileName('vypis.csv')).toBeUndefined()
  })

  it('sameAccountNumber ignoruje mezery, úvodní nuly a chybějící kód banky', () => {
    expect(sameAccountNumber('1234567895/3030', ' 1234567895 / 3030')).toBe(true)
    expect(sameAccountNumber('000000-1234567895/3030', '1234567895/3030')).toBe(true)
    expect(sameAccountNumber('1234567895', '1234567895/3030')).toBe(true)
    expect(sameAccountNumber('1234567895/3030', '1234567895/0100')).toBe(false)
    expect(sameAccountNumber('123-4567890123/0100', '4567890123/0100')).toBe(false)
    expect(sameAccountNumber(undefined, '1234567895/3030')).toBe(false)
  })

  it('decodeText čte UTF-8 i windows-1250', () => {
    expect(decodeText(new TextEncoder().encode('Částka'))).toBe('Částka')
    // „Částka“ ve windows-1250: Č = 0xC8, á = 0xE1
    expect(decodeText(new Uint8Array([0xc8, 0xe1, 0x73, 0x74, 0x6b, 0x61]))).toBe('Částka')
  })
})

describe('readAirBankCsv', () => {
  it('přečte vzorový export: účet z názvu souboru, nezaúčtované přeskočí', () => {
    const result = readAirBankCsv(SAMPLE_FILE, SAMPLE_CSV)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.parts).toHaveLength(1)
    const [part] = result.parts
    expect(part).toMatchObject({ fileName: SAMPLE_FILE, accountNumber: '1234567895/3030', currency: 'CZK', pending: 1 })
    expect(part.rows).toHaveLength(4)
  })

  it('protistranu bere z obchodního místa, jména, nebo názvu příkazu (místo čísla účtu)', () => {
    const result = readAirBankCsv(SAMPLE_FILE, SAMPLE_CSV)
    if (!result.ok) throw new Error(result.error)
    const [incoming, order, card, atm] = result.parts[0].rows
    expect(incoming).toMatchObject({ date: '2026-12-09', amount: 15000, counterparty: 'Jan Testovací', counterpartyAccount: '1111111111/3030', reference: '900000000001' })
    expect(order).toMatchObject({ amount: -199, counterparty: 'Filmy měsíčně', counterpartyAccount: '123-4567890123/0100', message: 'Streamovací služba', paymentType: 'Trvalý příkaz' })
    expect(card).toMatchObject({ amount: -1234.5, counterparty: 'FIKTIVNI POTRAVINY PRAHA' })
    expect(card.message).toBeUndefined()
    // poplatek se přičte k výdaji
    expect(atm).toMatchObject({ amount: -2050, paymentType: 'Výběr z bankomatu' })
    expect(atm.counterparty).toBeUndefined()
  })

  it('soubor se sloupcem s číslem účtu rozdělí po účtech', () => {
    const csv = ['"Datum provedení";"Číslo účtu";"Měna účtu";"Částka v měně účtu"', '"01/12/2026";"1111111111/3030";"CZK";"-10,00"', '"02/12/2026";"2222222222/3030";"EUR";"5,00"', '"03/12/2026";"1111111111/3030";"CZK";"-20,00"'].join('\n')
    const result = readAirBankCsv('vypis.csv', csv)
    if (!result.ok) throw new Error(result.error)
    expect(result.parts.map((p) => [p.accountNumber, p.currency, p.rows.length])).toEqual([
      ['1111111111/3030', 'CZK', 2],
      ['2222222222/3030', 'EUR', 1],
    ])
  })

  it('jiný soubor nebo poškozený řádek ohlásí srozumitelně', () => {
    expect(readAirBankCsv('x.csv', '')).toEqual({ ok: false, error: 'Soubor je prázdný.' })
    expect(readAirBankCsv('x.csv', 'Jméno;Příjmení\nJan;Novák')).toMatchObject({ ok: false, error: expect.stringContaining('nevypadá jako export z Air Bank') })
    expect(readAirBankCsv('x.csv', '"Datum provedení";"Částka v měně účtu"\n"zítra";"10"')).toEqual({ ok: false, error: 'Řádek 2: nerozumím datu „zítra“.' })
  })

  it('soubor jen s hlavičkou = žádné platby', () => {
    const result = readAirBankCsv(SAMPLE_FILE, AIRBANK_HEADER)
    expect(result).toEqual({ ok: true, parts: [{ fileName: SAMPLE_FILE, accountNumber: '1234567895/3030', currency: 'CZK', rows: [], pending: 0 }] })
  })
})

describe('variabilní symbol', () => {
  it('načte se kvůli párování s fakturami', () => {
    const csv = [
      AIRBANK_HEADER,
      airbankLine({ 'Datum provedení': '12/12/2026', 'Měna účtu': 'CZK', 'Částka v měně účtu': '12100,00', 'Název protistrany': 'Fiktivní odběratel s.r.o.', 'Variabilní symbol': '2026101', 'Zaúčtováno': 'Ano' }),
    ].join(String.fromCharCode(10))
    const result = readAirBankCsv(SAMPLE_FILE, csv)
    if (!result.ok) throw new Error(result.error)
    expect(result.parts[0].rows[0]).toMatchObject({ amount: 12100, variableSymbol: '2026101' })
  })
})
