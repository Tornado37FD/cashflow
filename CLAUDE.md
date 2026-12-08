# Cashflow – pokyny pro Claude

- Zadání je v `SPEC.md`. Před prací si ho přečti. Je jen lokálně (v `.gitignore`), do repa nepatří.
- Piš česky, uživateli říkej Tornádo.
- Do repa nikdy osobní data (CSV, xlsx, `cashflow-data*.json`). Testy jen s fiktivními daty.
- Jednoduchost nade vše. Co přidává složitost, kterou SPEC nezmiňuje, nejdřív s Tornádem prober.
- Výpočty a logika patří do `src/core/` s testy ve Vitestu. UI je jen zobrazuje.
- Příkazy: `npm run dev`, `npm test`, `npm run lint`, `npm run build`.
