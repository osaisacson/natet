// Frågetecknet: feedback, om plattformen, Redaktionen, finansiering och det juridiska.
import { EDITOR_POWERS } from './roles.js';
import { html, useState, useEffect } from '../lib.js';
import { api } from '../api/index.js';
import { useStore, useAsync, go, attempt, toast } from '../store.js';
import { Icon, Avatar, Header, Loading, linkify, MentionField, LangSwitch, useCommentBox, setCommentBox, closeCommentBox } from '../ui.js';
import { timeAgo } from '../util.js';
import { needAccount } from '../visitor.js';
import { CONTACT_EMAIL } from '../config.js';

const OPEN_COLLECTIVE = 'https://opencollective.com/post-growth-sverige';

function About() {
  return html`<div class="about">
    <blockquote><p>Growth has costs as well as benefits, but we usually don’t count the costs.</p><cite>Meadows (1999)</cite></blockquote>
    <blockquote><p>Earth is now well outside of the safe operating space for humanity.</p><cite>Richardson et al. (2023)</cite></blockquote>
    <p>Vi lever i en tid som präglas av ett akut behov av förändring. Vi behöver omorientera samhället mot ett annat mål, där vi fokuserar på att både hålla oss inom planetens gränser och att ge alla en god levnadsstandard.
      Men en sådan omställning är ingen liten uppgift. I praktiken innebär det att nästan allt behöver bli annorlunda än i dag:</p>
    <blockquote><p>…everything will need to be different: different activities, different forms and uses of energy, different relations, different gender roles,
      different allocations of time between paid and non-paid work, different relations with the non-human world.</p><cite>Kallis et al. (2014, s. 33)</cite></blockquote>
    <p>En sådan omställning är inte lätt att föreställa sig, och samma lösning passar inte alla. Vi behöver hitta sätt att känna att det är hanterbart:
      jobba i en skala som går att greppa, och pröva oss fram till sätt som passar både förutsättningarna och människorna på platsen.</p>
    <p>Sverige har fler sådana omställningsplatser än man kanske tror - från ekobyar till byggemenskaper, från makerspaces till stödstrukturer,
      från konstnärskollektiv till odlingsgrupper. Alla undersöker, på ett eller annat sätt, hur man i praktiken kan göra${' '}<em>småskaliga omkonfigurationer av samhället</em>: hur vi kan bygga, bo, äta, producera, hantera energi och avfall, skapa rättvisa och relationer - annorlunda.</p>
    <p>Den här plattformen finns för att vi ska bli synliga för varandra och kunna dela det vi gör.</p>
    <p>För vi är fler än man tror, och tillsammans är vi starka. Hur äter man en elefant? <em>Bit för bit.</em></p>
  </div>`;
}

// Villkoren - visas på hjälpsidan och kan fällas ut när man skapar konto.
export const Terms = () => html`<div class="prose">
  <p>Nätet är en ideell, öppen plattform som drivs av Redaktionen. Den är gratis och har ingen reklam.</p>
  <ul>
    <li><b>Du måste vara minst 13 år</b> för att skapa ett konto.</li>
    <li><b>Du ansvarar för det du lägger upp.</b> Lägg bara upp sådant du har rätt att dela, och fråga innan du lägger upp bilder där andra syns.</li>
    <li><b>Inget olagligt, hatiskt, hotfullt eller trakasserande</b>, ingen spam och inga andras personuppgifter utan lov.</li>
    <li><b>Finansiering och resurser</b> avtalas direkt mellan grupperna. Plattformen hanterar inga pengar och ansvarar inte för överenskommelser mellan användare.</li>
    <li><b>Redaktionen</b> kan ta bort inlägg, grupper och konton som bryter mot villkoren.</li>
    <li>Du kan när som helst radera ditt konto. Då försvinner din profil, dina inlägg, kommentarer och meddelanden.</li>
    <li>Ändras villkoren meddelar vi det i appen.</li>
  </ul>
</div>`;

function Section({ title, open = false, children }) {
  return html`<details class="help-sec" open=${open}><summary>${title}</summary><div class="help-body">${children}</div></details>`;
}

