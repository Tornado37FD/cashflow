// Daňové parametry OSVČ s hlavní činností pro rok 2027. Ověřeno 17. 12. 2026.
import type { TaxParams } from './params.ts'

export const TAX_2027: TaxParams = {
  year: 2027,
  // ZDP 586/1992 Sb. ve znění od 1. 1. 2027, § 7 odst. 7: beze změny.
  // https://www.zakonyprolidi.cz/cs/1992-586/zneni-20270101
  flatRate: 0.6,
  flatExpenseCap: 1_200_000,
  // ZDP § 16: 23 % nad 36násobek průměrné mzdy (51 663 Kč, NV 177/2026 Sb.) = 1 859 868 Kč.
  incomeTaxRate: 0.15,
  higherTaxRate: 0.23,
  higherTaxThreshold: 1_859_868,
  // ZDP § 35ba: beze změny.
  taxpayerCredit: 30_840,
  // ČSSZ, tisková zpráva 9. 12. 2026: minimální VZ 18 083 Kč, záloha 5 281 Kč, maximální VZ 2 479 824 Kč.
  // https://www.cssz.gov.cz/documents/20143/3256204/tz-prehled-nejdulezitejsich-udaju-pro-socialni-zabezpeceni-v-roce-2027.pdf/e52d1b99-8543-f0bb-e445-dc322c0ef6e9
  socialRate: 0.292,
  socialBaseShare: 0.55,
  socialMinAdvance: 5_281,
  socialMaxBase: 2_479_824,
  // VZP: 13,5 % z 50 % zisku. NEOVĚŘENO: VZP částku na 2027 zatím nezveřejnila. 3 488 Kč je
  // dopočet 13,5 % z 50 % průměrné mzdy 51 663 Kč (25 831,50 Kč). V lednu ověřit na vzp.cz.
  healthRate: 0.135,
  healthBaseShare: 0.5,
  healthMinAdvance: 3_488,
  // ZDP § 15 odst. 6: beze změny.
  deductionLimit: 48_000,
}
