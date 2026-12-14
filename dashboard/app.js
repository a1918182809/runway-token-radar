'use strict';
const R = window.RADAR;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const usd = (n) => (n >= 1e9 ? `$${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(1)}K` : `$${n.toFixed(0)}`);
const pct = (n) => (n === null ? '<span class="mute">n/a</span>' : `<span class="${n >= 0 ? 'up' : 'down'}">${n >= 0 ? '+' : ''}${n.toFixed(1)}%</span>`);
const age = (d) => (d === null ? 'n/a' : d < 365 ? `${Math.round(d / 30)} mo` : `${(d / 365).toFixed(1)} yr`);

const state = { focus: false, q: '', category: '', chain: '', tier: '', effort: '', rising: false, sort: 'rank', dir: 1, selected: R.rows[0].slug, airdrop: 8, capital: 0 };
const liveSort = { key: 'mcap', dir: -1 };

// key, header, cell text, value to sort by
const columns = [
  ['rank', '#', (r) => r.rank],
  ['name', 'Protocol', (r) => `${esc(r.name)}${r.watch ? ' <span class="tag watch">watch</span>' : ''}`],
  ['category', 'Category', (r) => esc(r.category)],
  ['implied_value_usd', 'Implied value', (r) => `${usd(r.implied_value_usd)}<span class="bar" style="width:${Math.max(2, 46 * Math.sqrt(r.implied_value_usd / R.rows[0].implied_value_usd))}px"></span>`],
  ['tvl_usd', 'TVL', (r) => usd(r.tvl_usd)],
  ['change_7d', '7d', (r) => pct(r.change_7d)],
  ['age_days', 'No token for', (r) => age(r.age_days)],
  ['capital', 'Capital', (r) => `$${r.plan.capital}`, (r) => r.plan.capital],
];
const textColumns = ['name', 'category'];

function filtered() {
  const q = state.q.toLowerCase();
  const rows = R.rows.filter((r) =>
    (!q || `${r.name} ${r.chains.join(' ')}`.toLowerCase().includes(q)) &&
    (!state.category || r.category === state.category) &&
    (!state.chain || r.chains.includes(state.chain)) &&
    (!state.tier || (state.tier === 'watch') === r.watch) &&
    (!state.effort || r.plan.effort === state.effort) &&
    (!state.rising || r.change_7d > 0));
  const column = columns.find((c) => c[0] === state.sort);
  const value = column[3] || ((r) => r[state.sort]);
  return rows.sort((a, b) => {
    const x = value(a), y = value(b);
    if (x === null || y === null) return x === null ? 1 : -1;
    return (typeof x === 'string' ? x.localeCompare(y) : x - y) * state.dir;
  });
}

