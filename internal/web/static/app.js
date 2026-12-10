'use strict';
// netwho frontend: plain JS + hand-drawn SVG, no dependencies.

const $ = (id) => document.getElementById(id);
const SVGNS = 'http://www.w3.org/2000/svg';
const SLOTS = 8;          // categorical slots; anything past them folds into "其他"
const OTHER = '__other__';
const KIND = { systemd: 'systemd 服务', docker: 'Docker', process: '进程', kernel: '内核', forward: '转发', unknown: '未识别' };

const state = {
  range: '24h', from: 0, to: 0,
  meta: null, summary: null, series: null, billing: null, live: null,
  selected: null, colors: loadColors(), topKeys: [], loggedOut: false,
};

// ---------- formatting ----------
function fmtBytes(b, digits) {
  if (!isFinite(b) || b <= 0) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  let i = 0;
  while (b >= 1000 && i < u.length - 1) { b /= 1000; i++; }
  const d = digits ?? (b >= 100 ? 0 : b >= 10 ? 1 : 2);
  return b.toFixed(i === 0 ? 0 : d) + ' ' + u[i];
}
function fmtRate(bytesPerSec) {
  let v = bytesPerSec * 8;
  const u = ['bps', 'Kbps', 'Mbps', 'Gbps'];
  let i = 0;
  while (v >= 1000 && i < u.length - 1) { v /= 1000; i++; }
  return (v >= 100 || i === 0 ? v.toFixed(0) : v.toFixed(1)) + ' ' + u[i];
}
function pct(x) { return (x * 100 >= 10 ? (x * 100).toFixed(0) : (x * 100).toFixed(1)) + '%'; }
const pad = (n) => String(n).padStart(2, '0');
function fmtTime(sec, withDate, withTime = true) {
  const d = new Date(sec * 1000);
  const date = `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (!withTime) return date;
  return withDate ? `${date} ${time}` : time;
}
function fmtStep(s) {
  if (s < 3600) return `${s / 60} 分钟`;
  if (s < 86400) return `${s / 3600} 小时`;
  return `${s / 86400} 天`;
}
function portLabel(p) {
  if (p.port === 0 && (p.proto === 'tcp' || p.proto === 'udp')) return p.dir === 'in' ? `其他${p.proto}端口 入` : `→ 其他${p.proto}端口`;
  return p.dir === 'in' ? `${p.proto}/${p.port} 入` : `→ ${p.proto}/${p.port}`;
}

// ---------- DOM helpers (labels are data: always textContent) ----------
function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v);
  }
  for (const k of kids) if (k != null) e.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return e;
}
function s(tag, attrs = {}) {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}

// ---------- color: follows the entity, persisted, never re-ranked ----------
function loadColors() {
  try { return JSON.parse(localStorage.getItem('netwho.colors') || '{}'); } catch { return {}; }
}
function assignColors(keys) {
  const used = new Set();
  const want = keys.slice(0, SLOTS);
  // keep existing slots where they don't clash
  for (const k of want) {
    const sl = state.colors[k];
    if (sl != null && !used.has(sl)) used.add(sl); else delete state.colors[k];
  }
  for (const k of want) {
    if (state.colors[k] != null) continue;
    for (let i = 0; i < SLOTS; i++) if (!used.has(i)) { state.colors[k] = i; used.add(i); break; }
  }
  localStorage.setItem('netwho.colors', JSON.stringify(state.colors));
  state.topKeys = want;
}
function colorOf(key) {
  if (key === OTHER || !state.topKeys.includes(key)) return 'var(--other)';
  return `var(--s${state.colors[key] + 1})`;
}
// label ink inside a fill: near-black on yellow, white otherwise
function inkOn(key) {
  return key !== OTHER && state.topKeys.includes(key) && state.colors[key] === 3 ? 'dark-ink' : '';
}

// ---------- data ----------
class AuthError extends Error {}
async function getJSON(url) {
  const r = await fetch(url, { cache: 'no-store' });
  if (r.status === 401) { showLogin(); throw new AuthError('需要登录'); }
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
}

function computeRange() {
  const now = Math.floor(Date.now() / 1000);
  const spans = { '1h': 3600, '6h': 6 * 3600, '24h': 86400, '7d': 7 * 86400, '30d': 30 * 86400 };
  if (spans[state.range]) { state.from = now - spans[state.range]; state.to = now + 60; return; }
  if (state.range === 'month') {
    state.from = state.billing ? state.billing.start : now - 30 * 86400; state.to = now + 60; return;
  }
  const f = Date.parse($('cfrom').value) / 1000, t = Date.parse($('cto').value) / 1000;
  if (f && t && t > f) { state.from = Math.floor(f); state.to = Math.floor(t); }
}

async function loadAll() {
  $('main').classList.add('loading');
  try {
    if (!state.billing || state.range === 'month') state.billing = await getJSON('api/billing');
    computeRange();
    const q = `from=${state.from}&to=${state.to}`;
    const tz = -new Date().getTimezoneOffset() * 60;
    const [meta, summary, series, billing] = await Promise.all([
      getJSON('api/meta'), getJSON(`api/summary?${q}`), getJSON(`api/series?${q}&tz=${tz}`), getJSON('api/billing'),
    ]);
    Object.assign(state, { meta, summary, series, billing });
    assignColors(summary.services.map((x) => x.key));
    renderAll();
    if (state.selected) openDetail(state.selected, false);
  } catch (e) {
    if (e instanceof AuthError) return;
    console.error(e);
    renderStatus(String(e));
  } finally {
    $('main').classList.remove('loading');
  }
}

async function loadLive() {
  try {
    state.live = await getJSON(`api/live?since=${Date.now() - 10 * 60 * 1000}`);
    renderLive();
    renderRates();
  } catch (e) { if (!(e instanceof AuthError)) console.error(e); }
}

// ---------- render ----------
function renderAll() {
  renderStatus();
  renderKPIs();
  renderComposition();
  renderLegend();
  renderMainChart();
  renderRank();
  renderIfaces();
  const sm = state.summary;
  $('rangeLabel').textContent = `${fmtTime(sm.from, true)} – ${fmtTime(Math.min(sm.to, Date.now() / 1000), true)}`;
}

function renderStatus(err) {
  const box = $('status');
  box.replaceChildren();
  const m = state.meta;
  $('logout').hidden = !m?.auth;
  if (m) {
    const st = m.status;
    $('host').textContent = `${st.hostname} · ${st.external_ifaces?.join(', ') || '无外网网卡'} · 采集 ${m.interval_sec}s`;
    const chip = (ok, text) => h('span', { class: 'chip' }, h('i', { class: 'dot', style: `background:var(${ok ? '--good' : '--critical'})` }), (ok ? '✓ ' : '✕ ') + text);
    box.append(chip(st.conntrack, 'conntrack'), chip(st.accounting, '字节计数'), chip(st.events, '连接事件'), chip(st.docker, 'Docker'));
    box.append(h('span', { class: 'chip' }, `跟踪连接 ${st.tracked_flows ?? 0}`));
    for (const w of st.warnings || []) box.append(h('span', { class: 'chip warn', title: w }, h('i', { class: 'dot', style: 'background:var(--warning)' }), '⚠ ' + w));
  }
  if (err) box.append(h('span', { class: 'chip warn' }, h('i', { class: 'dot', style: 'background:var(--critical)' }), '⚠ 加载失败：' + err));
}

function renderKPIs() {
  const sm = state.summary;
  const nicT = sm.nic.rx + sm.nic.tx, attT = sm.attributed.rx + sm.attributed.tx;
  const total = nicT || attT;
  $('kTotal').textContent = fmtBytes(total);
  $('kTotalSub').textContent = nicT ? `已归属到服务 ${pct(Math.min(1, attT / nicT))}` : '无网卡数据，显示服务合计';
  $('kRx').textContent = fmtBytes(sm.nic.rx || sm.attributed.rx);
  $('kRxSub').textContent = `服务合计 ${fmtBytes(sm.attributed.rx)}`;
  $('kTx').textContent = fmtBytes(sm.nic.tx || sm.attributed.tx);
  $('kTxSub').textContent = `服务合计 ${fmtBytes(sm.attributed.tx)}`;
  const u = Math.max(0, nicT - attT);
  $('kUnattr').textContent = nicT ? fmtBytes(u) : '–';
  $('kUnattrSub').textContent = nicT ? `占网卡 ${pct(u / nicT)} · 帧头、ARP、未跟踪包` : '';

  const b = state.billing;
  const mode = { sum: '入+出', out: '仅出站', in: '仅入站', max: '入出取大' }[b.mode] || b.mode;
  $('kBill').textContent = fmtBytes(b.used);
  const meter = $('kBillMeter');
  if (b.quota > 0) {
    const r = b.used / b.quota;
    meter.hidden = false;
    meter.className = 'meter' + (r >= 0.95 ? ' critical' : r >= 0.8 ? ' warning' : '');
    meter.firstElementChild.style.width = Math.min(100, r * 100) + '%';
    const flag = r >= 0.95 ? '⚠ 即将用尽 · ' : r >= 0.8 ? '⚠ 已超 80% · ' : '';
    $('kBillSub').textContent = `${flag}${pct(r)} / ${fmtBytes(b.quota)}（${mode}）${b.projected ? ' · 预计 ' + fmtBytes(b.projected) : ''}`;
  } else {
    meter.hidden = true;
    $('kBillSub').textContent = `${fmtTime(b.start, true, false)} 起（${mode}）${b.projected ? ' · 预计月底 ' + fmtBytes(b.projected) : ''}`;
  }
}

// fold services past the color slots into one "其他" entry
function grouped(list, val) {
  const top = [], rest = { key: OTHER, name: '其他', kind: '', v: 0, n: 0 };
  for (const x of list) {
    if (state.topKeys.includes(x.key)) top.push({ ...x, v: val(x) });
    else { rest.v += val(x); rest.n++; }
  }
  if (rest.n) top.push(rest);
  return top;
}

function renderComposition() {
  const sm = state.summary;
  const total = sm.attributed.rx + sm.attributed.tx;
  const bar = $('compBar'), lg = $('compLegend');
  bar.replaceChildren(); lg.replaceChildren();
  if (!total) { bar.append(h('span', { class: 'muted' }, '暂无数据')); return; }
  const parts = grouped(sm.services, (x) => x.rx + x.tx).filter((p) => p.v > 0);
  for (const p of parts) {
    const share = p.v / total;
    const div = h('div', { class: inkOn(p.key), style: `flex:${p.v} 1 0;background:${colorOf(p.key)}`, tabindex: '0',
      'aria-label': `${p.name} ${fmtBytes(p.v)} ${pct(share)}` });
    // print the share only when it fits comfortably
    if (share > 0.06) div.textContent = pct(share);
    const tipFor = () => [{ t: p.key === OTHER ? `其他 ${p.n} 个服务` : p.name }, { key: p.key, name: '合计', v: fmtBytes(p.v), v2: pct(share) }];
    div.addEventListener('pointermove', (e) => showTip(e, tipFor()));
    div.addEventListener('pointerleave', hideTip);
    div.addEventListener('focus', (e) => showTip(e, tipFor()));
    div.addEventListener('blur', hideTip);
    if (p.key !== OTHER) div.addEventListener('click', () => openDetail(p.key));
    bar.append(div);
    lg.append(h('span', {}, h('i', { style: `background:${colorOf(p.key)}` }), p.name));
  }
}

function renderLegend() {
  const lg = $('legend');
  lg.replaceChildren();
  for (const p of grouped(state.summary.services, (x) => x.rx + x.tx)) {
    lg.append(h('span', {}, h('i', { style: `background:${colorOf(p.key)}` }), p.name));
  }
  lg.append(h('span', {}, h('i', { class: 'line', style: 'background:var(--nic)' }), '网卡实测总量'));
}

function seriesLayers(ser) {
  // stack order = summary rank (biggest nearest the axis), "其他" outermost
  const order = state.summary.services.map((x) => x.key);
  const byKey = Object.fromEntries(ser.services.map((x) => [x.key, x]));
  const n = ser.ts.length, layers = [];
  const other = { key: OTHER, name: '其他', rx: new Array(n).fill(0), tx: new Array(n).fill(0) };
  for (const k of order) {
    const x = byKey[k];
    if (!x) continue;
    if (state.topKeys.includes(k)) layers.push({ key: k, name: x.name, rx: x.rx, tx: x.tx });
    else for (let i = 0; i < n; i++) { other.rx[i] += x.rx[i]; other.tx[i] += x.tx[i]; }
  }
  if (other.rx.some(Boolean) || other.tx.some(Boolean)) layers.push(other);
  return layers;
}

function renderMainChart() {
  const ser = state.series;
  $('chartSub').textContent = `每根柱 = ${fmtStep(ser.step)}；轴线以上为入站，以下为出站；灰线为网卡实测总量`;
  drawMirror($('chart'), { ts: ser.ts, step: ser.step, layers: seriesLayers(ser), nic: ser.nic });
}

function niceStep(v) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const f = v / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
}

function roundedBar(x, yInner, yOuter, w, up) {
  const hgt = Math.abs(yOuter - yInner);
  const r = Math.min(4, w / 2, hgt);
  if (up) return `M${x},${yInner}V${yOuter + r}Q${x},${yOuter} ${x + r},${yOuter}H${x + w - r}Q${x + w},${yOuter} ${x + w},${yOuter + r}V${yInner}Z`;
  return `M${x},${yInner}V${yOuter - r}Q${x},${yOuter} ${x + r},${yOuter}H${x + w - r}Q${x + w},${yOuter} ${x + w},${yOuter - r}V${yInner}Z`;
}

// Mirrored stacked columns: inbound stacks up from the axis, outbound down. One y scale.
function drawMirror(el, { ts, step, layers, nic }) {
  el.replaceChildren();
  const W = el.clientWidth || 800, H = el.clientHeight || 300;
  const m = { l: 64, r: 10, t: 16, b: 24 };
  const pw = W - m.l - m.r, ph = H - m.t - m.b, n = ts.length;
  const sumAt = (dir, i) => layers.reduce((a, L) => a + L[dir][i], 0);
  let maxUp = 0, maxDn = 0;
  for (let i = 0; i < n; i++) {
    maxUp = Math.max(maxUp, sumAt('rx', i), nic ? nic.rx[i] : 0);
    maxDn = Math.max(maxDn, sumAt('tx', i), nic ? nic.tx[i] : 0);
  }
  const tick = niceStep(Math.max(maxUp, maxDn, 1) / 3);
  const topV = Math.max(tick, Math.ceil(maxUp / tick) * tick), botV = Math.max(tick, Math.ceil(maxDn / tick) * tick);
  const k = ph / (topV + botV);
  const y0 = m.t + topV * k;
  const svg = s('svg', { width: W, height: H, role: 'img', 'aria-label': '各服务入站/出站流量柱状图' });

  for (let v = -botV; v <= topV + 1e-9; v += tick) {
    const y = Math.round(y0 - v * k) + 0.5;
    if (v !== 0) svg.append(s('line', { class: 'grid', x1: m.l, x2: W - m.r, y1: y, y2: y }));
    const t = s('text', { x: m.l - 8, y: y + 4, 'text-anchor': 'end' });
    t.textContent = fmtBytes(Math.abs(v));
    svg.append(t);
  }
  const lblIn = s('text', { class: 'dirlabel', x: m.l + 4, y: m.t + 2 }); lblIn.textContent = '↓ 入站';
  const lblOut = s('text', { class: 'dirlabel', x: m.l + 4, y: H - m.b - 4 }); lblOut.textContent = '↑ 出站';

  const band = pw / n;
  const bw = band >= 4 ? Math.min(24, band - 2) : band;
  for (let i = 0; i < n; i++) {
    const x = m.l + i * band + (band - bw) / 2;
    for (const [dir, sign] of [['rx', 1], ['tx', -1]]) {
      const segs = layers.map((L) => ({ key: L.key, v: L[dir][i] })).filter((q) => q.v > 0);
      let acc = 0;
      segs.forEach((q, j) => {
        const inner = y0 - sign * acc * k, outer = y0 - sign * (acc + q.v) * k;
        acc += q.v;
        let yi = inner - sign * (j > 0 ? 1 : 0), yo = outer + sign * (j < segs.length - 1 ? 1 : 0); // 2px surface gap
        if ((yi - yo) * sign <= 0.3) { yi = inner; yo = outer; }
        const last = j === segs.length - 1;
        const attrs = { style: `fill:${colorOf(q.key)}` };
        if (last) svg.append(s('path', { d: roundedBar(x, yi, yo, bw, sign > 0), ...attrs }));
        else svg.append(s('rect', { x, y: Math.min(yi, yo), width: bw, height: Math.abs(yi - yo), ...attrs }));
      });
    }
  }
  svg.append(s('line', { class: 'base', x1: m.l, x2: W - m.r, y1: Math.round(y0) + 0.5, y2: Math.round(y0) + 0.5 }));

  if (nic) {
    for (const [dir, sign] of [['rx', 1], ['tx', -1]]) {
      let d = '';
      for (let i = 0; i < n; i++) {
        const y = y0 - sign * nic[dir][i] * k;
        d += `${i ? 'L' : 'M'}${m.l + i * band},${y}H${m.l + (i + 1) * band}`;
      }
      svg.append(s('path', { d, fill: 'none', style: 'stroke:var(--nic)', 'stroke-width': 1.5, 'stroke-linejoin': 'round', opacity: 0.85 }));
    }
  }
  svg.append(lblIn, lblOut);

  // x labels
  const multiDay = ts[n - 1] - ts[0] > 86400;
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(pw / 90))));
  for (let i = 0; i < n; i += every) {
    const t = s('text', { x: m.l + i * band + band / 2, y: H - 6, 'text-anchor': 'middle' });
    t.textContent = fmtTime(ts[i], multiDay && step < 86400, step < 86400);
    svg.append(t);
  }

  // hover: each column is its own hit target, wider than the bar
  for (let i = 0; i < n; i++) {
    const hit = s('rect', { class: 'hit', x: m.l + i * band, y: m.t, width: band, height: ph, tabindex: -1 });
    const rows = () => {
      const r = [{ t: step >= 86400 ? fmtTime(ts[i], true, false) : `${fmtTime(ts[i], true)} – ${fmtTime(ts[i] + step, false)}` },
        { hdr: true }];
      const items = layers.map((L) => ({ L, v: L.rx[i] + L.tx[i] })).filter((q) => q.v > 0).sort((a, b) => b.v - a.v);
      for (const { L } of items) r.push({ key: L.key, name: L.name, v: fmtBytes(L.rx[i]), v2: fmtBytes(L.tx[i]) });
      if (nic) {
        r.push({ sep: true });
        r.push({ line: 'var(--nic)', name: '网卡总量', v: fmtBytes(nic.rx[i]), v2: fmtBytes(nic.tx[i]) });
        const ar = sumAt('rx', i), at = sumAt('tx', i);
        r.push({ line: 'transparent', name: '未归属', v: fmtBytes(Math.max(0, nic.rx[i] - ar)), v2: fmtBytes(Math.max(0, nic.tx[i] - at)) });
      }
      return r;
    };
    hit.addEventListener('pointermove', (e) => showTip(e, rows()));
    hit.addEventListener('pointerleave', hideTip);
    svg.append(hit);
  }
  el.append(svg);
}

function renderRank() {
  const sm = state.summary, body = $('rankBody');
  body.replaceChildren();
  const total = sm.attributed.rx + sm.attributed.tx;
  if (!sm.services.length) {
    body.append(h('tr', {}, h('td', { colspan: 8, class: 'muted' }, '所选范围内暂无流量数据')));
    return;
  }
  for (const x of sm.services) {
    const t = x.rx + x.tx;
    const share = total ? t / total : 0;
    const tr = h('tr', { 'data-key': x.key, tabindex: '0', class: state.selected === x.key ? 'sel' : '' },
      h('td', {}, h('span', { class: 'svcname' }, h('i', { class: 'swatch', style: `background:${colorOf(x.key)}` }), x.name)),
      h('td', {}, h('span', { class: 'badge' }, KIND[x.kind] || x.kind)),
      h('td', { class: 'num' }, fmtBytes(x.rx)),
      h('td', { class: 'num' }, fmtBytes(x.tx)),
      h('td', { class: 'num' }, h('b', {}, fmtBytes(t))),
      h('td', {}, h('div', { class: 'sharebar' },
        h('div', { class: 'track' }, h('div', { class: 'fill', style: `width:${share * 100}%;background:${colorOf(x.key)}` })),
        h('span', {}, pct(share)))),
      h('td', { class: 'num rate', 'data-rate': x.key }, '–'),
      h('td', { class: 'ports' }, (x.ports || []).slice(0, 3).map(portLabel).join(' · ') || '–'),
    );
    tr.addEventListener('click', () => openDetail(x.key));
    tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') openDetail(x.key); });
    body.append(tr);
  }
  renderRates();
}

function renderIfaces() {
  const body = $('ifBody');
  body.replaceChildren();
  // idle internal bridges are noise; external interfaces always show
  for (const i of state.summary.ifaces.filter((x) => x.ext || x.rx + x.tx > 0)) {
    body.append(h('tr', {},
      h('td', {}, i.name),
      h('td', {}, h('span', { class: 'badge' }, i.ext ? '外网 · 计入总量' : '内部')),
      h('td', { class: 'num' }, fmtBytes(i.rx)),
      h('td', { class: 'num' }, fmtBytes(i.tx))));
  }
  if (!state.summary.ifaces.length) body.append(h('tr', {}, h('td', { colspan: 4, class: 'muted' }, '暂无数据')));
}

// per-service rate over the last ~15s of live ticks
function recentRates() {
  const pts = state.live?.points || [];
  const now = Date.now();
  const win = pts.filter((p) => now - p.t < 15000);
  const dt = win.reduce((a, p) => a + p.dt, 0);
  const svc = {}, nic = [0, 0];
  for (const p of win) {
    nic[0] += p.nic[0]; nic[1] += p.nic[1];
    for (const [k, v] of Object.entries(p.svc)) { const o = svc[k] || (svc[k] = [0, 0]); o[0] += v[0]; o[1] += v[1]; }
  }
  return { dt, svc, nic };
}

function renderRates() {
  const { dt, svc, nic } = recentRates();
  for (const td of document.querySelectorAll('td[data-rate]')) {
    const v = svc[td.dataset.rate];
    td.textContent = dt && v ? `${fmtRate(v[0] / dt)} / ${fmtRate(v[1] / dt)}` : '–';
  }
  if (dt) {
    $('kRate').textContent = `↓ ${fmtRate(nic[0] / dt)}`;
    $('kRateSub').textContent = `↑ ${fmtRate(nic[1] / dt)} · 最近 ${Math.round(dt)} 秒`;
  }
}

// live NIC rate: mirrored line + 10% wash, inbound up, outbound down
function renderLive() {
  const el = $('liveChart');
  const pts = state.live?.points || [];
  el.replaceChildren();
  if (pts.length < 2) { el.append(h('p', { class: 'sub' }, '等待数据…')); return; }
  const W = el.clientWidth || 500, H = el.clientHeight || 200;
  const m = { l: 64, r: 74, t: 12, b: 22 };
  const pw = W - m.l - m.r, ph = H - m.t - m.b;
  const rate = (p, i) => p.nic[i] / (p.dt || 1);
  const t0 = pts[0].t, t1 = pts[pts.length - 1].t;
  const maxUp = Math.max(...pts.map((p) => rate(p, 0)), 1), maxDn = Math.max(...pts.map((p) => rate(p, 1)), 1);
  const tick = niceStep(Math.max(maxUp, maxDn) / 2);
  const topV = Math.ceil(maxUp / tick) * tick, botV = Math.ceil(maxDn / tick) * tick;
  const k = ph / (topV + botV), y0 = m.t + topV * k;
  const X = (t) => m.l + ((t - t0) / Math.max(1, t1 - t0)) * pw;
  const svg = s('svg', { width: W, height: H, role: 'img', 'aria-label': '网卡实时速率' });
  for (let v = -botV; v <= topV + 1e-9; v += tick) {
    const y = Math.round(y0 - v * k) + 0.5;
    if (v !== 0) svg.append(s('line', { class: 'grid', x1: m.l, x2: m.l + pw, y1: y, y2: y }));
    const t = s('text', { x: m.l - 8, y: y + 4, 'text-anchor': 'end' });
    t.textContent = fmtRate(Math.abs(v));
    svg.append(t);
  }
  for (const [i, sign] of [[0, 1], [1, -1]]) {
    let line = '';
    pts.forEach((p, j) => { line += `${j ? 'L' : 'M'}${X(p.t)},${y0 - sign * rate(p, i) * k}`; });
    svg.append(s('path', { d: `${line}L${X(t1)},${y0}L${X(t0)},${y0}Z`, style: 'fill:var(--nic)', opacity: 0.1 }));
    svg.append(s('path', { d: line, fill: 'none', style: 'stroke:var(--nic)', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    const last = pts[pts.length - 1];
    const ye = y0 - sign * rate(last, i) * k;
    svg.append(s('circle', { cx: X(t1), cy: ye, r: 4, style: 'fill:var(--nic);stroke:var(--surface-1)', 'stroke-width': 2 }));
    // inbound label stays above the axis, outbound below, so the two never collide
    const ly = sign > 0 ? Math.min(ye + 4, y0 - 6) : Math.max(ye + 4, y0 + 14);
    const lbl = s('text', { x: X(t1) + 8, y: Math.max(m.t + 8, Math.min(H - m.b, ly)) });
    lbl.textContent = (i === 0 ? '↓ ' : '↑ ') + fmtRate(rate(last, i));
    lbl.setAttribute('style', 'fill:var(--ink-1);font-weight:600');
    svg.append(lbl);
  }
  svg.append(s('line', { class: 'base', x1: m.l, x2: m.l + pw, y1: Math.round(y0) + 0.5, y2: Math.round(y0) + 0.5 }));
  for (const frac of [0, 0.5, 1]) {
    const t = t0 + frac * (t1 - t0);
    const d = new Date(t);
    const tx = s('text', { x: m.l + frac * pw, y: H - 4, 'text-anchor': frac === 0 ? 'start' : frac === 1 ? 'end' : 'middle' });
    tx.textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    svg.append(tx);
  }
  // crosshair snapping to the nearest tick
  const cross = s('line', { class: 'base', y1: m.t, y2: m.t + ph, visibility: 'hidden' });
  svg.append(cross);
  const hit = s('rect', { x: m.l, y: m.t, width: pw, height: ph, fill: 'transparent' });
  hit.addEventListener('pointermove', (e) => {
    const bx = e.offsetX;
    let best = pts[0];
    for (const p of pts) if (Math.abs(X(p.t) - bx) < Math.abs(X(best.t) - bx)) best = p;
    cross.setAttribute('x1', X(best.t)); cross.setAttribute('x2', X(best.t)); cross.setAttribute('visibility', 'visible');
    const d = new Date(best.t);
    showTip(e, [{ t: `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` },
      { line: 'var(--nic)', name: '入站', v: fmtRate(rate(best, 0)) }, { line: 'var(--nic)', name: '出站', v: fmtRate(rate(best, 1)) }]);
  });
  hit.addEventListener('pointerleave', () => { cross.setAttribute('visibility', 'hidden'); hideTip(); });
  svg.append(hit);
  el.append(svg);
  $('liveSub').textContent = `最近 ${Math.round((t1 - t0) / 60000) || 1} 分钟 · 每 ${state.meta?.interval_sec ?? 3} 秒刷新`;
}

// ---------- tooltip ----------
function showTip(e, rows) {
  const tip = $('tip');
  tip.replaceChildren();
  for (const r of rows) {
    if (r.t) { tip.append(h('div', { class: 't' }, r.t)); continue; }
    if (r.hdr) { tip.append(h('div', { class: 'row hdr' }, h('span'), h('span'), h('span', { style: 'text-align:right' }, '入站'), h('span', { style: 'text-align:right' }, '出站'))); continue; }
    if (r.sep) { tip.append(h('div', { class: 'sep' })); continue; }
    tip.append(h('div', { class: 'row' },
      h('i', { class: 'k', style: `background:${r.line || colorOf(r.key)}` }),
      h('span', { class: 'n' }, r.name),
      h('b', {}, r.v), r.v2 != null ? h('b', {}, r.v2) : h('span')));
  }
  tip.hidden = false;
  const x = e.clientX ?? e.target.getBoundingClientRect().left, y = e.clientY ?? e.target.getBoundingClientRect().top;
  const w = tip.offsetWidth, ht = tip.offsetHeight;
  tip.style.left = Math.min(window.innerWidth - w - 8, x + 14) + 'px';
  tip.style.top = Math.max(8, Math.min(window.innerHeight - ht - 8, y + 14)) + 'px';
}
function hideTip() { $('tip').hidden = true; }

// ---------- detail drawer ----------
async function openDetail(key, fresh = true) {
  state.selected = key;
  const sm = state.summary;
  const x = sm.services.find((q) => q.key === key) || { key, name: key, kind: '', rx: 0, tx: 0 };
  for (const tr of document.querySelectorAll('#rankBody tr')) tr.classList.toggle('sel', tr.dataset.key === key);
  $('drawer').hidden = false;
  $('dTitle').textContent = x.name;
  $('dKind').textContent = KIND[x.kind] || x.kind;
  $('dSwatch').className = 'swatch';
  $('dSwatch').style.background = colorOf(key);
  const total = sm.attributed.rx + sm.attributed.tx;
  $('dStats').replaceChildren(
    ...[['入站', fmtBytes(x.rx)], ['出站', fmtBytes(x.tx)], ['占服务合计', total ? pct((x.rx + x.tx) / total) : '–']]
      .map(([l, v]) => h('div', {}, h('div', { class: 'label' }, l), h('div', { class: 'value' }, v))));
  const ser = state.series.services.find((q) => q.key === key);
  if (ser) {
    const name = state.topKeys.includes(key) ? key : OTHER;
    drawMirror($('dChart'), { ts: state.series.ts, step: state.series.step, layers: [{ key: name, name: x.name, rx: ser.rx, tx: ser.tx }], nic: null });
  } else $('dChart').replaceChildren();
  if (fresh) { $('dPorts').replaceChildren(); $('dRemotes').replaceChildren(); }
  try {
    const d = await getJSON(`api/service?key=${encodeURIComponent(key)}&from=${state.from}&to=${state.to}`);
    if (state.selected !== key) return;
    $('dPorts').replaceChildren(...d.ports.map((p) => h('tr', {},
      h('td', {}, p.dir === 'in' ? '入（本机端口）' : '出（目标端口）'),
      h('td', {}, portLabel(p).replace(/ 入$|^→ /, '')),
      h('td', { class: 'num' }, fmtBytes(p.rx)), h('td', { class: 'num' }, fmtBytes(p.tx)))));
    $('dRemotes').replaceChildren(...d.remotes.map((r) => h('tr', {},
      h('td', {}, r.ip),
      h('td', { class: 'num' }, fmtBytes(r.rx)), h('td', { class: 'num' }, fmtBytes(r.tx)), h('td', { class: 'num' }, fmtBytes(r.rx + r.tx)))));
    if (!d.ports.length) $('dPorts').append(h('tr', {}, h('td', { colspan: 4, class: 'muted' }, '无数据')));
    if (!d.remotes.length) $('dRemotes').append(h('tr', {}, h('td', { colspan: 4, class: 'muted' }, '无数据')));
  } catch (e) { if (!(e instanceof AuthError)) console.error(e); }
}
function closeDetail() {
  state.selected = null;
  $('drawer').hidden = true;
  for (const tr of document.querySelectorAll('#rankBody tr')) tr.classList.remove('sel');
}

// ---------- login ----------
function showLogin() {
  if (state.loggedOut) return;
  state.loggedOut = true;
  closeDetail();
  $('lErr').textContent = '';
  $('login').hidden = false;
  document.querySelector('.viz-root').inert = true; // keep focus and screen readers in the form
  ($('lUser').value ? $('lPass') : $('lUser')).focus();
}

$('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.submitter || $('loginForm').querySelector('button');
  btn.disabled = true;
  $('lErr').textContent = '';
  try {
    const r = await fetch('api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user: $('lUser').value, password: $('lPass').value }),
    });
    if (r.ok) {
      state.loggedOut = false;
      $('login').hidden = true;
      document.querySelector('.viz-root').inert = false;
      $('lPass').value = '';
      state.billing = null;
      loadAll();
      loadLive();
      return;
    }
    $('lErr').textContent = r.status === 429 ? '失败次数过多，请几分钟后再试'
      : r.status === 401 ? '用户名或密码错误' : `登录失败（HTTP ${r.status}）`;
    if (r.status === 401) $('lPass').select();
  } catch (err) {
    $('lErr').textContent = '网络错误：' + err.message;
  } finally {
    btn.disabled = false;
  }
});

$('logout').addEventListener('click', async () => {
  try { await fetch('api/logout', { method: 'POST' }); } catch {}
  location.reload(); // start clean: no dashboard data left in the page behind the form
});

// ---------- wiring ----------
function setRange(r) {
  state.range = r;
  for (const b of document.querySelectorAll('#ranges button')) b.setAttribute('aria-checked', String(b.dataset.r === r));
  $('custom').hidden = r !== 'custom';
  history.replaceState(null, '', '#r=' + r);
  if (r === 'custom') {
    if (!$('cfrom').value) {
      const toLocal = (d) => new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
      $('cto').value = toLocal(new Date());
      $('cfrom').value = toLocal(new Date(Date.now() - 2 * 86400000));
    }
  }
  loadAll();
}

for (const b of document.querySelectorAll('#ranges button')) {
  b.setAttribute('role', 'radio');
  b.addEventListener('click', () => setRange(b.dataset.r));
}
$('capply').addEventListener('click', loadAll);
$('dClose').addEventListener('click', closeDetail);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDetail(); });
let resizeT;
window.addEventListener('resize', () => {
  clearTimeout(resizeT);
  resizeT = setTimeout(() => { if (state.series) { renderMainChart(); renderLive(); if (state.selected) openDetail(state.selected, false); } }, 150);
});

const initial = (location.hash.match(/r=(\w+)/) || [])[1];
setRange(['1h', '6h', '24h', '7d', '30d', 'month', 'custom'].includes(initial) ? initial : '24h');
setInterval(() => { if (state.range !== 'custom' && !document.hidden && !state.loggedOut) loadAll(); }, 30000);
(async function liveLoop() {
  if (!document.hidden && !state.loggedOut) await loadLive();
  setTimeout(liveLoop, Math.max(2000, (state.meta?.interval_sec ?? 3) * 1000));
})();
