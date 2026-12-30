// Buttons, library and results. All random numbers and statistics come from Python.
import { createStage } from './stage.js';
import { bars, legend, lines } from './charts.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const num = n => Number(n).toLocaleString();
const NAME = { H: 'Heads', T: 'Tails' }, SIDES = { coin: ['H', 'T'], die: ['1', '2', '3', '4', '5', '6'] };
const name = s => NAME[s] || s, thing = o => o === 'coin' ? 'coin' : 'die';
let object = 'coin', data, stage, busy = false;

async function api(path, body) {
  let r;
  try {
    r = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  } catch { throw new Error('The Python program is not running. Start app.py again, then reload this page.'); }
  const out = await r.json();
  if (!r.ok) throw new Error(out.error);
  return out;
}
const guard = fn => async e => {
  e?.preventDefault?.();
  $('message').textContent = '';
  try { await fn(e); } catch (err) { $('message').textContent = err.message; }
};
const setBias = () => $('fair').value === 'biased' ? { side: $('side').value, p: Number($('p').value) } : null;
const biasNote = raw => { if (!raw) return 'Fair'; const b = JSON.parse(raw); return `Biased, P(${name(b.side)}) = ${b.p}`; };

function icon(side) {
  if (NAME[side]) return `<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18.5" fill="#8f6b49"/><circle cx="20" cy="20" r="15.6" fill="none" stroke="#c9a57c" stroke-dasharray="1.4 1.6"/><circle cx="20" cy="20" r="11" fill="#33271a"/><text x="20" y="25.6" text-anchor="middle" font-size="16" font-weight="850" fill="#ffd98c">${side}</text></svg>`;
  const spots = { 1: [[20, 20]], 2: [[12, 12], [28, 28]], 3: [[12, 12], [20, 20], [28, 28]], 4: [[12, 12], [28, 28], [12, 28], [28, 12]], 5: [[12, 12], [28, 28], [12, 28], [28, 12], [20, 20]], 6: [[12, 11], [12, 20], [12, 29], [28, 11], [28, 20], [28, 29]] };
  return `<svg viewBox="0 0 40 40" aria-hidden="true"><rect x="2" y="2" width="36" height="36" rx="7" fill="#a3101c"/>${spots[side].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.7" fill="#fff6e6"/>`).join('')}</svg>`;
}

// ---------- library ----------
function drawLibrary() {
  for (const o of ['coin', 'die']) {
    const d = data[o], verb = o === 'coin' ? 'Tosses' : 'Throws';
    const runs = d.runs.map(r => `<div class="run"><b>${num(r.n)} ${verb.toLowerCase()}</b><br><span class="soft">${o === 'coin' ? `${num(r.counts[0])} heads, ${num(r.counts[1])} tails` : r.counts.map((c, i) => `<span class="nb">${i + 1}: ${num(c)}</span>`).join(', ')}<br>${biasNote(r.bias)}, seed ${r.seed}</span>
      <div class="links"><button class="link" data-open="${o}:${r.id}">Results</button><a class="link" href="/api/export.csv?object=${o}&source=${r.id}" download>CSV</a><button class="link" data-delete="run:${r.id}">Delete</button></div></div>`).join('');
    const tiles = d.singles.map((t, i) => `<div class="tile ${t.bias ? 'biased' : ''}" title="${biasNote(t.bias)}, seed ${t.seed}, ${t.made}">${icon(t.result)}${name(t.result)}<br>#${d.single_total - i}</div>`).join('');
    $('col-' + o).innerHTML = `<h2>${o === 'coin' ? 'Coin' : 'Die'}</h2>
      <h3>${verb} (${num(d.single_total)})</h3>
      ${tiles ? `<div class="tiles">${tiles}</div>${d.single_total > d.singles.length ? `<p class="soft">Latest ${d.singles.length} shown. Export for all.</p>` : ''}
      <div class="run"><div class="links">${d.fair_total ? `<button class="link" data-open="${o}:singles">Results</button>` : ''}<a class="link" href="/api/export.csv?object=${o}&source=singles" download>CSV</a></div></div>` : `<p class="soft">${o === 'coin' ? 'Toss the coin' : 'Throw the die'} to start.</p>`}
      <h3>Simulation runs (${num(d.runs.length)})</h3>${runs || '<p class="soft">None yet.</p>'}`;
  }
  const options = ['coin', 'die'].flatMap(o => [
    ...data[o].runs.map(r => [`${o}:${r.id}`, `${o === 'coin' ? 'Coin' : 'Die'}: ${num(r.n)} simulated, ${biasNote(r.bias).toLowerCase()}, seed ${r.seed}`]),
    ...(data[o].fair_total ? [[`${o}:singles`, `${o === 'coin' ? 'Coin' : 'Die'}: ${num(data[o].fair_total)} fair single throws`]] : []),
    ...(data[o].real_total ? [[`${o}:real`, `${o === 'coin' ? 'Coin' : 'Die'}: ${num(data[o].real_total)} real trials only`]] : [])]);
  const keep = $('source').value;
  $('source').innerHTML = options.map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join('');
  if (options.some(([v]) => v === keep)) $('source').value = keep;
}
async function refresh() { data = await api('/api/library'); drawLibrary(); drawReal(); drawErrors(); }

