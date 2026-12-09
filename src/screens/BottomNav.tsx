export type Tab = 'prehled' | 'rozvaha' | 'subskripce' | 'import'

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'prehled', label: 'Přehled', icon: 'M4 13h6V4H4v9Zm0 7h6v-5H4v5Zm10 0h6v-9h-6v9Zm0-16v5h6V4h-6Z' },
  { id: 'rozvaha', label: 'Rozvaha', icon: 'M12 3 2 8v2h20V8L12 3Zm-7 9v6h3v-6H5Zm5.5 0v6h3v-6h-3ZM16 12v6h3v-6h-3ZM2 20v2h20v-2H2Z' },
  { id: 'subskripce', label: 'Subskripce', icon: 'M12 4V1L8 5l4 4V6a6 6 0 1 1-6 6H4a8 8 0 1 0 8-8Z' },
  { id: 'import', label: 'Import', icon: 'M9 16h6v-6h4l-7-7-7 7h4v6Zm-4 2h14v2H5v-2Z' },
]

export function BottomNav({ tab, onChange }: { tab: Tab; onChange: (tab: Tab) => void }) {
  return (
    <nav className="bottom-nav" aria-label="Hlavní navigace">
      {TABS.map((t) => (
        <button key={t.id} className={tab === t.id ? 'active' : ''} aria-current={tab === t.id ? 'page' : undefined} onClick={() => onChange(t.id)}>
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
            <path d={t.icon} fill="currentColor" />
          </svg>
          {t.label}
        </button>
      ))}
    </nav>
  )
}
