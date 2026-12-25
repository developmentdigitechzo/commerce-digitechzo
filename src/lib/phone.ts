/**
 * Calling codes of the supported store countries: code, trunk prefix written before a national number, and how many
 * digits a national number has. Used only to recognise one number written in several ways, never to validate.
 */
const PLANS: Record<string, { code: string; trunk: string; min: number; max: number }> = {
  IN: { code: "91", trunk: "0", min: 10, max: 10 },
  AE: { code: "971", trunk: "0", min: 8, max: 9 },
  AU: { code: "61", trunk: "0", min: 9, max: 9 },
  CA: { code: "1", trunk: "1", min: 10, max: 10 },
  DE: { code: "49", trunk: "0", min: 6, max: 11 },
  FR: { code: "33", trunk: "0", min: 9, max: 9 },
  GB: { code: "44", trunk: "0", min: 9, max: 10 },
  ID: { code: "62", trunk: "0", min: 8, max: 12 },
  LK: { code: "94", trunk: "0", min: 9, max: 9 },
  MY: { code: "60", trunk: "0", min: 8, max: 10 },
  NL: { code: "31", trunk: "0", min: 9, max: 9 },
  NZ: { code: "64", trunk: "0", min: 8, max: 10 },
  QA: { code: "974", trunk: "", min: 8, max: 8 },
  SA: { code: "966", trunk: "0", min: 8, max: 9 },
  SG: { code: "65", trunk: "", min: 8, max: 8 },
  US: { code: "1", trunk: "1", min: 10, max: 10 },
};

/**
 * Every way the same number may have been written at a store of `country`: +CC, 00CC, CC, trunk + national, national.
 * Numbers of another country keep only their international forms, so different people never match.
 */
export function phoneForms(raw: string, country: string | null | undefined): string[] {
  const s = raw.replace(/[^0-9+]/g, "");
  const digits = s.replace(/\D/g, "");
  if (!digits) return [];
  const plan = country ? PLANS[country] : undefined;
  const fits = (n: string) => !!plan && n.length >= plan.min && n.length <= plan.max;
  const afterCode = (d: string) => {
    if (!plan || !d.startsWith(plan.code)) return null;
    const rest = d.slice(plan.code.length);
    if (fits(rest) && !(plan.trunk === "0" && rest.startsWith("0"))) return rest;
    const bare = plan.trunk && rest.startsWith(plan.trunk) ? rest.slice(plan.trunk.length) : ""; // +44 (0)20...
    return fits(bare) ? bare : null;
  };

  let national: string | null = null;
  /** The other possible reading where national numbers vary in length: 62 812... typed without "+". */
  let second: string | null = null;
  let international: string | null = null;
  if (s.startsWith("+")) {
    international = digits;
    national = afterCode(digits);
  } else if (digits.startsWith("00")) {
    international = digits.slice(2);
    national = afterCode(international);
  } else if (plan?.trunk && digits.startsWith(plan.trunk) && fits(digits.slice(plan.trunk.length))) {
    national = digits.slice(plan.trunk.length);
  } else if (fits(digits)) {
    national = digits;
    second = afterCode(digits);
  } else {
    national = afterCode(digits); // country code typed without "+"
  }
  const forms = new Set([s]);
  const addNational = (n: string) => {
    if (!plan) return;
    for (const f of [`+${plan.code}${n}`, `00${plan.code}${n}`, plan.code + n, n]) forms.add(f);
    if (plan.trunk) for (const f of [plan.trunk + n, `+${plan.code}${plan.trunk}${n}`]) forms.add(f);
  };
  if (!national && !international) forms.add(digits);
  if (national) addNational(national);
  if (second) addNational(second);
  if (!national && international) {
    for (const f of [`+${international}`, `00${international}`]) forms.add(f);
    // Another country's number without its "+" may be exactly a local person's number: leave that form out.
    if (!fits(international)) forms.add(international);
  }
  return [...forms];
}
