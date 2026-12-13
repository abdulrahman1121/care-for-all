// The countries offered in the phone number picker, and their calling codes.
//
// Each entry is "ISO country id : calling code digits". Many territories share a code: the US, Canada and
// the Caribbean members of the North American plan are all +1 (their three-digit area code is simply the first
// three digits of the number), and Russia and Kazakhstan share +7. That is why the picker works on country ids
// and the saved number only ever keeps the code. Uninhabited territories (Antarctica and similar) are left out.
// Names come from the browser's own Intl.DisplayNames, so there are no names to keep correct here.

const RAW =
  "AD:376 AE:971 AF:93 AG:1 AI:1 AL:355 AM:374 AO:244 AR:54 AS:1 AT:43 AU:61 AW:297 AX:358 AZ:994 " +
  "BA:387 BB:1 BD:880 BE:32 BF:226 BG:359 BH:973 BI:257 BJ:229 BL:590 BM:1 BN:673 BO:591 BQ:599 BR:55 " +
  "BS:1 BT:975 BW:267 BY:375 BZ:501 CA:1 CC:61 CD:243 CF:236 CG:242 CH:41 CI:225 CK:682 CL:56 CM:237 " +
  "CN:86 CO:57 CR:506 CU:53 CV:238 CW:599 CX:61 CY:357 CZ:420 DE:49 DJ:253 DK:45 DM:1 DO:1 DZ:213 " +
  "EC:593 EE:372 EG:20 EH:212 ER:291 ES:34 ET:251 FI:358 FJ:679 FK:500 FM:691 FO:298 FR:33 GA:241 GB:44 " +
  "GD:1 GE:995 GF:594 GG:44 GH:233 GI:350 GL:299 GM:220 GN:224 GP:590 GQ:240 GR:30 GT:502 GU:1 GW:245 " +
  "GY:592 HK:852 HN:504 HR:385 HT:509 HU:36 ID:62 IE:353 IL:972 IM:44 IN:91 IQ:964 IR:98 IS:354 IT:39 " +
  "JE:44 JM:1 JO:962 JP:81 KE:254 KG:996 KH:855 KI:686 KM:269 KN:1 KP:850 KR:82 KW:965 KY:1 KZ:7 LA:856 " +
  "LB:961 LC:1 LI:423 LK:94 LR:231 LS:266 LT:370 LU:352 LV:371 LY:218 MA:212 MC:377 MD:373 ME:382 " +
  "MF:590 MG:261 MH:692 MK:389 ML:223 MM:95 MN:976 MO:853 MP:1 MQ:596 MR:222 MS:1 MT:356 MU:230 MV:960 " +
  "MW:265 MX:52 MY:60 MZ:258 NA:264 NC:687 NE:227 NF:672 NG:234 NI:505 NL:31 NO:47 NP:977 NR:674 NU:683 " +
  "NZ:64 OM:968 PA:507 PE:51 PF:689 PG:675 PH:63 PK:92 PL:48 PM:508 PR:1 PS:970 PT:351 PW:680 PY:595 " +
  "QA:974 RE:262 RO:40 RS:381 RU:7 RW:250 SA:966 SB:677 SC:248 SD:249 SE:46 SG:65 SH:290 SI:386 SJ:47 " +
  "SK:421 SL:232 SM:378 SN:221 SO:252 SR:597 SS:211 ST:239 SV:503 SX:1 SY:963 SZ:268 TC:1 TD:235 TG:228 " +
  "TH:66 TJ:992 TK:690 TL:670 TM:993 TN:216 TO:676 TR:90 TT:1 TV:688 TW:886 TZ:255 UA:380 UG:256 US:1 " +
  "UY:598 UZ:998 VA:39 VC:1 VE:58 VG:1 VI:1 VN:84 VU:678 WF:681 WS:685 XK:383 YE:967 YT:262 ZA:27 " +
  "ZM:260 ZW:263";

export interface Country {
  id: string; // ISO 3166-1 alpha-2, for example "US"
  name: string; // in the visitor's language, for example "United States"
  code: string; // calling code digits, for example "1"
}

/* The picker value for "Other": no country, the person types the full number with its own country code. */
export const OTHER = "";

function regionName(id: string): string {
  try {
    return new Intl.DisplayNames(undefined, { type: "region" }).of(id) ?? id;
  } catch {
    return id; // very old browser: the id still identifies the country
  }
}

const entries: Country[] = RAW.split(" ").map((pair) => {
  const [id, code] = pair.split(":") as [string, string];
  return { id, name: regionName(id), code };
});

/* The United States and Canada first (most of our visitors), then everyone else by name. */
const FIRST = ["US", "CA"];
export const COUNTRIES: readonly Country[] = [
  ...FIRST.map((id) => entries.find((country) => country.id === id)!),
  ...entries.filter((country) => !FIRST.includes(country.id)).sort((a, b) => a.name.localeCompare(b.name)),
];

/* Every calling code we know. These codes are prefix-free (no code is the start of another), which is what lets a stored number be split back into code and number. */
export const DIAL_CODES: ReadonlySet<string> = new Set(entries.map((country) => country.code));

/* The calling code for a country id; "" for Other or an unknown id. */
export function dialCodeOf(countryId: string): string {
  return COUNTRIES.find((country) => country.id === countryId)?.code ?? "";
}

/*
  When several countries share a code (+44 is the UK, Guernsey, Jersey and the Isle of Man), this is the one shown
  for a saved number, since the number itself only keeps the code. +1 is the United States.
*/
const PRIMARY = ["US", "GB", "RU", "AU", "FI", "IT", "NO", "MA", "RE", "GP", "CW"];

/* The country to show for a calling code: keep the person's current choice if it has that code (Canada stays Canada), otherwise the first country with it; "" if none. */
export function countryIdForCode(code: string, preferredId: string = OTHER): string {
  if (preferredId !== OTHER && dialCodeOf(preferredId) === code) return preferredId;
  const sharing = COUNTRIES.filter((country) => country.code === code);
  return (sharing.find((country) => PRIMARY.includes(country.id)) ?? sharing[0])?.id ?? OTHER;
}
