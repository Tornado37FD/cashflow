// Sdílené stavební kameny obrazovek: vysouvací panel, přepínač, políčka, řádky seznamu.
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { maskDate } from '../core/format.ts'
import type { CashflowData } from '../core/schema.ts'

/** Uloží nová data. Konflikt s jiným zařízením řeší App dialogem, jiné chyby se vyhodí. */
export type Commit = (next: CashflowData) => Promise<void>

/**
 * Panel vysunutý zespodu (nebo dialog uprostřed). Používá nativní <dialog>,
 * takže ho zavře i Esc a systémové gesto Zpět na Androidu.
 */
export function Sheet({ title, onClose, children, center = false }: { title: string; onClose: () => void; children: ReactNode; center?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (!dialog.open) dialog.showModal()
    // Klávesnice se má otevřít jen tam, kde to dává smysl (částka v kalkulačce, rychlé zadání).
    dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    return () => dialog.close()
  }, [])

  return (
    <dialog
      ref={ref}
      className={center ? 'dialog' : 'sheet'}
      aria-labelledby={titleId}
      // Událost close přijde i po zavření z kódu – reagovat jen, když je opravdu zavřený.
      onClose={(event) => {
        if (!event.currentTarget.open) onClose()
      }}
    >
      <div className="sheet-inner">
        <div className="sheet-head">
          <h2 id={titleId}>{title}</h2>
          {!center && (
            <button type="button" className="icon-btn" aria-label="Zavřít" onClick={() => ref.current?.close()}>
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                <path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
            </button>
          )}
        </div>
        {children}
      </div>
    </dialog>
  )
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : 'Uložení se nepovedlo. Zkus to znovu.')

/**
 * Formulář v panelu: Uložit, případně Smazat (na dvě klepnutí). onSubmit vyhodí Error
 * s textem pro uživatele, když něco chybí.
 */
export function FormSheet(props: {
  title: string
  onClose: () => void
  onSubmit: () => Promise<void>
  onDelete?: () => Promise<void>
  submitLabel?: string
  children: ReactNode
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await action()
      props.onClose()
    } catch (e) {
      setError(errorText(e))
      setBusy(false)
    }
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    void run(props.onSubmit)
  }

  return (
    <Sheet title={props.title} onClose={props.onClose}>
      <form className="stack" onSubmit={submit} noValidate>
        {props.children}
        {error && <p className="warn">{error}</p>}
        <div className="form-actions">
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Ukládám…' : (props.submitLabel ?? 'Uložit')}
          </button>
          {props.onDelete && <ConfirmButton disabled={busy} onConfirm={() => void run(props.onDelete!)} />}
        </div>
      </form>
    </Sheet>
  )
}

/** Mazání na dvě klepnutí: „Smazat“ → „Opravdu smazat?“. */
export function ConfirmButton({ onConfirm, disabled, small = false }: { onConfirm: () => void; disabled?: boolean; small?: boolean }) {
  const [armed, setArmed] = useState(false)
  return (
    <button
      type="button"
      className={small ? 'btn-link minus' : 'btn btn-danger'}
      disabled={disabled}
      onClick={() => (armed ? onConfirm() : setArmed(true))}
      onBlur={() => setArmed(false)}
    >
      {armed ? 'Opravdu smazat?' : 'Smazat'}
    </button>
  )
}

export type Option<T extends string> = { id: T; label: string }

/** Přepínač z několika tlačítek (Osobní / Firma / Vše apod.). */
export function Segmented<T extends string>({ options, value, onChange, label }: { options: Option<T>[]; value: T; onChange: (value: T) => void; label: string }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={value === o.id} className={value === o.id ? 'active' : ''} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** Políčko s popiskem (input, select). */
export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </label>
  )
}

/** Skupina bez <label> (pro přepínače z tlačítek). */
/** Datum dd/mm/rrrr: na mobilu číselná klávesnice, lomítka se doplní sama. */
export function DateInput({ value, onChange }: { value: string; onChange: (text: string) => void }) {
  return <input className="input num" inputMode="numeric" placeholder="dd/mm/rrrr" maxLength={10} value={value} onChange={(e) => onChange(maskDate(e.target.value))} />
}

export function FieldGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      {children}
    </div>
  )
}

export function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  )
}

/** Řádek seznamu: vlevo název a popisek, vpravo částka. S onClick je to tlačítko (úprava). */
export function Row(props: { title: ReactNode; sub?: ReactNode; value?: ReactNode; valueClass?: string; valueSub?: ReactNode; nested?: boolean; dim?: boolean; onClick?: () => void }) {
  const className = ['row', props.nested && 'row-nested', props.dim && 'row-dim'].filter(Boolean).join(' ')
  const content = (
    <>
      <span className="row-main">
        <span className="row-title">{props.title}</span>
        {props.sub && <span className="row-sub">{props.sub}</span>}
      </span>
      {(props.value !== undefined || props.valueSub) && (
        <span className="row-side num">
          {props.value !== undefined && <span className={props.valueClass}>{props.value}</span>}
          {props.valueSub && <span className="row-sub">{props.valueSub}</span>}
        </span>
      )}
    </>
  )
  return props.onClick ? (
    <button type="button" className={className} onClick={props.onClick}>
      {content}
    </button>
  ) : (
    <div className={className}>{content}</div>
  )
}

export function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="btn-add" onClick={onClick}>
      + {label}
    </button>
  )
}