// ---------- results ----------
function verdict(a, what, kind, o) {
  const fair = `P-value ${a.p_value < .0001 ? 'below 0.0001' : a.p_value.toFixed(4)}`;
  const main = a.reject ? `Reject H₀ for the ${what}: the results do not fit a fair ${thing(o)}.` : `Do not reject H₀ for the ${what}: no evidence of unfairness.`;
  const crit = o === 'coin' ? (a.critical ? `Heads ≤ ${num(a.critical[0])} or ≥ ${num(a.critical[1])}` : 'None: too few trials')
    : `χ² > ${a.critical.toFixed(2)}`;
  let extra = '';
  if (kind === 'fair' && a.reject) extra = 'This simulation is fair, so this is a Type I error (false alarm).';
  if (kind === 'biased' && !a.reject) extra = 'This simulation is biased, so this is a Type II error (missed bias).';
  if (o === 'die' && a.n < 30) extra += ' Fewer than 30 throws: expected counts are below 5, so chi-square is not reliable.';
  const d = o === 'coin' ? 3 : 2;
  return `<p class="verdict">${main}</p><table>
    <tr><td>${a.test}</td><td>${o === 'coin' ? `${num(a.statistic)} heads in ${num(a.n)}` : `χ² = ${a.statistic.toFixed(3)}, df = 5`}</td></tr>
    <tr><td>${fair.split(' ')[0]}</td><td>${fair.slice(8)}</td></tr><tr><td>Critical region</td><td>${crit}</td></tr>
    <tr><td>${Math.round((1 - a.alpha) * 100)}% confidence interval, ${a.ci_of}</td><td>${a.ci[0].toFixed(d)} to ${a.ci[1].toFixed(d)}</td></tr>
    ${o === 'die' ? `<tr><td>Mean and standard deviation</td><td>${a.mean.toFixed(3)} and ${a.sd.toFixed(3)}</td></tr>` : ''}</table>${extra ? `<p style="margin-top:10px">${extra}</p>` : ''}`;
}

