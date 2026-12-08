import { useRef, useState, type ChangeEvent } from 'react'
import { ErrorList } from './ErrorList.tsx'

type Props = {
  createEmpty: () => Promise<void>
  createFromFile: (text: string) => Promise<string[] | null>
}

// První spuštění: v OneDrivu ještě není cashflow-data.json (SPEC.md, sekce 8).
export function FirstRun({ createEmpty, createFromFile }: Props) {
  const fileInput = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<string[] | null>(null)

  const run = async (action: () => Promise<string[] | null | void>) => {
    setBusy(true)
    setErrors(null)
    try {
      const result = await action()
      if (result) setErrors(result)
    } catch (error) {
      setErrors([error instanceof Error ? error.message : 'Uložení se nepovedlo.'])
    } finally {
      setBusy(false)
    }
  }

  const onFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = '' // stejný soubor půjde vybrat znovu
    if (file) void run(async () => createFromFile(await file.text()))
  }

  return (
    <section className="card stack">
      <h2>Vítej v Cashflow</h2>
      <p className="muted">
        V OneDrivu zatím nejsou žádná data. Uloží se do složky Aplikace/Cashflow (v anglickém OneDrivu Apps/Cashflow).
      </p>
      <button className="btn btn-primary" disabled={busy} onClick={() => fileInput.current?.click()}>
        Nahrát startovní data
      </button>
      <button className="btn btn-ghost" disabled={busy} onClick={() => void run(createEmpty)}>
        Začít s prázdnými daty
      </button>
      <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={onFile} />
      {busy && <p className="muted">Ukládám do OneDrivu…</p>}
      {errors && <ErrorList title="Soubor nejde použít:" errors={errors} />}
    </section>
  )
}
