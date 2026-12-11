'use strict';
// netwho frontend: plain JS + hand-drawn SVG, zero external dependencies.

const $ = (id) => document.getElementById(id);
const SVGNS = 'http://www.w3.org/2000/svg';
const SLOTS = 8; // categorical slots; anything past them folds into "Other"
const OTHER = '__other__';
const VALID_RANGES = ['1h', '6h', '24h', '7d', '30d', 'month', 'custom'];
const LANG_STORAGE_KEY = 'netwho.lang';

// ---------- i18n (EN | 中文) ----------
const I18N = {
  zh: {
    pageTitle: 'netwho · VPS 流量观测面板',
    'lang.aria': '切换语言',
    'host.connecting': '正在连接节点…',
    'host.subDefault': 'VPS 服务级流量观测',
    'action.refreshTitle': '立即刷新 (R)',
    'action.refreshAria': '刷新数据',
    'action.themeTitle': '切换浅色 / 深色主题',
    'action.themeAria': '切换主题',
    'action.logout': '退出',
    'range.aria': '时间范围',
    'range.1h': '1 小时',
    'range.6h': '6 小时',
    'range.24h': '24 小时',
    'range.7d': '7 天',
    'range.30d': '30 天',
    'range.month': '计费周期',
    'range.custom': '自定义',
    'range.fromAria': '开始时间',
    'range.to': '至',
    'range.toAria': '结束时间',
    'range.apply': '应用',
    'kpi.aria': '关键指标',
    'kpi.total': '总流量（网卡）',
    'kpi.rx': '入站 · 下载',
    'kpi.tx': '出站 · 上传',
    'kpi.rate': '当前速率',
    'kpi.rateWaiting': '等待实时采样…',
    'kpi.billing': '本计费周期',
    'kpi.unattr': '未归属对账',
    'comp.title': '流量构成',
    'comp.sub': '所选范围内各服务的入站与出站合计占比，点击服务可查看明细',
    'chart.title': '各服务流量随时间变化',
    'chart.subDefault': '轴线以上为入站，以下为出站；折线为网卡实测总量',
    'chart.hintDefault': '悬停或点击图例聚焦服务',
    'rank.title': '服务排行',
    'rank.sub': '点击任意一行展开端口分布与 Top 对端 IP 明细',
    'rank.searchPlaceholder': '搜索服务或端口…',
    'rank.searchAria': '搜索服务或端口',
    'col.service': '服务',
    'col.type': '类型',
    'col.rx': '入站',
    'col.tx': '出站',
    'col.total': '合计',
    'col.share': '占比',
    'col.rate': '实时 ↓ / ↑',
    'col.ports': '主要端口',
    'live.title': '实时速率（网卡）',
    'live.subDefault': '最近 10 分钟',
    'iface.title': '网络接口',
    'iface.sub': '外网网卡计入总流量；docker0 / wg0 等内部网卡仅作参考',
    'iface.colName': '网卡',
    'iface.colRole': '类别',
    'foot.note': '服务流量来自内核 conntrack 逐连接字节计数（IP 层）；网卡总量来自 /proc/net/dev（含以太网帧头、ARP 等），两者差值即「未归属」（正常约 2–5%）。本机回环及主机↔容器内部流量不计入总量。',
    'key.refresh': '刷新',
    'key.search': '搜索',
    'key.close': '关闭',
    'drawer.aria': '服务明细',
    'drawer.closeAria': '关闭',
    'drawer.closeTitle': '关闭 (Esc)',
    'drawer.trend': '流量趋势',
    'drawer.ports': '端口分布',
    'drawer.colDir': '方向',
    'drawer.colPort': '端口',
    'drawer.remotes': '对端 IP（Top）',
    'drawer.colIP': 'IP 地址',
    'login.sub': 'VPS 服务级实时流量观测面板',
    'login.userLabel': '用户名',
    'login.passLabel': '密码',
    'login.passPlaceholder': '输入访问密码',
    'login.togglePassTitle': '显示 / 隐藏密码',
    'login.showPassAria': '显示密码',
    'login.hidePassAria': '隐藏密码',
    'login.submit': '进入观测面板',
    'login.verifying': '正在验证身份…',
    'login.loadingData': '正在载入观测数据…',
    'login.foot': 'HttpOnly 会话加密 · 本地内核直采',
    'login.authNeeded': '需要登录',
    'login.errEmpty': '请输入用户名和密码',
    'login.errCreds': '用户名或密码错误，请重新输入',
    kind: {
      systemd: 'systemd',
      docker: 'Docker',
      process: '进程',
      kernel: '内核',
      forward: '转发',
      unknown: '未识别',
      fallback: '服务',
    },
    billMode: {
      sum: '入+出',
      out: '仅出站',
      in: '仅入站',
      max: '入出取大',
    },
    stepMin: (n) => `${n} 分钟`,
    stepHour: (n) => `${n} 小时`,
    stepDay: (n) => `${n} 天`,
    portOther: (proto, isIn) => (isIn ? `其他 ${proto} 入` : `→ 其他 ${proto}`),
    noExtIfaces: '无外网网卡',
    hostSub: (ifaces, sec) => `${ifaces} · 采集 ${sec}s`,
    probeOk: '运行中',
    probeOff: '未启用',
    statusPillAria: '查看采集探针状态',
    statusOk: '采集正常',
    statusWarn: '采集受限',
    statusFlows: (n) => `${n} 连接`,
    popoverTitle: '内核与容器探针',
    probeConntrack: 'conntrack 跟踪',
    probeAccounting: '连接字节计数',
    probeEvents: '实时连接事件',
    probeDocker: 'Docker 引擎映射',
    loadFailed: (err) => `加载失败：${err}`,
    attrPill: (p) => `已归属 ${p}`,
    attrServicesTotal: '服务合计',
    totalSplit: (rx, tx) => `↓ ${rx} 入站 · ↑ ${tx} 出站`,
    noTraffic: '所选时间范围内暂无流量',
    svcAttr: (v) => `服务归属 ${v}`,
    unattrPct: (p) => `占网卡 ${p}`,
    unattrGood: '对账正常',
    unattrWarn: '差额偏高',
    unattrCrit: '存在未跟踪',
    unattrSub: (p) => `服务覆盖 ${p} · 差额含 L2 帧头、ARP 与未跟踪包`,
    unattrNoNic: '无外网网卡数据，无法对账',
    billProj: (v) => `预计月底 ${v}`,
    billNearLimit: '⚠ 即将用尽 · ',
    billOver80: '⚠ 已超 80% · ',
    billNoQuota: '未设配额',
    billNoQuotaSub: (start, end, rx, tx) => `计费周期：${start} – ${end}（↓ ${rx} · ↑ ${tx}）`,
    rateWin: (sec) => `${sec}s 均值`,
    rateSub: (r) => `合计 ${r} · 实时刷新`,
    compTotal: (v) => `服务合计 ${v}`,
    compEmpty: '所选范围内暂无已归属流量',
    other: '其他',
    otherWithCount: (n) => `其他 (${n})`,
    otherTipTitle: (n) => `其他 ${n} 个服务`,
    compTipTotal: '流量合计',
    chartFocused: (name) => `已聚焦：${name}（点击图例取消）`,
    chartNicLegend: '网卡实测总量',
    chartSub: (step) => `每根柱 = ${step} · 轴线以上为入站，以下为出站 · 折线为网卡实测总量`,
    chartEmpty: '暂无时间序列数据',
    chartAria: '各服务入站与出站流量柱状图',
    chartDirIn: '↓ 入站',
    chartDirOut: '↑ 出站',
    tipIn: '入站',
    tipOut: '出站',
    tipNic: '网卡总量',
    tipUnattr: '未归属',
    filterAll: '全部',
    rankEmptyFiltered: '没有匹配筛选条件的服务',
    rankEmptyAll: '所选范围内暂无流量数据',
    ifaceEmpty: '暂无网卡数据',
    ifaceExt: '外网 · 计入',
    ifaceInt: '内部',
    liveEmpty: '等待实时数据点…',
    liveAria: '网卡实时速率曲线',
    liveTipIn: '入站 ↓',
    liveTipOut: '出站 ↑',
    liveSub: (min, rx, tx) => `最近 ${min} 分钟 · 峰值 ↓ ${rx} / ↑ ${tx}`,
    copied: (text) => `已复制 ${text}`,
    copyFail: '复制失败，请手动选中复制',
    drawerStatRx: '入站 · 下载',
    drawerStatTx: '出站 · 上传',
    drawerStatTotal: (share) => `合计 (${share})`,
    drawerTrendMeta: (step) => `每柱 ${step}`,
    drawerNoTrend: '暂无时间曲线',
    drawerLoading: '加载中…',
    drawerCount: (n) => `${n} 项`,
    drawerDirIn: '入站',
    drawerDirOut: '出站',
    drawerNoPorts: '暂无端口明细',
    drawerCopyIpTitle: '复制 IP',
    drawerCopyIpAria: (ip) => `复制 ${ip}`,
    drawerNoRemotes: '暂无对端 IP 明细',
    otherRemote: '(其他)',
    loginErrLocked: (ra) => {
      const wait = ra > 60 ? `约 ${Math.ceil(ra / 60)} 分钟` : ra > 0 ? `${ra} 秒` : '几分钟';
      return `登录失败次数过多，请 ${wait} 后再试`;
    },
    loginErrHttp: (status) => `登录失败（HTTP ${status}）`,
    loginErrNet: (msg) => `网络连接异常：${msg}`,
  },
  en: {
    pageTitle: 'netwho · VPS Traffic Panel',
    'lang.aria': 'Switch language',
    'host.connecting': 'Connecting…',
    'host.subDefault': 'Per-service VPS traffic telemetry',
    'action.refreshTitle': 'Refresh now (R)',
    'action.refreshAria': 'Refresh data',
    'action.themeTitle': 'Toggle light / dark theme',
    'action.themeAria': 'Toggle theme',
    'action.logout': 'Logout',
    'range.aria': 'Time range',
    'range.1h': '1h',
    'range.6h': '6h',
    'range.24h': '24h',
    'range.7d': '7d',
    'range.30d': '30d',
    'range.month': 'Billing',
    'range.custom': 'Custom',
    'range.fromAria': 'Start time',
    'range.to': 'to',
    'range.toAria': 'End time',
    'range.apply': 'Apply',
    'kpi.aria': 'Key metrics',
    'kpi.total': 'Total Traffic (NIC)',
    'kpi.rx': 'Inbound · Rx',
    'kpi.tx': 'Outbound · Tx',
    'kpi.rate': 'Live Rate',
    'kpi.rateWaiting': 'Waiting for live samples…',
    'kpi.billing': 'Billing Cycle',
    'kpi.unattr': 'Unattributed Traffic',
    'comp.title': 'Traffic Breakdown',
    'comp.sub': 'Combined inbound and outbound share by service. Click a service for details.',
    'chart.title': 'Traffic Over Time by Service',
    'chart.subDefault': 'Inbound above axis, outbound below; dashed line shows measured NIC total',
    'chart.hintDefault': 'Hover or click legend to focus',
    'rank.title': 'Top Services',
    'rank.sub': 'Click any row to inspect port distribution and top remote IPs',
    'rank.searchPlaceholder': 'Filter services or ports…',
    'rank.searchAria': 'Filter services or ports',
    'col.service': 'Service',
    'col.type': 'Type',
    'col.rx': 'Inbound',
    'col.tx': 'Outbound',
    'col.total': 'Total',
    'col.share': 'Share',
    'col.rate': 'Live ↓ / ↑',
    'col.ports': 'Top Ports',
    'live.title': 'Live Throughput (NIC)',
    'live.subDefault': 'Last 10 minutes',
    'iface.title': 'Network Interfaces',
    'iface.sub': 'External NICs count toward totals; internal interfaces like docker0 / wg0 are shown for reference',
    'iface.colName': 'Interface',
    'iface.colRole': 'Role',
    'foot.note': 'Per-service traffic is counted per connection via kernel conntrack (IP layer); NIC totals come from /proc/net/dev (including L2 headers, ARP, etc.). The difference is shown as Unattributed (typically 2–5%). Loopback and host↔container internal traffic are excluded.',
    'key.refresh': 'Refresh',
    'key.search': 'Search',
    'key.close': 'Close',
    'drawer.aria': 'Service details',
    'drawer.closeAria': 'Close',
    'drawer.closeTitle': 'Close (Esc)',
    'drawer.trend': 'Traffic Trend',
    'drawer.ports': 'Ports',
    'drawer.colDir': 'Dir',
    'drawer.colPort': 'Port',
    'drawer.remotes': 'Top Remote IPs',
    'drawer.colIP': 'IP Address',
    'login.sub': 'Per-Service VPS Traffic Telemetry Panel',
    'login.userLabel': 'Username',
    'login.passLabel': 'Password',
    'login.passPlaceholder': 'Enter access password',
    'login.togglePassTitle': 'Show / hide password',
    'login.showPassAria': 'Show password',
    'login.hidePassAria': 'Hide password',
    'login.submit': 'Sign In',
    'login.verifying': 'Authenticating…',
    'login.loadingData': 'Loading telemetry…',
    'login.foot': 'HttpOnly Session Auth · Local Kernel Telemetry',
    'login.authNeeded': 'Authentication required',
    'login.errEmpty': 'Please enter both username and password',
    'login.errCreds': 'Invalid username or password',
    kind: {
      systemd: 'systemd',
      docker: 'Docker',
      process: 'Process',
      kernel: 'Kernel',
      forward: 'Forward',
      unknown: 'Unknown',
      fallback: 'Service',
    },
    billMode: {
      sum: 'In + Out',
      out: 'Outbound',
      in: 'Inbound',
      max: 'Max(In, Out)',
    },
    stepMin: (n) => `${n} min`,
    stepHour: (n) => `${n} hr`,
    stepDay: (n) => (n === 1 ? '1 day' : `${n} days`),
    portOther: (proto, isIn) => (isIn ? `other ${proto} in` : `→ other ${proto}`),
    noExtIfaces: 'No external NIC',
    hostSub: (ifaces, sec) => `${ifaces} · Poll ${sec}s`,
    probeOk: 'Active',
    probeOff: 'Inactive',
    statusPillAria: 'View collector probe status',
    statusOk: 'Healthy',
    statusWarn: 'Degraded',
    statusFlows: (n) => (n === 1 ? '1 flow' : `${n} flows`),
    popoverTitle: 'Kernel & Container Probes',
    probeConntrack: 'Conntrack tracking',
    probeAccounting: 'Flow byte accounting',
    probeEvents: 'Live flow events',
    probeDocker: 'Docker engine mapping',
    loadFailed: (err) => `Load failed: ${err}`,
    attrPill: (p) => `${p} attributed`,
    attrServicesTotal: 'Services total',
    totalSplit: (rx, tx) => `↓ ${rx} in · ↑ ${tx} out`,
    noTraffic: 'No traffic in selected range',
    svcAttr: (v) => `Attributed ${v}`,
    unattrPct: (p) => `${p} of NIC`,
    unattrGood: 'Normal',
    unattrWarn: 'Elevated',
    unattrCrit: 'Untracked',
    unattrSub: (p) => `${p} covered · Diff includes L2 headers, ARP & untracked packets`,
    unattrNoNic: 'No external NIC data to reconcile',
    billProj: (v) => `Projected ${v}`,
    billNearLimit: '⚠ Near limit · ',
    billOver80: '⚠ Over 80% · ',
    billNoQuota: 'No quota',
    billNoQuotaSub: (start, end, rx, tx) => `Cycle: ${start} – ${end} (↓ ${rx} · ↑ ${tx})`,
    rateWin: (sec) => `${sec}s avg`,
    rateSub: (r) => `Total ${r} · Live`,
    compTotal: (v) => `Attributed ${v}`,
    compEmpty: 'No attributed traffic in selected range',
    other: 'Other',
    otherWithCount: (n) => `Other (${n})`,
    otherTipTitle: (n) => (n === 1 ? '1 other service' : `Other ${n} services`),
    compTipTotal: 'Total traffic',
    chartFocused: (name) => `Focused: ${name} (click legend to clear)`,
    chartNicLegend: 'Measured NIC total',
    chartSub: (step) => `${step} per bar · Inbound above, outbound below · Dashed line = NIC total`,
    chartEmpty: 'No time-series data',
    chartAria: 'Inbound and outbound traffic chart by service',
    chartDirIn: '↓ Inbound',
    chartDirOut: '↑ Outbound',
    tipIn: 'In',
    tipOut: 'Out',
    tipNic: 'NIC Total',
    tipUnattr: 'Unattributed',
    filterAll: 'All',
    rankEmptyFiltered: 'No services match the current filter',
    rankEmptyAll: 'No traffic data in selected range',
    ifaceEmpty: 'No interface data',
    ifaceExt: 'External · Counted',
    ifaceInt: 'Internal',
    liveEmpty: 'Waiting for live samples…',
    liveAria: 'Live NIC throughput chart',
    liveTipIn: 'Inbound ↓',
    liveTipOut: 'Outbound ↑',
    liveSub: (min, rx, tx) => `Last ${min} min · Peak ↓ ${rx} / ↑ ${tx}`,
    copied: (text) => `Copied ${text}`,
    copyFail: 'Copy failed, please copy manually',
    drawerStatRx: 'Inbound · Rx',
    drawerStatTx: 'Outbound · Tx',
    drawerStatTotal: (share) => `Total (${share})`,
    drawerTrendMeta: (step) => `${step} / bar`,
    drawerNoTrend: 'No timeline data',
    drawerLoading: 'Loading…',
    drawerCount: (n) => (n === 1 ? '1 item' : `${n} items`),
    drawerDirIn: 'In',
    drawerDirOut: 'Out',
    drawerNoPorts: 'No port details',
    drawerCopyIpTitle: 'Copy IP',
    drawerCopyIpAria: (ip) => `Copy ${ip}`,
    drawerNoRemotes: 'No remote IP details',
    otherRemote: '(Other)',
    loginErrLocked: (ra) => {
      const wait = ra > 60 ? `about ${Math.ceil(ra / 60)} min` : ra > 0 ? `${ra}s` : 'a few minutes';
      return `Too many failed attempts. Try again in ${wait}.`;
    },
    loginErrHttp: (status) => `Sign in failed (HTTP ${status})`,
    loginErrNet: (msg) => `Network error: ${msg}`,
  },
};

