// Lägga till appen på hemskärmen: vad som går i just den här telefonen och webbläsaren.
// Chrome, Edge, Samsung Internet och Opera på Android (och Chrome/Edge på datorn) kan fråga direkt: index.html sparar
// webbläsarens fråga i window.installPrompt. iPhone låter ingen webbsida göra det - där visas stegen i stället.
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || !!navigator.standalone;

export function installEnv(ua = navigator.userAgent, touch = navigator.maxTouchPoints || 0) {
  const os = /iPad/.test(ua) || (/Macintosh/.test(ua) && touch > 1) ? 'ipad' : /iPhone|iPod/.test(ua) ? 'iphone' : /Android/.test(ua) ? 'android' : /Macintosh/.test(ua) ? 'mac' : 'dator';
  const ios = os === 'iphone' || os === 'ipad';
  // Webbläsaren inuti en annan app (Instagram, Facebook, Messenger …) kan aldrig spara till hemskärmen.
  const inApp = /FBAN|FBAV|FB_IAB|Instagram|\bLine\/|Snapchat|TikTok|musical_ly|LinkedInApp|Pinterest\/|MicroMessenger/i.test(ua) || (os === 'android' && /; wv\)/.test(ua)) || (ios && !/Safari\//.test(ua));
  const browser = /CriOS/.test(ua) ? 'chrome' : /FxiOS|Firefox\//.test(ua) ? 'firefox' : /EdgiOS|EdgA?\//.test(ua) ? 'edge' : /SamsungBrowser/.test(ua) ? 'samsung'
    : /OPR\/|OPT\//.test(ua) ? 'opera' : /Chrome\//.test(ua) ? 'chrome' : /Safari\//.test(ua) ? 'safari' : 'annan';
  return { os, ios, inApp, browser, version: Number(ua.match(/Version\/(\d+)/)?.[1]) || 0 };
}

export const canPrompt = () => !!window.installPrompt || 'install' in navigator;
// Måste anropas direkt i ett klick. 'ja', 'nej' eller kastar ett fel.
export async function promptInstall() {
  const p = window.installPrompt;
  if (p) {
    window.installPrompt = null;   // frågan kan bara visas en gång
    p.prompt();
    const { outcome } = await p.userChoice;
    return outcome === 'accepted' ? 'ja' : 'nej';
  }
  try { await navigator.install(); return 'ja'; } catch (e) { if (e.name === 'AbortError') return 'nej'; throw e; }
}
