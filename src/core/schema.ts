// Schéma souboru cashflow-data.json (SPEC.md, sekce 3).
// Všechny objekty jsou „loose“: neznámá pole se při načtení zachovají a uloží zpět.
import { z } from 'zod'

z.config(z.locales.cs())

const scope = z.enum(['osobni', 'firma'])
const isoDateOrNull = z.string().nullable()

const envelope = z.looseObject({
  name: z.string(),
  percent: z.number(),
  reserveId: z.string(),
  note: z.string().optional(),
  categoryId: z.string().optional(), // platby v téhle kategorii rezervu snižují (core/envelopes.ts)
})

const settings = z.looseObject({
  baseCurrency: z.literal('CZK').default('CZK'),
  assumedReturn: z.number().default(0.07),
  vatRate: z.number().default(0.21),
  vatPayer: z.boolean().default(true),
  envelopes: z.array(envelope).default([]),
  // Kurzy (Kč za 1 EUR/USD): automaticky z ECB (core/market.ts), nebo ručně zadané. Datum kurzu.
  rates: z.record(z.string(), z.looseObject({ rate: z.number(), date: z.string(), source: z.enum(['rucne', 'ecb']).optional() })).optional(),
  // Od kterého DUZP se DPH z faktur přičítá do rezervy „DPH k odvodu“ (volí se při prvním importu faktur).
  vatReserveFrom: z.string().optional(),
  // Kdy se naposledy potvrdily počty kusů podle výpisu (core/investments.ts).
  quantitiesCheckedAt: z.string().optional(),
  // Od kdy se zaplacené faktury dělí do obálek (1. den měsíce, kdy vznikla první obálka).
  envelopesFrom: z.string().optional(),
  // Výdaje OSVČ pro odhad daně a odvodů (core/tax.ts): paušál 60 %, nebo skutečné náklady.
  taxMode: z.enum(['pausal60', 'skutecne']).default('pausal60'),
  // Daň z pasivního příjmu (dividendy, nájem) pro finanční svobodu. Úroky chodí už zdaněné.
  passiveTaxRate: z.number().default(0.15),
  // „Kategorie plateb“ z Air Bank → id kategorie, jen když se názvy liší (core/sorting.ts).
  airbankCategoryMap: z.record(z.string(), z.string()).default({}),
})

const account = z.looseObject({
  id: z.string(),
  name: z.string(),
  scope,
  kind: z.enum(['bezny', 'sporici', 'investicni', 'hotovost']),
  currency: z.enum(['CZK', 'EUR', 'USD']),
  balance: z.number(),
  accountNumber: z.string().optional(),
  updatedAt: isoDateOrNull,
})

const asset = z.looseObject({
  id: z.string(),
  name: z.string(),
  group: z.enum(['nosi', 'roste', 'bere']),
  class: z.enum(['akcie', 'krypto', 'kov', 'mince', 'penzijni', 'nemovitost', 'auto', 'pohledavka', 'jine']),
  quantity: z.number().optional(),
  unit: z.string().optional(),
  ticker: z.string().optional(),
  currency: z.string(),
  purchaseValue: z.number().optional(),
  purchaseCurrency: z.string().optional(),
  currentValue: z.number(),
  metalValue: z.number().optional(),
  premium: z.number().optional(),
  monthlyCashflow: z.number(),
  liquid: z.boolean(),
  priceSource: z.enum(['rucne', 'auto']),
  updatedAt: isoDateOrNull,
  note: z.string().optional(),
  link: z.string().optional(),
  // Odpočet od základu daně (core/deductions.ts) a komu příspěvky chodí (číslo účtu nebo název).
  taxDeduction: z.enum(['penzijni_dip_zivotni']).optional(),
  contributionMatch: z.string().optional(),
  // Nákupy akcií a ETF kvůli časovému testu (core/timetest.ts): datum, kusy, cena za kus v Kč.
  lots: z.array(z.looseObject({ date: z.string(), quantity: z.number(), price: z.number() })).optional(),
})

const liability = z.looseObject({
  id: z.string(),
  name: z.string(),
  principal: z.number(),
  monthlyPayment: z.number(),
  interestRate: z.number().optional(),
  linkedAssetId: z.string().optional(),
  note: z.string().optional(),
})