function renderBoard() {
  const rows = filtered();
  const head = columns.map(([key, label]) => `<th data-key="${key}" class="${textColumns.includes(key) ? 'l ' : ''}${state.sort === key ? 'sorted' : ''}">${label}${state.sort === key ? (state.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('');
  const body = rows.map((r) => `<tr data-slug="${esc(r.slug)}" tabindex="0" class="${r.slug === state.selected ? 'sel' : ''}">${columns.map(([key, , cell]) => `<td class="${textColumns.includes(key) ? 'l' : ''}${key === 'name' ? ' name' : ''}">${cell(r)}</td>`).join('')}</tr>`).join('');
  $('board').innerHTML = `<thead><tr>${head}</tr></thead><tbody>${body || '<tr><td colspan="8">No protocol matches these filters.</td></tr>'}</tbody>`;
  $('count').textContent = `${rows.length} of ${R.rows.length} protocols`;
  renderStats(rows);
  // Keep the panel on a protocol that is actually in view.
  if (rows.length && !rows.some((r) => r.slug === state.selected)) select(rows[0].slug);
}

function renderStats(rows) {
  const sum = (f) => rows.reduce((n, r) => n + f(r), 0);
  const cards = [
    ['Implied value shown', usd(sum((r) => r.implied_value_usd))],
    ['TVL with no token', usd(sum((r) => r.tvl_usd))],
    ['Watchlist / early', `${rows.filter((r) => r.watch).length} / ${rows.filter((r) => !r.watch).length}`],
    ['Grew this week', `${rows.filter((r) => r.change_7d > 0).length}`],
  ];
  $('stats').innerHTML = cards.map(([k, v]) => `<div class="stat"><small>${k}</small><b>${v}</b></div>`).join('');
}

// A scenario, not a forecast: your share of an airdrop = your deposit over all deposits.
const payout = (r) => r.implied_value_usd * (state.airdrop / 100) * (state.capital / (r.tvl_usd + state.capital));

function renderDetail() {
  const r = R.rows.find((x) => x.slug === state.selected);
  const m = R.multiples[r.category];
  if (!state.capital) state.capital = r.plan.capital;
  const peers = m.examples.map((p) => `<span>${esc(p.name)} · ${usd(p.mcap)} cap</span><span>${p.ratio.toFixed(2)}× TVL</span>`).join('');
  document.body.classList.toggle('focus', state.focus);
  $('detail').innerHTML = `
    <div class="col">
    <button id="expand">${state.focus ? '← Back to the board' : 'Full view ⤢'}</button>
    <h2>${esc(r.name)}</h2>
    <p><span class="tag">#${r.rank}</span><span class="tag">${esc(r.category)}</span><span class="tag ${r.watch ? 'watch' : ''}">${r.watch ? 'watchlist' : 'early'}</span><span class="tag">no token recorded</span></p>
    <div class="big">${usd(r.implied_value_usd)}</div>
    <p class="mute">implied value · range ${usd(r.low_usd)} to ${usd(r.high_usd)} (peer quartiles)</p>
    <h3>Why this number</h3>
    <div class="eq">
      <span>TVL</span><span>${usd(r.tvl_usd)}</span>
      <span>× peer market cap / TVL (${m.peers} trading peer${m.peers === 1 ? '' : 's'})</span><span>${r.multiple.toFixed(3)}</span>
      <span>× momentum (7d ${r.change_7d === null ? 'n/a' : r.change_7d.toFixed(1) + '%'})</span><span>${r.momentum.toFixed(3)}</span>
      <span>× track record (${age(r.age_days)} without a token)</span><span>${r.track.toFixed(3)}</span>
    </div>
    ${peers ? `<h3>Largest trading peers</h3><div class="eq">${peers}</div>` : '<p class="mute">No trading peer in this category: the market-wide ratio is used.</p>'}
    </div><div class="col">
    <h3>What a farm could be worth</h3>
    <div class="calc">
      <label>Deposit <input id="cap" type="range" min="50" max="20000" step="50" value="${state.capital}"><output id="capOut"></output></label>
      <label>Airdrop share <input id="drop" type="range" min="1" max="20" value="${state.airdrop}"><output id="dropOut"></output></label>
      <div class="eq"><span>Scenario reward if deposits decide it</span><span id="pay"></span><span>Fees and gas over ${r.plan.days} days</span><span>$${r.plan.cost}</span></div>
      <div class="eq"><span>Reward minus fees</span><span id="net"></span></div>
      <p class="mute">A what-if, not a forecast. No airdrop is announced or implied.</p>
    </div>
    </div><div class="col">
    <h3>Farm plan · $${r.plan.capital} · ${r.plan.days} days · ${r.plan.minutesWeek} min/week · ${esc(r.plan.chain)}</h3>
    <ol>${r.plan.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
    </div>`;
  $('expand').onclick = () => { state.focus = !state.focus; renderDetail(); };
  const update = () => {
    state.capital = Number($('cap').value);
    state.airdrop = Number($('drop').value);
    $('capOut').textContent = `$${state.capital}`;
    $('dropOut').textContent = `${state.airdrop}%`;
    $('pay').textContent = `$${payout(r).toFixed(2)}`;
    const net = payout(r) - r.plan.cost;
    $('net').innerHTML = `<span class="${net >= 0 ? 'up' : 'down'}">${net >= 0 ? '+' : '-'}$${Math.abs(net).toFixed(2)}</span>`;
  };
  $('cap').oninput = $('drop').oninput = update;
  update();
}

function renderLive() {
  const cols = [['name', 'Protocol'], ['symbol', 'Token'], ['category', 'Category'], ['mcap', 'Market cap'], ['tvl', 'TVL'], ['ratio', 'Cap / TVL']];
  const rows = [...R.live].sort((a, b) => {
    const x = a[liveSort.key] ?? '', y = b[liveSort.key] ?? '';
    return (typeof x === 'string' ? x.localeCompare(y) : x - y) * liveSort.dir;
  });
  $('liveTable').innerHTML = `<thead><tr>${cols.map(([k, l]) => `<th data-key="${k}" class="${liveSort.key === k ? 'sorted' : ''}">${l}</th>`).join('')}</tr></thead><tbody>${rows.map((p) => `<tr><td>${esc(p.name)}</td><td>${esc(p.symbol ?? '')}</td><td>${esc(p.category)}</td><td>${usd(p.mcap)}</td><td>${usd(p.tvl)}</td><td>${p.ratio.toFixed(2)}×</td></tr>`).join('')}</tbody>`;
}

function renderMethod() {
  $('method').innerHTML = `
    <h3>Implied value</h3>
    <p><b>TVL × peer multiple × momentum × track record.</b></p>
    <p>The peer multiple is the median market cap / TVL of protocols in the same category whose token already trades (${R.trading} of them), geometrically blended with the market-wide median so a thin category cannot swing it. The range uses the 25th and 75th percentiles.</p>
    <p>Momentum is 1 + 7-day TVL change / 200, with the change clamped to ±50%. Track record runs from 0.6 for a new protocol to 1.0 after three years with no token (one year assumed if unknown).</p>
    <h3>Who is ranked</h3>
    <p>Protocols from a snapshot of ${R.total} that record no token, leaving out exchanges, bridges, liquid staking and restaking wrappers, and versioned pools. "Watch" marks the watchlist above ${usd(R.floor)} TVL; the rest are early.</p>
    <p>"No token recorded" means DefiLlama lists none. It is not proof that none exists. Nothing here predicts a launch or is financial advice.</p>`;
}

function fill(id, label, values) {
  $(id).innerHTML = `<option value="">${label}</option>${[...new Set(values)].sort().map((v) => `<option>${esc(v)}</option>`).join('')}`;
}

function select(slug) {
  state.selected = slug;
  state.capital = 0;
  document.querySelectorAll('#board tbody tr').forEach((tr) => tr.classList.toggle('sel', tr.dataset.slug === slug));
  renderDetail();
}

// The address after # sets the view, e.g. #category=Lending&p=some-slug
function fromAddress() {
  for (const [key, value] of new URLSearchParams(location.hash.slice(1))) {
    if (key === 'p' && R.rows.some((r) => r.slug === value)) state.selected = value;
    else if (['q', 'category', 'chain', 'tier', 'effort', 'sort'].includes(key)) state[key] = value;
    else if (key === 'focus') state.focus = true;
    else if (key === 'rising') state.rising = true;
    else if (key === 'dir') state.dir = Number(value) < 0 ? -1 : 1;
  }
}

$('asof').textContent = `Protocols with no token yet · snapshot ${R.as_of}`;
fill('category', 'All categories', R.rows.map((r) => r.category));
fill('chain', 'All chains', R.rows.flatMap((r) => r.chains));
fromAddress();
for (const id of ['q', 'category', 'chain', 'tier', 'effort']) {
  $(id).value = state[id];
  $(id).addEventListener('input', () => { state[id] = $(id).value; renderBoard(); });
}
$('rising').checked = state.rising;
$('rising').onchange = () => { state.rising = $('rising').checked; renderBoard(); };
$('reset').onclick = () => {
  Object.assign(state, { q: '', category: '', chain: '', tier: '', effort: '', rising: false, sort: 'rank', dir: 1 });
  for (const id of ['q', 'category', 'chain', 'tier', 'effort']) $(id).value = '';
  $('rising').checked = false;
  renderBoard();
};
$('board').addEventListener('click', (e) => {
  const th = e.target.closest('th');
  const tr = e.target.closest('tr[data-slug]');
  if (th) {
    const key = th.dataset.key;
    state.dir = state.sort === key ? -state.dir : textColumns.includes(key) || key === 'rank' ? 1 : -1;
    state.sort = key;
    renderBoard();
  } else if (tr) select(tr.dataset.slug);
});
$('board').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.dataset.slug) select(e.target.dataset.slug);
});
$('liveTable').addEventListener('click', (e) => {
  const th = e.target.closest('th');
  if (!th) return;
  liveSort.dir = liveSort.key === th.dataset.key ? -liveSort.dir : -1;
  liveSort.key = th.dataset.key;
  renderLive();
});
document.querySelector('nav').addEventListener('click', (e) => {
  const tab = e.target.dataset.tab;
  if (!tab) return;
  for (const id of ['radar', 'live', 'method']) $(id).hidden = id !== tab;
  document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
});
renderBoard();
renderDetail();
renderLive();
renderMethod();
