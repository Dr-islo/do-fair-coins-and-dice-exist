// Small SVG charts: share of each result, and the running average.
const W = 428, tip = document.getElementById('tip');
const css = { sim: 'var(--sim)', real: 'var(--real)' };
const pct = v => (v * 100).toFixed(1) + '%';

export function legend(series) {
  return `<div class="legend">${series.map(s => `<span><i style="background:${css[s.key]}"></i>${s.name}</span>`).join('')}<span><i class="dash"></i>Expected if fair</span></div>`;
}

export function bars(sides, names, series) {
  const H = 210, L = 38, B = 24, T = 18, fair = 1 / sides.length;
  const top = Math.max(fair, ...series.flatMap(s => s.shares)) * 1.12;
  const y = v => T + (H - T - B) * (1 - v / top), slot = (W - L) / sides.length;
  const bw = Math.min(46, (slot - 14) / series.length - 2), step = top > .4 ? .2 : top > .2 ? .1 : .05;
  let out = '';
  for (let v = 0; v < top; v += step) out += `<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="var(--rule)"/><text x="${L - 7}" y="${y(v) + 4}" text-anchor="end">${Math.round(v * 100)}%</text>`;
  sides.forEach((_, i) => {
    const x0 = L + slot * i + (slot - series.length * (bw + 2) + 2) / 2;
    series.forEach((s, j) => {
      const v = s.shares[i], x = x0 + j * (bw + 2), h = y(0) - y(v), r = Math.min(4, h);
      if (h > 0) out += `<path d="M${x},${y(0)}v${-(h - r)}q0,${-r} ${r},${-r}h${bw - 2 * r}q${r},0 ${r},${r}v${h - r}z" fill="${css[s.key]}"/>`;
      if (sides.length === 2 || series.length === 1) out += `<text class="v" x="${x + bw / 2}" y="${y(Math.max(v, fair)) - 7}" text-anchor="middle">${pct(v)}</text>`;
      out += `<rect x="${x - 1}" y="${T}" width="${bw + 2}" height="${H - T - B}" fill="transparent" data-tip="${names[i]}, ${s.name.toLowerCase()}\n${s.counts[i].toLocaleString()} of ${s.n.toLocaleString()} (${pct(v)})"/>`;
    });
    out += `<text class="v" x="${L + slot * (i + .5)}" y="${H - 6}" text-anchor="middle">${names[i]}</text>`;
  });
  out += `<line x1="${L}" x2="${W}" y1="${y(fair)}" y2="${y(fair)}" stroke="var(--ink)" stroke-width="2" stroke-dasharray="6 5" pointer-events="none"/>`;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Share of each result">${out}</svg>`;
}

export function lines(box, series, lo, hi, fair, label) {
  const H = 200, L = 38, B = 38, T = 10, most = Math.max(10, ...series.map(s => s.n));
  const x = n => L + (W - L - 6) * Math.log10(n) / Math.log10(most), y = v => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
  let out = '';
  for (let v = lo; v <= hi + 1e-9; v += (hi - lo) / 5) out += `<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="var(--rule)"/><text x="${L - 7}" y="${y(v) + 4}" text-anchor="end">${+v.toFixed(1)}</text>`;
  for (let n = 1; n <= most; n *= 10) out += `<text x="${x(n)}" y="${H - 20}" text-anchor="${n === most ? 'end' : 'middle'}">${n.toLocaleString()}</text>`;
  out += `<text x="${(L + W) / 2}" y="${H - 3}" text-anchor="middle">Number of trials (log scale)</text>`;
  out += `<line x1="${L}" x2="${W}" y1="${y(fair)}" y2="${y(fair)}" stroke="var(--ink)" stroke-width="2" stroke-dasharray="6 5"/>`;
  for (const s of series) out += `<polyline points="${s.running.map(([n, v]) => x(n).toFixed(1) + ',' + y(v).toFixed(1)).join(' ')}" fill="none" stroke="${css[s.key]}" stroke-width="2" stroke-linejoin="round"/>`;
  out += `<line class="cross" y1="${T}" y2="${H - B}" stroke="var(--soft)" visibility="hidden"/><rect class="area" x="${L}" y="${T}" width="${W - L}" height="${H - T - B}" fill="transparent"/>`;
  box.innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}">${out}</svg>`;
  const svg = box.firstChild, cross = svg.querySelector('.cross'), area = svg.querySelector('.area');
  area.onpointermove = e => {
    const r = svg.getBoundingClientRect(), px = (e.clientX - r.left) / r.width * W;
    const n = Math.max(1, Math.round(10 ** ((px - L) / (W - L - 6) * Math.log10(most))));
    cross.setAttribute('x1', px); cross.setAttribute('x2', px); cross.setAttribute('visibility', 'visible');
    const rows = series.filter(s => n <= s.n).map(s => `${s.name}: ${s.running.reduce((a, b) => Math.abs(b[0] - n) < Math.abs(a[0] - n) ? b : a)[1].toFixed(3)}`);
    showTip(e, `After about ${n.toLocaleString()} trials\n${rows.join('\n')}`);
  };
  area.onpointerleave = () => { cross.setAttribute('visibility', 'hidden'); tip.hidden = true; };
}

function showTip(e, text) {
  tip.textContent = text; tip.hidden = false;
  tip.style.left = Math.min(innerWidth - tip.offsetWidth - 8, e.clientX + 12) + 'px';
  tip.style.top = Math.max(8, e.clientY - tip.offsetHeight - 10) + 'px';
}
document.addEventListener('pointermove', e => {
  const t = e.target.dataset?.tip;
  if (t) showTip(e, t); else if (!e.target.classList?.contains('area')) tip.hidden = true;
});