async function drawResults() {
  const value = $('source').value, box = $('analysis');
  if (!value) { box.innerHTML = '<p class="soft">Run a simulation or toss the coin first. Results appear here.</p>'; return; }
  const [o, source] = value.split(':');
  const r = await api(`/api/analysis?object=${o}&source=${source}&alpha=${$('alpha').value}`);
  const run = data[o].runs.find(x => String(x.id) === source), sets = [];
  if (source !== 'real') sets.push({ key: 'sim', name: 'Simulated', a: r.simulated });
  if (r.real.n) sets.push({ key: 'real', name: 'Real', a: r.real });
  const series = sets.map(s => ({ key: s.key, name: s.name, n: s.a.n, counts: s.a.counts, shares: s.a.proportions, running: s.a.running }));
  const sides = SIDES[o], fair = 1 / sides.length;
  box.innerHTML = `
    ${sets.map(s => verdict(s.a, s.key === 'sim' ? 'simulation' : 'real trials', s.key === 'sim' ? (run?.bias ? 'biased' : 'fair') : '', o)).join('<h3></h3>')}
    ${source !== 'real' && !r.real.n ? `<p class="soft" style="margin-top:10px">Add real ${thing(o)} trials to compare them here.</p>` : ''}
    <h3>Share of each result</h3>${legend(series)}${bars(sides, sides.map(name), series)}
    <table><tr><th>Result</th><th>Expected</th>${series.map(s => `<th>${s.name}</th><th>%</th>`).join('')}</tr>
    ${sides.map((s, i) => `<tr><td>${name(s)}</td><td>${(fair * 100).toFixed(1)}%</td>${series.map(x => `<td>${num(x.counts[i])}</td><td>${(x.shares[i] * 100).toFixed(1)}</td>`).join('')}</tr>`).join('')}</table>
    <h3>${o === 'coin' ? 'Running share of heads' : 'Running average of the face'}</h3>${legend(series)}<div id="line"></div>
    ${r.height ? `<h3>Drop height and result (real trials)</h3><p>r = ${r.height.r.toFixed(3)}, r² = ${r.height.r2.toFixed(3)}. ${o === 'coin' ? 'Heads (1) or tails (0)' : 'Face'} = ${r.height.intercept.toFixed(3)} ${r.height.slope < 0 ? '−' : '+'} ${Math.abs(r.height.slope).toFixed(4)} × height in cm. With a fair ${thing(o)}, r should be close to 0.</p>` : ''}`;
  if (o === 'coin') lines($('line'), series, 0, 1, .5, 'Running share of heads'); else lines($('line'), series, 1, 6, 3.5, 'Running average of the face');
}

// ---------- real trials ----------
function drawReal() {
  const o = $('real-object').value, d = data[o];
  $('record').innerHTML = SIDES[o].map(s => `<button data-real="${s}">${icon(s)}${name(s)}</button>`).join('');
  $('real-list').innerHTML = `<div class="row"><b>${num(d.real_total)} of 200 recorded</b>${d.real_total ? `<span><button class="link" data-delete="real:${d.real[0].id}">Undo last</button> &nbsp; <a class="link" href="/api/export.csv?object=${o}&source=real" download>CSV</a></span>` : ''}</div>
    <progress max="200" value="${d.real_total}"></progress>
    ${d.real_total ? `<p class="soft" style="margin-top:8px">${SIDES[o].map((s, i) => `${name(s)}: ${num(d.real_counts[i])}`).join(', ')}</p>
    <table><tr><th>Trial</th><th>Result</th><th>Height</th><th>Thrown by</th></tr>${d.real.map((t, i) => `<tr><td>${d.real_total - i}</td><td>${name(t.result)}</td><td>${t.height_cm} cm</td><td>${esc(t.thrower) || '–'}</td></tr>`).join('')}</table>` : ''}`;
}

// ---------- error rates ----------
function drawErrors() {
  $('error-list').innerHTML = data.checks.map(c => {
    const s = c.summary, share = v => (v * 100).toFixed(1) + '%';
    const head = s.fair ? `Type I error rate: ${share(s.rate)}` : `Type II error rate: ${share(1 - s.rate)}`;
    const text = s.fair ? `Fair ${thing(c.object)} wrongly rejected in ${num(s.rejected)} of ${num(s.repeats)} experiments.`
      : `${biasNote(c.bias)}. Bias missed in ${num(s.repeats - s.rejected)} of ${num(s.repeats)} experiments. Power: ${share(s.rate)}.`;
    const theory = s.theory == null ? '' : ` Exact value: ${share(s.fair ? s.theory : 1 - s.theory)}.`;
    return `<div class="run"><p class="verdict">${head}</p>${text}${theory}<br><span class="soft">${c.object === 'coin' ? 'Coin' : 'Die'}, ${num(s.n)} trials each, significance level ${s.alpha}, seed ${c.seed}</span>
      <div class="links"><button class="link" data-delete="check:${c.id}">Delete</button></div></div>`;
  }).join('');
}

