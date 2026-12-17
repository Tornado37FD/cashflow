// Daňové parametry OSVČ podle roku (SPEC.md, sekce 4 – Daně a odvody OSVČ). Hodnoty jsou
// v souborech <rok>.ts se zdrojem u každé položky. Nejsou to osobní data.
// Každý leden ověřit na webu (Finanční správa, ČSSZ, VZP) a přidat soubor na nový rok.

export type TaxParams = {
  year: number
  flatRate: number // výdajový paušál (podíl z příjmů)
  flatExpenseCap: number // strop paušálních výdajů za rok (Kč)
  incomeTaxRate: number // základní sazba daně z příjmů
  higherTaxRate: number // vyšší sazba nad hranicí
  higherTaxThreshold: number // roční základ daně, nad kterým platí vyšší sazba (Kč)
  taxpayerCredit: number // sleva na poplatníka za rok (Kč)
  socialRate: number // sociální pojištění, sazba
  socialBaseShare: number // vyměřovací základ jako podíl zisku
  socialMinAdvance: number // minimální měsíční záloha OSVČ s hlavní činností (Kč)
  socialMaxBase: number // maximální roční vyměřovací základ (Kč)
  healthRate: number // zdravotní pojištění, sazba
  healthBaseShare: number // vyměřovací základ jako podíl zisku
  healthMinAdvance: number // minimální měsíční záloha OSVČ s hlavní činností (Kč)
  deductionLimit: number // roční limit odpočtu penzijní spoření + DIP + životní pojištění (Kč)
}
