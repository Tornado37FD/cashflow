// Karta Kategorie na záložce Import: seznam kategorií po druzích a jejich úprava (core/categories.ts).
import { useState } from 'react'
import { categoryUsage, isStarterCategory, removeCategory, saveCategory } from '../core/categories.ts'
import { plural } from '../core/format.ts'
import type { CashflowData, Category, Rule } from '../core/schema.ts'
import { findCategory } from '../core/calc.ts'
import { forgetRule, normalize, ruleTransactions } from '../core/sorting.ts'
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
const RULE_FIELDS: Record<Rule['field'], string> = { protistrana: 'protistrana obsahuje', zprava: 'zpráva obsahuje', ucet: 'účet' }

/** Zapamatovaná pravidla třídění: zapomenout pravidlo a vrátit jeho platby k ručnímu roztřídění. */
export function RulesCard({ data, canEdit, commit }: { data: CashflowData; canEdit: boolean; commit: Commit }) {
  const [filter, setFilter] = useState('')
  const [forgetting, setForgetting] = useState<Rule | null>(null)
  if (data.rules.length === 0) return null
  const categoryName = (r: Rule) => findCategory(data.categories, r.category)?.name ?? r.category
  const shown = data.rules
    .filter((r) => !filter.trim() || normalize(`${r.contains} ${categoryName(r)}`).includes(normalize(filter)))
    .sort((a, b) => a.contains.localeCompare(b.contains, 'cs'))
  return (
    <section className="card stack">
      <h2>Zapamatovaná pravidla</h2>
      <p className="muted">Podle nich se platby třídí samy. Když od jedné protistrany chodí platby do různých kategorií, pravidlo zapomeň a roztřiď je ručně.</p>
      <details className="group">
        <summary className="row">
          <span className="row-main">
            <span className="row-title">
              Pravidla
              <span className="chevron" aria-hidden="true">
                ›
              </span>
            </span>
            <span className="row-sub">{data.rules.length}</span>
          </span>
        </summary>
        <input className="input" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Hledat protistranu, účet nebo kategorii" />
        <div className="list">
          {shown.map((r) => (
            <Row
              key={r.id}
              nested
              title={r.contains}
              sub={`${RULE_FIELDS[r.field]} → ${categoryName(r)} · ${scopeLabel(r.scope)} · ${plural(ruleTransactions(data, r).length, PAYMENTS)}`}
              onClick={canEdit ? () => setForgetting(r) : undefined}
            />
          ))}
        </div>
      </details>
      {forgetting && (
        <FormSheet title="Zapomenout pravidlo" submitLabel="Zapomenout" onClose={() => setForgetting(null)} onSubmit={() => commit(forgetRule(data, forgetting.id))}>
          <p>
            „{forgetting.contains}“ → {categoryName(forgetting)}
          </p>
          <p className="hint">
            Pravidlo se smaže a {plural(ruleTransactions(data, forgetting).length, PAYMENTS)} se vrátí k roztřídění. V Roztřídit pak u skupiny klepni na „Každou platbu zvlášť“ a pamatování nezaškrtávej.
          </p>
        </FormSheet>
      )}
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
          {item && !canDelete && <p className="hint">Smazat jde, až ji nebudou používat žádné platby ani pravidla.</p>}
        </>
      )}
    </FormSheet>
  )
}
