// Vymyšlený export z Air Bank pro testy. Hlavička odpovídá skutečnému exportu, hodnoty jsou smyšlené.

export const AIRBANK_HEADER =
  '"Datum provedení";"Směr úhrady";"Typ úhrady";"Kategorie plateb";"Měna účtu";"Částka v měně účtu";"Poplatek v měně účtu";"Původní měna úhrady";"Původní částka úhrady";"Název protistrany";"Číslo účtu protistrany";"Název účtu protistrany";"Variabilní symbol";"Konstantní symbol";"Specifický symbol";"Zdrojová obálka";"Cílová obálka";"Poznámka pro mne";"Zpráva pro příjemce";"Poznámka k úhradě";"Název karty";"Číslo karty";"Držitel karty";"Název zařízení";"Obchodní místo";"Směnný kurz";"Odesílatel poslal";"Poplatky jiných bank";"Datum a čas zadání";"Datum splatnosti";"Datum schválení";"Datum zaúčtování";"Referenční číslo";"Způsob zadání";"Zadal";"Zaúčtováno";"Pojmenování příkazu";"Název, adresa a stát protistrany";"Název, adresa a stát banky protistrany";"Typ poplatku";"Účel úhrady";"Zvláštní pokyny k úhradě";"Související úhrady";"Další identifikace úhrady";"Způsob úhrady"'

const COLUMNS = AIRBANK_HEADER.split(';').map((c) => c.replaceAll('"', ''))

/** Řádek exportu z vybraných sloupců, ostatní prázdné. */
export function airbankLine(values: Record<string, string>): string {
  return COLUMNS.map((c) => (values[c] === undefined ? '' : `"${values[c]}"`)).join(';')
}

export const SAMPLE_CSV = [
  AIRBANK_HEADER,
  airbankLine({
    'Datum provedení': '09/12/2026',
    'Směr úhrady': 'Příchozí',
    'Typ úhrady': 'Příchozí úhrada',
    'Měna účtu': 'CZK',
    'Částka v měně účtu': '15000,00',
    'Název protistrany': 'Jan Testovací',
    'Číslo účtu protistrany': '1111111111/3030',
    'Referenční číslo': '900000000001',
    'Zaúčtováno': 'Ano',
  }),
  airbankLine({
    'Datum provedení': '07/12/2026',
    'Směr úhrady': 'Odchozí',
    'Typ úhrady': 'Trvalý příkaz',
    'Měna účtu': 'CZK',
    'Částka v měně účtu': '-199,00',
    'Název protistrany': '123-4567890123/0100',
    'Číslo účtu protistrany': '123-4567890123/0100',
    'Zpráva pro příjemce': 'Streamovací služba',
    'Referenční číslo': '900000000002',
    'Zaúčtováno': 'Ano',
    'Pojmenování příkazu': 'Filmy měsíčně',
  }),
  airbankLine({
    'Datum provedení': '05/12/2026',
    'Směr úhrady': 'Odchozí',
    'Typ úhrady': 'Platba kartou',
    'Měna účtu': 'CZK',
    'Částka v měně účtu': '-1 234,50',
    'Obchodní místo': 'FIKTIVNI POTRAVINY PRAHA',
    'Referenční číslo': '900000000003',
    'Zaúčtováno': 'Ano',
  }),
  airbankLine({
    'Datum provedení': '03/12/2026',
    'Směr úhrady': 'Odchozí',
    'Typ úhrady': 'Výběr z bankomatu',
    'Měna účtu': 'CZK',
    'Částka v měně účtu': '-2000,00',
    'Poplatek v měně účtu': '-50,00',
    'Referenční číslo': '900000000004',
    'Zaúčtováno': 'Ano',
  }),
  airbankLine({
    'Datum provedení': '09/12/2026',
    'Typ úhrady': 'Platba kartou',
    'Měna účtu': 'CZK',
    'Částka v měně účtu': '-89,00',
    'Obchodní místo': 'FIKTIVNI KAVARNA',
    'Zaúčtováno': 'Ne',
  }),
].join('\r\n')

export const SAMPLE_FILE = 'airbank_1234567895_2026-12-09_10-01.csv'