function detectBrowserLang() {
  const list = (navigator.languages && navigator.languages.length)
    ? navigator.languages
    : [navigator.language || navigator.userLanguage || ''];
  for (const item of list) {
    const code = String(item || '').toLowerCase();
    if (code === 'zh' || code.startsWith('zh-') || code.startsWith('zh_')) return 'zh';
    if (code === 'en' || code.startsWith('en-') || code.startsWith('en_')) return 'en';
  }
  return 'en';
}

function loadInitialLang() {
  try {
    const saved = localStorage.getItem(LANG_STORAGE_KEY);
    if (saved === 'en' || saved === 'zh') return saved;
  } catch {}
  const preset = document.documentElement.getAttribute('data-lang');
  if (preset === 'en' || preset === 'zh') return preset;
  return detectBrowserLang();
}

const state = {
  lang: loadInitialLang(),
  range: '24h',
  from: 0,
  to: 0,
  meta: null,
  summary: null,
  series: null,
  billing: null,
  live: null,
  selected: null,
  detailCache: null,
  lastErr: null,
  loginPhase: 'idle',
  loginErr: null,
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

function dict() {
  return I18N[state.lang] || I18N.en;
}
function t(key, ...args) {
  const v = dict()[key];
  return typeof v === 'function' ? v(...args) : (v ?? key);
}
function kindLabel(kind) {
  return dict().kind[kind] || kind || dict().kind.fallback;
}
function svcName(name) {
  if (!name || state.lang !== 'en') return name;
  if (name === '未识别 (入站)') return 'Unidentified (Inbound)';
  if (name === '未识别 (出站)') return 'Unidentified (Outbound)';
  if (name === '路由转发') return 'Routed Forward';
  let m = name.match(/^NAT 转发 \((.+)\)$/);
  if (m) return `NAT Forward (${m[1]})`;
  m = name.match(/^容器 \((.+), 已退出\)$/);
  if (m) return `Container (${m[1]}, exited)`;
  if (name.startsWith('端口中转 ')) return 'Port Relay ' + name.slice(5);
  if (name.startsWith('内核 ')) return 'Kernel ' + name.slice(3);
  return name;
}
function remoteLabel(ip) {
  if (ip === '(其他)') return t('otherRemote');
  return ip;
}
function localizeWarning(w) {
  if (!w || state.lang !== 'en') return w;
  if (w === '演示模式：数据为模拟生成') return 'Demo mode: simulated data';
  if (w.startsWith('nf_conntrack_acct 未开启')) {
    return 'nf_conntrack_acct is off; per-service traffic will be 0 (drop -ensure-conntrack=false to enable automatically)';
  }
  if (w.startsWith('无法开启 nf_conntrack_acct: ')) {
    return 'Failed to enable nf_conntrack_acct: ' + w.slice('无法开启 nf_conntrack_acct: '.length);
  }
  if (w.startsWith('未找到 nft 命令')) {
    return 'nft command not found: install nftables if no firewall/Docker enables conntrack';
  }
  if (w.startsWith('添加 nft conntrack 钩子失败: ')) {
    return 'Failed to add nft conntrack hook: ' + w.slice('添加 nft conntrack 钩子失败: '.length);
  }
  return w;
}

function updatePassToggleAria() {
  const input = $('lPass');
  const btn = $('togglePass');
  if (!input || !btn) return;
  btn.setAttribute('aria-label', input.type === 'text' ? t('login.hidePassAria') : t('login.showPassAria'));
}

function updateLoginButtonLabel() {
  const lbl = $('loginSubmit')?.querySelector('.btn-label');
  if (!lbl) return;
  const key = state.loginPhase === 'verifying'
    ? 'login.verifying'
    : state.loginPhase === 'loading'
      ? 'login.loadingData'
      : 'login.submit';
  lbl.textContent = t(key);
}

function applyStaticI18n() {
  const d = dict();
  document.documentElement.setAttribute('data-lang', state.lang);
  document.documentElement.lang = state.lang === 'zh' ? 'zh-CN' : 'en';
  document.title = d.pageTitle;

  for (const btn of document.querySelectorAll('.lang-tab')) {
    const active = btn.dataset.lang === state.lang;
    btn.setAttribute('aria-selected', String(active));
    btn.setAttribute('tabindex', active ? '0' : '-1');
  }
  for (const el of document.querySelectorAll('[data-i18n]')) {
    const v = d[el.dataset.i18n];
    if (typeof v === 'string') el.textContent = v;
  }
  for (const el of document.querySelectorAll('[data-i18n-placeholder]')) {
    const v = d[el.dataset.i18nPlaceholder];
    if (typeof v === 'string') el.placeholder = v;
  }
  for (const el of document.querySelectorAll('[data-i18n-title]')) {
    const v = d[el.dataset.i18nTitle];
    if (typeof v === 'string') el.title = v;
  }
  for (const el of document.querySelectorAll('[data-i18n-aria]')) {
    const v = d[el.dataset.i18nAria];
    if (typeof v === 'string') el.setAttribute('aria-label', v);
  }
  updatePassToggleAria();
  updateLoginButtonLabel();
}

function setLang(lang, persist = true) {
  if (lang !== 'en' && lang !== 'zh') return;
  if (persist) {
    try { localStorage.setItem(LANG_STORAGE_KEY, lang); } catch {}
  }
  const changed = state.lang !== lang;
  state.lang = lang;
  applyStaticI18n();
  if (!changed) return;

  if (state.loginErr) renderLoginErr(false);
  if (!state.loggedOut) {
    if (state.summary) {
      renderAll();
    } else if (state.meta || state.lastErr) {
      renderStatus(state.lastErr);
    }
    if (state.live) {
      renderLive();
      renderRates();
    }
    if (state.selected) {
      renderDetailView(state.selected);
      if (state.detailCache && state.detailCache.key === state.selected) {
        renderDetailTables(state.detailCache.data);
      } else {
        openDetail(state.selected, false);
      }
    }
    requestAnimationFrame(() => positionSegThumb(true));
  }
}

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
  if (sec < 3600) return t('stepMin', Math.round(sec / 60));
  if (sec < 86400) return t('stepHour', Math.round(sec / 3600));
  return t('stepDay', Math.round(sec / 86400));
}
function portLabel(p) {
  if (p.port === 0 && (p.proto === 'tcp' || p.proto === 'udp')) {
    return t('portOther', p.proto, p.dir === 'in');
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
    if (state.selected) renderDetailView(state.selected);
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
    throw new AuthError(t('login.authNeeded'));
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
    state.lastErr = null;
    renderAll();
    if (state.selected) openDetail(state.selected, false);
  } catch (e) {
    if (e instanceof AuthError) return;
    console.error(e);
    state.lastErr = String(e);
    renderStatus(state.lastErr);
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
    const ifaces = st.external_ifaces?.join(', ') || t('noExtIfaces');
    $('host').textContent = st.hostname;
    $('hostSub').textContent = t('hostSub', ifaces, m.interval_sec);

    const allOk = st.conntrack && st.accounting && st.events;
    dot.className = 'pulse-dot' + (err ? ' err' : !allOk || (st.warnings?.length) ? ' warn' : '');

    // Minimalist status trigger with rich hover popover
    const probeRow = (name, ok) => h('div', { class: 'sp-row' },
      h('span', {}, name),
      h('span', { class: 'sp-state ' + (ok ? 'ok' : 'off') },
        h('i', { class: 'sp-dot' }),
        ok ? t('probeOk') : t('probeOff')),
    );

    const statusWrap = h('div', { class: 'status-wrap' },
      h('button', { type: 'button', class: 'status-pill', 'aria-label': t('statusPillAria') },
        h('i', { class: 'pulse-dot' + (!allOk ? ' warn' : '') }),
        h('span', {}, allOk ? t('statusOk') : t('statusWarn')),
        h('span', { class: 'st-div', 'aria-hidden': 'true' }),
        h('span', { class: 'st-flows' }, t('statusFlows', st.tracked_flows ?? 0)),
      ),
      h('div', { class: 'status-popover', role: 'tooltip' },
        h('div', { class: 'sp-title' }, t('popoverTitle')),
        probeRow(t('probeConntrack'), st.conntrack),
        probeRow(t('probeAccounting'), st.accounting),
        probeRow(t('probeEvents'), st.events),
        probeRow(t('probeDocker'), st.docker),
      ),
    );
    box.append(statusWrap);

    for (const rawWarn of st.warnings || []) {
      const w = localizeWarning(rawWarn);
      box.append(h('span', { class: 'chip warn', title: w },
        h('i', { class: 'dot', style: 'background:var(--warning)' }), w));
    }
  }
  if (err) {
    dot.className = 'pulse-dot err';
    box.append(h('span', { class: 'chip err' },
      h('i', { class: 'dot', style: 'background:var(--critical)' }), t('loadFailed', err)));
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
  $('kAttrPill').textContent = nicT ? t('attrPill', pct(attrRatio)) : t('attrServicesTotal');

  const rxShare = total ? dispRx / total : 0.5;
  const txShare = total ? dispTx / total : 0.5;
  const splitBar = $('kSplitBar');
  splitBar.children[0].style.width = `${(rxShare * 100).toFixed(1)}%`;
  splitBar.children[1].style.width = `${(txShare * 100).toFixed(1)}%`;
  $('kTotalSub').textContent = total
    ? t('totalSplit', pct(rxShare), pct(txShare))
    : t('noTraffic');

  setMetricBytes($('kRx'), dispRx);
  $('kRxShare').textContent = total ? pct(rxShare) : '';
  $('kRxSub').textContent = t('svcAttr', fmtBytes(attRx));

  setMetricBytes($('kTx'), dispTx);
  $('kTxShare').textContent = total ? pct(txShare) : '';
  $('kTxSub').textContent = t('svcAttr', fmtBytes(attTx));

  const u = Math.max(0, nicT - attT);
  const uRatio = nicT ? u / nicT : 0;
  if (nicT) {
    setMetricBytes($('kUnattr'), u);
    $('kUnattrPct').textContent = t('unattrPct', pct(uRatio));
    const badge = $('kUnattrBadge');
    badge.hidden = false;
    if (uRatio <= 0.08) {
      badge.className = 'badge-soft good';
      badge.textContent = t('unattrGood');
    } else if (uRatio <= 0.20) {
      badge.className = 'badge-soft warn';
      badge.textContent = t('unattrWarn');
    } else {
      badge.className = 'badge-soft crit';
      badge.textContent = t('unattrCrit');
    }
    $('kAttrMeter').firstElementChild.style.width = `${Math.min(100, attrRatio * 100).toFixed(1)}%`;
    $('kUnattrSub').textContent = t('unattrSub', pct(attrRatio));
  } else {
    $('kUnattr').textContent = '–';
    $('kUnattrPct').textContent = '';
    $('kUnattrBadge').hidden = true;
    $('kAttrMeter').firstElementChild.style.width = '0%';
    $('kUnattrSub').textContent = t('unattrNoNic');
  }

  const b = state.billing;
  if (!b) return;
  const modeLabel = dict().billMode[b.mode] || b.mode;
  const modeEl = $('kBillMode');
  modeEl.hidden = false;
  modeEl.className = 'badge-soft';
  modeEl.textContent = modeLabel;

  setMetricBytes($('kBill'), b.used);
  $('kBillProj').textContent = b.projected ? t('billProj', fmtBytes(b.projected)) : '';

  const meter = $('kBillMeter');
  if (b.quota > 0) {
    const r = b.used / b.quota;
    meter.hidden = false;
    meter.className = 'meter' + (r >= 0.95 ? ' critical' : r >= 0.8 ? ' warning' : '');
    meter.firstElementChild.style.width = `${Math.min(100, r * 100).toFixed(1)}%`;
    $('kBillRatio').textContent = `${pct(r)} / ${fmtBytes(b.quota)}`;
    const flag = r >= 0.95 ? t('billNearLimit') : r >= 0.8 ? t('billOver80') : '';
    $('kBillSub').textContent = `${flag}${fmtTime(b.start, true, false)} – ${fmtTime(b.end, true, false)}`;
  } else {
    meter.hidden = true;
    $('kBillRatio').textContent = t('billNoQuota');
    $('kBillSub').textContent = t('billNoQuotaSub', fmtTime(b.start, true, false), fmtTime(b.end, true, false), fmtBytes(b.rx), fmtBytes(b.tx));
  }
}

function grouped(list, val) {
  const top = [];
  const rest = { key: OTHER, name: t('other'), kind: '', v: 0, n: 0 };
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
  $('compTotal').textContent = total ? t('compTotal', fmtBytes(total)) : '';

  if (!total) {
    bar.append(h('span', { class: 'muted', style: 'margin:auto;font-size:11.5px' }, t('compEmpty')));
    return;
  }

  const parts = grouped(sm.services, (x) => x.rx + x.tx).filter((p) => p.v > 0);
  for (const p of parts) {
    const share = p.v / total;
    const isOther = p.key === OTHER;
    const labelName = isOther ? t('otherWithCount', p.n) : svcName(p.name);
    const div = h('div', {
      class: 'comp-seg',
      'data-key': p.key,
      style: `flex:${p.v} 1 0;background:${colorOf(p.key)}`,
      tabindex: '0',
      'aria-label': `${labelName} ${fmtBytes(p.v)} ${pct(share)}`,
    });

    const tipFor = () => [
      { t: isOther ? t('otherTipTitle', p.n) : svcName(p.name) },
      { key: p.key, name: t('compTipTotal'), v: fmtBytes(p.v), v2: pct(share) },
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
    const name = state.focusKey === OTHER ? t('other') : svcName(svc?.name || state.focusKey);
    hint.textContent = t('chartFocused', name);
  } else {
    hint.textContent = t('chart.hintDefault');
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
      p.key === OTHER ? t('otherWithCount', p.n) : svcName(p.name),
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
      t('chartNicLegend'),
    ),
  );
  applyChartHighlight();
}

function seriesLayers(ser) {
  const order = state.summary.services.map((x) => x.key);
  const byKey = Object.fromEntries(ser.services.map((x) => [x.key, x]));
  const n = ser.ts.length;
  const layers = [];
  const other = { key: OTHER, name: t('other'), rx: new Array(n).fill(0), tx: new Array(n).fill(0) };
  for (const k of order) {
    const x = byKey[k];
    if (!x) continue;
    if (state.topKeys.includes(k)) layers.push({ key: k, name: svcName(x.name), rx: x.rx, tx: x.tx });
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
  $('chartSub').textContent = t('chartSub', fmtStep(ser.step));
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
    el.append(h('div', { class: 'chart-empty' }, t('chartEmpty')));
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

  const svg = s('svg', { width: W, height: H, role: 'img', 'aria-label': t('chartAria') });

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
  lblIn.textContent = t('chartDirIn');
  const lblOut = s('text', { class: 'dirlabel tx', x: m.l + 6, y: H - m.b - 7 });
  lblOut.textContent = t('chartDirOut');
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
        r.push({ line: 'var(--nic)', name: t('tipNic'), v: fmtBytes(nic.rx[i]), v2: fmtBytes(nic.tx[i]) });
        const ar = sumAt('rx', i), at = sumAt('tx', i);
        r.push({
          line: 'transparent',
          name: t('tipUnattr'),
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
  wrap.append(mkPill('all', t('filterAll')));
  for (const k of kinds) wrap.append(mkPill(k, kindLabel(k)));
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
    if (x.name.toLowerCase().includes(q) || svcName(x.name).toLowerCase().includes(q)) return true;
    if (kindLabel(x.kind).toLowerCase().includes(q) || (x.kind || '').toLowerCase().includes(q)) return true;
    return (x.ports || []).some((p) => portLabel(p).toLowerCase().includes(q) || String(p.port).includes(q));
  });

  const rateTotal = (key) => {
    const v = dt && liveSvc[key];
    return v ? (v[0] + v[1]) / dt : -1;
  };

  const dir = state.sortDir === 'asc' ? 1 : -1;
  const locale = state.lang === 'zh' ? 'zh-CN' : 'en';
  filtered.sort((a, b) => {
    switch (state.sortKey) {
      case 'name': return svcName(a.name).localeCompare(svcName(b.name), locale) * dir;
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
      all.length ? t('rankEmptyFiltered') : t('rankEmptyAll'))));
    return;
  }

  for (const x of filtered) {
    const tBytes = x.rx + x.tx;
    const share = total ? tBytes / total : 0;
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
        svcName(x.name))),
      h('td', {}, h('span', { class: 'kind-badge', 'data-kind': x.kind }, kindLabel(x.kind))),
      h('td', { class: 'num' }, fmtBytes(x.rx)),
      h('td', { class: 'num' }, fmtBytes(x.tx)),
      h('td', { class: 'num total-val' }, fmtBytes(tBytes)),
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
    body.append(h('tr', {}, h('td', { colspan: 4, class: 'muted', style: 'text-align:center;padding:24px' }, t('ifaceEmpty'))));
    return;
  }
  for (const i of list) {
    body.append(h('tr', {},
      h('td', {}, h('span', { class: 'iface-name' }, i.name)),
      h('td', {}, h('span', { class: 'iface-badge ' + (i.ext ? 'ext' : 'int') }, i.ext ? t('ifaceExt') : t('ifaceInt'))),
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
    $('kRateWin').textContent = t('rateWin', Math.round(dt));
    $('kRateSub').textContent = t('rateSub', fmtRate(rxRate + txRate));
    $('liveBadgeRx').textContent = `↓ ${fmtRate(rxRate)}`;
    $('liveBadgeTx').textContent = `↑ ${fmtRate(txRate)}`;
  }
}

function renderLive() {
  const el = $('liveChart');
  const pts = state.live?.points || [];
  el.replaceChildren();
  if (pts.length < 2) {
    el.append(h('div', { class: 'chart-empty' }, t('liveEmpty')));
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

  const svg = s('svg', { width: W, height: H, role: 'img', 'aria-label': t('liveAria') });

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
      { line: 'var(--rx)', name: t('liveTipIn'), v: fmtRate(rate(best, 0)) },
      { line: 'var(--tx)', name: t('liveTipOut'), v: fmtRate(rate(best, 1)) },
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

  $('liveSub').textContent = t('liveSub', Math.round((t1 - t0) / 60000) || 1, fmtRate(maxUp), fmtRate(maxDn));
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
        h('span', { style: 'text-align:right;color:var(--rx)' }, t('tipIn')),
        h('span', { style: 'text-align:right;color:var(--tx)' }, t('tipOut'))));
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
    showToast(t('copied', text));
  } catch {
    showToast(t('copyFail'));
  }
}

