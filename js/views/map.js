// Karta över grupperna (fliken Karta i flödet). Zoomar till den plats reglaget överst står på.
// Kartan kommer från OpenStreetMap via biblioteket Leaflet (laddas först när kartan öppnas).
import { html, useEffect, useRef } from '../lib.js';
import { Avatar } from '../ui.js';
import { needAccount } from '../visitor.js';
import { inPlace, placeLabel, placeBounds } from '../util.js';

let leaflet;
function loadLeaflet() {
  if (leaflet) return leaflet;
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
  document.head.appendChild(css);
  leaflet = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
    s.onload = () => res(window.L);
    s.onerror = () => rej(new Error('Kunde inte ladda kartan.'));
    document.head.appendChild(s);
  });
  return leaflet;
}

const ZOOM = { district: 13, city: 12, region: 8, country: 5, world: 2 };
const where = (g) => (g.address ? (g.city && !g.address.toLowerCase().includes(g.city.toLowerCase()) ? `${g.address}, ${g.city}` : g.address) : g.city || '');
const esc = (t) => String(t || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Fliken Karta i flödet: grupperna på den plats reglaget överst står på. + Ny grupp eller aktör överst.
export function MapPanel({ place = { level: 'world' }, groups = [], fit = null, compact = false }) {
  const box = useRef();
  const map = useRef();
  const layer = useRef();
  const here = groups.filter((g) => inPlace(g, place));
  const placed = here.filter((g) => g.lat != null && g.lng != null);

  useEffect(() => {
    let cancelled = false;
    loadLeaflet().then((L) => {
      if (cancelled || !box.current) return;
      if (!map.current) {
        map.current = L.map(box.current, { zoomControl: true, attributionControl: true });
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        }).addTo(map.current);
        layer.current = L.layerGroup().addTo(map.current);
      }
      layer.current.clearLayers();
      for (const g of placed) {
        const icon = L.divIcon({
          className: 'map-pin',
          html: g.avatar_url ? `<span class="pin-img" style="background-image:url('${esc(g.avatar_url)}')"></span>` : `<span>${esc(g.name.slice(0, 1))}</span>`,
          iconSize: [40, 40], iconAnchor: [20, 20],
        });
        L.marker([g.lat, g.lng], { icon, title: g.name }).addTo(layer.current)
          .bindPopup(`<a class="map-pop" href="#/grupp/${g.id}"><strong>${esc(g.name)}</strong><br><small>${esc(where(g))}</small></a>`);
      }
      // Zooma till vald plats – finns inga grupper där (än) zoomas det ändå dit, kartan är bara tom.
      if (fit) map.current.fitBounds(L.latLngBounds(fit), { padding: [30, 30] });
      else if (placed.length > 1) map.current.fitBounds(L.latLngBounds(placed.map((g) => [g.lat, g.lng])), { padding: [40, 40], maxZoom: ZOOM[place.level] + 2 });
      else if (placed.length === 1) map.current.setView([placed[0].lat, placed[0].lng], ZOOM[place.level] + (place.level === 'city' ? 1 : 0));
      else if (place.level !== 'world') placeBounds(place).then((b) => { if (!cancelled && b && map.current) map.current.fitBounds(b); else if (!cancelled) map.current?.setView([20, 10], 2); });
      else map.current.setView([20, 10], 2);
      setTimeout(() => map.current?.invalidateSize(), 50);
    }, () => {});
    return () => { cancelled = true; };
  }, [groups.length, place.level, placeLabel(place)]);

  useEffect(() => () => { map.current?.remove(); map.current = null; }, []);

  const missing = here.length - placed.length;
  return html`<div class=${'map-tab' + (compact ? ' compact' : '')}>
    ${!compact && html`<div class="tab-actions">
      <span class="muted small">${here.length} ${here.length === 1 ? 'grupp' : 'grupper'} i ${placeLabel(place)}${missing > 0 ? html` (${missing} saknar plats på kartan)` : ''}</span>
      <a class="forum-new-btn" href="#/ny-grupp" onClick=${(e) => { if (needAccount('skapa en grupp')) e.preventDefault(); }}><span aria-hidden="true">+</span> Ny grupp eller aktör</a>
    </div>`}
    <div class="map-split"><div class="map-box" ref=${box}></div>
    <div class="map-list">
      <div class="list">${here.map((g) => html`<a class="row" href=${'#/grupp/' + g.id} key=${g.id}>
        <${Avatar} src=${g.avatar_url} name=${g.name} size=${40} />
        <span class="row-main"><strong>${g.name}</strong><small class="muted">${where(g)}</small></span></a>`)}</div>
    </div></div>
  </div>`;
}
