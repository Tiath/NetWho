'use strict';
// netwho frontend: plain JS + hand-drawn SVG, zero external dependencies.

const $ = (id) => document.getElementById(id);
const SVGNS = 'http://www.w3.org/2000/svg';
const SLOTS = 8; // categorical slots; anything past them folds into "其他"
const OTHER = '__other__';
const KIND = {
  systemd: 'systemd',
  docker: 'Docker',
  process: '进程',
  kernel: '内核',
  forward: '转发',
  unknown: '未识别',
};
const VALID_RANGES = ['1h', '6h', '24h', '7d', '30d', 'month', 'custom'];

const state = {
  range: '24h',
  from: 0,
  to: 0,
  meta: null,
  summary: null,
  series: null,
  billing: null,
  live: null,
  selected: null,
  focusKey: null,
  hoverKey: null,
  kindFilter: 'all',
  search: '',
  sortKey: 'total',
  sortDir: 'desc',
  colors: loadColors(),
  topKeys: [],
  loggedOut: document.documentElement.dataset.view !== 'app',
  liveTimer: null,
  toastTimer: null,
  drawerCloseTimer: null,
};

// ---------- formatting ----------
function splitBytes(b, digits) {
  if (!isFinite(b) || b <= 0) return { num: '0', unit: 'B' };
  const u = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  let i = 0;
  while (b >= 1000 && i < u.length - 1) { b /= 1000; i++; }
  const d = digits ?? (b >= 100 ? 0 : b >= 10 ? 1 : 2);
  return { num: b.toFixed(i === 0 ? 0 : d), unit: u[i] };
}
function fmtBytes(b, digits) {
  const { num, unit } = splitBytes(b, digits);
  return `${num} ${unit}`;
}
function setMetricBytes(el, b) {
  const { num, unit } = splitBytes(b);
  el.replaceChildren(document.createTextNode(num), h('span', { class: 'val-unit' }, unit));
}
function splitRate(bytesPerSec) {
  if (!isFinite(bytesPerSec) || bytesPerSec <= 0) return { num: '0', unit: 'bps' };
  let v = bytesPerSec * 8;
  const u = ['bps', 'Kbps', 'Mbps', 'Gbps'];
  let i = 0;
  while (v >= 1000 && i < u.length - 1) { v /= 1000; i++; }
  return { num: (v >= 100 || i === 0 ? v.toFixed(0) : v.toFixed(1)), unit: u[i] };
}
function fmtRate(bytesPerSec) {
  const { num, unit } = splitRate(bytesPerSec);
  return `${num} ${unit}`;
}
function setMetricRate(el, bytesPerSec) {
  const { num, unit } = splitRate(bytesPerSec);
  el.replaceChildren(document.createTextNode(num), h('span', { class: 'val-unit' }, unit));
}
function pct(x) {
  if (!isFinite(x) || x <= 0) return '0%';
  const p = x * 100;
  return (p >= 10 ? p.toFixed(0) : p >= 0.1 ? p.toFixed(1) : '<0.1') + '%';
}
const pad = (n) => String(n).padStart(2, '0');
function fmtTime(sec, withDate, withTime = true) {
  const d = new Date(sec * 1000);
  const date = `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (!withTime) return date;
  return withDate ? `${date} ${time}` : time;
}
function fmtStep(sec) {
  if (sec < 3600) return `${Math.round(sec / 60)} 分钟`;
  if (sec < 86400) return `${Math.round(sec / 3600)} 小时`;
  return `${Math.round(sec / 86400)} 天`;
}
function portLabel(p) {
  if (p.port === 0 && (p.proto === 'tcp' || p.proto === 'udp')) {
    return p.dir === 'in' ? `其他 ${p.proto} 入` : `→ 其他 ${p.proto}`;
  }
  return p.dir === 'in' ? `${p.proto}/${p.port}` : `→ ${p.proto}/${p.port}`;
}

// ---------- DOM & SVG helpers (always textContent for data) ----------
function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  for (const k of kids) {
    if (k != null) e.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  return e;
}
function s(tag, attrs = {}) {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v != null) e.setAttribute(k, String(v));
  }
  return e;
}
function copyIconSVG() {
  const svg = s('svg', { viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
  svg.append(
    s('rect', { x: 5.5, y: 5.5, width: 8, height: 8, rx: 1.5 }),
    s('path', { d: 'M10.5 5.5V3.8A1.3 1.3 0 0 0 9.2 2.5H3.8A1.3 1.3 0 0 0 2.5 3.8v5.4a1.3 1.3 0 0 0 1.3 1.3h1.7' }),
  );
  return svg;
}

// ---------- tactile interactions: spotlight & sliding thumb ----------
function wireSpotlights() {
  for (const el of document.querySelectorAll('.spotlight')) {
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      el.style.setProperty('--mx', `${(e.clientX - r.left).toFixed(1)}px`);
      el.style.setProperty('--my', `${(e.clientY - r.top).toFixed(1)}px`);
    });
  }
}

function positionSegThumb(instant = false) {
  const thumb = $('segThumb');
  const active = document.querySelector('#ranges button[aria-checked="true"]');
  if (!thumb || !active || !active.offsetWidth) return;
  if (instant) thumb.style.transition = 'none';
  thumb.style.width = `${active.offsetWidth}px`;
  thumb.style.transform = `translateX(${active.offsetLeft}px)`;
  thumb.style.opacity = '1';
  if (instant) {
    void thumb.offsetWidth;
    thumb.style.transition = '';
  }
}

// ---------- view & theme ----------
function setView(view) {
  document.documentElement.dataset.view = view;
}
function toggleTheme() {
  const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', next);
  try { localStorage.setItem('netwho.theme', next); } catch {}
  if (state.series && !state.loggedOut) {
    renderMainChart();
    renderLive();
    if (state.selected) openDetail(state.selected, false);
  }
}
function showToast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => { el.hidden = true; }, 1900);
}

// ---------- color: follows entity, persisted, never re-ranked ----------
function loadColors() {
  try { return JSON.parse(localStorage.getItem('netwho.colors') || '{}'); } catch { return {}; }
}
function assignColors(keys) {
  const used = new Set();
  const want = keys.slice(0, SLOTS);
  for (const k of want) {
    const sl = state.colors[k];
    if (sl != null && !used.has(sl)) used.add(sl);
    else delete state.colors[k];
  }
  for (const k of want) {
    if (state.colors[k] != null) continue;
    for (let i = 0; i < SLOTS; i++) {
      if (!used.has(i)) { state.colors[k] = i; used.add(i); break; }
    }
  }
  try { localStorage.setItem('netwho.colors', JSON.stringify(state.colors)); } catch {}
  state.topKeys = want;
}
function colorOf(key) {
  if (key === OTHER || !state.topKeys.includes(key)) return 'var(--other)';
  return `var(--s${state.colors[key] + 1})`;
}

// ---------- API & data fetching ----------
class AuthError extends Error {}
async function getJSON(url) {
  const r = await fetch(url, { cache: 'no-store' });
  if (r.status === 401) {
    showLogin();
    throw new AuthError('需要登录');
  }
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.json();
}

function computeRange() {
  const now = Math.floor(Date.now() / 1000);
  const spans = { '1h': 3600, '6h': 6 * 3600, '24h': 86400, '7d': 7 * 86400, '30d': 30 * 86400 };
  if (spans[state.range]) {
    state.from = now - spans[state.range];
    state.to = now + 60;
    return;
  }
  if (state.range === 'month') {
    state.from = state.billing ? state.billing.start : now - 30 * 86400;
    state.to = now + 60;
    return;
  }
  const f = Date.parse($('cfrom').value) / 1000;
  const t = Date.parse($('cto').value) / 1000;
  if (f && t && t > f) {
    state.from = Math.floor(f);
    state.to = Math.floor(t);
  }
}

async function fetchDashboardData() {
  if (!state.billing || state.range === 'month') {
    state.billing = await getJSON('api/billing');
  }
  computeRange();
  const q = `from=${state.from}&to=${state.to}`;
  const tz = -new Date().getTimezoneOffset() * 60;
  const [meta, summary, series, billing] = await Promise.all([
    getJSON('api/meta'),
    getJSON(`api/summary?${q}`),
    getJSON(`api/series?${q}&tz=${tz}`),
    getJSON('api/billing'),
  ]);
  Object.assign(state, { meta, summary, series, billing });
  assignColors(summary.services.map((x) => x.key));
}

async function loadAll() {
  if (state.loggedOut) return;
  $('main').classList.add('loading');
  $('refreshBtn')?.classList.add('spinning');
  try {
    await fetchDashboardData();
    if (state.loggedOut) return;
    renderAll();
    if (state.selected) openDetail(state.selected, false);
  } catch (e) {
    if (e instanceof AuthError) return;
    console.error(e);
    renderStatus(String(e));
  } finally {
    $('main').classList.remove('loading');
    $('refreshBtn')?.classList.remove('spinning');
  }
}

async function loadLive() {
  if (state.loggedOut) return;
  try {
    state.live = await getJSON(`api/live?since=${Date.now() - 10 * 60 * 1000}`);
    if (state.loggedOut) return;
    renderLive();
    renderRates();
  } catch (e) {
    if (!(e instanceof AuthError)) console.error(e);
  }
}

function startLiveLoop() {
  clearTimeout(state.liveTimer);
  const tick = async () => {
    if (state.loggedOut) return;
    if (!document.hidden) await loadLive();
    if (!state.loggedOut) {
      state.liveTimer = setTimeout(tick, Math.max(2000, (state.meta?.interval_sec ?? 3) * 1000));
    }
  };
  tick();
}

// ---------- rendering ----------
function renderAll() {
  if (!state.summary) return;
  if (state.focusKey && !state.topKeys.includes(state.focusKey) && state.focusKey !== OTHER) {
    state.focusKey = null;
  }
  renderStatus();
  renderKPIs();
  renderComposition();
  renderLegend();
  renderMainChart();
  renderKindFilters();
  renderRank();
  renderIfaces();
  positionSegThumb(false);

  const sm = state.summary;
  $('rangeLabel').textContent = `${fmtTime(sm.from, true)} — ${fmtTime(Math.min(sm.to, Date.now() / 1000), true)}`;
  if (state.meta?.version) {
    $('footVer').textContent = `netwho ${state.meta.version}`;
  }
}

function renderStatus(err) {
  const box = $('status');
  box.replaceChildren();
  const m = state.meta;
  const dot = $('hostDot');
  $('logout').hidden = !m?.auth;

  if (m) {
    const st = m.status;
    const ifaces = st.external_ifaces?.join(', ') || '无外网网卡';
    $('host').textContent = st.hostname;
    $('hostSub').textContent = `${ifaces} · 采集 ${m.interval_sec}s`;

    const allOk = st.conntrack && st.accounting && st.events;
    dot.className = 'pulse-dot' + (err ? ' err' : !allOk || (st.warnings?.length) ? ' warn' : '');

    // Minimalist status trigger with rich hover popover
    const probeRow = (name, ok) => h('div', { class: 'sp-row' },
      h('span', {}, name),
      h('span', { class: 'sp-state ' + (ok ? 'ok' : 'off') },
        h('i', { class: 'sp-dot' }),
        ok ? '运行中' : '未启用'),
    );

    const statusWrap = h('div', { class: 'status-wrap' },
      h('button', { type: 'button', class: 'status-pill', 'aria-label': '查看采集探针状态' },
        h('i', { class: 'pulse-dot' + (!allOk ? ' warn' : '') }),
        h('span', {}, allOk ? '采集正常' : '采集受限'),
        h('span', { class: 'st-div', 'aria-hidden': 'true' }),
        h('span', { class: 'st-flows' }, `${st.tracked_flows ?? 0} 连接`),
      ),
      h('div', { class: 'status-popover', role: 'tooltip' },
        h('div', { class: 'sp-title' }, '内核与容器探针'),
        probeRow('conntrack 跟踪', st.conntrack),
        probeRow('连接字节计数', st.accounting),
        probeRow('实时连接事件', st.events),
        probeRow('Docker 引擎映射', st.docker),
      ),
    );
    box.append(statusWrap);

    for (const w of st.warnings || []) {
      box.append(h('span', { class: 'chip warn', title: w },
        h('i', { class: 'dot', style: 'background:var(--warning)' }), w));
    }
  }
  if (err) {
    dot.className = 'pulse-dot err';
    box.append(h('span', { class: 'chip err' },
      h('i', { class: 'dot', style: 'background:var(--critical)' }), '加载失败：' + err));
  }
}

function renderKPIs() {
  const sm = state.summary;
  const nicRx = sm.nic.rx, nicTx = sm.nic.tx;
  const attRx = sm.attributed.rx, attTx = sm.attributed.tx;
  const nicT = nicRx + nicTx;
  const attT = attRx + attTx;
  const total = nicT || attT;
  const dispRx = nicT ? nicRx : attRx;
  const dispTx = nicT ? nicTx : attTx;

  setMetricBytes($('kTotal'), total);
  const attrRatio = nicT ? Math.min(1, attT / nicT) : 1;
  $('kAttrPill').textContent = nicT ? `已归属 ${pct(attrRatio)}` : '服务合计';

  const rxShare = total ? dispRx / total : 0.5;
  const txShare = total ? dispTx / total : 0.5;
  const splitBar = $('kSplitBar');
  splitBar.children[0].style.width = `${(rxShare * 100).toFixed(1)}%`;
  splitBar.children[1].style.width = `${(txShare * 100).toFixed(1)}%`;
  $('kTotalSub').textContent = total
    ? `↓ ${pct(rxShare)} 入站 · ↑ ${pct(txShare)} 出站`
    : '所选时间范围内暂无流量';

  setMetricBytes($('kRx'), dispRx);
  $('kRxShare').textContent = total ? pct(rxShare) : '';
  $('kRxSub').textContent = `服务归属 ${fmtBytes(attRx)}`;

  setMetricBytes($('kTx'), dispTx);
  $('kTxShare').textContent = total ? pct(txShare) : '';
  $('kTxSub').textContent = `服务归属 ${fmtBytes(attTx)}`;

  const u = Math.max(0, nicT - attT);
  const uRatio = nicT ? u / nicT : 0;
  if (nicT) {
    setMetricBytes($('kUnattr'), u);
    $('kUnattrPct').textContent = `占网卡 ${pct(uRatio)}`;
    const badge = $('kUnattrBadge');
    badge.hidden = false;
    if (uRatio <= 0.08) {
      badge.className = 'badge-soft good';
      badge.textContent = '对账正常';
    } else if (uRatio <= 0.20) {
      badge.className = 'badge-soft warn';
      badge.textContent = '差额偏高';
    } else {
      badge.className = 'badge-soft crit';
      badge.textContent = '存在未跟踪';
    }
    $('kAttrMeter').firstElementChild.style.width = `${Math.min(100, attrRatio * 100).toFixed(1)}%`;
    $('kUnattrSub').textContent = `服务覆盖 ${pct(attrRatio)} · 差额含 L2 帧头、ARP 与未跟踪包`;
  } else {
    $('kUnattr').textContent = '–';
    $('kUnattrPct').textContent = '';
    $('kUnattrBadge').hidden = true;
    $('kAttrMeter').firstElementChild.style.width = '0%';
    $('kUnattrSub').textContent = '无外网网卡数据，无法对账';
  }

  const b = state.billing;
  if (!b) return;
  const modeLabel = { sum: '入+出', out: '仅出站', in: '仅入站', max: '入出取大' }[b.mode] || b.mode;
  const modeEl = $('kBillMode');
  modeEl.hidden = false;
  modeEl.className = 'badge-soft';
  modeEl.textContent = modeLabel;

  setMetricBytes($('kBill'), b.used);
  $('kBillProj').textContent = b.projected ? `预计月底 ${fmtBytes(b.projected)}` : '';

  const meter = $('kBillMeter');
  if (b.quota > 0) {
    const r = b.used / b.quota;
    meter.hidden = false;
    meter.className = 'meter' + (r >= 0.95 ? ' critical' : r >= 0.8 ? ' warning' : '');
    meter.firstElementChild.style.width = `${Math.min(100, r * 100).toFixed(1)}%`;
    $('kBillRatio').textContent = `${pct(r)} / ${fmtBytes(b.quota)}`;
    const flag = r >= 0.95 ? '⚠ 即将用尽 · ' : r >= 0.8 ? '⚠ 已超 80% · ' : '';
    $('kBillSub').textContent = `${flag}${fmtTime(b.start, true, false)} – ${fmtTime(b.end, true, false)}`;
  } else {
    meter.hidden = true;
    $('kBillRatio').textContent = '未设配额';
    $('kBillSub').textContent = `计费周期：${fmtTime(b.start, true, false)} – ${fmtTime(b.end, true, false)}（↓ ${fmtBytes(b.rx)} · ↑ ${fmtBytes(b.tx)}）`;
  }
}

function grouped(list, val) {
  const top = [];
  const rest = { key: OTHER, name: '其他', kind: '', v: 0, n: 0 };
  for (const x of list) {
    if (state.topKeys.includes(x.key)) top.push({ ...x, v: val(x) });
    else { rest.v += val(x); rest.n++; }
  }
  if (rest.n) top.push(rest);
  return top;
}

function highlightComposition(activeKey) {
  for (const seg of document.querySelectorAll('#compBar .comp-seg')) {
    seg.classList.toggle('dim', Boolean(activeKey && seg.dataset.key !== activeKey));
  }
  for (const chip of document.querySelectorAll('#compLegend .comp-chip')) {
    chip.classList.toggle('dim', Boolean(activeKey && chip.dataset.key !== activeKey));
  }
}

function renderComposition() {
  const sm = state.summary;
  const total = sm.attributed.rx + sm.attributed.tx;
  const bar = $('compBar');
  const lg = $('compLegend');
  bar.replaceChildren();
  lg.replaceChildren();
  $('compTotal').textContent = total ? `服务合计 ${fmtBytes(total)}` : '';

  if (!total) {
    bar.append(h('span', { class: 'muted', style: 'margin:auto;font-size:11.5px' }, '所选范围内暂无已归属流量'));
    return;
  }

  const parts = grouped(sm.services, (x) => x.rx + x.tx).filter((p) => p.v > 0);
  for (const p of parts) {
    const share = p.v / total;
    const isOther = p.key === OTHER;
    const labelName = isOther ? `其他 (${p.n})` : p.name;
    const div = h('div', {
      class: 'comp-seg',
      'data-key': p.key,
      style: `flex:${p.v} 1 0;background:${colorOf(p.key)}`,
      tabindex: '0',
      'aria-label': `${labelName} ${fmtBytes(p.v)} ${pct(share)}`,
    });

    const tipFor = () => [
      { t: isOther ? `其他 ${p.n} 个服务` : p.name },
      { key: p.key, name: '流量合计', v: fmtBytes(p.v), v2: pct(share) },
    ];
    div.addEventListener('pointermove', (e) => { highlightComposition(p.key); showTip(e, tipFor()); });
    div.addEventListener('pointerleave', () => { highlightComposition(null); hideTip(); });
    div.addEventListener('focus', (e) => { highlightComposition(p.key); showTip(e, tipFor()); });
    div.addEventListener('blur', () => { highlightComposition(null); hideTip(); });
    if (!isOther) div.addEventListener('click', () => openDetail(p.key));
    bar.append(div);

    const chip = h('button', {
      type: 'button',
      class: 'comp-chip' + (isOther ? ' static' : ''),
      'data-key': p.key,
    },
      h('i', { class: 'dot', style: `background:${colorOf(p.key)}` }),
      h('span', {}, labelName),
      h('span', { class: 'c-pct' }, pct(share)),
      h('span', { class: 'c-val' }, fmtBytes(p.v)),
    );
    chip.addEventListener('pointerenter', () => highlightComposition(p.key));
    chip.addEventListener('pointerleave', () => highlightComposition(null));
    if (!isOther) chip.addEventListener('click', () => openDetail(p.key));
    lg.append(chip);
  }
}

function applyChartHighlight() {
  const active = state.hoverKey || state.focusKey;
  for (const seg of document.querySelectorAll('#chart .bar-seg')) {
    seg.classList.toggle('dim', Boolean(active && seg.dataset.key !== active));
  }
  for (const item of document.querySelectorAll('#legend .legend-item[data-key]')) {
    const k = item.dataset.key;
    item.classList.toggle('active', state.focusKey === k);
    item.classList.toggle('dim', Boolean(active && k !== active));
  }
  const hint = $('chartHint');
  if (state.focusKey) {
    const svc = state.summary?.services.find((x) => x.key === state.focusKey);
    const name = state.focusKey === OTHER ? '其他' : (svc?.name || state.focusKey);
    hint.textContent = `已聚焦：${name}（点击图例取消）`;
  } else {
    hint.textContent = '悬停或点击图例聚焦服务';
  }
}

function renderLegend() {
  const lg = $('legend');
  lg.replaceChildren();
  const parts = grouped(state.summary.services, (x) => x.rx + x.tx);
  for (const p of parts) {
    const btn = h('button', {
      type: 'button',
      class: 'legend-item',
      'data-key': p.key,
    },
      h('i', { style: `background:${colorOf(p.key)}` }),
      p.key === OTHER ? `其他 (${p.n})` : p.name,
    );
    btn.addEventListener('pointerenter', () => { state.hoverKey = p.key; applyChartHighlight(); });
    btn.addEventListener('pointerleave', () => { state.hoverKey = null; applyChartHighlight(); });
    btn.addEventListener('click', () => {
      state.focusKey = state.focusKey === p.key ? null : p.key;
      applyChartHighlight();
    });
    lg.append(btn);
  }
  lg.append(
    h('span', { class: 'legend-item nic-ref' },
      h('i', { class: 'line', style: 'background:var(--nic)' }),
      '网卡实测总量',
    ),
  );
  applyChartHighlight();
}

function seriesLayers(ser) {
  const order = state.summary.services.map((x) => x.key);
  const byKey = Object.fromEntries(ser.services.map((x) => [x.key, x]));
  const n = ser.ts.length;
  const layers = [];
  const other = { key: OTHER, name: '其他', rx: new Array(n).fill(0), tx: new Array(n).fill(0) };
  for (const k of order) {
    const x = byKey[k];
    if (!x) continue;
    if (state.topKeys.includes(k)) layers.push({ key: k, name: x.name, rx: x.rx, tx: x.tx });
    else {
      for (let i = 0; i < n; i++) {
        other.rx[i] += x.rx[i];
        other.tx[i] += x.tx[i];
      }
    }
  }
  if (other.rx.some(Boolean) || other.tx.some(Boolean)) layers.push(other);
  return layers;
}

function renderMainChart() {
  const ser = state.series;
  if (!ser) return;
  $('chartSub').textContent = `每根柱 = ${fmtStep(ser.step)} · 轴线以上为入站，以下为出站 · 折线为网卡实测总量`;
  drawMirror($('chart'), { ts: ser.ts, step: ser.step, layers: seriesLayers(ser), nic: ser.nic });
  applyChartHighlight();
}

function niceStep(v) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const f = v / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
}

function roundedBar(x, yInner, yOuter, w, up) {
  const hgt = Math.abs(yOuter - yInner);
  const r = Math.min(4.5, w / 2, hgt);
  if (up) {
    return `M${x},${yInner}V${yOuter + r}Q${x},${yOuter} ${x + r},${yOuter}H${x + w - r}Q${x + w},${yOuter} ${x + w},${yOuter + r}V${yInner}Z`;
  }
  return `M${x},${yInner}V${yOuter - r}Q${x},${yOuter} ${x + r},${yOuter}H${x + w - r}Q${x + w},${yOuter} ${x + w},${yOuter - r}V${yInner}Z`;
}

// Smooth Catmull-Rom cubic Bezier spline clamped safely to the zero baseline.
function smoothPath(coords, y0, sign) {
  if (coords.length < 2) return '';
  let d = `M${coords[0][0].toFixed(1)},${coords[0][1].toFixed(1)}`;
  const clampY = (y) => (sign > 0 ? Math.min(y0, y) : Math.max(y0, y));
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[Math.max(0, i - 1)];
    const p1 = coords[i];
    const p2 = coords[i + 1];
    const p3 = coords[Math.min(coords.length - 1, i + 2)];
    const cp1x = p1[0] + (p2[0] - p0[0]) / 6;
    const cp1y = clampY(p1[1] + (p2[1] - p0[1]) / 6);
    const cp2x = p2[0] - (p3[0] - p1[0]) / 6;
    const cp2y = clampY(p2[1] - (p3[1] - p1[1]) / 6);
    d += `C${cp1x.toFixed(1)},${cp1y.toFixed(1)} ${cp2x.toFixed(1)},${cp2y.toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return d;
}

// Mirrored stacked columns with column hover spotlight & NIC hover tracking dots.
function drawMirror(el, { ts, step, layers, nic }) {
  el.replaceChildren();
  el.classList.remove('col-hover');
  if (!ts || !ts.length) {
    el.append(h('div', { class: 'chart-empty' }, '暂无时间序列数据'));
    return;
  }
  const W = el.clientWidth || 800;
  const H = el.clientHeight || 320;
  const m = { l: 66, r: 14, t: 18, b: 26 };
  const pw = Math.max(100, W - m.l - m.r);
  const ph = Math.max(80, H - m.t - m.b);
  const n = ts.length;

  const sumAt = (dir, i) => layers.reduce((a, L) => a + L[dir][i], 0);
  let maxUp = 0, maxDn = 0;
  for (let i = 0; i < n; i++) {
    maxUp = Math.max(maxUp, sumAt('rx', i), nic ? nic.rx[i] : 0);
    maxDn = Math.max(maxDn, sumAt('tx', i), nic ? nic.tx[i] : 0);
  }
  const tick = niceStep(Math.max(maxUp, maxDn, 1) / 3);
  const topV = Math.max(tick, Math.ceil(maxUp / tick) * tick);
  const botV = Math.max(tick, Math.ceil(maxDn / tick) * tick);
  const k = ph / (topV + botV);
  const y0 = m.t + topV * k;

  const svg = s('svg', { width: W, height: H, role: 'img', 'aria-label': '各服务入站与出站流量柱状图' });

  // Gridlines & Y labels
  for (let v = -botV; v <= topV + 1e-9; v += tick) {
    const y = Math.round(y0 - v * k) + 0.5;
    if (Math.abs(v) > 1e-9) {
      svg.append(s('line', { class: 'grid', x1: m.l, x2: W - m.r, y1: y, y2: y }));
    }
    const t = s('text', { x: m.l - 10, y: y + 3.5, 'text-anchor': 'end' });
    t.textContent = Math.abs(v) < 1e-9 ? '0' : fmtBytes(Math.abs(v));
    svg.append(t);
  }

  // Stacked columns grouped per time bucket for hover spotlight
  const band = pw / n;
  const bw = band >= 5 ? Math.min(24, band - Math.max(2.5, band * 0.22)) : Math.max(1.5, band - 0.5);
  const colGroups = [];
  for (let i = 0; i < n; i++) {
    const x = m.l + i * band + (band - bw) / 2;
    const g = s('g', { class: 'bar-col', 'data-idx': i });
    for (const [dir, sign] of [['rx', 1], ['tx', -1]]) {
      const segs = layers.map((L) => ({ key: L.key, v: L[dir][i] })).filter((q) => q.v > 0);
      let acc = 0;
      segs.forEach((q, j) => {
        const inner = y0 - sign * acc * k;
        const outer = y0 - sign * (acc + q.v) * k;
        acc += q.v;
        let yi = inner - sign * (j > 0 ? 1.2 : 0);
        let yo = outer + sign * (j < segs.length - 1 ? 1.2 : 0);
        if ((yi - yo) * sign <= 0.4) { yi = inner; yo = outer; }
        const last = j === segs.length - 1;
        const attrs = { class: 'bar-seg', 'data-key': q.key, style: `fill:${colorOf(q.key)}` };
        if (last) {
          g.append(s('path', { d: roundedBar(x, yi, yo, bw, sign > 0), ...attrs }));
        } else {
          g.append(s('rect', { x, y: Math.min(yi, yo), width: bw, height: Math.abs(yi - yo), ...attrs }));
        }
      });
    }
    colGroups.push(g);
    svg.append(g);
  }

  // Zero axis baseline
  svg.append(s('line', { class: 'base', x1: m.l, x2: W - m.r, y1: Math.round(y0) + 0.5, y2: Math.round(y0) + 0.5 }));

  // NIC smooth trace line (mid-bucket points)
  let nicDotRx = null, nicDotTx = null;
  if (nic) {
    for (const [dir, sign] of [['rx', 1], ['tx', -1]]) {
      const pts = [];
      for (let i = 0; i < n; i++) {
        pts.push([m.l + (i + 0.5) * band, y0 - sign * nic[dir][i] * k]);
      }
      svg.append(s('path', {
        d: smoothPath(pts, y0, sign),
        fill: 'none',
        style: 'stroke:var(--nic)',
        'stroke-width': 1.4,
        'stroke-dasharray': '4 3',
        opacity: 0.72,
      }));
    }
    nicDotRx = s('circle', { r: 3.5, fill: 'var(--nic)', stroke: 'var(--surface-1)', 'stroke-width': 2, visibility: 'hidden' });
    nicDotTx = s('circle', { r: 3.5, fill: 'var(--nic)', stroke: 'var(--surface-1)', 'stroke-width': 2, visibility: 'hidden' });
    svg.append(nicDotRx, nicDotTx);
  }

  // Direction labels clear of outer gridlines
  const lblIn = s('text', { class: 'dirlabel rx', x: m.l + 6, y: m.t + 13 });
  lblIn.textContent = '↓ 入站';
  const lblOut = s('text', { class: 'dirlabel tx', x: m.l + 6, y: H - m.b - 7 });
  lblOut.textContent = '↑ 出站';
  svg.append(lblIn, lblOut);

  // X axis labels
  const multiDay = ts[n - 1] - ts[0] > 86400;
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(pw / 96))));
  for (let i = 0; i < n; i += every) {
    const t = s('text', { x: m.l + i * band + band / 2, y: H - 6, 'text-anchor': 'middle' });
    t.textContent = fmtTime(ts[i], multiDay && step < 86400, step < 86400);
    svg.append(t);
  }

  // Hover vertical guide hairline
  const guide = s('line', { class: 'base', y1: m.t, y2: m.t + ph, 'stroke-dasharray': '2 3', opacity: 0.55, visibility: 'hidden' });
  svg.append(guide);

  let hotIdx = -1;
  const clearHover = () => {
    el.classList.remove('col-hover');
    if (hotIdx >= 0 && colGroups[hotIdx]) colGroups[hotIdx].classList.remove('is-hot');
    hotIdx = -1;
    guide.setAttribute('visibility', 'hidden');
    if (nicDotRx) nicDotRx.setAttribute('visibility', 'hidden');
    if (nicDotTx) nicDotTx.setAttribute('visibility', 'hidden');
    hideTip();
  };

  for (let i = 0; i < n; i++) {
    const hit = s('rect', { class: 'hit', x: m.l + i * band, y: m.t, width: band, height: ph, tabindex: -1 });
    const rows = () => {
      const r = [
        { t: step >= 86400 ? fmtTime(ts[i], true, false) : `${fmtTime(ts[i], true)} – ${fmtTime(ts[i] + step, false)}` },
        { hdr: true },
      ];
      const items = layers.map((L) => ({ L, v: L.rx[i] + L.tx[i] }))
        .filter((q) => q.v > 0)
        .sort((a, b) => b.v - a.v);
      for (const { L } of items) {
        r.push({ key: L.key, name: L.name, v: fmtBytes(L.rx[i]), v2: fmtBytes(L.tx[i]) });
      }
      if (nic) {
        r.push({ sep: true });
        r.push({ line: 'var(--nic)', name: '网卡总量', v: fmtBytes(nic.rx[i]), v2: fmtBytes(nic.tx[i]) });
        const ar = sumAt('rx', i), at = sumAt('tx', i);
        r.push({
          line: 'transparent',
          name: '未归属',
          v: fmtBytes(Math.max(0, nic.rx[i] - ar)),
          v2: fmtBytes(Math.max(0, nic.tx[i] - at)),
        });
      }
      return r;
    };
    hit.addEventListener('pointermove', (e) => {
      if (hotIdx !== i) {
        if (hotIdx >= 0 && colGroups[hotIdx]) colGroups[hotIdx].classList.remove('is-hot');
        hotIdx = i;
        colGroups[i].classList.add('is-hot');
        el.classList.add('col-hover');
        const cx = m.l + (i + 0.5) * band;
        guide.setAttribute('x1', cx);
        guide.setAttribute('x2', cx);
        guide.setAttribute('visibility', 'visible');
        if (nic && nicDotRx && nicDotTx) {
          nicDotRx.setAttribute('cx', cx);
          nicDotRx.setAttribute('cy', y0 - nic.rx[i] * k);
          nicDotRx.setAttribute('visibility', 'visible');
          nicDotTx.setAttribute('cx', cx);
          nicDotTx.setAttribute('cy', y0 + nic.tx[i] * k);
          nicDotTx.setAttribute('visibility', 'visible');
        }
      }
      showTip(e, rows());
    });
    svg.append(hit);
  }
  svg.addEventListener('pointerleave', clearHover);
  el.append(svg);
}

