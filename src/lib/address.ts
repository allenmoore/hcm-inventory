/** Location address fields, as stored on public.locations. */
export interface AddressFields {
  address_line1: string | null;
  address_line2: string | null;
  city: string | null;
  state: string | null;
  postal_code: string | null;
  /** ISO 3166-1 alpha-2, e.g. "US" */
  country: string;
}

export const DEFAULT_COUNTRY = "US";

/** The 50 states plus the District of Columbia (keep in sync with locations_us_state_check). */
export const US_STATES: [code: string, name: string][] = [
  ["AL", "Alabama"], ["AK", "Alaska"], ["AZ", "Arizona"], ["AR", "Arkansas"], ["CA", "California"],
  ["CO", "Colorado"], ["CT", "Connecticut"], ["DE", "Delaware"], ["DC", "District of Columbia"], ["FL", "Florida"],
  ["GA", "Georgia"], ["HI", "Hawaii"], ["ID", "Idaho"], ["IL", "Illinois"], ["IN", "Indiana"],
  ["IA", "Iowa"], ["KS", "Kansas"], ["KY", "Kentucky"], ["LA", "Louisiana"], ["ME", "Maine"],
  ["MD", "Maryland"], ["MA", "Massachusetts"], ["MI", "Michigan"], ["MN", "Minnesota"], ["MS", "Mississippi"],
  ["MO", "Missouri"], ["MT", "Montana"], ["NE", "Nebraska"], ["NV", "Nevada"], ["NH", "New Hampshire"],
  ["NJ", "New Jersey"], ["NM", "New Mexico"], ["NY", "New York"], ["NC", "North Carolina"], ["ND", "North Dakota"],
  ["OH", "Ohio"], ["OK", "Oklahoma"], ["OR", "Oregon"], ["PA", "Pennsylvania"], ["RI", "Rhode Island"],
  ["SC", "South Carolina"], ["SD", "South Dakota"], ["TN", "Tennessee"], ["TX", "Texas"], ["UT", "Utah"],
  ["VT", "Vermont"], ["VA", "Virginia"], ["WA", "Washington"], ["WV", "West Virginia"], ["WI", "Wisconsin"],
  ["WY", "Wyoming"],
];

// Every ISO 3166-1 country and territory code; names come from the browser in English
const COUNTRY_CODES = (
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ " +
  "CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO " +
  "FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE " +
  "JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO " +
  "MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW " +
  "PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM " +
  "TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW"
).split(" ");

const regionNames = new Intl.DisplayNames(["en"], { type: "region" });
export const countryName = (code: string) => regionNames.of(code) ?? code;

/** All countries A–Z by name, with the United States first. */
export const COUNTRIES: [code: string, name: string][] = (() => {
  const all = COUNTRY_CODES.map((c) => [c, countryName(c)] as [string, string]).sort((a, b) => a[1].localeCompare(b[1]));
  const us = all.find(([c]) => c === DEFAULT_COUNTRY)!;
  return [us, ...all.filter(([c]) => c !== DEFAULT_COUNTRY)];
})();

export const hasAddress = (a: Partial<AddressFields>) => Boolean(a.address_line1?.trim());

/**
 * Mailing-style lines, e.g. ["11142 NC 55 E", "Dunn, NC 28334"]; the country is added
 * only when it isn't the United States.
 */
export function addressLines(a: Partial<AddressFields>): string[] {
  if (!hasAddress(a)) return [];
  const t = (s: string | null | undefined) => s?.trim() ?? "";
  const cityState = [t(a.city), t(a.state)].filter(Boolean).join(", ");
  const last = [cityState, t(a.postal_code)].filter(Boolean).join(" ");
  const country = a.country && a.country !== DEFAULT_COUNTRY ? countryName(a.country) : "";
  return [t(a.address_line1), t(a.address_line2), last, country].filter(Boolean);
}

/** US ZIP: 12345 or 12345-6789. */
export const isUsZip = (s: string) => /^\d{5}(-\d{4})?$/.test(s.trim());
