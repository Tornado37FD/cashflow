export function ComingSoon({ title, step }: { title: string; step: number }) {
  return (
    <section className="card stack">
      <h2>{title}</h2>
      <p className="muted">Tahle obrazovka přijde v kroku {step} fáze 1.</p>
    </section>
  )
}