function renderDetailView(key) {
  const sm = state.summary;
  if (!sm) return;
  const x = sm.services.find((q) => q.key === key) || { key, name: key, kind: '', rx: 0, tx: 0 };
  const displayName = svcName(x.name);
  const svcColor = colorOf(key);
  $('drawerAura').style.setProperty('--aura', svcColor);
  $('dTitle').textContent = displayName;
  const kindEl = $('dKind');
  kindEl.textContent = kindLabel(x.kind);
  kindEl.setAttribute('data-kind', x.kind || '');
  $('dSwatch').style.background = svcColor;

  const total = sm.attributed.rx + sm.attributed.tx;
  const svcTotal = x.rx + x.tx;
  $('dStats').replaceChildren(
    h('div', { class: 'dstat-tile rx' }, h('div', { class: 'label' }, t('drawerStatRx')), h('div', { class: 'value' }, fmtBytes(x.rx))),
    h('div', { class: 'dstat-tile tx' }, h('div', { class: 'label' }, t('drawerStatTx')), h('div', { class: 'value' }, fmtBytes(x.tx))),
    h('div', { class: 'dstat-tile' },
      h('div', { class: 'label' }, t('drawerStatTotal', total ? pct(svcTotal / total) : '–')),
      h('div', { class: 'value' }, fmtBytes(svcTotal))),
  );

  const ser = state.series?.services.find((q) => q.key === key);
  $('dTrendMeta').textContent = state.series ? t('drawerTrendMeta', fmtStep(state.series.step)) : '';
  if (ser) {
    const colorKey = state.topKeys.includes(key) ? key : OTHER;
    drawMirror($('dChart'), {
      ts: state.series.ts,
      step: state.series.step,
      layers: [{ key: colorKey, name: displayName, rx: ser.rx, tx: ser.tx }],
      nic: null,
    });
  } else {
    $('dChart').replaceChildren(h('div', { class: 'chart-empty' }, t('drawerNoTrend')));
  }
}