const reserve = z.looseObject({
  id: z.string(),
  name: z.string(),
  scope,
  amount: z.number(),
  note: z.string().optional(),
})

const recurring = z.looseObject({
  id: z.string(),
  name: z.string(),
  amount: z.number(),
  frequency: z.enum(['mesicne', 'rocne', 'ctvrtletne', 'tydne']),
  nextDate: isoDateOrNull.optional(),
  category: z.string(),
  scope,
  isSubscription: z.boolean(),
  source: z.enum(['rucne', 'detekovano']),
  active: z.boolean(),
  note: z.string().optional(),
})

const category = z.looseObject({
  id: z.string(),
  name: z.string(),
  kind: z.enum(['vydaj', 'prijem', 'prevod', 'rezerva']),
  scope,
  passive: z.boolean().optional(),
})

const transaction = z.looseObject({
  id: z.string(),
  date: z.string(),
  amount: z.number(),
  currency: z.string(),
  accountId: z.string(),
  counterparty: z.string().optional(),
  counterpartyAccount: z.string().optional(),
  message: z.string().optional(),
  category: z.string().optional(),
  scope,
  type: z.enum(['vydaj', 'prijem', 'prevod']),
  source: z.enum(['airbank-csv', 'rucne', 'hotovost-dorovnani']),
  importFile: z.string().optional(),
  variableSymbol: z.string().optional(),
  bankCategory: z.string().optional(), // „Kategorie plateb“ z Air Bank (core/sorting.ts)
  vatReserved: z.number().optional(), // jen ze starší verze: kolik platba DPH snížila rezervu (core/invoices.ts ho smaže)
  reserveDeducted: z.looseObject({ reserveId: z.string(), amount: z.number() }).optional(), // o kolik platba snížila rezervu (core/envelopes.ts)
})

// Vystavená faktura (SPEC.md, sekce 6 – Vystavené faktury z Fakturoidu). Aplikace faktury nevystavuje, jen eviduje.
const invoice = z.looseObject({
  id: z.string(), // např. "fakturoid:<číslo faktury>"
  number: z.string(),
  variableSymbol: z.string().optional(),
  client: z.string(),
  issuedOn: z.string(), // datum vystavení
  taxableDate: z.string(), // DUZP
  dueOn: z.string(), // splatnost
  subtotal: z.number(), // bez DPH
  vat: z.number(),
  total: z.number(),
  currency: z.string(),
  status: z.enum(['ceka', 'zaplaceno', 'stornovano']), // „po splatnosti“ se dopočítá z dueOn
  paidOn: z.string().nullable().optional(),
  paymentTransactionId: z.string().nullable().optional(),
  source: z.enum(['fakturoid-csv', 'rucne']),
  exchangeRate: z.number().optional(), // kurz z faktury v cizí měně (Kč za 1 jednotku)
  vatReserved: z.number().optional(), // kolik DPH z faktury už je v rezervě (core/invoices.ts)
  envelopesAdded: z.record(z.string(), z.number()).optional(), // kolik z platby šlo do obálek (core/envelopes.ts)
})

// Přijatý doklad (náklad) z Fakturoidu. Jen kvůli odpočtu DPH v rezervě (core/invoices.ts),
// platby za náklady má aplikace z výpisu.
const expense = z.looseObject({
  id: z.string(), // "fakturoid-naklad:<Id z Fakturoidu>"
  number: z.string(),
  supplier: z.string(),
  issuedOn: z.string(),
  taxableDate: z.string(), // DUZP
  total: z.number(),
  vat: z.number(), // DPH k odpočtu; 0 u daňově neuznatelných a u přenesené daňové povinnosti
  currency: z.string(),
  exchangeRate: z.number().optional(), // kurz z dokladu v cizí měně (Kč za 1 jednotku)
  source: z.enum(['fakturoid-csv']),
  vatReserved: z.number().optional(), // o kolik doklad už snížil rezervu DPH (záporné číslo)
})

const snapshot = z.looseObject({
  month: z.string(),
  netWorth: z.number(),
  freeCashflow: z.number(),
  freedomPct: z.number(),
  reserveMonths: z.number(),
})