// ---------- service table (filterable & sortable) ----------
function renderKindFilters() {
  const wrap = $('kindFilters');
  wrap.replaceChildren();
  const services = state.summary?.services || [];
  const kinds = [...new Set(services.map((x) => x.kind).filter(Boolean))];
  if (kinds.length <= 1) return;
  if (state.kindFilter !== 'all' && !kinds.includes(state.kindFilter)) {
    state.kindFilter = 'all';
  }

  const mkPill = (val, label) => {
    const b = h('button', {
      type: 'button',
      class: 'filter-pill' + (state.kindFilter === val ? ' active' : ''),
    }, label);
    b.addEventListener('click', () => {
      state.kindFilter = val;
      renderKindFilters();
      renderRank();
    });
    return b;
  };
  wrap.append(mkPill('all', '全部'));
  for (const k of kinds) wrap.append(mkPill(k, KIND[k] || k));
}

function updateSortHeaders() {
  for (const th of document.querySelectorAll('table.rank th.sortable')) {
    const on = th.dataset.sort === state.sortKey;
    th.classList.toggle('active', on);
    th.classList.toggle('asc', on && state.sortDir === 'asc');
    th.classList.toggle('desc', on && state.sortDir === 'desc');
  }
}

function renderRank() {
  const sm = state.summary;
  const body = $('rankBody');
  body.replaceChildren();
  if (!sm) return;

  const all = sm.services || [];
  const total = sm.attributed.rx + sm.attributed.tx;
  const { dt, svc: liveSvc } = recentRates();
  const q = state.search.trim().toLowerCase();

  const filtered = all.filter((x) => {
    if (state.kindFilter !== 'all' && x.kind !== state.kindFilter) return false;
    if (!q) return true;
    if (x.name.toLowerCase().includes(q)) return true;
    if ((KIND[x.kind] || x.kind).toLowerCase().includes(q)) return true;
    return (x.ports || []).some((p) => portLabel(p).toLowerCase().includes(q) || String(p.port).includes(q));
  });

  const rateTotal = (key) => {
    const v = dt && liveSvc[key];
    return v ? (v[0] + v[1]) / dt : -1;
  };

  const dir = state.sortDir === 'asc' ? 1 : -1;
  filtered.sort((a, b) => {
    switch (state.sortKey) {
      case 'name': return a.name.localeCompare(b.name) * dir;
      case 'rx': return (a.rx - b.rx) * dir;
      case 'tx': return (a.tx - b.tx) * dir;
      case 'rate': return (rateTotal(a.key) - rateTotal(b.key)) * dir;
      default: return ((a.rx + a.tx) - (b.rx + b.tx)) * dir;
    }
  });

  $('svcCount').textContent = filtered.length === all.length ? String(all.length) : `${filtered.length} / ${all.length}`;
  updateSortHeaders();

  if (!filtered.length) {
    body.append(h('tr', {}, h('td', { colspan: 9, class: 'muted', style: 'text-align:center;padding:28px' },
      all.length ? '没有匹配筛选条件的服务' : '所选范围内暂无流量数据')));
    return;
  }

  for (const x of filtered) {
    const t = x.rx + x.tx;
    const share = total ? t / total : 0;
    const ports = (x.ports || []).slice(0, 3);
    const portCell = ports.length
      ? h('span', { class: 'port-list' }, ...ports.map((p) => h('span', { class: 'port-chip' }, portLabel(p))))
      : h('span', { class: 'muted' }, '–');

    const tr = h('tr', {
      'data-key': x.key,
      tabindex: '0',
      class: state.selected === x.key ? 'sel' : '',
    },
      h('td', {}, h('span', { class: 'svcname' },
        h('i', { class: 'swatch', style: `background:${colorOf(x.key)}` }),
        x.name)),
      h('td', {}, h('span', { class: 'kind-badge', 'data-kind': x.kind }, KIND[x.kind] || x.kind)),
      h('td', { class: 'num' }, fmtBytes(x.rx)),
      h('td', { class: 'num' }, fmtBytes(x.tx)),
      h('td', { class: 'num total-val' }, fmtBytes(t)),
      h('td', {}, h('div', { class: 'sharebar' },
        h('div', { class: 'track' }, h('div', { class: 'fill', style: `width:${(share * 100).toFixed(1)}%;background:${colorOf(x.key)}` })),
        h('span', {}, pct(share)))),
      h('td', { class: 'num rate-cell', 'data-rate': x.key }, '–'),
      h('td', {}, portCell),
      h('td', { class: 'chev-col', style: 'text-align:right' }, h('span', { class: 'row-chev', 'aria-hidden': 'true' }, '›')),
    );
    tr.addEventListener('click', () => openDetail(x.key));
    tr.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(x.key); }
    });
    body.append(tr);
  }
  renderRates();
}