function renderDetailTables(d) {
  const maxPort = Math.max(...d.ports.map((p) => p.rx + p.tx), 1);
  $('dPortCount').textContent = t('drawerCount', d.ports.length);
  $('dPorts').replaceChildren(...d.ports.map((p) => {
    const heat = ((p.rx + p.tx) / maxPort * 100).toFixed(1);
    return h('tr', { class: 'heat-row', style: `--heat:${heat}%` },
      h('td', {}, h('span', { class: 'dir-mini ' + (p.dir === 'in' ? 'in' : 'out') }, p.dir === 'in' ? t('drawerDirIn') : t('drawerDirOut'))),
      h('td', {}, h('span', { class: 'port-chip' }, portLabel(p).replace(/^→ /, ''))),
      h('td', { class: 'num' }, fmtBytes(p.rx)),
      h('td', { class: 'num' }, fmtBytes(p.tx)),
    );
  }));
  if (!d.ports.length) {
    $('dPorts').append(h('tr', {}, h('td', { colspan: 4, class: 'muted' }, t('drawerNoPorts'))));
  }

  const maxRemote = Math.max(...d.remotes.map((r) => r.rx + r.tx), 1);
  $('dRemoteCount').textContent = t('drawerCount', d.remotes.length);
  $('dRemotes').replaceChildren(...d.remotes.map((r) => {
    const sum = r.rx + r.tx;
    const heat = (sum / maxRemote * 100).toFixed(1);
    const label = remoteLabel(r.ip);
    const canCopy = r.ip && !r.ip.startsWith('(');
    const copyBtn = canCopy ? h('button', {
      type: 'button',
      class: 'copy-btn',
      title: t('drawerCopyIpTitle'),
      'aria-label': t('drawerCopyIpAria', r.ip),
      onclick: (ev) => { ev.stopPropagation(); copyText(r.ip); },
    }, copyIconSVG()) : null;
    return h('tr', { class: 'heat-row', style: `--heat:${heat}%` },
      h('td', {}, h('span', { class: 'ip-cell' }, label, copyBtn)),
      h('td', { class: 'num' }, fmtBytes(r.rx)),
      h('td', { class: 'num' }, fmtBytes(r.tx)),
      h('td', { class: 'num total-val' }, fmtBytes(sum)),
    );
  }));
  if (!d.remotes.length) {
    $('dRemotes').append(h('tr', {}, h('td', { colspan: 4, class: 'muted' }, t('drawerNoRemotes'))));
  }
}

