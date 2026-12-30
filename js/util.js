import { locale, lang } from './i18n.js';
// Typ av inlägg.
const POST_TYPES = { vanlig: 'Vanlig post', finansiering: 'Tillgänglig finansiering', lokal: 'Resurs att låna eller hyra', marknad: 'Torget' };
export const postType = (p) => p.kind || (p.fin_total != null ? 'finansiering' : 'vanlig');

// Resurser (sparas som typen "lokal"): vad det är och vad det kostar. Lokaler, verktyg, maskiner, mark, fordon …
export const DEFAULT_FUNCTIONS = ['Lokal', 'Verktyg', 'Maskin', 'Fordon', 'Mark', 'Verkstad', 'Kök', 'Möteslokal', 'Förråd', 'Odling', 'Övernattning'];
export const SPACE_COSTS = { gratis: 'Gratis', gentjanst: 'Mot gentjänst', kostar: 'Kostar' };
// Finansiering: pengar behövs, finns - eller ett tips om var pengar finns. Marknad: säljes eller köpes.
// Commons (lokal) har bara det som finns att låna - äldre "behövs"-inlägg visas inte där.
export const STANCES = {
  finansiering: { behovs: 'Behövs', finns: 'Finns', tips: 'Tips' },
  marknad: { lanas: 'Lånas', bytes: 'Bytes', skankes: 'Skänkes', saljes: 'Säljes', kopes: 'Köpes' },
};
// Torget: valen i listorna (filter och nytt inlägg). Märket på inlägget säger fortfarande Säljes, Köpes …
export const MARKET_CHOICES = { lanas: 'Låna', bytes: 'Byt', skankes: 'Skänk', saljes: 'Sälj', kopes: 'Köp' };
// Förvalt läge per typ.
// Marknad utan pris: det som skänks eller byts bort.
export const FREE_STANCES = ['skankes', 'bytes', 'lanas'];   // Lånas: någon vill låna något
export const STANCE_DEFAULT = { finansiering: 'finns', lokal: 'finns', marknad: 'saljes' };
export const stanceOf = (p) => p.stance || STANCE_DEFAULT[postType(p)] || null;
// Marknad: "40 kr/kg", "25 kg" (enheten bara om den finns).
export const fmtQty = (n, unit) => `${new Intl.NumberFormat('sv-SE').format(Number(n))}${unit ? ' ' + unit : ' st'}`;
export const fmtPrice = (n, unit) => `${new Intl.NumberFormat('sv-SE').format(Number(n))} kr${unit ? '/' + unit : ''}`;
// Märket på inlägget, t.ex. "Behövs pengar", "Finns att låna", "Tips".
export function stanceBadge(p) {
  const k = postType(p), st = stanceOf(p);
  if (k === 'finansiering') return { behovs: 'Pengar behövs', finns: 'Pengar finns', tips: 'Tips om pengar' }[st];
  // Commons: det det kostar - priset om det står ett belopp ("100 kr per kväll"), annars Gratis, Mot gentjänst eller Kostar.
  if (k === 'lokal') {
    if (st === 'behovs') return 'Behövs';
    const price = String(p.space_price || '').trim();
    if (p.space_cost === 'kostar' && /\d/.test(price)) return /^\d[\d\s.,]*$/.test(price) ? `${price} kr` : price.length > 24 ? 'Kostar' : price;
    return SPACE_COSTS[p.space_cost] || 'Gratis';
  }
  if (k === 'marknad') return STANCES.marknad[st] || 'Säljes';
  return null;
}

// Plats: flödet kan visas för en stadsdel, en stad, en region, ett land eller hela världen.
// En stadsdel anges med postnummer (hela, fem siffror i Sverige).
export const LEVELS = ['world', 'country', 'region', 'city', 'district'];
const LEVEL_KEY = { country: 'country', region: 'region', city: 'city', district: 'postcode' };
export const pcKey = (p) => String(p || '').replace(/\D/g, '');
// Svenska postnummer skrivs "752 36"; andra länders som de är (ett ukrainskt 38021 är inte "380 21").
export const fmtPostcode = (p, country = null) => {
  const d = String(p || '').replace(/\D/g, '');
  return d.length === 5 && (!country || countryKey(country) === 'SE') ? `${d.slice(0, 3)} ${d.slice(3)}` : String(p || '').trim();
};

// Samma plats oavsett språk och skrivsätt: "Полтавська область", "Poltava oblast" och "Poltava" ger samma nyckel.
// Kyrilliska translittereras, allmänna ord (län, region, oblast, область, kommun …) tas bort och ändelser jämnas ut,
// så att namn från olika kartkällor (svenska, engelska, lokala) räknas som samma plats. Svenska platser jämförs nästan
// exakt (bara län, region och kommun bort), så att t.ex. Lund och Lunda inte blandas ihop.
const CYR = { а: 'a', б: 'b', в: 'v', г: 'h', ґ: 'g', д: 'd', е: 'e', є: 'ie', ж: 'zh', з: 'z', и: 'y', і: 'i', ї: 'i', й: 'i', к: 'k', л: 'l', м: 'm',
  н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ь: '', ю: 'iu', я: 'ia', ы: 'y', э: 'e', ё: 'e', ъ: '' };
const GENERIC_PLACE = new Set(['lan', 'region', 'regionen', 'kommun', 'oblast', 'oblasti', 'obl', 'raion', 'rayon', 'rajon', 'county', 'province', 'provinsen',
  'voivodeship', 'wojewodztwo', 'krai', 'kraj', 'municipality', 'district', 'landkreis', 'kreis', 'hromada', 'misto', 'city', 'of', 'the']);
