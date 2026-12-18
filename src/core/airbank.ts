// Čtení CSV exportu z Air Bank (SPEC.md, sekce 6). Čisté funkce bez UI.
//
// Export z Historie plateb: oddělovač „;“ (jde přepnout na „,“), hodnoty v uvozovkách,
// datum 09/12/2026, částka „-212,00“. Číslo vlastního účtu v souboru není, je jen v názvu
// souboru (airbank_1234567895_2026-12-09_10-01.csv). Jeden soubor = jeden účet.

/** Jedna platba z výpisu. Částka je v měně účtu, se znaménkem a včetně poplatku. */
export type BankRow = {
  date: string // RRRR-MM-DD
  amount: number
  currency: string
  counterparty?: string // obchodník, jméno protistrany nebo název příkazu
  counterpartyAccount?: string
  message?: string
  paymentType?: string // „Platba kartou“, „Trvalý příkaz“, „Výběr z bankomatu“…
  reference?: string // referenční číslo banky, kvůli deduplikaci
  variableSymbol?: string // kvůli párování s vystavenými fakturami
  bankCategory?: string // „Kategorie plateb“ z Air Bank, třídí se podle ní (core/sorting.ts)
  accountNumber?: string // vlastní účet, jen když ho soubor obsahuje (soubor s víc účty)
}

/** Část souboru patřící k jednomu účtu. */
export type BankFilePart = {
  fileName: string
  accountNumber?: string // „1234567895/3030“, z názvu souboru nebo ze sloupce
  currency: string
  rows: BankRow[]
  pending: number // nezaúčtované platby, přeskočené (načtou se při dalším importu)
}

export type BankFileResult = { ok: true; parts: BankFilePart[] } | { ok: false; error: string }

const AIRBANK_CODE = '3030'

/**
 * Text souboru z bajtů. Air Bank nabízí UTF-8 i windows-1250; co není platné UTF-8,
 * čte se jako windows-1250.
 */
export function decodeText(bytes: ArrayBuffer | Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1250').decode(bytes)
  }
}

/** Rozdělí CSV na řádky a buňky. Zvládne uvozovky, "" uvnitř hodnoty i zalomení řádku v hodnotě. */
export function parseCsv(text: string, delimiter: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"'
        i++
      } else if (ch === '"') {
        quoted = false
      } else {
        cell += ch
      }
    } else if (ch === '"') {
      quoted = true
    } else if (ch === delimiter) {
      row.push(cell)
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else {
      cell += ch
    }
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell)
    rows.push(row)
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''))
}

/** Oddělovač podle hlavičky: středník, nebo čárka. */
export function detectDelimiter(text: string): string {
  const header = text.slice(0, text.search(/\r?\n|$/))
  const count = (ch: string) => header.split(ch).length - 1
  return count(';') >= count(',') ? ';' : ','
}

const normalize = (s: string) =>
  s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim()

/**
 * Datum z výpisu → 'RRRR-MM-DD'. Air Bank píše 09/12/2026 (den/měsíc/rok), zvládne i
 * 9. 12. 2026, 09.12.2026 a 2026-12-09. Čas za datem se ignoruje. Nesmysl → null.
 */