async function openDetail(key, fresh = true) {
  clearTimeout(state.drawerCloseTimer);
  state.selected = key;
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

  renderDetailView(key);

  if (fresh) {
    state.detailCache = null;
    $('dPortCount').textContent = '';
    $('dRemoteCount').textContent = '';
    $('dPorts').replaceChildren(h('tr', {}, h('td', { colspan: 4, class: 'muted' }, t('drawerLoading'))));
    $('dRemotes').replaceChildren(h('tr', {}, h('td', { colspan: 4, class: 'muted' }, t('drawerLoading'))));
  }

  try {
    const d = await getJSON(`api/service?key=${encodeURIComponent(key)}&from=${state.from}&to=${state.to}`);
    if (state.selected !== key) return;
    state.detailCache = { key, data: d };
    renderDetailTables(d);
  } catch (e) {
    if (!(e instanceof AuthError)) console.error(e);
  }
}

function closeDetail() {
  state.selected = null;
  state.detailCache = null;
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
function renderLoginErr(shake = true) {
  const box = $('lErr');
  if (!state.loginErr) {
    box.hidden = true;
    box.textContent = '';
    return;
  }
  const { key, args = [] } = state.loginErr;
  box.textContent = t(key, ...args);
  box.hidden = false;
  if (shake) {
    const card = document.querySelector('.login-card');
    if (card) {
      card.classList.remove('shake');
      void card.offsetWidth;
      card.classList.add('shake');
    }
  }
}

function setLoginErr(key, ...args) {
  state.loginErr = key ? { key, args } : null;
  renderLoginErr(Boolean(key));
}

function showLogin() {
  if (state.loggedOut && document.documentElement.dataset.view === 'login') return;
  state.loggedOut = true;
  clearTimeout(state.liveTimer);
  closeDetail();
  hideTip();
  setLoginErr(null);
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
  updatePassToggleAria();
  input.focus();
});