const stemWord = (w) => {
  // Olika translitterering (kh/ch, zh/zj, sh/sj, y/j/i …) jämnas ut, sedan ändelserna (bara på längre ord).
  w = w.replace(/kh|ch/g, 'h').replace(/z[hj]/g, 'z').replace(/s[hj]/g, 's').replace(/ts/g, 'c').replace(/[yj]/g, 'i').replace(/w/g, 'v').replace(/(.)\1+/g, '$1');
  if (w.length < 5) return w;
  const cut = w.replace(/(s?k(a|ii|i|aia|e|o)|sk)$/, '');   // adjektivändelser: Полтавська → poltav
  return cut !== w ? cut : w.replace(/i?[aeiou]$/, '').replace(/s$/, '');   // annars sista vokalen: Poltava → poltav
};
export function placeKey(name, country = null) {
  const s = [...String(name || '').toLowerCase()].map((ch) => CYR[ch] ?? ch).join('').normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  const words = s.split(/[^a-z0-9]+/).filter((w) => w && !GENERIC_PLACE.has(w));
  if (!words.length) return s.trim();
  if (countryKey(country) !== 'SE') return words.map(stemWord).join(' ');
  // Svenska: "Västra Götalands län" = "Västra Götalandsregionen", "Lunds kommun" = "Lund".
  const last = words.pop().replace(/regionen$|region$/, '');
  return [...words, last.length > 4 ? last.replace(/s$/, '') : last].filter(Boolean).join(' ');
}
// Har platsen ett värde på den här nivån? (Hela världen har alltid det.)
export const hasLevel = (place, level) => level === 'world' || !!(place && (place[LEVEL_KEY[level]] || (level === 'district' && place.district)));
// "Västra Götalands län" → "Västra Götaland": ordet län behövs inte och tar plats.
// Regionerna visas med sina egna namn (Region Uppsala, Västra Götalandsregionen), så att de inte förväxlas med staden.
// I databasen sparas länets namn (Uppsala län) - det är samma område.
const REGION_NAMES = {
  'blekinge län': 'Region Blekinge', 'dalarnas län': 'Region Dalarna', 'gotlands län': 'Region Gotland', 'gävleborgs län': 'Region Gävleborg',
  'hallands län': 'Region Halland', 'jämtlands län': 'Region Jämtland Härjedalen', 'jönköpings län': 'Region Jönköpings län', 'kalmar län': 'Region Kalmar län',
  'kronobergs län': 'Region Kronoberg', 'norrbottens län': 'Region Norrbotten', 'skåne län': 'Region Skåne', 'stockholms län': 'Region Stockholm',
  'södermanlands län': 'Region Sörmland', 'uppsala län': 'Region Uppsala', 'värmlands län': 'Region Värmland', 'västerbottens län': 'Region Västerbotten',
  'västernorrlands län': 'Region Västernorrland', 'västmanlands län': 'Region Västmanland', 'västra götalands län': 'Västra Götalandsregionen',
  'örebro län': 'Region Örebro län', 'östergötlands län': 'Region Östergötland',
};
// Tillbaka från regionnamnet till länets namn som sparas (Region Uppsala → Uppsala län).
export const regionKey = (name) => Object.keys(REGION_NAMES).find((k) => REGION_NAMES[k].toLowerCase() === String(name || '').trim().toLowerCase())?.replace(/^./, (c) => c.toUpperCase()).replace(/ götalands/, ' Götalands') || name;
export const regionName = (r) => REGION_NAMES[String(r || '').trim().toLowerCase()] || String(r || '');
// Sorteras på själva namnet, inte på ordet "Region".
export const regionSortKey = (name) => String(name || '').replace(/^Region /, '');
// Ett lands namn på appens språk: "Україна" visas som Ukraina på svenska och Ukraine på engelska. Okända namn som de är.
let countryDN = null;
export function countryName(name) {
  const code = countryKey(name);
  if (!/^[A-Z]{2}$/.test(code)) return name;
  try { countryDN ||= new Intl.DisplayNames([lang], { type: 'region' }); return countryDN.of(code) || name; } catch { return name; }
}
export function placeLabel(place) {
  if (!place || place.level === 'world') return 'Hela världen';
  if (place.level === 'district') return place.district || (place.postcode ? fmtPostcode(place.postcode, place.country) : 'Stadsdel');
  if (place.level === 'region') return regionName(place.region) || 'Hela världen';
  if (place.level === 'country') return place.country ? countryName(place.country) : 'Hela världen';
  return place[place.level] || 'Hela världen';
}
// Finns bara ett land i appen är det den yttersta nivån: inget "Hela världen", och allt räknas dit.
let onlyCountry = null;
export function setOnlyCountry(c) { onlyCountry = c || null; }
export const getOnlyCountry = () => onlyCountry;
// Går det att zooma ut härifrån? (Inte från hela världen, och inte från landet om det bara finns ett.)
export const canZoomOut = (place) => !!place && place.level !== 'world' && !(onlyCountry && place.level === 'country');
// Samma land oavsett språk: "Україна", "Ukraina" och "Ukraine" blir alla UA. Okända namn jämförs som små bokstäver.
let countryCodes = null;
export function countryKey(name) {
  const n = (name || '').trim().toLowerCase();
  if (!n) return '';
  if (!countryCodes) {
    countryCodes = new Map();
    const codes = 'AD AE AF AL AM AO AR AT AU AZ BA BD BE BF BG BH BI BJ BO BR BT BW BY BZ CA CD CF CG CH CI CL CM CN CO CR CU CY CZ DE DJ DK DO DZ EC EE EG ER ES ET FI FJ FR GA GB GE GH GM GN GR GT GW GY HN HR HT HU ID IE IL IN IQ IR IS IT JM JO JP KE KG KH KR KW KZ LA LB LK LR LS LT LU LV LY MA MD ME MG MK ML MM MN MR MT MU MW MX MY MZ NA NE NG NI NL NO NP NZ OM PA PE PG PH PK PL PS PT PY QA RO RS RU RW SA SD SE SG SI SK SL SN SO SR SS SV SY TD TG TH TJ TL TN TR TT TW TZ UA UG US UY UZ VE VN YE ZA ZM ZW'.split(' ');
    for (const loc of ['sv', 'en', 'uk', 'ru', 'de', 'fr', 'es', 'it', 'pt', 'pl', 'nl', 'da', 'nb', 'fi', 'et', 'lv', 'lt', 'cs', 'sk', 'hu', 'ro', 'bg', 'el', 'tr', 'ar', 'fa', 'he', 'zh', 'ja', 'ko']) {
      try { const dn = new Intl.DisplayNames([loc], { type: 'region' }); for (const c of codes) { const x = dn.of(c); if (x) countryCodes.set(x.toLowerCase(), c); } } catch { /* ok */ }
    }
  }
  return countryCodes.get(n) || n;
}
export function inPlace(group, place) {
  if (!place || place.level === 'world') return true;
  if (onlyCountry && place.level === 'country') return true;
  if (!group) return false;  // inlägg utan grupp visas bara för hela världen
  const same = (k) => (k === 'country' ? countryKey(group.country) === countryKey(place.country) : !!group[k] && placeKey(group[k], group.country) === placeKey(place[k], place.country));
  if (place.level === 'country') return same('country');
  if (place.level === 'region') return same('country') && same('region');
  if (place.level === 'city') return same('country') && same('city');
  const keys = place.postcodes?.length ? place.postcodes.map(pcKey) : [pcKey(place.postcode)];
  if (!same('country')) return false;
  if (pcKey(group.postcode) && keys.includes(pcKey(group.postcode))) return true;
  // En stadsdel har ofta flera postnummer (Stigberget: 414 62, 414 65 …). Står stadsdelen i gruppens adress räknas den också dit.
  const d = place.district && placeKey(place.district, place.country);
  return !!d && same('city') && (group.address || '').split(',').some((part) => placeKey(part.trim(), group.country) === d);
}
// Var ett inlägg hör hemma: ett evenemang med egen plats räknas dit, annars gruppens plats.
// Var ett inlägg hör hemma: i gruppens plats (även evenemang - adressen visas men styr inte var det syns).
// Inlägg utan grupp har en egen plats som angavs när det skrevs (äldre evenemang utan grupp: adressens plats).
const cityRegion = new Map();
const cityKey = (country, city) => `${countryKey(country)}|${placeKey(city, country)}`;
// Var inlägget syns: där det hör hemma (avsändarens plats) och uppåt. Hur långt ut man ser väljer den som läser (algoritmen, sök).
export const postVisibleAt = (p, place) => inPlace(postPlace(p), place);
export function learnCityRegions(rows = []) {
  for (const r of rows) if (r?.city && r?.region) cityRegion.set(cityKey(r.country, r.city), r.region);
}
export function postPlace(p) {
  if (!p) return null;
  // Ett gruppinlägg kan ha en egen plats (bara för det inlägget) - annars gruppens.
  if (p.group && !p.country && !p.city) return p.group;
  const country = p.country || p.event_country, city = p.city || p.event_city;
  if (!country && !city) return null;
  return { country, city, postcode: p.postcode || p.event_postcode,
    region: p.region || p.event_region || cityRegion.get(cityKey(country, city)) || null };
}
// Ett steg utåt (stadsdel → stad → region → land → hela världen). Nivåer som saknas hoppas över.
// De inre fälten sparas, så att man kan zooma in igen till samma ställe.
// En plats med stad men utan region får regionen från andra platser i samma stad (Göteborg → Västra Götaland).
export function withRegion(place) {
  if (!place?.city || place.region) return place;
  const region = cityRegion.get(cityKey(place.country, place.city));
  return region ? { ...place, region } : place;
}
export function zoomOut(place) {
  place = withRegion(place);
  let i = LEVELS.indexOf(place?.level || 'world') - 1;
  while (i > 0 && !hasLevel(place, LEVELS[i])) i--;
  return i < 0 ? place : { ...place, level: LEVELS[Math.max(0, i)] };
}
// Ett steg inåt, om platsen redan har ett värde där. Annars null (då får man välja).
export function zoomIn(place) {
  const i = LEVELS.indexOf(place?.level || 'world');
  for (let j = i + 1; j < LEVELS.length; j++) {
    if (hasLevel(place, LEVELS[j])) return { ...place, level: LEVELS[j] };
    if (LEVELS[j] !== 'region') return null;   // region kan saknas för en stad, de andra inte
  }
  return null;
}
// Hemplatsen som användaren angav (land, region, stad, postnummer och vilken nivå appen startar på).
// Hemskärmens algoritm: vilken nivå man utgår från (hela världen, eller ens land, region, stad eller stadsdel) och sortering.
// Sparas i webbläsaren. Förvalt: allt från hela världen, senaste först.
export const ALGO_THREAD = '72b399a5-60cf-46dc-97a4-dbc3d731cec2';   // forumtråden "Gör en algoritm" (av Erik Berg) i n/feedback
// show: 'all' eller 'following' (bara de man följer och ens egna grupper).
export function loadAlgo(scope = 'country') {
  try { return { scope, sort: 'new', show: 'all', ...JSON.parse(localStorage.getItem('algoritm') || '{}') }; } catch { return { scope, sort: 'new', show: 'all' }; }
}
export function saveAlgo(a) { try { localStorage.setItem('algoritm', JSON.stringify(a)); } catch {} }
// Platsen som nivån betyder, utifrån ens hemplats. Saknas nivån i hemplatsen blir det närmaste större.
export function algoPlace(scope, home) {
  if (scope === 'world' || !home?.country) return { level: 'world' };
  let level = scope;
  while (level !== 'world' && !hasLevel(home, level)) level = LEVELS[LEVELS.indexOf(level) - 1];
  return level === 'world' ? { level: 'world' } : { level, country: home.country, region: home.region || null, city: home.city || null, postcode: home.postcode || null, district: home.district || null };
}
export function placeFromHome(h) {
  if (!h?.country) return null;
  // Nivån man startar på väljs i Algoritm (Startläge).
  const scope = loadAlgo().scope;
  if (scope === 'world') return { level: 'world' };
  let level = LEVELS.includes(scope) ? scope : 'city';
  while (level !== 'world' && !hasLevel(h, level)) level = LEVELS[LEVELS.indexOf(level) - 1];
  return { level, country: h.country, region: h.region || null, city: h.city || null, postcode: h.postcode || null, district: h.district || null };
}
export const SE_REGIONS = ['Blekinge län', 'Dalarnas län', 'Gotlands län', 'Gävleborgs län', 'Hallands län', 'Jämtlands län', 'Jönköpings län',
  'Kalmar län', 'Kronobergs län', 'Norrbottens län', 'Skåne län', 'Stockholms län', 'Södermanlands län', 'Uppsala län', 'Värmlands län',
  'Västerbottens län', 'Västernorrlands län', 'Västmanlands län', 'Västra Götalands län', 'Örebro län', 'Östergötlands län'];