export function parseBankDate(text: string): string | null {
  const s = text.trim()
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s)
  const czech = /^(\d{1,2})\s*[./]\s*(\d{1,2})\s*[./]\s*(\d{4})/.exec(s)
  const [y, m, d] = iso ? [iso[1], iso[2], iso[3]] : czech ? [czech[3], czech[2], czech[1]] : []
  if (!y || !m || !d) return null
  const month = Number(m)
  const day = Number(d)
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`
}

/**
 * Částka z výpisu: „-212,00“, „1 234,50“, „1.234,50“, „15000.00“ → číslo. Prázdné → 0, nesmysl → null.
 */
export function parseBankAmount(text: string): number | null {
  let s = text.replace(/[\s  ]/g, '')
  if (s === '') return 0
  if (s.includes(',') && s.includes('.')) s = s.replace(/\./g, '').replace(',', '.')
  else s = s.replace(',', '.')
  if (!/^[-+]?\d+(\.\d+)?$/.test(s)) return null
  return Number(s)
}

/** Číslo vlastního účtu z názvu souboru airbank_1234567895_2026-12-09_10-01.csv → „1234567895/3030“. */
export function accountNumberFromFileName(fileName: string): string | undefined {
  const match = /airbank_(\d{2,10}(?:-\d{2,10})?)_/i.exec(fileName)
  return match ? `${match[1]}/${AIRBANK_CODE}` : undefined
}

/**
 * Stejný účet? Ignoruje mezery, úvodní nuly a chybějící kód banky
 * („000-1234567895/3030“ = „1234567895/3030“ = „1234567895“).
 */
export function sameAccountNumber(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false
  const split = (s: string) => {
    const [number = '', bank = ''] = s.replace(/\s/g, '').split('/')
    const [prefix, base] = number.includes('-') ? number.split('-') : ['', number]
    return { number: `${Number(prefix) || ''}-${base.replace(/^0+/, '')}`, bank }
  }
  const x = split(a)
  const y = split(b)
  return x.number === y.number && (!x.bank || !y.bank || x.bank === y.bank)
}

// Sloupce, které import používá. Hledá se podle názvu bez diakritiky, pořadí nehraje roli.
const COLUMNS = {
  date: ['datum provedeni', 'datum zauctovani', 'datum'],
  amount: ['castka v mene uctu', 'castka'],
  currency: ['mena uctu', 'mena'],
  fee: ['poplatek v mene uctu'],
  paymentType: ['typ uhrady'],
  bankCategory: ['kategorie plateb'],
  counterpartyName: ['nazev protistrany'],
  counterpartyAccount: ['cislo uctu protistrany'],
  counterpartyAccountName: ['nazev uctu protistrany'],
  messageForRecipient: ['zprava pro prijemce'],
  paymentNote: ['poznamka k uhrade'],
  noteForMe: ['poznamka pro mne'],
  merchant: ['obchodni misto'],
  orderName: ['pojmenovani prikazu'],
  reference: ['referencni cislo'],
  variableSymbol: ['variabilni symbol'],
  posted: ['zauctovano'],
  accountNumber: ['cislo uctu'],
} as const

type Column = keyof typeof COLUMNS

/** Vypadá text jako číslo účtu (u trvalých příkazů je místo jména protistrany)? */
const looksLikeAccount = (s: string) => /^[\d\s-]+(\/\d{4})?$/.test(s.trim())

const unique = (values: (string | undefined)[]) => {
  const seen = new Set<string>()
  return values.filter((v): v is string => {
    if (!v) return false
    const key = normalize(v)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** Přečte CSV export z Air Bank. Vrací platby rozdělené po účtech, nebo srozumitelnou chybu. */
export function readAirBankCsv(fileName: string, text: string): BankFileResult {
  const clean = text.replace(/^﻿/, '')
  const table = parseCsv(clean, detectDelimiter(clean))
  const [header, ...lines] = table
  if (!header) return { ok: false, error: 'Soubor je prázdný.' }

  const names = header.map(normalize)
  const index = {} as Record<Column, number>
  for (const [key, candidates] of Object.entries(COLUMNS) as [Column, readonly string[]][]) {
    index[key] = candidates.map((c) => names.indexOf(c)).find((i) => i >= 0) ?? -1
  }
  if (index.date < 0 || index.amount < 0) {
    return { ok: false, error: 'Tohle nevypadá jako export z Air Bank: chybí sloupec „Datum provedení“ nebo „Částka v měně účtu“.' }
  }

  const fileAccount = accountNumberFromFileName(fileName)
  const parts = new Map<string, BankFilePart>()
  const partFor = (accountNumber: string | undefined, currency: string) => {
    const key = `${accountNumber ?? ''}|${currency}`
    let part = parts.get(key)
    if (!part) {
      part = { fileName, accountNumber, currency, rows: [], pending: 0 }
      parts.set(key, part)
    }
    return part
  }

  for (const [i, cells] of lines.entries()) {
    const get = (key: Column) => (index[key] >= 0 ? (cells[index[key]] ?? '').trim() : '')
    const lineNo = i + 2
    const currency = get('currency').toUpperCase() || 'CZK'
    const accountNumber = get('accountNumber') || fileAccount
    const part = partFor(accountNumber, currency)

    // Nezaúčtované (rezervace z karty) se ještě můžou změnit – načtou se příště.
    const posted = get('posted')
    if (posted && normalize(posted) !== 'ano') {
      part.pending++
      continue
    }

    const date = parseBankDate(get('date'))
    const amount = parseBankAmount(get('amount'))
    const fee = parseBankAmount(get('fee'))
    if (!date) return { ok: false, error: `Řádek ${lineNo}: nerozumím datu „${get('date')}“.` }
    if (amount === null) return { ok: false, error: `Řádek ${lineNo}: nerozumím částce „${get('amount')}“.` }

    const name = get('counterpartyName')
    const accountName = get('counterpartyAccountName')
    const orderName = get('orderName')
    const counterparty =
      get('merchant') || (name && !looksLikeAccount(name) ? name : '') || (accountName && !looksLikeAccount(accountName) ? accountName : '') || orderName
    const message = unique([get('messageForRecipient'), get('paymentNote'), get('noteForMe'), orderName !== counterparty ? orderName : undefined]).join(' · ')

    const row: BankRow = {
      date,
      // Poplatek je ve zvláštním sloupci; vždy ubírá peníze.
      amount: Math.round((amount - Math.abs(fee ?? 0)) * 100) / 100,
      currency,
    }
    if (counterparty) row.counterparty = counterparty
    if (get('counterpartyAccount')) row.counterpartyAccount = get('counterpartyAccount')
    if (message) row.message = message
    if (get('paymentType')) row.paymentType = get('paymentType')
    if (get('reference')) row.reference = get('reference')
    if (get('variableSymbol')) row.variableSymbol = get('variableSymbol')
    if (get('bankCategory')) row.bankCategory = get('bankCategory')
    if (accountNumber) row.accountNumber = accountNumber
    part.rows.push(row)
  }

  if (parts.size === 0) partFor(fileAccount, 'CZK')
  return { ok: true, parts: [...parts.values()] }
}