function Editors() {
  const s = useStore();
  const e = useAsync(() => api.listEditors(), []);
  return html`<p>Redaktionen modererar hela plattformen och syns som gruppen ${e.data?.groupId ? html`<a href=${'#/grupp/' + e.data.groupId}>Redaktion</a>` : 'Redaktion'}. Den som är med i Redaktionen kan</p>
    <ul>${EDITOR_POWERS.map((t) => html`<li>${t}</li>`)}</ul>
    <p>En grupp som saknar admin - till exempel om admin lämnar eller slutar använda appen - sköts av Redaktionen. En medlem kan be om att bli admin, och Redaktionen godkänner. Bara de som redan är med i Redaktionen kan lägga till nya, och den som bjuds in måste själv läsa och godkänna befogenheterna.</p>
    <p>Allt Redaktionen gör sparas i en gemensam historik som alla i Redaktionen ser och kan ångra.</p>
    ${e.loading && !e.data ? html`<${Loading} />` : html`<div class="list editors">${(e.data?.editors || []).map((u) => html`<a class="row" href=${'#/profil/' + u.id} key=${u.id}>
      <${Avatar} src=${u.avatar_url} name=${u.name} size=${36} /><span class="row-main"><strong>${u.name}${u.id === s.me.id ? ' (du)' : ''}</strong></span></a>`)}</div>`}
    ${s.me.is_editor && html`<p class="small muted">Lägg till någon: gå till personens profil och tryck <b>Lägg till i Redaktionen</b>.</p>`}`;
}

export function DeleteAccount() {
  async function del() {
    if (!confirm('Radera ditt konto? Din profil, dina inlägg, kommentarer och meddelanden tas bort för gott. Det går inte att ångra.')) return;
    if (prompt('Skriv RADERA för att bekräfta.')?.trim().toUpperCase() !== 'RADERA') return toast('Kontot raderades inte.');
    if (await attempt(() => api.deleteMyAccount(), 'Ditt konto är raderat')) { location.hash = '#/'; location.reload(); }
  }
  return html`<p>Raderar du kontot tas din profil, plats, dina inlägg, kommentarer, meddelanden och röster bort direkt. Bilder och filer du har laddat upp raderas också. Grupper du har skapat finns kvar för de andra medlemmarna.</p>
    <button class="btn danger" onClick=${del}>Radera mitt konto</button>`;
}