// Namnet på stadsdelen för ett postnummer, från OpenStreetMap: först Photon, annars Nominatim
// (postnumrets mittpunkt → stadsdel eller by där). Sparas i webbläsaren.
const pcCache = (() => { try { return JSON.parse(localStorage.getItem('pc-names')) || {}; } catch { return {}; } })();
// Nominatim tillåter högst ett anrop per sekund - anropen ställs i kö.
let nomQueue = Promise.resolve();
const nominatim = (path) => {
  const job = nomQueue.then(() => fetch(`https://nominatim.openstreetmap.org/${path}&format=jsonv2&addressdetails=1&accept-language=sv`).then((r) => r.json()));
  nomQueue = job.catch(() => {}).then(() => new Promise((res) => setTimeout(res, 1100)));
  return job;
};
// Riktiga länder, regioner och städer som matchar det man skrivit. Bara sådant får läggas till som ny plats.
// Länder: alla länder. Regioner: i Sverige länen, annars landets egna regioner (OpenStreetMap via Photon).
// Städer: orter i det land man står i (Photon, som klarar halvskrivna ord). Ger [{ country, region, city, lat, lon }].
const realCache = new Map();
const fold = (x) => (x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export function realPlaces(level, text, country) {
  const t = (text || '').trim(), n = fold(t);
  if (t.length < 2) return Promise.resolve([]);
  if (level === 'country') return Promise.resolve(countryNames().filter((c) => fold(c).startsWith(n)).slice(0, 6).map((c) => ({ country: c })));
  if (level !== 'region' && level !== 'city') return Promise.resolve([]);
  // Bara i det land man står i - utan ett riktigt land går det inte att lägga till regioner och städer.
  const code = countryKey(country);
  if (!/^[A-Z]{2}$/.test(code)) return Promise.resolve([]);
  if (level === 'region' && code === 'SE') {
    return Promise.resolve(SE_REGIONS.filter((r) => fold(regionName(r)).split(/[\s-]+/).some((w) => w.startsWith(n)) || fold(regionName(r)).startsWith(n) || fold(r).startsWith(n))
      .map((r) => ({ country, region: r })));
  }
  const key = [level, code, n].join('|');
  if (!realCache.has(key)) {
    const layers = level === 'region' ? '&layer=state' : '&layer=city';
    realCache.set(key, fetch(`https://photon.komoot.io/api/?limit=50&lang=default${layers}&q=${encodeURIComponent(t)}`).then((r) => r.json()).then((res) => {
      const out = [], seen = new Set();
      for (const f of res.features || []) {
        const p = f.properties || {};
        if (p.countrycode !== code || !p.name) continue;
        if (level === 'city' && !['city', 'town', 'village', 'county'].includes(p.osm_value)) continue;
        // Bara namn som börjar som det man skrivit (Photon gissar annars friskt).
        if (!fold(p.name).split(/[\s-]+/).some((w) => w.startsWith(n.split(/\s+/)[0])) ) continue;
        const [lon, lat] = f.geometry?.coordinates || [];
        const x = level === 'region' ? { country, region: p.name } : { country, region: p.state || null, city: p.name, lat, lon };
        const k = [x.region, x.city].join('|').toLowerCase();
        if (!seen.has(k)) { seen.add(k); out.push(x); }
      }
      return out.slice(0, 6);
    }).catch(() => { realCache.delete(key); return []; }));
  }
  return realCache.get(key);
}
// Regionen (länet) för en ort, när Photon inte vet den: OpenStreetMap på ortens koordinater.
export async function regionAt(lat, lon) {
  if (lat == null || lon == null) return null;
  try { const a = (await nominatim(`reverse?lat=${lat}&lon=${lon}&zoom=8`))?.address; return a?.state || a?.county || null; } catch { return null; }
}
// En plats utbredning på kartan ([[syd, väst], [nord, öst]]) - så att kartan kan zooma dit även när inga grupper finns där.
const boundsCache = new Map();
export function placeBounds(place) {
  if (!place || place.level === 'world') return Promise.resolve(null);
  const c = place.country || '';
  const q = place.level === 'district' ? (place.postcode ? `postalcode=${encodeURIComponent(String(place.postcode).replace(/\s/g, ''))}&country=${encodeURIComponent(c)}` : `q=${encodeURIComponent([place.district, place.city, c].filter(Boolean).join(', '))}`)
    : place.level === 'city' ? `city=${encodeURIComponent(place.city || '')}&country=${encodeURIComponent(c)}`
    : place.level === 'region' ? `state=${encodeURIComponent(place.region || '')}&country=${encodeURIComponent(c)}`
    : `country=${encodeURIComponent(c)}`;
  if (!boundsCache.has(q)) {
    boundsCache.set(q, nominatim(`search?${q}&limit=1`).then((r) => {
      const b = r?.[0]?.boundingbox;
      return b ? [[Number(b[0]), Number(b[2])], [Number(b[1]), Number(b[3])]] : null;
    }, () => { boundsCache.delete(q); return null; }));
  }
  return boundsCache.get(q);
}
const areaName = (a = {}) => a.suburb || a.quarter || a.neighbourhood || a.city_district || a.village || a.hamlet || a.town || null;
const NO_DISTRICT = { district: null };   // postnumret finns inte alls
export async function lookupPostcode(postcode, city = '') {
  const d = String(postcode || '').replace(/\D/g, '');
  if (d.length < 5) return null;
  const key = `${d}|${city}`;
  if (pcCache[key]?.district || pcCache[key]?.v === 2) return pcCache[key];   // äldre tomma svar slås upp igen
  let hit = null;
  let failed = false;
  try {
    const r = await fetch(`https://photon.komoot.io/api/?limit=5&lang=default&q=${encodeURIComponent(fmtPostcode(d) + ' ' + city)}`).then((r) => r.json());
    const f = (r.features || []).find((x) => x.properties.osm_value === 'postcode' && x.properties.name?.replace(/\D/g, '') === d)
      || (r.features || []).find((x) => x.properties.postcode?.replace(/\D/g, '') === d);
    if (f) { const p = f.properties; hit = { district: p.district || p.locality || null, city: p.city || p.town || null, region: p.county || p.state || null, country: p.country || null }; }
  } catch { failed = true; }
  if (!hit?.district) {
    try {
      const [pc] = await nominatim(`search?postalcode=${d}&country=se&limit=1`);
      if (pc) {
        const rev = await nominatim(`reverse?lat=${pc.lat}&lon=${pc.lon}&zoom=14`);
        const a = rev?.address || {};
        hit = { district: areaName(a), city: hit?.city || a.city || a.town || (a.municipality || '').replace(/ kommun$/, '') || null,
          region: hit?.region || pc.address?.county || a.county || null, country: hit?.country || a.country || null };
      } else if (!failed) hit = hit || NO_DISTRICT;
      failed = false;
    } catch { if (failed) return null; }   // nätverksfel sparas inte
  }
  pcCache[key] = hit && { ...hit, v: 2 };
  try { localStorage.setItem('pc-names', JSON.stringify(pcCache)); } catch { /* ok */ }
  return hit;
}

// En stadsdel som man skriver namnet på, t.ex. "Sanna" i Göteborg: slås upp hos Nominatim, som ger stadsdelens postnummer.
const districtCache = {};
export async function findDistrict(name, city, country = 'Sverige') {
  const key = `${name}|${city}`.toLowerCase();
  if (key in districtCache) return districtCache[key];
  try {
    const list = await nominatim(`search?q=${encodeURIComponent([name, city, country].filter(Boolean).join(', '))}&limit=3`);
    const f = list.find((x) => ['suburb', 'quarter', 'neighbourhood', 'city_district', 'village', 'hamlet', 'town'].includes(x.addresstype)) || list[0];
    if (!f) return (districtCache[key] = null);
    let pc = f.address?.postcode;
    if (!pc) pc = (await nominatim(`reverse?lat=${f.lat}&lon=${f.lon}&zoom=18`))?.address?.postcode;
    return (districtCache[key] = { district: f.name || name, postcode: pc ? fmtPostcode(pc) : null,
      city: f.address?.city || f.address?.town || city, region: f.address?.county || null, country: f.address?.country || country });
  } catch { return null; }
}
export const countryNames = () => {
  try {
    const dn = new Intl.DisplayNames(['sv'], { type: 'region' });
    const codes = 'AD AE AF AL AM AO AR AT AU AZ BA BD BE BF BG BH BI BJ BO BR BT BW BY BZ CA CD CF CG CH CI CL CM CN CO CR CU CY CZ DE DJ DK DO DZ EC EE EG ER ES ET FI FJ FR GA GB GE GH GM GN GR GT GW GY HN HR HT HU ID IE IL IN IQ IR IS IT JM JO JP KE KG KH KR KW KZ LA LB LK LR LS LT LU LV LY MA MD ME MG MK ML MM MN MR MT MU MW MX MY MZ NA NE NG NI NL NO NP NZ OM PA PE PG PH PK PL PS PT PY QA RO RS RU RW SA SD SE SG SI SK SL SN SO SR SS SV SY TD TG TH TJ TL TN TR TT TW TZ UA UG US UY UZ VE VN YE ZA ZM ZW'.split(' ');
    return codes.map((c) => dn.of(c)).sort((a, b) => a.localeCompare(b, 'sv'));
  } catch { return ['Sverige', 'Norge', 'Danmark', 'Finland']; }
};

// "kooperativ.se" → "https://kooperativ.se". Tomt → null.
export function normalizeUrl(u) {
  u = (u || '').trim();
  if (!u) return null;
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  try { return new URL(u).href; } catch { throw new Error('Webbadressen ser inte rätt ut.'); }
}
export const prettyUrl = (u) => u.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
// Ämnen som föreslås för vanliga inlägg (fler kan skapas).
const DEFAULT_CATEGORIES = ['Energi', 'Byggmetod', 'Off-grid', 'Vatten', 'Avfall', 'Mat', 'Ekonomi'];
export const PAYOUT_BANK_LIMIT = 5000; // över detta belopp betalas till bankkonto i stället för Swish

export const fmtKr = (n) => new Intl.NumberFormat('sv-SE').format(Math.round(Number(n) || 0)) + ' kr';
export const fmtDate = (iso) => new Date(iso).toLocaleDateString(locale, { day: 'numeric', month: 'long' });

// Hänvisningar (@Namn) sparas i texten som @[Namn](id) och visas som @Namn med länk.
// id är en person (bara id), en grupp (g:id), ett inlägg (p:id) eller en forumtråd (t:id).
export const MENTION_RE = /@\[([^\]\n]{1,80})\]\(((?:[gpt]:)?[0-9a-f-]{36})\)/g;
export const mentionHref = (id) => (id.startsWith('g:') ? '#/grupp/' + id.slice(2) : id.startsWith('p:') ? '#/post/' + id.slice(2) : id.startsWith('t:') ? '#/feedback/' + id.slice(2) : '#/profil/' + id);
// Block på en egen rad i texten: inlägg ({{poster:p:id,t:id}}), en omröstning ({{omrostning:id|Ja|Nej}}) och en fil ({{fil:url|namn|storlek}}).
const BLOCK_RE = /\{\{(poster|omrostning|fil):([^}\n]*)\}\}/g;
export const BLOCK_LINE = /^\{\{(poster|omrostning|fil):([^}\n]*)\}\}$/;
// Text utan formatering: @Namn i stället för @[Namn](id), inga block, inga stjärnor för fet/kursiv.
export const plainText = (t) => String(t ?? '').replace(BLOCK_RE, '').replace(MENTION_RE, '@$1')
  .replace(/\\\*/g, '\u0001').replace(/\*/g, '').replace(/\u0001/g, '*').replace(/\n{3,}/g, '\n\n').trim();