function renderIfaces() {
  const body = $('ifBody');
  body.replaceChildren();
  const list = (state.summary?.ifaces || []).filter((x) => x.ext || x.rx + x.tx > 0);
  if (!list.length) {
    body.append(h('tr', {}, h('td', { colspan: 4, class: 'muted', style: 'text-align:center;padding:24px' }, '暂无网卡数据')));
    return;
  }
  for (const i of list) {
    body.append(h('tr', {},
      h('td', {}, h('span', { class: 'iface-name' }, i.name)),
      h('td', {}, h('span', { class: 'iface-badge ' + (i.ext ? 'ext' : 'int') }, i.ext ? '外网 · 计入' : '内部')),
      h('td', { class: 'num' }, fmtBytes(i.rx)),
      h('td', { class: 'num' }, fmtBytes(i.tx)),
    ));
  }
}

// ---------- live telemetry (smooth Bezier splines) ----------
function recentRates() {
  const pts = state.live?.points || [];
  const now = Date.now();
  const win = pts.filter((p) => now - p.t < 15000);
  const dt = win.reduce((a, p) => a + p.dt, 0);
  const svc = {};
  const nic = [0, 0];
  for (const p of win) {
    nic[0] += p.nic[0];
    nic[1] += p.nic[1];
    for (const [k, v] of Object.entries(p.svc || {})) {
      const o = svc[k] || (svc[k] = [0, 0]);
      o[0] += v[0];
      o[1] += v[1];
    }
  }
  return { dt, svc, nic };
}

