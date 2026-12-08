import { formatCzk } from './core/format.ts'

// Dočasná úvodní obrazovka – ověří build, PWA, písma a barvy. Nahradí ji Přehled ve fázi 1.
export default function App() {
  return (
    <main className="app">
      <h1>Cashflow</h1>
      <section className="card">
        <p className="muted">Projekt je založený. Fáze 1 se připravuje.</p>
        <p className="num">
          <span className="plus">{formatCzk(12500)}</span>
          {' · '}
          <span className="minus">{formatCzk(-3490)}</span>
        </p>
      </section>
    </main>
  )
}