export const cashflowDataSchema = z.looseObject({
  version: z.literal(1),
  meta: z.looseObject({ source: z.string().optional(), note: z.string().optional() }).optional(),
  // Chybějící části se doplní prázdné, aby šel načíst i neúplný soubor.
  settings: settings.prefault({}),
  accounts: z.array(account).default([]),
  assets: z.array(asset).default([]),
  liabilities: z.array(liability).default([]),
  reserves: z.array(reserve).default([]),
  recurring: z.array(recurring).default([]),
  categories: z.array(category).default([]),
  budgets: z.record(z.string(), z.number()).default({}),
  transactions: z.array(transaction).default([]),
  invoices: z.array(invoice).default([]),
  expenses: z.array(expense).default([]),
  snapshots: z.array(snapshot).default([]),
  // Poslední import pro kartu na Přehledu (SPEC.md, sekce 5.1): kdy, kolik nových plateb, kolik se zařadilo samo.
  lastImport: z.looseObject({ date: z.string(), added: z.number(), sorted: z.number() }).optional(),
  // Opakované platby z výpisu, které uživatel skryl („pohled|protistrana“, viz core/detection.ts).
  dismissedRecurring: z.array(z.string()).optional(),
})

export type CashflowData = z.infer<typeof cashflowDataSchema>
export type Scope = z.infer<typeof scope>
export type Account = z.infer<typeof account>
export type Asset = z.infer<typeof asset>
export type Liability = z.infer<typeof liability>
export type Reserve = z.infer<typeof reserve>
export type Envelope = z.infer<typeof envelope>
export type Recurring = z.infer<typeof recurring>
export type Category = z.infer<typeof category>
export type Transaction = z.infer<typeof transaction>
export type Invoice = z.infer<typeof invoice>
export type Expense = z.infer<typeof expense>
export type Snapshot = z.infer<typeof snapshot>

export type ParseResult = { ok: true; data: CashflowData } | { ok: false; errors: string[] }

const SECTION_NAMES: Record<string, string> = {
  version: 'Verze',
  meta: 'Meta',
  settings: 'Nastavení',
  accounts: 'Účty',
  assets: 'Aktiva',
  liabilities: 'Závazky',
  reserves: 'Rezervy',
  recurring: 'Pravidelné platby',
  categories: 'Kategorie',
  budgets: 'Rozpočty',
  transactions: 'Transakce',
  invoices: 'Faktury',
  expenses: 'Náklady',
  snapshots: 'Snímky',
}

/** Cesta k chybě v čitelné podobě, např. „Účty › položka 3 › balance“. */
export function describePath(path: readonly PropertyKey[]): string {
  if (path.length === 0) return 'Soubor'
  return path
    .map((part, i) => {
      if (typeof part === 'number') return `položka ${part + 1}`
      const name = String(part)
      return i === 0 ? (SECTION_NAMES[name] ?? name) : name
    })
    .join(' › ')
}

const MAX_ERRORS = 10

// „Neplatný vstup: očekáváno číslo, obdrženo undefined“ → „chybí povinná hodnota (číslo)“
function friendlyMessage(message: string): string {
  const missing = /^Neplatný vstup: očekáváno (.+), obdrženo undefined$/.exec(message)
  return missing ? `chybí povinná hodnota (${missing[1]})` : message
}

/** Ověří text souboru. Vrací data, nebo srozumitelný seznam chyb v češtině. */
export function parseCashflowData(text: string): ParseResult {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    return { ok: false, errors: ['Soubor není platný JSON.'] }
  }
  const result = cashflowDataSchema.safeParse(json)
  if (result.success) {
    // Pravidla třídění aplikace už nemá (kategorie se zadávají v Air Bank), ze starších dat pryč.
    const data = { ...result.data }
    delete (data as Record<string, unknown>).rules
    return { ok: true, data }
  }
  const errors = result.error.issues.map((issue) => `${describePath(issue.path)}: ${friendlyMessage(issue.message)}`)
  if (errors.length > MAX_ERRORS) {
    const rest = errors.length - MAX_ERRORS
    return { ok: false, errors: [...errors.slice(0, MAX_ERRORS), `…a dalších ${rest} chyb.`] }
  }
  return { ok: false, errors }
}

export function serializeCashflowData(data: CashflowData): string {
  return JSON.stringify(data, null, 2) + '\n'
}
