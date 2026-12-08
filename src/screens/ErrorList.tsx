export function ErrorList({ title, errors }: { title: string; errors: string[] }) {
  return (
    <div className="notice">
      <p className="warn">{title}</p>
      <ul>
        {errors.map((error, i) => (
          <li key={i}>{error}</li>
        ))}
      </ul>
    </div>
  )
}