export function Help() {
  return html`<div class="page help">
    <${Header} title="Om" back />
    <div class="help-lang"><span>Språk</span><${LangSwitch} /></div>
    <a class="feedback-banner" href="#/n/feedback">
      <span class="fb-icon"><${Icon} name="invader" size=${26} /></span>
      <span><strong>Feedback</strong></span>
      <span class="fb-go">›</span>
    </a>
    <${Section} title="Om Nätet" open><${About} /><//>
    <${Section} title="Redaktionen"><${Editors} /><//>
    <${Section} title="Finansiering av plattformen">
      <p>Plattformen föreslås drivas med frivilliga medlemskap och donationer via Open Collective, där alla inkomster och utgifter syns öppet.</p>
      <p><b>Vill du stötta oss?</b> <a href=${OPEN_COLLECTIVE} target="_blank" rel="noopener noreferrer">Till vår sida på Open Collective ›</a></p>
      <p class="small muted">Länken går just nu till Post Growth Sverige - den är bara ett exempel på hur detta kan hanteras.</p>
    <//>
    <${Section} title="Användarvillkor"><${Terms} /><//>
    <${Section} title="Integritet och dataskydd">
      <div class="prose privacy">
        <p>Vi samlar bara in det som behövs för att appen ska fungera. Vi säljer inga uppgifter, har ingen reklam och spårar dig inte.</p>
        <h4>Vad vi sparar</h4>
        <ul>
          <li>Ditt konto: e-post, namn, smeknamn och profilbild.</li>
          <li>Det du lägger upp: inlägg, bilder, kommentarer, meddelanden och vilka grupper du är med i.</li>
          <li>Din plats: land, region, stad och postnummer som du själv anger. Ingen kan se var du bor.</li>
          <li>När du senast var aktiv, så att grupper utan aktiva admins kan få nya.</li>
          <li>Felrapporter: går något fel i appen skickas felet, var i appen det hände och vilken sorts telefon eller dator det var. Inte vem det hände eller vad du skrev.</li>
        </ul>
        <h4>Varför vi får spara det</h4>
        <p>Uppgifterna behövs för att ge dig tjänsten du har bett om när du skapade kontot (avtal enligt dataskyddsförordningen, GDPR). Felrapporterna sparar vi för att kunna laga appen (berättigat intresse).</p>
        <h4>Vem som ser vad</h4>
        <p>Inlägg, kommentarer, grupper och profiler syns för alla, även för besökare utan konto, om de inte är gjorda synliga bara för vissa grupper. Meddelanden syns bara för dem som är med i samtalet. Anmälningar syns bara för Redaktionen.</p>
        <h4>Var uppgifterna finns</h4>
        <p>Allt lagras hos Supabase på servrar inom EU. Appen ligger på GitHub Pages. Adresser och postnummer slås upp hos OpenStreetMap, och notiser till din telefon går via Apple eller Google.</p>
        <h4>Hur länge</h4>
        <p>Så länge du har kvar ditt konto. Raderar du kontot tas din profil, plats, dina inlägg, kommentarer och meddelanden bort direkt. Filer i meddelanden tas bort ett dygn efter att mottagaren sett dem.</p>
        <h4>Dina rättigheter</h4>
        <p>Du har rätt att få veta vilka uppgifter vi har om dig, att få dem rättade eller raderade och att få ut dem. Mejla oss så hjälper vi dig. Tycker du att vi hanterar dina uppgifter fel kan du klaga hos Integritetsskyddsmyndigheten (IMY).</p>
        <h4>Ansvarig</h4>
        <p>Redaktionen för Nätet är ansvarig för dina personuppgifter. Kontakt: <a href=${'mailto:' + CONTACT_EMAIL}>${CONTACT_EMAIL}</a>.</p>
        <p><a href="integritet.html">Läs hela integritetspolicyn ›</a></p>
      </div>
    <//>
    <${Section} title="Anmäla innehåll">
      <p>Ser du något som bryter mot villkoren? Tryck på <b>···</b> på inlägget och välj <b>Anmäl till Redaktionen</b>. Grupper och personer anmäler du längst ner på deras sidor.</p>
      <p>Anmälan går till Redaktionen. Den du anmäler får inte veta vem som anmälde. Är någon i fara eller är det ett brott - kontakta polisen.</p>
    <//>
    <${Section} title="Radera ditt konto"><${DeleteAccount} /><//>
    <${Section} title="Öppen källkod och erkännanden">
      <div class="prose privacy">
        <p>Nätet bygger på andras öppna källkod. Tack! Upphovsrätten till delarna tillhör deras upphovspersoner, och licenstexterna följer med koden.</p>
        <ul>
          <li><a href="https://preactjs.com" target="_blank" rel="noopener noreferrer">Preact och htm</a> · MIT</li>
          <li><a href="https://github.com/supabase/supabase-js" target="_blank" rel="noopener noreferrer">Supabase (supabase-js)</a> · MIT</li>
          <li><a href="https://tiptap.dev" target="_blank" rel="noopener noreferrer">Tiptap och ProseMirror</a> · MIT</li>
          <li><a href="https://leafletjs.com" target="_blank" rel="noopener noreferrer">Leaflet</a> · BSD-2-Clause</li>
          <li><a href="https://d3js.org" target="_blank" rel="noopener noreferrer">D3</a> · ISC</li>
          <li><a href="https://tabler.io/icons" target="_blank" rel="noopener noreferrer">Tabler Icons</a> · MIT</li>
          <li><a href="https://lucide.dev" target="_blank" rel="noopener noreferrer">Lucide</a> · ISC</li>
        </ul>
        <p>Kartdata © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap-bidragsgivare</a> (ODbL). Adressuppslag via Nominatim och Photon.</p>
        <p>Nätet självt är öppen källkod under AGPL-3.0.</p>
      </div>
    <//>
    <${Section} title="Kontakt">
      <p>Frågor? Mejla <a href=${'mailto:' + CONTACT_EMAIL}>${CONTACT_EMAIL}</a>.</p>
      <p class="small muted">Nätet är öppen källkod: <a href="https://github.com/osaisacson/natet" target="_blank" rel="noopener noreferrer">github.com/osaisacson/natet</a></p>
    <//>
  </div>`;
}