// Texten i flödet: löpande, utan tomma rader och block (omröstningar, filer, inlagda poster) - de visas på inläggets sida.
export const previewText = (t) => String(t ?? '').replace(BLOCK_RE, '').replace(/\s*\n\s*/g, ' ').trim();
export const hasBlocks = (t) => String(t ?? '').search(BLOCK_RE) >= 0;
// Taggar skrivs direkt i texten: #odling. Inte i webbadresser (…/#ankare) eller mitt i ord.
const TAG_RE = /(^|[^\p{L}\p{N}_&/#\\])#([\p{L}\p{N}_][\p{L}\p{N}_-]{0,39})/gu;
export function extractTags(text) {
  const t = plainText(String(text ?? '').replace(MENTION_RE, ' ')).replace(/https?:\/\/\S+|www\.\S+/g, ' ');
  const out = [];
  for (const m of t.matchAll(TAG_RE)) { const tag = m[2].replace(/-+$/, ''); if (tag && !out.some((x) => x.toLowerCase() === tag.toLowerCase())) out.push(tag); }
  return out.slice(0, 20);
}
// En rad text → delar med fet/kursiv och omnämnanden. ** = fet, * = kursiv, \* = en stjärna.
// Används både av editorn (när en sparad text öppnas) och när texten visas. Stjärnor som aldrig stängs räknas som vanliga tecken.
const INLINE_RE = /@\[([^\]\n]{1,80})\]\(((?:[gpt]:)?[0-9a-f-]{36})\)|\\\*|\*+/g;
export function parseInline(line) {
  const toks = [];
  let last = 0;
  for (const m of String(line).matchAll(INLINE_RE)) {
    if (m.index > last) toks.push({ t: 'text', text: line.slice(last, m.index) });
    if (m[1] != null) toks.push({ t: 'mention', label: m[1], id: m[2] });
    else if (m[0] === '\\*') toks.push({ t: 'text', text: '*' });
    else toks.push({ t: 'star', n: m[0].length, raw: m[0] });
    last = m.index + m[0].length;
  }
  if (last < line.length) toks.push({ t: 'text', text: line.slice(last) });
  const flip = (k) => (k.n === 1 ? ['i'] : k.n === 2 ? ['b'] : k.n === 3 ? ['b', 'i'] : []);
  // Stjärnor som inte stängs på raden blir vanliga tecken.
  for (let guard = 0; guard < 10; guard++) {
    const open = { b: null, i: null };
    for (const k of toks) if (k.t === 'star') for (const f of flip(k)) open[f] = open[f] ? null : k;
    const bad = open.b || open.i;
    if (!bad) break;
    bad.t = 'text'; bad.text = bad.raw;
  }
  const out = [];
  let b = false, i = false;
  for (const k of toks) {
    if (k.t === 'star') { if (k.n > 3) out.push({ t: 'text', text: k.raw, b, i }); else for (const f of flip(k)) { if (f === 'b') b = !b; else i = !i; } continue; }
    const prev = out[out.length - 1];
    if (k.t === 'text' && prev?.t === 'text' && prev.b === b && prev.i === i) prev.text += k.text;
    else out.push({ ...k, b, i });
  }
  return out;
}
// Diskussioner: taggarna skrivs i ett eget fält och sparas som en sista rad i texten (#odling #vatten), som alla andra taggar.
const TAG_LINE = /^\s*(#[\p{L}\p{N}_][\p{L}\p{N}_-]*[\s,]*)+$/u;
export const cleanTag = (s) => String(s || '').trim().replace(/^#+/, '').replace(/\s+/g, '-').replace(/[^\p{L}\p{N}_-]/gu, '').replace(/^-+/, '').slice(0, 40).replace(/-+$/, '');
export const sameTag = (a, b) => a.toLowerCase() === b.toLowerCase();
export function splitTags(body) {
  const lines = String(body || '').trimEnd().split('\n');
  if (!TAG_LINE.test(lines[lines.length - 1])) return { body: body || '', tags: [] };
  const tags = extractTags(lines.pop());
  return { body: lines.join('\n').trimEnd(), tags };
}
export function joinTags(body, tags) {
  const text = (body || '').trim(), had = extractTags(text);
  return [text, tags.filter((t) => !had.some((h) => sameTag(h, t))).map((t) => '#' + t).join(' ')].filter(Boolean).join('\n');
}
// En tråd som den visas i flödet, bland inläggen. Trådar från de gamla samtalen (n/namn) har samtalets namn som tagg,
// och följer samtalets grupp, plats och synlighet.
export const DISCUSSIONS = 'diskussioner';
export function asDiscussion(t) {
  const f = t.forum || {}, tags = extractTags(t.body);
  if (f.slug && f.slug !== DISCUSSIONS && !tags.some((x) => sameTag(x, f.slug))) tags.push(f.slug);
  const own = t.group || t.country || t.city;
  return { ...t, discussion: true, kind: 'diskussion', categories: tags, slides: [], group: t.group || f.group || null, group_id: t.group_id || f.group?.id || null,
    visible_to: t.visible_to?.length ? t.visible_to : f.visible_to || null,
    ...(own ? {} : { country: f.country, region: f.region, city: f.city, postcode: f.postcode }) };
}
export const plainLabel = (s) => String(s || '').replace(MENTION_RE, '$1').replace(/[\[\]()\n{}|*]/g, ' ').replace(/\s+/g, ' ').trim();
export function timeAgo(iso) {
  const s = (Date.now() - new Date(iso)) / 1000;
  if (s < 60) return 'nyss';
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86400) return `${Math.floor(s / 3600)} tim`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)} d`;
  return new Date(iso).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: s > 300 * 86400 ? 'numeric' : undefined });
}

export const sortCategories = (names) => [
  ...DEFAULT_CATEGORIES.filter((d) => names.includes(d)),
  ...names.filter((n) => !DEFAULT_CATEGORIES.includes(n)).sort((a, b) => a.localeCompare(b, 'sv')),
];

// Räknar ut läget för en finansiering utifrån kommentarernas status.
export function financeSummary(post, comments) {
  if (post.fin_total == null) return null;
  let granted = 0, paid = 0, pending = 0;
  for (const c of comments) {
    if (c.status === 'granted') granted += Number(c.applied_amount);
    else if (c.status === 'paid') paid += Number(c.applied_amount);
    else if (c.status === 'applied') pending++;
  }
  const total = Number(post.fin_total);
  const expired = !!post.fin_expires_at && new Date(post.fin_expires_at) < new Date();
  const remaining = Math.max(0, total - granted - paid);
  return {
    total, mode: post.fin_mode, granted, paid, pending, remaining,
    closed: !!post.fin_closed, expired, expires_at: post.fin_expires_at,
    open: !post.fin_closed && !expired && remaining > 0,
  };
}

// Stängda/utgångna finansieringar visas inte i flödena (men finns kvar på profil och gruppsida).
export const visibleInFeed = (p) => !p.finance || !(p.finance.closed || p.finance.expired);

// Kontroll av ett nytt/ändrat inlägg, gemensam för båda backends.
export function normalizePostInput(input) {
  const kind = POST_TYPES[input.type] ? input.type : 'vanlig';
  const clean = (xs) => [...new Set((xs || []).map((c) => c.trim()).filter(Boolean))];
  const slides = input.slides || [];
  const caption = (input.caption || '').trim();
  // Evenemang: första raden i texten är rubriken. Andra textinlägg har en egen rubrik (med bild eller video ingen).
  const title = input.event ? eventParts({ caption }).title : slides.length ? null : String(input.title || '').replace(/\s+/g, ' ').trim().slice(0, 140) || null;
  // Taggarna står i texten (#odling).
  const categories = extractTags(caption);
  if (!slides.length && !caption && !title) throw new Error('Skriv en rubrik eller lite text - eller lägg till en bild.');
  let finance = null, space = null;
  // Finansiering och resurser: behövs / finns (/ tips). Belopp och sista dag är valfria - resten i kommentarerna.
  const stance = STANCES[kind]?.[input.stance] ? input.stance : STANCE_DEFAULT[kind] || null;
  const amountNum = Number(String(input.amount ?? '').replace(/[\s kr]/g, '').replace(',', '.'));
  const amount = (kind === 'finansiering' || (kind === 'marknad' && input.stance === 'saljes')) && input.amount !== '' && input.amount != null && amountNum >= 0 ? amountNum : null;
  // Marknad: enhet (kg, st, liter …) och hur mycket som finns (eller önskas).
  const qtyNum = Number(String(input.quantity ?? '').replace(',', '.').replace(/\s/g, ''));
  const quantity = kind === 'marknad' && input.quantity !== '' && input.quantity != null && qtyNum >= 0 ? qtyNum : null;
  const unit = kind === 'marknad' ? String(input.unit || '').trim().slice(0, 20) || null : null;
  if (kind === 'marknad' && !FREE_STANCES.includes(input.stance) && input.amount !== '' && input.amount != null && !(amountNum >= 0)) throw new Error('Priset ska vara en siffra (kr).');
  if (kind === 'marknad' && input.quantity !== '' && input.quantity != null && !(qtyNum >= 0)) throw new Error('Mängden ska vara en siffra.');
  const deadline = kind === 'finansiering' || kind === 'lokal' || kind === 'marknad' ? (input.deadline || null) : null;
  // Pengar behövs = en insamling: mål, sista dag och vart pengarna ska swishas måste finnas.
  const fundraiser = kind === 'finansiering' && stance === 'behovs';
  const swish = fundraiser ? String(input.swish || '').trim() || null : null;
  const swishName = fundraiser ? String(input.swishName || '').trim() || null : null;
  if (fundraiser) {
    if (!(amount > 0)) throw new Error('Skriv hur mycket pengar som behövs.');
    if (!deadline) throw new Error('Välj hur länge insamlingen ska pågå (sista dag).');
    if (!swish || String(swish).replace(/\D/g, '').length < 7) throw new Error('Skriv vilket Swishnummer pengarna ska skickas till.');
    if (!swishName) throw new Error('Skriv vem som tar emot pengarna (namnet som syns i Swish).');
  }
  if (kind === 'lokal') {
    const functions = clean(input.space?.functions);
    if (!functions.length) throw new Error('Ange minst en sak som beskriver resursen.');
    const cost = SPACE_COSTS[input.space?.cost] ? input.space.cost : 'gratis';
    space = { functions, cost, price: cost === 'kostar' ? (input.space?.price || '').trim() || null : null };
  }
  let event = null;
  if (input.event && kind !== 'finansiering') {
    const e = input.event;
    if (!e.date || !e.start) throw new Error('Ange datum och starttid för eventet.');
    const start = new Date(`${e.date}T${e.start}`);
    const end = e.end ? new Date(`${e.date}T${e.end}`) : null;
    if (isNaN(start)) throw new Error('Datum eller tid ser inte rätt ut.');
    if (end && end <= start) end.setDate(end.getDate() + 1);   // slutar efter midnatt
    event = { start: start.toISOString(), end: end ? end.toISOString() : null, address: (e.address || '').trim() || null, postcode: e.postcode || null,
      city: e.city || null, region: e.region || null, country: e.country || null, lat: e.lat ?? null, lng: e.lng ?? null, rsvp: e.rsvp !== false };
  }
  const place = input.place ? { country: input.place.country || null, region: input.place.region || null, city: input.place.city || null, postcode: input.place.postcode || null } : null;
  const visibleTo = [...new Set((input.visibleTo || []).filter(Boolean))];
  // Anonymt: ingen grupp och inte finansiering (insamlingar behöver någon som står för dem).
  const anonymous = !!input.anonymous && kind !== 'finansiering';
  return { title, stance, amount, deadline, unit, quantity, swish, swishName, visibleTo, place, anonymous, groupId: anonymous ? null : input.groupId || null, asGroup: !anonymous && !!(input.asGroup && input.groupId), caption, slides, kind, categories, isResource: kind !== 'vanlig' || categories.length > 0, finance, space, event };
}

// En bild ur en video (en halv sekund in, eller mitten på en kortare video) som JPEG - blir videons miniatyrbild.
// Går det inte att läsa videon (t.ex. ett format webbläsaren inte kan spela) blir det null, och då visas videon själv.
export async function videoFrame(file, max = 1280, quality = 0.82) {
  const url = URL.createObjectURL(file);
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
  const once = (ev) => new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('timeout')), 10000);
    v.addEventListener(ev, () => { clearTimeout(t); res(); }, { once: true });
    v.addEventListener('error', () => { clearTimeout(t); rej(new Error('video')); }, { once: true });
  });
  try {
    await once('loadeddata');
    const at = Math.min(0.5, (v.duration || 1) / 2);
    if (Math.abs(v.currentTime - at) > 0.01) { const seek = once('seeked'); v.currentTime = at; await seek; }
    if (!v.videoWidth) return null;
    const scale = Math.min(1, max / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(v.videoWidth * scale);
    c.height = Math.round(v.videoHeight * scale);
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
    return await new Promise((res) => c.toBlob(res, 'image/jpeg', quality));
  } catch { return null; } finally {
    v.removeAttribute('src'); v.load();
    URL.revokeObjectURL(url);
  }
}

// Rörliga bilder (GIF eller WebP med flera bildrutor) laddas upp som de är. Ritas de om blir de stillbilder.
export const MOVING_MAX = 20 * 1024 * 1024;
export async function isMoving(file) {
  if (!file || !/^image\/(gif|webp)$/.test(file.type)) return false;
  const b = new Uint8Array(await file.arrayBuffer());
  if (file.type === 'image/webp') return b.length > 20 && String.fromCharCode(...b.subarray(12, 16)) === 'VP8X' && (b[20] & 2) !== 0;
  let n = 0;   // en GIF har ett sånt här block före varje bildruta
  for (let i = 0; i < b.length - 8; i++) if (b[i] === 0x21 && b[i + 1] === 0xF9 && b[i + 2] === 4 && b[i + 7] === 0 && (b[i + 8] === 0x2C || b[i + 8] === 0x21) && ++n > 1) return true;
  return false;
}
// Uppladdade bilder är alltid .jpg utom de rörliga.
export const isMovingUrl = (url) => /\.(gif|webp)$/i.test(url || '') || /^data:image\/(gif|webp)/.test(url || '');

export async function resizeImage(file, max = 1280, quality = 0.82) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('Kunde inte läsa bilden.'));
      i.src = url;
    });
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff'; // genomskinliga bilder (PNG) får vit bakgrund i stället för svart
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((res) => c.toBlob(res, 'image/jpeg', quality));
  } finally {
    URL.revokeObjectURL(url);
  }
}

// En liten suddig förhandsbild (16 px bred, några hundra byte) som visas direkt medan den riktiga bilden laddas.
// Forum: samtalens namn skrivs n/namn - små bokstäver, siffror och bindestreck.
export function forumSlug(s) {
  return String(s || '').toLowerCase().trim().replace(/^o\//, '').replace(/[\s_]+/g, '-').replace(/[^a-z0-9åäö-]/g, '').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
}
export async function tinyPlaceholder(src) {
  const img = await new Promise((res, rej) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => rej(new Error('Kunde inte läsa bilden.')); i.src = src; });
  const w = 16, h = Math.max(1, Math.round((16 * img.naturalHeight) / img.naturalWidth));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(img, 0, 0, w, h);
  return c.toDataURL('image/jpeg', 0.6);
}
export const blobToDataURL = (blob) => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(r.result);
  r.onerror = rej;
  r.readAsDataURL(blob);
});

// Slår upp en adress på OpenStreetMap (Nominatim) för att kunna visa gruppen på kartan.
// Hittas inte adressen provas staden. Ger null om inget hittas.
export async function geocode({ address, city, region, country }) {
  const tries = [[address, city, region, country], [city, region, country]]
    .map((parts) => parts.filter((x) => (x || '').trim()).join(', '))
    .filter((q, i, all) => q && all.indexOf(q) === i);
  for (const q of tries) {
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&accept-language=sv&q=${encodeURIComponent(q)}`);
      const [hit] = await r.json();
      if (hit) return { lat: Number(hit.lat), lng: Number(hit.lon) };
    } catch { /* försök nästa */ }
  }
  return null;
}

