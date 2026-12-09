// Det användare skrivit på ett annat språk än appens översätts automatiskt när det syns på skärmen, om webbläsaren
// har en översättare för språket (på enheten). Annars en liten "Översätt" under texten.
// Inget sparas och ingen server behövs: i Chrome översätter webbläsaren själv (på enheten, texten lämnar den inte),
// annars blir knappen en länk till Google Översätt (texten skickas dit först när man trycker på den).
import { lang, hkey } from './i18n.js';

const WORDS = {
  sv: /\b(och|att|det|som|för|inte|med|är|jag|vi|på|en|ett|har|kan|till|vill|hur|eller|också|här|alla|vår|oss)\b/gi,
  en: /\b(the|and|to|of|is|we|you|for|with|that|this|are|have|can|our|will|be|it|on|in|from|how|or|also)\b/gi,
};

// Gissa språket: kyrilliska bokstäver = ukrainska (eller ryska), annars vanliga småord. null = för kort eller osäkert.
export function guessLang(text) {
  const s = String(text || '').replace(/https?:\/\/\S+|\{\{[^}]*\}\}|[@#][\p{L}\p{N}_-]+/gu, ' ');
  const letters = (s.match(/\p{L}/gu) || []).length;
  if (letters < 12) return null;
  const cyr = (s.match(/[Ѐ-ӿ]/g) || []).length;
  if (cyr / letters > 0.3) return /[іїєґ]/i.test(s) || !/[ыэъё]/i.test(s) ? 'uk' : 'ru';
  const sv = (s.match(WORDS.sv) || []).length + (/[åäö]/i.test(s) ? 2 : 0);
  const en = (s.match(WORDS.en) || []).length;
  if (sv + en < 2) return null;
  return sv > en ? 'sv' : en > sv ? 'en' : null;
}


const translators = new Map();
const avail = new Map();   // från-språk → 'available' | 'downloadable' | … (frågas en gång per besök)

// Kan texten översättas automatiskt, utan att man tryckt? Bara när webbläsarens översättare redan finns på
// enheten för språkparet – att ladda ner en ny språkmodell kräver ett tryck (då visas knappen Översätt).
export async function canAutoTranslate(from) {
  const T = globalThis.Translator;
  if (!T?.availability || !from || from === lang) return false;
  if (!avail.has(from)) avail.set(from, await within(4000, T.availability({ sourceLanguage: from, targetLanguage: lang })).catch(() => null));
  return avail.get(from) === 'available';
}

// Det som redan översatts sparas i webbläsaren (de senaste 300 texterna), så det är direkt nästa gång.
const SAVED_KEY = 'oversatt';
let saved = null;
const savedMap = () => { if (!saved) { try { saved = new Map(JSON.parse(localStorage.getItem(SAVED_KEY) || '[]')); } catch { saved = new Map(); } } return saved; };
const tKey = (text) => lang + ':' + hkey(text);
export const savedTranslation = (text) => savedMap().get(tKey(text)) ?? null;
export function saveTranslation(text, tr) {
  const m = savedMap(); m.delete(tKey(text)); m.set(tKey(text), tr);
  while (m.size > 300) m.delete(m.keys().next().value);
  try { localStorage.setItem(SAVED_KEY, JSON.stringify([...m])); } catch { /* fullt – ok */ }
}
const within = (ms, p) => Promise.race([p, new Promise((r) => setTimeout(() => r(null), ms))]);
// Översätt med webbläsarens inbyggda översättare. Ger null om den inte finns för det här språkparet
// eller inte svarar i tid (då visas en länk till Google Översätt i stället).
export const translateHere = (text, from) => within(20000, translateBuiltIn(text, from));
async function translateBuiltIn(text, from) {
  const T = globalThis.Translator;
  if (!T?.create) return null;
  const key = `${from}>${lang}`;
  try {
    if (!translators.has(key)) {
      const ok = await within(4000, T.availability({ sourceLanguage: from, targetLanguage: lang }));
      if (ok == null) return null;   // svarar inte – försök igen nästa gång
      if (ok === 'unavailable') { translators.set(key, null); return null; }
      translators.set(key, await T.create({ sourceLanguage: from, targetLanguage: lang }));
    }
    const tr = translators.get(key);
    return tr ? await tr.translate(text) : null;
  } catch { return null; }
}

export const googleTranslateUrl = (text) => 'https://translate.google.com/?' + new URLSearchParams({ sl: 'auto', tl: lang, text: String(text).slice(0, 4500), op: 'translate' });