// ---------- Delar som forumet (js/views/forum.js) använder: röster, skrivfält och kommentarer i trådar ----------

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export function Votes({ f, onChange }) {
  const [mine, setMine] = useState(f.my_vote);
  const score = f.score - f.my_vote + mine;
  async function vote(e, v) {
    e.preventDefault(); e.stopPropagation();
    const next = mine === v ? 0 : v;
    setMine(next);
    try { await api.voteFeedback(f.id, next); onChange?.(); } catch (err) { setMine(mine); toast(err.message); }
  }
  return html`<span class=${'votes' + (mine > 0 ? ' up' : mine < 0 ? ' down' : '')}>
    <button class="vote" aria-label="Rösta upp" aria-pressed=${mine > 0} onClick=${(e) => vote(e, 1)}><${Icon} name="up" size=${18} /></button>
    <span class="score">${score}</span>
    <button class="vote" aria-label="Rösta ner" aria-pressed=${mine < 0} onClick=${(e) => vote(e, -1)}><${Icon} name="down" size=${18} /></button>
  </span>`;
}

// Skrivfältet för kommentarer och svar: litet tills man trycker i det.
// box: rutan är en av kommentarsrutorna där bara en är öppen åt gången (se useCommentBox).
export function Reply({ onSend, onCancel, autofocus = false, placeholder = 'Lägg till en kommentar', initial = '', submitLabel = null, box = null }) {
  const [own, setOwn] = useState(autofocus);
  const active = useCommentBox(box);
  const open = box ? active === box : own;
  const setOpen = (v) => (box ? (v ? setCommentBox(box) : closeCommentBox(box)) : setOwn(v));
  const [body, setBody] = useState(initial);
  const [busy, setBusy] = useState(false);
  async function send(e) {
    e.preventDefault(); setBusy(true);
    if (await onSend(body)) { setBody(''); setOpen(autofocus); onCancel?.(); }
    setBusy(false);
  }
  if (!open) return html`<button class="fb-reply-closed" onClick=${() => !needAccount('kommentera') && setOpen(true)}>${placeholder}</button>`;
  return html`<form class="fb-reply" onSubmit=${send}>
    <${MentionField} autofocus rows="3" value=${body} onChange=${setBody} aria-label=${placeholder} toolbar />
    <div class="fb-compose-actions">
      <button type="button" class="btn small" onClick=${() => { setOpen(false); setBody(''); onCancel?.(); }}>Avbryt</button>
      <button class="btn small primary" disabled=${busy || !body.trim()}>${busy ? 'Skickar…' : submitLabel || 'Skicka'}</button></div>
  </form>`;
}

// Något som hänt (t.ex. "verifierade gruppen") - ser ut som en kommentar i tråden, så att allt står på ett ställe.
export function LogEntry({ l, chip = null, onUndo = null }) {
  const who = l.actor || { id: '', name: 'Redaktionen' };
  const text = l.summary.replace(/^./, (m) => m.toUpperCase());
  return html`<div class=${'fb-c log-entry' + (l.reverted_at ? ' reverted' : '')}>
    <div class="fb-c-head">
      <a href=${'#/profil/' + who.id}><${Avatar} src=${who.avatar_url} name=${who.name} size=${24} /></a>
      <a href=${'#/profil/' + who.id}><strong>${who.name}</strong></a> <span class="muted">· ${timeAgo(l.created_at)}</span>
    </div>
    <div class="fb-c-body"><span class="fb-thread-line" aria-hidden="true"></span><div class="fb-c-main">
      <div class="fb-c-text">${text}${chip && html` <span class=${'fb-status ed-chip ' + chip[0]}>${chip[1]}</span>`}</div>
      ${(l.reverted_at || onUndo) && html`<div class="fb-c-actions">${l.reverted_at ? html`<span class="muted small">Ångrat av ${l.reverter?.name || '?'}</span>` : html`<button onClick=${onUndo}>Ångra</button>`}</div>`}
    </div></div>
  </div>`;
}