function renderRates() {
  const { dt, svc, nic } = recentRates();
  for (const td of document.querySelectorAll('td[data-rate]')) {
    const v = svc[td.dataset.rate];
    if (dt && v && (v[0] > 0 || v[1] > 0)) {
      td.replaceChildren(
        h('span', { class: 'r-rx' }, fmtRate(v[0] / dt)),
        h('span', { class: 'r-sep' }, '/'),
        h('span', { class: 'r-tx' }, fmtRate(v[1] / dt)),
      );
    } else {
      td.textContent = '–';
    }
  }
  if (dt) {
    const rxRate = nic[0] / dt;
    const txRate = nic[1] / dt;
    setMetricRate($('kRateRx'), rxRate);
    setMetricRate($('kRateTx'), txRate);
    $('kRateWin').textContent = `${Math.round(dt)}s 均值`;
    $('kRateSub').textContent = `合计 ${fmtRate(rxRate + txRate)} · 实时刷新`;
    $('liveBadgeRx').textContent = `↓ ${fmtRate(rxRate)}`;
    $('liveBadgeTx').textContent = `↑ ${fmtRate(txRate)}`;
  }
}

function renderLive() {
  const el = $('liveChart');
  const pts = state.live?.points || [];
  el.replaceChildren();
  if (pts.length < 2) {
    el.append(h('div', { class: 'chart-empty' }, '等待实时数据点…'));
    return;
  }

  const W = el.clientWidth || 560;
  const H = el.clientHeight || 215;
  const compact = W < 420;
  const m = compact ? { l: 54, r: 66, t: 16, b: 24 } : { l: 64, r: 78, t: 16, b: 24 };
  const pw = Math.max(80, W - m.l - m.r);
  const ph = Math.max(60, H - m.t - m.b);

  const rate = (p, i) => p.nic[i] / (p.dt || 1);
  const t0 = pts[0].t;
  const t1 = pts[pts.length - 1].t;
  const maxUp = Math.max(...pts.map((p) => rate(p, 0)), 1);
  const maxDn = Math.max(...pts.map((p) => rate(p, 1)), 1);
  const tick = niceStep(Math.max(maxUp, maxDn) / 2);
  const topV = Math.ceil(maxUp / tick) * tick;
  const botV = Math.ceil(maxDn / tick) * tick;
  const k = ph / (topV + botV);
  const y0 = m.t + topV * k;
  const X = (t) => m.l + ((t - t0) / Math.max(1, t1 - t0)) * pw;

  const svg = s('svg', { width: W, height: H, role: 'img', 'aria-label': '网卡实时速率曲线' });

  const defs = s('defs');
  const mkGrad = (id, color, up) => {
    const g = s('linearGradient', { id, x1: '0', y1: up ? '0' : '1', x2: '0', y2: up ? '1' : '0' });
    g.append(
      s('stop', { offset: '0%', 'stop-color': color, 'stop-opacity': '0.30' }),
      s('stop', { offset: '100%', 'stop-color': color, 'stop-opacity': '0.01' }),
    );
    return g;
  };
  defs.append(mkGrad('gradLiveRx', 'var(--rx)', true), mkGrad('gradLiveTx', 'var(--tx)', false));
  svg.append(defs);

  // Horizontal gridlines & Y labels
  for (let v = -botV; v <= topV + 1e-9; v += tick) {
    const y = Math.round(y0 - v * k) + 0.5;
    if (Math.abs(v) > 1e-9) {
      svg.append(s('line', { class: 'grid', x1: m.l, x2: m.l + pw, y1: y, y2: y }));
    }
    const t = s('text', { x: m.l - 10, y: y + 3.5, 'text-anchor': 'end' });
    t.textContent = Math.abs(v) < 1e-9 ? '0' : fmtRate(Math.abs(v));
    svg.append(t);
  }

  // Smooth Bezier area + stroke curves
  const seriesCfg = [
    { i: 0, sign: 1, color: 'var(--rx)', grad: 'url(#gradLiveRx)', prefix: '↓ ' },
    { i: 1, sign: -1, color: 'var(--tx)', grad: 'url(#gradLiveTx)', prefix: '↑ ' },
  ];
  for (const cfg of seriesCfg) {
    const coords = pts.map((p) => [X(p.t), y0 - cfg.sign * rate(p, cfg.i) * k]);
    const curve = smoothPath(coords, y0, cfg.sign);
    svg.append(s('path', { d: `${curve}L${X(t1).toFixed(1)},${y0.toFixed(1)}L${X(t0).toFixed(1)},${y0.toFixed(1)}Z`, fill: cfg.grad }));
    svg.append(s('path', {
      d: curve,
      fill: 'none',
      stroke: cfg.color,
      'stroke-width': 2,
      'stroke-linejoin': 'round',
      'stroke-linecap': 'round',
    }));

    const last = pts[pts.length - 1];
    const ye = y0 - cfg.sign * rate(last, cfg.i) * k;
    svg.append(s('circle', { cx: X(t1), cy: ye, r: 7.5, fill: cfg.color, opacity: 0.2 }));
    svg.append(s('circle', { cx: X(t1), cy: ye, r: 3.5, fill: cfg.color, stroke: 'var(--surface-1)', 'stroke-width': 2 }));

    const ly = cfg.sign > 0 ? Math.min(ye + 4, y0 - 7) : Math.max(ye + 4, y0 + 15);
    const lbl = s('text', { x: X(t1) + 10, y: Math.max(m.t + 10, Math.min(H - m.b, ly)) });
    lbl.textContent = cfg.prefix + fmtRate(rate(last, cfg.i));
    lbl.setAttribute('style', `fill:${cfg.color};font-weight:600`);
    svg.append(lbl);
  }

  svg.append(s('line', { class: 'base', x1: m.l, x2: m.l + pw, y1: Math.round(y0) + 0.5, y2: Math.round(y0) + 0.5 }));

  for (const frac of [0, 0.5, 1]) {
    const t = t0 + frac * (t1 - t0);
    const d = new Date(t);
    const tx = s('text', {
      x: m.l + frac * pw,
      y: H - 5,
      'text-anchor': frac === 0 ? 'start' : frac === 1 ? 'end' : 'middle',
    });
    tx.textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    svg.append(tx);
  }

  const cross = s('line', { class: 'base', y1: m.t, y2: m.t + ph, 'stroke-dasharray': '2 3', visibility: 'hidden' });
  const rxDot = s('circle', { r: 4, fill: 'var(--rx)', stroke: 'var(--surface-1)', 'stroke-width': 2, visibility: 'hidden' });
  const txDot = s('circle', { r: 4, fill: 'var(--tx)', stroke: 'var(--surface-1)', 'stroke-width': 2, visibility: 'hidden' });
  svg.append(cross, rxDot, txDot);

  const hit = s('rect', { x: m.l, y: m.t, width: pw, height: ph, fill: 'transparent', style: 'cursor:crosshair' });
  hit.addEventListener('pointermove', (e) => {
    const rect = svg.getBoundingClientRect();
    const bx = e.clientX - rect.left;
    let best = pts[0];
    for (const p of pts) {
      if (Math.abs(X(p.t) - bx) < Math.abs(X(best.t) - bx)) best = p;
    }
    const cx = X(best.t);
    cross.setAttribute('x1', cx);
    cross.setAttribute('x2', cx);
    cross.setAttribute('visibility', 'visible');
    rxDot.setAttribute('cx', cx);
    rxDot.setAttribute('cy', y0 - rate(best, 0) * k);
    rxDot.setAttribute('visibility', 'visible');
    txDot.setAttribute('cx', cx);
    txDot.setAttribute('cy', y0 + rate(best, 1) * k);
    txDot.setAttribute('visibility', 'visible');

    const d = new Date(best.t);
    showTip(e, [
      { t: `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` },
      { line: 'var(--rx)', name: '入站 ↓', v: fmtRate(rate(best, 0)) },
      { line: 'var(--tx)', name: '出站 ↑', v: fmtRate(rate(best, 1)) },
    ]);
  });
  hit.addEventListener('pointerleave', () => {
    cross.setAttribute('visibility', 'hidden');
    rxDot.setAttribute('visibility', 'hidden');
    txDot.setAttribute('visibility', 'hidden');
    hideTip();
  });
  svg.append(hit);
  el.append(svg);

  $('liveSub').textContent = `最近 ${Math.round((t1 - t0) / 60000) || 1} 分钟 · 峰值 ↓ ${fmtRate(maxUp)} / ↑ ${fmtRate(maxDn)}`;
}

