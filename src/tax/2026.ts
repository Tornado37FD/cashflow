// Daňové parametry OSVČ s hlavní činností pro rok 2026. Ověřeno 17. 12. 2026.
import type { TaxParams } from './params.ts'

export const TAX_2026: TaxParams = {
  year: 2026,
  // Zákon o daních z příjmů 586/1992 Sb., § 7 odst. 7: paušál 60 %, nejvýš z příjmů 2 000 000 Kč.
  // https://www.zakonyprolidi.cz/cs/1992-586
  flatRate: 0.6,
  flatExpenseCap: 1_200_000,
  // ZDP § 16: 15 %, 23 % nad 36násobek průměrné mzdy (48 967 Kč, NV 365/2025 Sb.) = 1 762 812 Kč.
  // Průměrná mzda: https://www.vzp.cz/platci/informace/povinnosti-platcu-metodika/osvc/osvc-prumerna-mzda
  incomeTaxRate: 0.15,
  higherTaxRate: 0.23,
  higherTaxThreshold: 1_762_812,
  // ZDP § 35ba odst. 1 písm. a): sleva na poplatníka.
  taxpayerCredit: 30_840,
  // ČSSZ: 29,2 % z vyměřovacího základu = 55 % zisku.
  // https://www.cssz.gov.cz/osvc-duchodove-pojisteni-stanoveni-vyse-pojistneho
  socialRate: 0.292,
  socialBaseShare: 0.55,
  // Zákon 90/2026 Sb., účinný od 1. 7. 2026: minimální VZ 35 % průměrné mzdy (17 139 Kč), záloha 5 005 Kč.
  // Do června 5 720 Kč (40 %), přeplatek se vrátí nebo zúčtuje v přehledu, roční minimum se počítá z 35 %.
  // https://www.cssz.gov.cz/web/cz/-/informace-pro-osvc-o-zmene-pojistneho-na-duchodove-pojisteni-od-1-7-2026
  socialMinAdvance: 5_005,
  // https://www.cssz.gov.cz/web/cz/maximalni-vymerovaci-zaklad
  socialMaxBase: 2_350_416,
  // VZP: 13,5 % z 50 % zisku, minimální VZ 24 483,50 Kč, záloha 3 306 Kč.
  // https://www.vzp.cz/platci/informace/povinnosti-platcu-metodika/osvc/vymerovaci-zaklad
  healthRate: 0.135,
  healthBaseShare: 0.5,
  healthMinAdvance: 3_306,
  // ZDP § 15 odst. 6: penzijní spoření, DIP, životní pojištění a pojištění dlouhodobé péče dohromady.
  deductionLimit: 48_000,
}