// En kommentar med svar i trådar. Används i forumet och i admintrådarna (då med egna "ops").
export function Comment({ c, kids, me, editor, feedbackId, reload, ops = null, since = null }) {
  const rKey = 'fr:' + c.id, eKey = 'fe:' + c.id;
  const box = useCommentBox(rKey);
  useCommentBox(eKey);
  const replying = box === rKey, editing = box === eKey;
  const setReplying = (v) => (v ? setCommentBox(rKey) : closeCommentBox(rKey));
  const setEditing = (v) => (v ? setCommentBox(eKey) : closeCommentBox(eKey));
  const [collapsed, setCollapsed] = useState(false);
  const o = ops || {
    reply: (b, parentId) => api.commentFeedback(feedbackId, b, parentId),
    update: (id, b) => api.updateForumComment(id, b),
    remove: (id) => api.deleteFeedbackComment(id),
    canRemove: (x) => x.author?.id === me || editor,
  };
  const author = c.author || { id: '', name: 'Borttagen' };
  const children = kids[c.id] || [];
  async function del() { if (confirm('Ta bort kommentaren och svaren under den?') && await attempt(() => o.remove(c.id))) reload(); }
  const fresh = since && c.created_at > since && author.id !== me;
  return html`<div class=${'fb-c' + (fresh ? ' new' : '')}>
    <div class="fb-c-head">
      <a href=${'#/profil/' + author.id}><${Avatar} src=${author.avatar_url} name=${author.name} size=${24} /></a>
      <a href=${'#/profil/' + author.id}><strong>${author.name}</strong></a> <span class="muted">· ${timeAgo(c.created_at)}</span>
    </div>
    <div class="fb-c-body">
      <button class="fb-thread-line" aria-label=${collapsed ? 'Visa svaren' : 'Dölj svaren'} onClick=${() => setCollapsed((x) => !x)}></button>
      <div class="fb-c-main">
        ${collapsed ? html`<button class="link small muted" onClick=${() => setCollapsed(false)}>Visa ${plural(children.length + 1, 'kommentar', 'kommentarer')}</button>` : html`
          ${editing ? html`<${Reply} autofocus initial=${c.body} placeholder="Ändra kommentaren" submitLabel="Spara"
              onSend=${async (b) => { const ok = await attempt(() => o.update(c.id, b), 'Ändrat'); if (ok) { setEditing(false); reload(); } return ok; }} onCancel=${() => setEditing(false)} />`
            : html`<div class="fb-c-text">${linkify(c.body)}${c.edited_at && html` <span class="muted small">(ändrad)</span>`}</div>`}
          <div class="fb-c-actions">
            <button onClick=${() => !needAccount('svara') && setReplying(true)}><${Icon} name="chat" size=${15} /> Svara</button>
            ${author.id === me && !editing && html`<button onClick=${() => setEditing(true)}>Ändra</button>`}
            ${o.canRemove(c) && html`<button onClick=${del}>Ta bort</button>`}
          </div>
          ${replying && html`<${Reply} autofocus placeholder=${'Svara ' + author.name.split(' ')[0]}
            onSend=${async (b) => { const ok = await attempt(() => o.reply(b, c.id)); if (ok) reload(); return ok; }} onCancel=${() => setReplying(false)} />`}
          ${children.map((k) => html`<${Comment} key=${k.id} c=${k} kids=${kids} me=${me} editor=${editor} feedbackId=${feedbackId} reload=${reload} ops=${ops} since=${since} />`)}`}
      </div>
    </div>
  </div>`;
}