// ---------- tooltip ----------
function showTip(e, rows) {
  const tip = $('tip');
  tip.replaceChildren();
  for (const r of rows) {
    if (r.t) { tip.append(h('div', { class: 't' }, r.t)); continue; }
    if (r.hdr) {
      tip.append(h('div', { class: 'row hdr' },
        h('span'), h('span'),
        h('span', { style: 'text-align:right;color:var(--rx)' }, '入站'),
        h('span', { style: 'text-align:right;color:var(--tx)' }, '出站')));
      continue;
    }
    if (r.sep) { tip.append(h('div', { class: 'sep' })); continue; }
    tip.append(h('div', { class: 'row' },
      h('i', { class: 'k' + (r.line ? ' line' : ''), style: `background:${r.line || colorOf(r.key)}` }),
      h('span', { class: 'n' }, r.name),
      h('b', {}, r.v),
      r.v2 != null ? h('b', {}, r.v2) : h('span')));
  }
  tip.hidden = false;
  const x = e.clientX ?? e.target.getBoundingClientRect().left;
  const y = e.clientY ?? e.target.getBoundingClientRect().top;
  const w = tip.offsetWidth;
  const ht = tip.offsetHeight;
  const left = x + 16 + w > window.innerWidth - 10 ? Math.max(10, x - w - 16) : x + 16;
  const top = Math.max(10, Math.min(window.innerHeight - ht - 10, y + 14));
  tip.style.left = left + 'px';
  tip.style.top = top + 'px';
}
function hideTip() { $('tip').hidden = true; }

