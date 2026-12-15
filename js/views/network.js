// Nätverket: hur grupper och aktörer hänger ihop (deras Vänner), som grafen i Obsidian.
// Noderna stöter bort varandra (push) och vänskaperna drar ihop dem (pull) - ömsesidiga vänskaper drar hårdare
// och ritas tjockare, enkelriktade har en pil. Tryck på en grupp för att komma till den; dra för att flytta, nyp/scrolla för att zooma.
// Biblioteket d3 laddas först när sidan öppnas.
import { html, useEffect, useRef, useState } from '../lib.js';
import { api } from '../api/index.js';
import { useStore, useAsync, go, attempt } from '../store.js';
import { Loading, ErrorBox, Sheet, GroupPicker, Avatar } from '../ui.js';
import { inPlace, placeLabel } from '../util.js';
import { needAccount } from '../visitor.js';

let d3p;
function loadD3() {
  return (d3p ||= new Promise((res, rej) => {
    if (window.d3) return res(window.d3);
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/d3@7.9.0/dist/d3.min.js';
    s.onload = () => res(window.d3);
    s.onerror = () => { d3p = null; rej(new Error('Kunde inte ladda nätverket.')); };
    document.head.appendChild(s);
  }));
}

// Fliken Nätverk i flödet: kopplingarna där minst den ena gruppen finns på platsen reglaget står på.
// Grupper utanför platsen (som en grupp här hänger ihop med) visas tonade. + Ny koppling överst (och + i menyn).
export function NetworkPanel({ place = { level: 'world' }, focus = null }) {
  const data = useAsync(() => Promise.all([api.listGroups(), api.listFriendships()]), []);
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    const open = () => !needAccount('lägga till en koppling') && setAdding(true);
    addEventListener('ny-koppling', open);
    return () => removeEventListener('ny-koppling', open);
  }, []);
  const key = placeLabel(place) + place.level;
  const box = useRef();
  const [info, setInfo] = useState(null);
  const [failed, setFailed] = useState(null);

  useEffect(() => {
    if (!data.data) return;
    let sim, alive = true;
    loadD3().then((d3) => {
      if (!alive || !box.current) return;
      const [groups, edges] = data.data;
      const byId = new Map(groups.map((g) => [g.id, g]));
      // På en grupps sida: gruppens egna kopplingar. Annars: där minst den ena finns på platsen.
      const valid = edges.filter((e) => byId.has(e.group_id) && byId.has(e.friend_id)
        && (focus ? e.group_id === focus || e.friend_id === focus : inPlace(byId.get(e.group_id), place) || inPlace(byId.get(e.friend_id), place)));
      const key = (a, b) => (a < b ? a + b : b + a);
      const pairs = new Map();
      for (const e of valid) {
        const k = key(e.group_id, e.friend_id);
        const p = pairs.get(k);
        if (p) p.mutual = true; else pairs.set(k, { source: e.group_id, target: e.friend_id, mutual: false });
      }
      const links = [...pairs.values()];
      const ids = new Set(links.flatMap((l) => [l.source, l.target]));
      const degree = {};
      for (const l of links) { degree[l.source] = (degree[l.source] || 0) + 1; degree[l.target] = (degree[l.target] || 0) + 1; }
      // inside: gruppen finns på platsen man valt. De andra (kopplingar utanför området) är halvgenomskinliga och hamnar i kanten.
      const nodes = [...ids].map((id) => ({ id, g: byId.get(id), r: 16 + Math.min(14, (degree[id] || 0) * 3), inside: !!focus || inPlace(byId.get(id), place) }));
      const nInside = nodes.filter((n) => n.inside).length, anyInside = nInside > 0 && nInside < nodes.length;
      // Ring som grupperna utanför området knuffas ut till, så att de inte trängs bland de som finns på platsen.
      const ringR = 120 + 46 * Math.sqrt(nInside);
      setInfo({ nodes: nodes.length, links: links.length, mutual: links.filter((l) => l.mutual).length });
      if (!nodes.length) return;

      const el = box.current;
      // Rutan kan ha varit dold (inga kopplingar på förra platsen) - mät då efter föräldern.
      const W = el.clientWidth || el.parentElement?.clientWidth || 360, H = el.clientHeight || Math.max(340, Math.round(innerHeight * (focus ? 0.5 : 0.62)));
      const svg = d3.select(el).append('svg').attr('width', '100%').attr('height', '100%').attr('viewBox', [-W / 2, -H / 2, W, H]);
      const defs = svg.append('defs');
      defs.append('marker').attr('id', 'net-arrow').attr('viewBox', '0 -4 8 8').attr('refX', 8).attr('markerWidth', 7).attr('markerHeight', 7).attr('orient', 'auto')
        .append('path').attr('d', 'M0,-4L8,0L0,4').attr('class', 'net-arrowhead');
      nodes.forEach((n, i) => {
        defs.append('clipPath').attr('id', 'net-c' + i).append('circle').attr('r', n.r);
        n.i = i;
      });
      const world = svg.append('g');
      // Vyn zoomas så att grupperna på platsen (med namn) får plats - tills man själv zoomar, drar eller flyttar en grupp.
      // De utanför området får gärna hamna utanför bilden; man zoomar ut för att se dem.
      let userMoved = false;
      const zoom = d3.zoom().scaleExtent([0.1, 4]).on('zoom', (ev) => { world.attr('transform', ev.transform); if (ev.sourceEvent) userMoved = true; });
      svg.call(zoom);
      const fit = () => {
        if (userMoved || !nodes.length) return;
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        for (const n of nodes) {
          if (anyInside && !n.inside) continue;
          const half = Math.max(n.r + 3, Math.min(22, n.g.name.length) * 3.4);
          x0 = Math.min(x0, n.x - half); x1 = Math.max(x1, n.x + half);
          y0 = Math.min(y0, n.y - n.r - 3); y1 = Math.max(y1, n.y + n.r + 20);
        }
        const pad = 14, k = Math.max(0.1, Math.min(1.5, (W - pad * 2) / (x1 - x0), (H - pad * 2) / (y1 - y0)));
        svg.call(zoom.transform, d3.zoomIdentity.scale(k).translate(-(x0 + x1) / 2, -(y0 + y1) / 2));
      };

      const byIdN = new Map(nodes.map((n) => [n.id, n]));
      const link = world.append('g').selectAll('line').data(links).join('line')
        .attr('class', (d) => 'net-link' + (d.mutual ? ' mutual' : '') + (anyInside && !(byIdN.get(d.source).inside && byIdN.get(d.target).inside) ? ' outside' : ''))
        .attr('marker-end', (d) => (d.mutual ? null : 'url(#net-arrow)'));
      const node = world.append('g').selectAll('g').data(nodes).join('g').attr('class', 'net-node').style('cursor', 'pointer');
      node.classed('outside', (d) => !d.inside).classed('focus', (d) => d.id === focus);
      node.append('circle').attr('r', (d) => d.r + 2.5).attr('class', (d) => 'net-ring' + (d.g.actor || d.g.self_type === 'actor' ? ' actor' : d.g.verified_at ? ' verified' : ''));
      node.append('circle').attr('r', (d) => d.r).attr('class', 'net-bg');
      node.filter((d) => d.g.avatar_url).append('image').attr('href', (d) => d.g.avatar_url)
        .attr('x', (d) => -d.r).attr('y', (d) => -d.r).attr('width', (d) => d.r * 2).attr('height', (d) => d.r * 2)
        .attr('clip-path', (d) => `url(#net-c${d.i})`).attr('preserveAspectRatio', 'xMidYMid slice');
      node.filter((d) => !d.g.avatar_url).append('text').attr('class', 'net-initial').attr('dy', '0.35em').text((d) => d.g.name[0]);
      node.append('text').attr('class', 'net-label').attr('y', (d) => d.r + 14).text((d) => (d.g.name.length > 22 ? d.g.name.slice(0, 20) + '…' : d.g.name));

      // Markera grannarna när man håller över (dator) - resten tonas ner.
      const near = (a) => new Set([a.id, ...links.filter((l) => l.source.id === a.id || l.target.id === a.id).flatMap((l) => [l.source.id, l.target.id])]);
      node.on('mouseenter', (ev, d) => { const n = near(d); node.classed('dim', (x) => !n.has(x.id)); link.classed('dim', (l) => l.source.id !== d.id && l.target.id !== d.id); })
        .on('mouseleave', () => { node.classed('dim', false); link.classed('dim', false); });

      let moved = false;
      node.call(d3.drag()
        .on('start', (ev, d) => { moved = false; userMoved = true; if (!ev.active) sim.alphaTarget(0.2).restart(); d.fx = d.x; d.fy = d.y; })
        .on('drag', (ev, d) => { moved = true; d.fx = ev.x; d.fy = ev.y; })
        .on('end', (ev, d) => { if (!ev.active) sim.alphaTarget(0); d.fx = null; d.fy = null; if (!moved) go('/grupp/' + d.id); }));

      sim = d3.forceSimulation(nodes)
        .force('link', d3.forceLink(links).id((d) => d.id).distance((l) => (l.mutual ? 100 : 140)).strength((l) => (l.mutual ? 0.9 : 0.45)))   // pull
        .force('charge', d3.forceManyBody().strength(-260))                                                                                       // push
        .force('collide', d3.forceCollide().radius((d) => d.r + 26))
        // Grupperna på platsen dras mot mitten; de utanför dras inte alls dit, så de knuffas ut mot kanten.
        .force('x', d3.forceX().strength((d) => (d.inside || !anyInside ? 0.06 : 0))).force('y', d3.forceY().strength((d) => (d.inside || !anyInside ? 0.06 : 0)))
        .force('ring', anyInside ? d3.forceRadial(ringR).strength((d) => (d.inside ? 0 : 0.12)) : null)
        .on('tick', () => {
          link.each(function (l) {
            const dx = l.target.x - l.source.x, dy = l.target.y - l.source.y, len = Math.hypot(dx, dy) || 1;
            const sx = l.source.x + (dx / len) * (l.source.r + 3), sy = l.source.y + (dy / len) * (l.source.r + 3);
            const tx = l.target.x - (dx / len) * (l.target.r + 5), ty = l.target.y - (dy / len) * (l.target.r + 5);
            this.setAttribute('x1', sx); this.setAttribute('y1', sy); this.setAttribute('x2', tx); this.setAttribute('y2', ty);
          });
          node.attr('transform', (d) => `translate(${d.x},${d.y})`);
          fit();
        });
    }, (e) => setFailed(e));
    return () => { alive = false; sim?.stop(); if (box.current) box.current.innerHTML = ''; };
  }, [data.data, key, focus]);

  const where = placeLabel(place);
  return html`<div class=${'network-tab' + (focus ? ' focus' : '')}>
    ${!focus && html`<button type="button" class="net-add" onClick=${() => !needAccount('lägga till en koppling') && setAdding(true)}><span class="net-add-plus" aria-hidden="true">+</span>Lägg till koppling</button>`}
    ${adding && data.data && html`<${NewConnection} groups=${data.data[0]} edges=${data.data[1]} onClose=${() => setAdding(false)} onDone=${() => { setAdding(false); data.reload(); }} />`}
    ${data.loading && !data.data ? html`<${Loading} />` : data.error || failed ? html`<${ErrorBox} error=${data.error || failed} />`
      : html`${info && !info.nodes && html`<p class="empty">Inga kopplingar i ${where} än.</p>`}
        <div class=${'net-box' + (info && !info.nodes ? ' none' : '')} ref=${box}></div>`}
  </div>`;
}