// ---------- controls ----------
function openTab(id) {
  document.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === id));
  document.querySelectorAll('.tab').forEach(t => { t.hidden = t.id !== id; });
  if (id === 'results') guard(drawResults)();
}
function choose(o) {
  if (busy) return;
  object = o;
  document.querySelectorAll('[data-object]').forEach(b => b.setAttribute('aria-pressed', b.dataset.object === o));
  $('many-label').textContent = o === 'coin' ? 'Coins at once' : 'Dice at once';
  labelThrow();
  $('side').innerHTML = SIDES[o].map(s => `<option value="${s}">${name(s)}</option>`).join('');
  if (o === 'die') $('side').value = '6';
  $('p').value = o === 'coin' ? .6 : .25;
  $('result').className = '';
  stage?.show(o);
}
function labelThrow() {
  const n = Number($('many').value) || 1;
  $('throw').textContent = object === 'coin' ? (n > 1 ? `Toss ${n} coins` : 'Toss coin') : (n > 1 ? `Throw ${n} dice` : 'Throw die');
}
function summary(results) {
  if (results.length === 1) return name(results);
  const count = s => [...results].filter(r => r === s).length;
  return object === 'coin' ? `${count('H')} heads, ${count('T')} tails` : `${results.length} dice, total ${[...results].reduce((a, r) => a + Number(r), 0)}`;
}
function setBusy(on) { busy = on; document.querySelector('.theatre').classList.toggle('busy', on); for (const b of [$('throw'), $('simulate').querySelector('button'), $('many'), ...document.querySelectorAll('[data-object]')]) b.disabled = on; }

$('throw').onclick = guard(async () => {
  if (busy) return;
  setBusy(true);
  const film = $('cinematic').checked;
  $('result').className = '';
  try {
    stage?.sound($('sound').checked);
    const { results } = await api('/api/throw', { object, count: $('many').value, bias: setBias() });
    if (stage) {
      document.querySelector('.theatre').classList.toggle('filming', film);
      await (results.length > 1 ? stage.rain(results, film) : stage.throwTo(results, film));
    }
    $('result').textContent = summary(results);
    $('result').className = results.length > 1 ? 'on many' : 'on';
    await refresh();
    if (!$('results').hidden) await drawResults();
  } finally { document.querySelector('.theatre').classList.remove('filming'); setBusy(false); }
});
$('simulate').onsubmit = guard(async () => {
  setBusy(true);
  try {
    const { id } = await api('/api/simulate', { object, n: $('n').value, seed: $('seed').value, bias: setBias() });
    await refresh();
    $('source').value = `${object}:${id}`;
    openTab('results');
  } finally { setBusy(false); }
});
$('error-form').onsubmit = guard(async e => {
  const b = e.target.querySelector('button'); b.disabled = true; b.textContent = 'Running…';
  try { await api('/api/errors', { object, n: $('en').value, repeats: $('er').value, alpha: $('ea').value, seed: $('seed').value, bias: setBias() }); await refresh(); }
  finally { b.disabled = false; b.textContent = 'Run experiments'; }
});
$('many').oninput = labelThrow;
$('fair').onchange = () => { $('bias').hidden = $('fair').value === 'fair'; };
$('source').onchange = $('alpha').onchange = guard(drawResults);
$('real-object').onchange = drawReal;
$('sound').onchange = () => stage?.sound($('sound').checked);
document.addEventListener('click', e => {
  const b = e.target.closest('[data-object],[data-tab],[data-open],[data-delete],[data-real]');
  if (!b) return;
  const d = b.dataset;
  if (d.object) choose(d.object);
  if (d.tab) openTab(d.tab);
  if (d.open) { $('source').value = d.open; openTab('results'); }
  if (d.real) guard(async () => { await api('/api/real', { object: $('real-object').value, result: d.real, height: $('height').value, thrower: $('thrower').value }); await refresh(); })();
  if (d.delete) {
    const [what, id] = d.delete.split(':');
    if (what === 'real' || confirm('Delete this from the library? It cannot be undone.')) guard(async () => { await api('/api/delete', { what, id }); await refresh(); })();
  }
});

if (matchMedia('(prefers-reduced-motion: reduce)').matches) $('cinematic').checked = false;
try { await document.fonts.load('800 40px Archivo'); stage = await createStage($('stage'), () => { $('result').className = ''; }); }
catch (e) { console.error(e); $('message').textContent = '3D graphics are not available in this browser. Everything else still works.'; }
window.stage = stage;
choose('coin');
guard(refresh)();