// Evenemang: fälten som sparas på inlägget.
export const eventColumns = (ev) => ev ? {
  is_event: true, event_start: ev.start, event_end: ev.end, event_address: ev.address, event_postcode: ev.postcode,
  event_city: ev.city, event_region: ev.region, event_country: ev.country, event_lat: ev.lat, event_lng: ev.lng, event_rsvp: ev.rsvp,
} : { is_event: false, event_start: null, event_end: null, event_address: null, event_postcode: null, event_city: null,
  event_region: null, event_country: null, event_lat: null, event_lng: null, event_rsvp: true };

// Evenemang: första raden i texten är rubriken, resten är brödtext (som i Obsidian). Hela texten ligger i caption; rubriken
// sparas också i title. Äldre evenemang utan bild har rubriken bara i title. En första rad över 140 tecken är inte en rubrik.
export const TITLE_MAX = 140;
const oneLine = (s) => plainText(s).replace(/\s+/g, ' ').trim();
export function eventParts(p) {
  const caption = (p.caption || '').trim();
  const i = caption.indexOf('\n');
  const first = i < 0 ? caption : caption.slice(0, i), title = oneLine(first);
  const ok = !!title && title.length <= TITLE_MAX;
  if (p.title && !(ok && title === oneLine(p.title))) return { title: p.title, line: p.title, body: caption };
  return ok ? { title, line: first.trim(), body: i < 0 ? '' : caption.slice(i + 1).trim() } : { title: null, line: null, body: caption };
}
// Hela texten så som den skrivs i redigeraren: rubriken på första raden.
export const eventText = (p) => { const e = eventParts(p); return [e.line, e.body].filter(Boolean).join('\n'); };
export const eventTitle = (p) => eventParts(p).title || plainText(p.caption || '').split(/\n|(?<=[.!?])\s/)[0].slice(0, 80) || 'Event';
export const fmtEventTime = (p) => {
  const s = new Date(p.event_start), e = p.event_end ? new Date(p.event_end) : null;
  const day = s.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' });
  const t = (d) => d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  return `${day.charAt(0).toUpperCase() + day.slice(1)} ${{ en: 'at', uk: 'о' }[lang] || 'kl'} ${t(s)}${e ? '-' + t(e) : ''}`;
};

