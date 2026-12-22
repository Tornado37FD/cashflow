// Karta Kategorie na záložce Import: seznam kategorií po druzích a jejich úprava (core/categories.ts).
import { useState } from 'react'
import { bankCategories, categoryUsage, isStarterCategory, removeCategory, saveCategory, setBankCategory } from '../core/categories.ts'
import { plural } from '../core/format.ts'
import type { CashflowData, Category } from '../core/schema.ts'
import { KIND_TITLES, SCOPES, scopeLabel } from './forms.ts'
import { AddButton, Check, Field, FieldGroup, FormSheet, Row, Segmented, type Commit, type Option } from './ui.tsx'

const KINDS: Option<Category['kind']>[] = [
  { id: 'vydaj', label: 'Výdaj' },
  { id: 'prijem', label: 'Příjem' },
  { id: 'prevod', label: 'Převod' },
  { id: 'rezerva', label: 'Z rezerv' },
]
const USES: [string, string, string] = ['použití', 'použití', 'použití']
const PAYMENTS: [string, string, string] = ['platba', 'platby', 'plateb']

/** Kategorie z Air Bank s jiným názvem než v aplikaci: ke které kategorii patří (settings.airbankCategoryMap). */
export function BankCategoriesCard({ data, canEdit, commit }: { data: CashflowData; canEdit: boolean; commit: Commit }) {
  const [error, setError] = useState<string | null>(null)
  const items = bankCategories(data).filter((b) => !b.sameName)
  if (items.length === 0) return null
  const pick = async (name: string, categoryId: string) => {
    setError(null)
    try {
      await commit(setBankCategory(data, name, categoryId || undefined))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Uložení se nepovedlo. Zkus to znovu.')
    }
  }
  return (
    <section className="card stack">
      <h2>Kategorie z Air Bank</h2>
      <p className="muted">Tyhle kategorie z Air Bank se jmenují jinak než v aplikaci. Vyber, kam patří, nebo je v Air Bank přejmenuj.</p>
      {items.map((b) => (
        <Field key={b.name} label={`${b.name} (${plural(b.count, PAYMENTS)})`}>
          <select className="input" value={b.categoryId ?? ''} disabled={!canEdit} onChange={(e) => void pick(b.name, e.target.value)}>
            <option value="">Nezařazovat</option>
            {data.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({KIND_TITLES[c.kind].toLowerCase()}, {scopeLabel(c.scope)})
              </option>
            ))}
          </select>
        </Field>
      ))}
      {error && <p className="warn">{error}</p>}
    </section>
  )
}

export function CategoriesCard({ data, canEdit, commit }: { data: CashflowData; canEdit: boolean; commit: Commit }) {
  const [editing, setEditing] = useState<{ item?: Category } | null>(null)
  return (
    <section className="card stack">
      <h2>Kategorie</h2>
      <p className="muted">Když se kategorie v Air Bank jmenuje stejně jako tady, platba se při importu zařadí sama.</p>
      <div className="list">
        {(Object.keys(KIND_TITLES) as Category['kind'][]).map((kind) => {
          const items = data.categories.filter((c) => c.kind === kind)
          if (items.length === 0) return null
          return (
            <details key={kind} className="group">
              <summary className="row">
                <span className="row-main">
                  <span className="row-title">
                    {KIND_TITLES[kind]}
                    <span className="chevron" aria-hidden="true">
                      ›
                    </span>
                  </span>
                  <span className="row-sub">{items.length}</span>
                </span>
              </summary>
              {items.map((c) => (
                <Row
                  key={c.id}
                  nested
                  title={c.name}
                  sub={[scopeLabel(c.scope), c.passive && 'pasivní', plural(categoryUsage(data, c.id), USES)].filter(Boolean).join(' · ')}
                  onClick={canEdit ? () => setEditing({ item: c }) : undefined}
                />
              ))}
            </details>
          )
        })}
      </div>
      {canEdit && <AddButton label="Přidat kategorii" onClick={() => setEditing({})} />}
      {editing && <CategoryForm data={data} commit={commit} item={editing.item} onClose={() => setEditing(null)} />}
    </section>
  )
}

function CategoryForm({ data, commit, item, onClose }: { data: CashflowData; commit: Commit; item?: Category; onClose: () => void }) {
  const [name, setName] = useState(item?.name ?? '')
  const [kind, setKind] = useState<Category['kind']>(item?.kind ?? 'vydaj')
  const [scope, setScope] = useState(item?.scope ?? 'osobni')
  const [passive, setPassive] = useState(item?.passive ?? false)
  const starter = item ? isStarterCategory(item) : false
  const canDelete = item && !starter && categoryUsage(data, item.id) === 0

  return (
    <FormSheet
      title={item ? 'Upravit kategorii' : 'Nová kategorie'}
      onClose={onClose}
      onSubmit={() => commit(saveCategory(data, { name, kind, scope, passive }, item?.id))}
      onDelete={canDelete ? () => commit(removeCategory(data, item.id)) : undefined}
    >
      <Field label="Název" hint="Pro třídění podle Air Bank stejně jako kategorie v internetovém bankovnictví.">
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Jídlo, Bydlení…" />
      </Field>
      {starter ? (
        <p className="hint">Výchozí kategorie jde jen přejmenovat, aplikace s ní počítá.</p>
      ) : (
        <>
          <FieldGroup label="Druh">
            <Segmented label="Druh" options={KINDS} value={kind} onChange={setKind} />
          </FieldGroup>
          <FieldGroup label="Čí">
            <Segmented label="Čí" options={SCOPES} value={scope} onChange={setScope} />
          </FieldGroup>
          {kind === 'prijem' && <Check label="Pasivní příjem (počítá se do finanční svobody)" checked={passive} onChange={setPassive} />}
          {item && !canDelete && <p className="hint">Smazat jde, až ji nebudou používat žádné platby.</p>}
        </>
      )}
    </FormSheet>
  )
}