// ---------- detail drawer ----------
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(`已复制 ${text}`);
  } catch {
    showToast('复制失败，请手动选中复制');
  }
}

async function openDetail(key, fresh = true) {
  clearTimeout(state.drawerCloseTimer);
  state.selected = key;
  const sm = state.summary;
  const x = sm.services.find((q) => q.key === key) || { key, name: key, kind: '', rx: 0, tx: 0 };
  for (const tr of document.querySelectorAll('#rankBody tr')) {
    tr.classList.toggle('sel', tr.dataset.key === key);
  }

  const backdrop = $('drawerBackdrop');
  const drawer = $('drawer');
  const wasHidden = drawer.hidden;
  backdrop.hidden = false;
  drawer.hidden = false;
  if (wasHidden) {
    requestAnimationFrame(() => {
      backdrop.classList.add('open');
      drawer.classList.add('open');
      $('appShell').classList.add('drawer-open');
    });
  } else {
    backdrop.classList.add('open');
    drawer.classList.add('open');
    $('appShell').classList.add('drawer-open');
  }

  const svcColor = colorOf(key);
  $('drawerAura').style.setProperty('--aura', svcColor);
  $('dTitle').textContent = x.name;
  const kindEl = $('dKind');
  kindEl.textContent = KIND[x.kind] || x.kind || '服务';
  kindEl.setAttribute('data-kind', x.kind || '');
  $('dSwatch').style.background = svcColor;

  const total = sm.attributed.rx + sm.attributed.tx;
  const svcTotal = x.rx + x.tx;
  $('dStats').replaceChildren(
    h('div', { class: 'dstat-tile rx' }, h('div', { class: 'label' }, '入站 · 下载'), h('div', { class: 'value' }, fmtBytes(x.rx))),
    h('div', { class: 'dstat-tile tx' }, h('div', { class: 'label' }, '出站 · 上传'), h('div', { class: 'value' }, fmtBytes(x.tx))),
    h('div', { class: 'dstat-tile' },
      h('div', { class: 'label' }, `合计 (${total ? pct(svcTotal / total) : '–'})`),
      h('div', { class: 'value' }, fmtBytes(svcTotal))),
  );

  const ser = state.series?.services.find((q) => q.key === key);
  $('dTrendMeta').textContent = state.series ? `每柱 ${fmtStep(state.series.step)}` : '';
  if (ser) {
    const colorKey = state.topKeys.includes(key) ? key : OTHER;
    drawMirror($('dChart'), {
      ts: state.series.ts,
      step: state.series.step,
      layers: [{ key: colorKey, name: x.name, rx: ser.rx, tx: ser.tx }],
      nic: null,
    });
  } else {
    $('dChart').replaceChildren(h('div', { class: 'chart-empty' }, '暂无时间曲线'));
  }

  if (fresh) {
    $('dPortCount').textContent = '';
    $('dRemoteCount').textContent = '';
    $('dPorts').replaceChildren(h('tr', {}, h('td', { colspan: 4, class: 'muted' }, '加载中…')));
    $('dRemotes').replaceChildren(h('tr', {}, h('td', { colspan: 4, class: 'muted' }, '加载中…')));
  }

  try {
    const d = await getJSON(`api/service?key=${encodeURIComponent(key)}&from=${state.from}&to=${state.to}`);
    if (state.selected !== key) return;

    const maxPort = Math.max(...d.ports.map((p) => p.rx + p.tx), 1);
    $('dPortCount').textContent = `${d.ports.length} 项`;
    $('dPorts').replaceChildren(...d.ports.map((p) => {
      const heat = ((p.rx + p.tx) / maxPort * 100).toFixed(1);
      return h('tr', { class: 'heat-row', style: `--heat:${heat}%` },
        h('td', {}, h('span', { class: 'dir-mini ' + (p.dir === 'in' ? 'in' : 'out') }, p.dir === 'in' ? '入站' : '出站')),
        h('td', {}, h('span', { class: 'port-chip' }, portLabel(p).replace(/^→ /, ''))),
        h('td', { class: 'num' }, fmtBytes(p.rx)),
        h('td', { class: 'num' }, fmtBytes(p.tx)),
      );
    }));
    if (!d.ports.length) {
      $('dPorts').append(h('tr', {}, h('td', { colspan: 4, class: 'muted' }, '暂无端口明细')));
    }

    const maxRemote = Math.max(...d.remotes.map((r) => r.rx + r.tx), 1);
    $('dRemoteCount').textContent = `${d.remotes.length} 项`;
    $('dRemotes').replaceChildren(...d.remotes.map((r) => {
      const sum = r.rx + r.tx;
      const heat = (sum / maxRemote * 100).toFixed(1);
      const canCopy = r.ip && !r.ip.startsWith('(');
      const copyBtn = canCopy ? h('button', {
        type: 'button',
        class: 'copy-btn',
        title: '复制 IP',
        'aria-label': `复制 ${r.ip}`,
        onclick: (ev) => { ev.stopPropagation(); copyText(r.ip); },
      }, copyIconSVG()) : null;
      return h('tr', { class: 'heat-row', style: `--heat:${heat}%` },
        h('td', {}, h('span', { class: 'ip-cell' }, r.ip, copyBtn)),
        h('td', { class: 'num' }, fmtBytes(r.rx)),
        h('td', { class: 'num' }, fmtBytes(r.tx)),
        h('td', { class: 'num total-val' }, fmtBytes(sum)),
      );
    }));
    if (!d.remotes.length) {
      $('dRemotes').append(h('tr', {}, h('td', { colspan: 4, class: 'muted' }, '暂无对端 IP 明细')));
    }
  } catch (e) {
    if (!(e instanceof AuthError)) console.error(e);
  }
}