$('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const user = $('lUser').value.trim();
  const password = $('lPass').value;
  if (!user || !password) {
    setLoginErr('login.errEmpty');
    return;
  }

  const btn = $('loginSubmit');
  btn.disabled = true;
  btn.classList.add('busy');
  state.loginPhase = 'verifying';
  updateLoginButtonLabel();
  setLoginErr(null);

  try {
    const r = await fetch('api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user, password }),
    });
    if (r.ok) {
      state.loginPhase = 'loading';
      updateLoginButtonLabel();
      $('lPass').value = '';
      if ($('lPass').type === 'text') {
        $('lPass').type = 'password';
        $('togglePass').classList.remove('shown');
        updatePassToggleAria();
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
      setLoginErr('loginErrLocked', ra);
    } else if (r.status === 401) {
      setLoginErr('login.errCreds');
      $('lPass').select();
    } else {
      setLoginErr('loginErrHttp', r.status);
    }
  } catch (err) {
    setLoginErr('loginErrNet', err.message);
  } finally {
    btn.disabled = false;
    btn.classList.remove('busy');
    state.loginPhase = 'idle';
    updateLoginButtonLabel();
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

for (const tabs of document.querySelectorAll('.lang-tabs')) {
  const buttons = [...tabs.querySelectorAll('.lang-tab')];
  buttons.forEach((btn, idx) => {
    btn.addEventListener('click', () => setLang(btn.dataset.lang, true));
    btn.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const next = buttons[(idx + (e.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length];
      setLang(next.dataset.lang, true);
      next.focus();
    });
  });
}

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
    if (state.selected) renderDetailView(state.selected);
  }, 140);
});

window.addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload();
});

// Apply initial language immediately before first paint to prevent language flash.
applyStaticI18n();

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