// Har man lagt till kalenderprenumerationen (på den här enheten)?
export const calendarSubscribed = () => { try { return !!localStorage.getItem('kalender-prenumererar'); } catch { return false; } };

// Minne: kategorier från början (ur beskrivningen av plattformen). Man kan också skapa egna när man sparar.
export const MEMORY_THEMES = [
  { name: 'Bygga & bo', about: 'Byggemenskaper, kollektivhus, material och renovering' },
  { name: 'Mat & odling', about: 'Odling, andelsjordbruk, frön och mat tillsammans' },
  { name: 'Energi', about: 'Solel, värme och energigemenskaper' },
  { name: 'Vatten & avfall', about: 'Gråvatten, kompost och kretslopp' },
  { name: 'Produktion & reparation', about: 'Verkstäder, lagning och lokal tillverkning' },
  { name: 'Ekonomi & delning', about: 'Finansiering, delningsekonomi och kooperativ' },
  { name: 'Rättvisa & organisering', about: 'Föreningar, beslut, inkludering och påverkan' },
  { name: 'Relationer & gemenskap', about: 'Grannskap, möten och att ta hand om varandra' },
];

// Kategorierna ett inlägg ligger i: Redaktionens val om det finns, annars alla som valts när någon sparat det
// (de som valts av flest först).
export function postThemes(p, votes = []) {
  if (p.memory_themes?.length) return [...p.memory_themes];
  if (p.memory_theme) return [p.memory_theme];
  // Annars gäller kategorin som den första som sparade inlägget valde (Redaktionen kan flytta det, och det går före).
  const first = [...votes].filter((v) => v.themes?.length || v.theme).sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''))[0];
  return first ? [...(first.themes?.length ? first.themes : [first.theme])] : [];
}