function closeDetail() {
  state.selected = null;
  for (const tr of document.querySelectorAll('#rankBody tr')) tr.classList.remove('sel');
  const backdrop = $('drawerBackdrop');
  const drawer = $('drawer');
  backdrop.classList.remove('open');
  drawer.classList.remove('open');
  $('appShell').classList.remove('drawer-open');
  clearTimeout(state.drawerCloseTimer);
  state.drawerCloseTimer = setTimeout(() => {
    if (!state.selected) {
      drawer.hidden = true;
      backdrop.hidden = true;
    }
  }, 260);
}

// ---------- login & auth flow ----------
function setLoginErr(msg) {
  const box = $('lErr');
  if (!msg) {
    box.hidden = true;
    box.textContent = '';
    return;
  }
  box.textContent = msg;
  box.hidden = false;
  const card = document.querySelector('.login-card');
  if (card) {
    card.classList.remove('shake');
    void card.offsetWidth;
    card.classList.add('shake');
  }
}

function showLogin() {
  if (state.loggedOut && document.documentElement.dataset.view === 'login') return;
  state.loggedOut = true;
  clearTimeout(state.liveTimer);
  closeDetail();
  hideTip();
  setLoginErr('');
  setView('login');
  requestAnimationFrame(() => {
    const target = $('lUser').value ? $('lPass') : $('lUser');
    target?.focus();
  });
}

