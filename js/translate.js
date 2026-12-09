// "Översätt" under det användare skrivit, när texten verkar vara på ett annat språk än appens.
// Inget sparas och ingen server behövs: i Chrome översätter webbläsaren själv (på enheten, texten lämnar den inte),
// annars blir knappen en länk till Google Översätt (texten skickas dit först när man trycker på den).
import { lang } from './i18n.js';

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

export const isForeign = (text) => { const g = guessLang(text); return !!g && g !== lang; };

const translators = new Map();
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