// Ny koppling: från en grupp man är admin för, till en annan grupp eller aktör. Den andra gruppens admins bekräftar.
function NewConnection({ groups, edges, onClose, onDone }) {
  const s = useStore();
  const mine = groups.filter((g) => s.adminOf.has(g.id));
  const [from, setFrom] = useState(mine[0]?.id || null);
  const taken = new Set(edges.filter((e) => e.group_id === from).map((e) => e.friend_id));
  const others = groups.filter((g) => g.id !== from && !taken.has(g.id));
  async function add(to) {
    const name = groups.find((g) => g.id === to)?.name || '';
    if (await attempt(() => api.setFriend(from, to, true), `Kopplingen är tillagd - ${name} bekräftar den`)) onDone();
  }
  return html`<${Sheet} onClose=${onClose}>
    <p class="sheet-title">Ny koppling</p>
    ${!mine.length ? html`<p class="pad-x small">Kopplingar läggs till av en grupps admins - du är inte admin för någon grupp än.</p>
        <a class="sheet-item" href="#/ny-grupp" onClick=${onClose}>+ Skapa en grupp</a>`
      : html`<div class="pad-x conn-form">
        <div class="label">Från</div>
        ${mine.length === 1 ? html`<div class="conn-from"><${Avatar} src=${mine[0].avatar_url} name=${mine[0].name} size=${28} /><b>${mine[0].name}</b></div>`
          : html`<select class="conn-select" value=${from} onChange=${(e) => setFrom(e.target.value)}>${mine.map((g) => html`<option key=${g.id} value=${g.id}>${g.name}</option>`)}</select>`}
        <div class="label">Till</div>
        <${GroupPicker} groups=${[]} others=${others} value=${null} memberHint=${false} allowLocked placeholder="Skriv namnet på en grupp eller aktör…" onChange=${add} />
        <p class="hint small">Kopplingen syns direkt. När den andra gruppens admins bekräftar blir linjen tjock - då hänger ni ihop åt båda hållen.</p>
      </div>`}
  <//>`;
}