$('togglePass').addEventListener('click', () => {
  const input = $('lPass');
  const btn = $('togglePass');
  const showing = input.type === 'text';
  input.type = showing ? 'password' : 'text';
  btn.classList.toggle('shown', !showing);
  btn.setAttribute('aria-label', showing ? '显示密码' : '隐藏密码');
  input.focus();
});

$('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const user = $('lUser').value.trim();
  const password = $('lPass').value;
  if (!user || !password) {
    setLoginErr('请输入用户名和密码');
    return;
  }

  const btn = $('loginSubmit');
  const lbl = btn.querySelector('.btn-label');
  btn.disabled = true;
  btn.classList.add('busy');
  lbl.textContent = '正在验证身份…';
  setLoginErr('');

  try {
    const r = await fetch('api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user, password }),
    });
    if (r.ok) {
      lbl.textContent = '正在载入观测数据…';
      $('lPass').value = '';
      if ($('lPass').type === 'text') {
        $('lPass').type = 'password';
        $('togglePass').classList.remove('shown');
      }
      state.loggedOut = false;
      state.billing = null;

      try {
        await fetchDashboardData();
      } catch (err) {
        if (err instanceof AuthError) return;
        console.error(err);
      }
      setView('app');
      requestAnimationFrame(() => {
        positionSegThumb(true);
        if (state.summary) renderAll();
        startLiveLoop();
      });
      return;
    }

    if (r.status === 429) {
      const ra = parseInt(r.headers.get('Retry-After') || '', 10);
      const waitHint = ra > 60 ? `约 ${Math.ceil(ra / 60)} 分钟` : ra > 0 ? `${ra} 秒` : '几分钟';
      setLoginErr(`登录失败次数过多，请 ${waitHint} 后再试`);
    } else if (r.status === 401) {
      setLoginErr('用户名或密码错误，请重新输入');
      $('lPass').select();
    } else {
      setLoginErr(`登录失败（HTTP ${r.status}）`);
    }
  } catch (err) {
    setLoginErr('网络连接异常：' + err.message);
  } finally {
    btn.disabled = false;
    btn.classList.remove('busy');
    lbl.textContent = '进入观测面板';
  }
});

$('logout').addEventListener('click', async () => {
  try { await fetch('api/logout', { method: 'POST' }); } catch {}
  location.reload();
});

// ---------- range & interaction wiring ----------
function applyRangeUI(r, instant = false) {
  state.range = r;
  for (const b of document.querySelectorAll('#ranges button')) {
    b.setAttribute('aria-checked', String(b.dataset.r === r));
  }
  $('custom').hidden = r !== 'custom';
  if (r === 'custom' && !$('cfrom').value) {
    const toLocal = (d) => new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    $('cto').value = toLocal(new Date());
    $('cfrom').value = toLocal(new Date(Date.now() - 2 * 86400000));
  }
  positionSegThumb(instant);
}

function setRange(r, shouldLoad = true) {
  applyRangeUI(r, false);
  try { history.replaceState(null, '', '#r=' + r); } catch {}
  if (shouldLoad && !state.loggedOut) loadAll();
}

for (const b of document.querySelectorAll('#ranges button')) {
  b.setAttribute('role', 'radio');
  b.addEventListener('click', () => setRange(b.dataset.r, true));
}
$('capply').addEventListener('click', () => loadAll());
$('refreshBtn').addEventListener('click', () => { loadAll(); loadLive(); });
$('themeBtn').addEventListener('click', toggleTheme);
$('loginThemeBtn').addEventListener('click', toggleTheme);
$('dClose').addEventListener('click', closeDetail);
$('drawerBackdrop').addEventListener('click', closeDetail);

$('svcSearch').addEventListener('input', (e) => {
  state.search = e.target.value;
  renderRank();
});

for (const th of document.querySelectorAll('table.rank th.sortable')) {
  th.addEventListener('click', () => {
    const key = th.dataset.sort;
    if (state.sortKey === key) {
      state.sortDir = state.sortDir === 'desc' ? 'asc' : 'desc';
    } else {
      state.sortKey = key;
      state.sortDir = key === 'name' ? 'asc' : 'desc';
    }
    renderRank();
  });
}

document.addEventListener('keydown', (e) => {
  const tag = document.activeElement?.tagName;
  const typing = tag === 'INPUT' || tag === 'TEXTAREA';
  if (e.key === 'Escape') {
    if (state.selected) closeDetail();
    else if (typing) document.activeElement.blur();
  }
  if (state.loggedOut || typing || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'r' || e.key === 'R') {
    loadAll();
    loadLive();
  } else if (e.key === '/') {
    e.preventDefault();
    $('svcSearch')?.focus();
  }
});

let resizeT;
window.addEventListener('resize', () => {
  clearTimeout(resizeT);
  resizeT = setTimeout(() => {
    positionSegThumb(true);
    if (state.loggedOut || !state.series) return;
    renderMainChart();
    renderLive();
    if (state.selected) openDetail(state.selected, false);
  }, 140);
});

window.addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload();
});

// ---------- bootstrap ----------
(async function init() {
  wireSpotlights();

  const hashRange = (location.hash.match(/r=(\w+)/) || [])[1];
  const initialRange = VALID_RANGES.includes(hashRange) ? hashRange : '24h';
  applyRangeUI(initialRange, true);

  const view = document.documentElement.dataset.view;
  if (view === 'login') {
    state.loggedOut = true;
    requestAnimationFrame(() => $('lUser')?.focus());
    return;
  }

  if (view === 'boot') {
    try {
      const r = await fetch('api/meta', { cache: 'no-store' });
      if (r.status === 401) {
        showLogin();
        return;
      }
      state.loggedOut = false;
      setView('app');
    } catch {
      state.loggedOut = false;
      setView('app');
    }
  } else {
    state.loggedOut = false;
  }

  requestAnimationFrame(() => positionSegThumb(true));
  loadAll();
  startLiveLoop();
})();

setInterval(() => {
  if (state.range !== 'custom' && !document.hidden && !state.loggedOut) {
    loadAll();
  }
}, 30000);
