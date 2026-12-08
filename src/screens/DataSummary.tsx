import type { CashflowData } from '../core/schema.ts'

const dateTime = new Intl.DateTimeFormat('cs-CZ', { dateStyle: 'medium', timeStyle: 'short' })

type Props = { data: CashflowData; origin: 'onedrive' | 'cache'; cachedAt?: string; signedIn: boolean }

// Dočasná obrazovka pro krok 5: ukáže, že se data načetla. Částky ukáže až Přehled (krok 8).
export function DataSummary({ data, origin, cachedAt, signedIn }: Props) {
  const rows: [string, number][] = [
    ['Účty', data.accounts.length],
    ['Aktiva', data.assets.length],
    ['Závazky', data.liabilities.length],
    ['Rezervy', data.reserves.length],
    ['Pravidelné platby', data.recurring.length],
    ['Kategorie', data.categories.length],
    ['Pravidla třídění', data.rules.length],
    ['Transakce', data.transactions.length],
  ]

  return (
    <>
      {origin === 'cache' && (
        <p className="notice warn">
          {signedIn ? 'Bez spojení s OneDrivem' : 'Nejsi přihlášený'} – zobrazuji uloženou kopii
          {cachedAt ? ` z ${dateTime.format(new Date(cachedAt))}` : ''}. Změny teď nejdou uložit.
        </p>
      )}
      <section className="card stack">
        <p className={origin === 'onedrive' ? 'plus' : 'muted'}>
          {origin === 'onedrive' ? '✓ Data načtena z OneDrivu' : 'Data z lokální kopie'}
        </p>
        <dl className="summary num">
          {rows.map(([label, count]) => (
            <div key={label}>
              <dt className="muted">{label}</dt>
              <dd>{count}</dd>
            </div>
          ))}
        </dl>
        <p className="muted">Další krok: výpočty a Přehled.</p>
      </section>
    </>
  )
}