// "Gråvattengruppens panel" - svensk genitiv: inget extra s efter s, x eller z.
export const panelTitle = (name) => (/[sxz]$/i.test(name) ? `${name} panel` : `${name}s panel`);

// Egen adress för personer, grupper och aktörer: natet.org/namn. Samma regel som i databasen (064-adresser.sql).
// Mappar och sidor som redan finns på natet.org kan inte bli någons namn.
export const RESERVED_NAMES = ['js', 'css', 'icons', 'tools', 'scripts', 'supabase', 'om', 'ny', 'sok', 'grupp', 'profil', 'post', 'karta', 'natverk',
  'kalender', 'meddelanden', 'samtal', 'notiser', 'hjalp', 'admin', 'redaktion', 'installningar', 'integritet', 'index', 'api', 'ap', 'app', 'well-known'];
export function slugify(name) {
  const from = 'åäàáâãæçèéêëìíîïñòóôõöøùúûüýÿ', to = 'aaaaaaaceeeeiiiinoooooouuuuyy';
  let s = String(name || '').toLowerCase().split('').map((c) => (from.includes(c) ? to[from.indexOf(c)] : c)).join('');
  s = s.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/g, '');
  return s.length >= 2 ? s : '';
}
export const HANDLE_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

// "Bara de jag följer": ett särskilt id i visible_to (inlägg, trådar, samtal). Då ser de personer den som postar följer,
// och verifierade medlemmar i grupper den följer. Samma id i databasen (065-bara-de-jag-foljer.sql).
export const FOLLOWING_ID = '00000000-0000-4000-8000-00000000f011';

// Var en person håller till. Finns bara för den som godkänt att platsen visas (home är annars tom).
export const livesIn = (u, place) => !!u.home?.country && (place.level === 'country' ? countryKey(u.home.country) === countryKey(place.country) : inPlace({ ...u.home, address: u.home.district }, place));
// "Stigberget, 414 62 Göteborg, Sverige" - ner till postnummer.
export function homeText(h, withCountry = true) {
  if (!h?.country) return '';
  const city = [h.postcode && fmtPostcode(h.postcode, h.country), h.city].filter(Boolean).join(' ');
  return [h.district, city || (h.region && regionName(h.region)), withCountry && countryName(h.country)].filter(Boolean).join(', ');
}