// Det man kan göra i en admintråd: en färgad pill med en meny (tryck för att byta) och OK bredvid.
// Väntar något på ett beslut (Att göra) är det troligaste förvalt, med OK. Är det redan gjort visar pillen bara läget
// ("Verifierad medlem") med pilen för menyn - OK syns först när man valt något annat i menyn.
// Färgen följer valet - ok (grönt), warn (gult), danger (rött), annars neutralt - så att man ser vad OK gör.
// Själva menyn ligger osynlig ovanpå pillen (16 px, så att iPhone inte zoomar) och öppnar telefonens egen lista.
const CARET = html`<svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
// Ett val kan ha en ikon som fjärde del (t.ex. verifieringsbocken), och läget kan ha en egen (statusIcon).
function ActionPicker({ actions, status = null, statusIcon = null, busy }) {
  const sig = (status || '') + '|' + actions.map((a) => a[0]).join('|');
  const start = status ? -1 : 0;
  const [sel, setSel] = useState(start);
  useEffect(() => setSel(start), [sig]);
  const ico = (n) => n && html`<span class="verified-badge"><${Icon} name=${n} size=${14} /></span>`;
  if (!actions.length) return status ? html`<div class="act-pick"><span class="act-pill status"><span>${status}</span>${ico(statusIcon)}</span></div>` : null;
  const i = Math.min(sel, actions.length - 1);
  const [label, fn, kind = 'neutral', icon = null] = i < 0 ? [status, null, 'status', statusIcon] : actions[i];
  return html`<div class="act-pick">
    <label class=${'act-pill ' + kind}><span>${label}</span>${ico(icon)}${CARET}
      <select disabled=${busy} value=${String(i)} aria-label=${status ? `${status} - välj vad du vill göra` : 'Välj vad du vill göra'} onChange=${(e) => setSel(Number(e.target.value))}>
        ${status && html`<option value="-1">${status}</option>`}
        ${actions.map(([l], j) => html`<option key=${j} value=${String(j)}>${l}</option>`)}
      </select></label>
    ${i >= 0 && html`<button type="button" class="btn small act-ok" disabled=${busy} onClick=${fn}>OK</button>`}
  </div>`;
}

// Överst i panelerna: en rad till samtalet (med gruppens admins eller Redaktionen) och ett sökfält för tråden.
// Överst i panelerna: genvägar till samtalen (gruppens admins, verifierade medlemmar …) och sökningen i tråden.
export function PanelTop({ chats = [], q, setQ, searchLabel }) {
  return html`<div class="ed-banners adm-chat">${chats.map(([label, onChat]) => html`<button type="button" class="ed-banner" key=${label} onClick=${onChat}>
      <span class="ed-ico"><${Icon} name="chat" size=${20} /></span>
      <span class="ed-main"><strong>${label}</strong></span>
      <span class="ed-chev" aria-hidden="true">›</span></button>`)}</div>
    <div class="forum-top adm-search"><label class="forum-search">
      <${Icon} name="search" size=${18} />
      <input type="search" value=${q} onInput=${(e) => setQ(e.target.value)} placeholder="Sök i tråden" aria-label=${searchLabel} />
      ${q && html`<button type="button" class="link subtle" aria-label="Rensa" onClick=${() => setQ('')}>✕</button>`}
    </label></div>`;
}

// Texten i en kommentar och alla svar under den - för sökningen i panelerna.
export const threadText = (c, kids) => [c.body, ...(kids[c.id] || []).map((k) => threadText(k, kids))].join(' ');

// En tråd i en löpande admintråd (gruppens admins, Redaktionen): Nätet startar den med namnet som meny och läget,
// knapparna för det som väntar, och under det allt som hänt och det som skrivits, i tidsordning.
export function BotThread({ id = null, at, name, href = null, text, actions = [], status = null, statusIcon = null, todo = false, busy, items, kids, me, ops, reload, onReply, chipOf = () => null, undoOf = () => null, highlight = false }) {
  const [replying, setReplying] = useState(false);
  return html`<div id=${id ? 'th-' + id : undefined} class=${'fb-c adm-row bot' + (todo ? ' needs-act' : '') + (highlight ? ' hl' : '')}>
    <div class="fb-c-head"><span class="bot-av" aria-hidden="true">N</span><strong>Nätet</strong> <span class="muted">· ${timeAgo(at)}</span>${todo && html`<span class="todo-chip">Att göra</span>`}</div>
    <div class="fb-c-body"><span class="fb-thread-line" aria-hidden="true"></span><div class="fb-c-main">
      <div class="fb-c-text">${href ? html`<a class="adm-name" href=${href}>${name}</a>` : html`<strong>${name}</strong>`}${text ? ' ' : ''}${text}</div>
      <${ActionPicker} actions=${actions} status=${todo ? null : status} statusIcon=${todo ? null : statusIcon} busy=${busy} />
      <div class="fb-c-actions"><button onClick=${() => setReplying(true)}><${Icon} name="chat" size=${15} /> Svara</button></div>
      ${replying && html`<${Reply} autofocus placeholder="Svara"
        onSend=${async (body) => { const ok = await attempt(() => onReply(body)); if (ok) { setReplying(false); reload(); } return ok; }} onCancel=${() => setReplying(false)} />`}
      ${items.map((it) => it.type === 'event'
        ? html`<${LogEntry} key=${it.l.id} l=${it.l} chip=${chipOf(it.l)} onUndo=${undoOf(it.l)} />`
        : html`<${Comment} key=${it.c.id} c=${it.c} kids=${kids} me=${me} editor=${false} reload=${reload} ops=${ops} />`)}
    </div></div>
  </div>`;
}
