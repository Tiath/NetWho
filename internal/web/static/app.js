'use strict';
// NetWho frontend: plain JS + hand-drawn SVG, zero external dependencies.

const $ = (id) => document.getElementById(id);
const SVGNS = 'http://www.w3.org/2000/svg';
const SLOTS = 8; // categorical slots; anything past them folds into "Other"
const OTHER = '__other__';
const VALID_RANGES = ['1h', '6h', '24h', '7d', '30d', 'month', 'custom'];
const VALID_TABS = ['services', 'remotes', 'ports'];
const LANG_STORAGE_KEY = 'netwho.lang';
const BYTE_BASE_KEY = 'netwho.byteBase';
const RATE_MODE_KEY = 'netwho.rateMode';

// ---------- i18n (EN | 中文) ----------
const I18N = {
  zh: {
    pageTitle: 'NetWho · VPS 流量观测面板',
    'brand.githubTitle': '在 GitHub 上查看 NetWho',
    'lang.aria': '切换语言',
    'host.connecting': '正在连接节点…',
    'host.subDefault': 'VPS 服务级流量观测',
    'action.settingsTitle': '计费与端口规则设置',
    'action.settingsAria': '打开面板设置',
    'action.refreshTitle': '立即刷新 (R)',
    'action.refreshAria': '刷新数据',
    'action.themeTitle': '切换浅色 / 深色主题 (T)',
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
    'range.zoomBack': '返回上一范围',
    'range.fromAria': '开始时间',
    'range.to': '至',
    'range.toAria': '结束时间',
    'range.apply': '应用',
    'unit.groupAria': '单位制切换',
    'unit.byteTitle': '切换字节进制：十进制 GB (1000) / 二进制 GiB (1024)',
    'unit.rateTitle': '切换速率单位：比特率 (Mbps) / 字节率 (MB/s)',
    'kpi.aria': '关键指标',
    'kpi.total': '总流量（网卡）',
    'kpi.rx': '入站 · 下载',
    'kpi.tx': '出站 · 上传',
    'kpi.rate': '当前速率',
    'kpi.rateWaiting': '等待实时采样…',
    'kpi.billing': '本计费周期',
    'kpi.billEditTitle': '配置月流量配额与重置日',
    'kpi.unattr': '未归属对账',
    'comp.title': '流量构成',
    'comp.sub': '所选范围内各服务的入站与出站合计占比，点击服务可查看明细',
    'comp.subTx': '所选范围内各服务的出站（上传）流量占比，点击服务可查看明细',
    'comp.subRx': '所选范围内各服务的入站（下载）流量占比，点击服务可查看明细',
    'comp.subBill': '按当前计费口径统计各服务流量占比，点击服务可查看明细',
    'comp.basisAria': '流量构成统计口径',
    'comp.basisSum': '入+出',
    'comp.basisTx': '仅出站',
    'comp.basisRx': '仅入站',
    'comp.basisBill': '计费口径',
    'chart.title': '各服务流量随时间变化',
    'chart.subDefault': '轴线以上为入站，以下为出站；折线为网卡实测总量',
    'chart.hintDefault': '拖拽框选放大 · 点击柱子下钻 · 点击图例聚焦',
    'rank.tabsAria': '聚合维度',
    'rank.tabServices': '服务排行',
    'rank.tabRemotes': '全局对端 IP',
    'rank.tabPorts': '全局端口',
    'rank.sub': '点击任意一行展开端口分布与 Top 对端 IP 明细',
    'rank.subRemotes': '跨所有服务汇总外部对端 IP 流量与反向域名，支持按 /24 · /48 网段聚合',
    'rank.subPorts': '跨所有服务汇总端口流量分布，点击服务标签可直达服务明细，入站端口可一键命名',
    'rank.subnetAria': '对端聚合粒度',
    'rank.subnetSingle': '单 IP',
    'rank.subnetCidr': '按网段 (/24·/48)',
    'rank.portDirAria': '端口方向筛选',
    'rank.searchPlaceholder': '搜索服务、IP 或端口…',
    'rank.searchAria': '搜索服务、IP 或端口',
    'rank.clearSearch': '清空搜索',
    'col.service': '服务',
    'col.type': '类型',
    'col.rx': '入站',
    'col.tx': '出站',
    'col.total': '合计',
    'col.share': '占比',
    'col.rate': '实时 ↓ / ↑',
    'col.conns': '连接',
    'col.ports': '主要端口',
    'col.peerIp': '对端 IP / 反向域名',
    'col.peerSvcs': '关联服务',
    'col.portAction': '操作',
    'live.title': '实时速率（网卡）',
    'live.subDefault': '最近 10 分钟 · 悬停查看各服务实时贡献',
    'iface.title': '网络接口',
    'iface.sub': '外网网卡计入总流量；docker0 / wg0 等内部网卡仅作参考',
    'iface.colName': '网卡',
    'iface.colRole': '类别',
    'foot.note': '服务流量来自内核 conntrack 逐连接字节计数（IP 层）；网卡总量来自 /proc/net/dev（含以太网帧头、ARP 等），两者差值即「未归属」（正常约 2–5%）。本机回环及主机↔容器内部流量不计入总量。',
    'key.range': '范围',
    'key.refresh': '刷新',
    'key.search': '搜索',
    'key.nav': '巡检',
    'key.close': '关闭',
    'drawer.aria': '服务明细',
    'drawer.prevAria': '上一个服务',
    'drawer.prevTitle': '上一个服务 (↑)',
    'drawer.nextAria': '下一个服务',
    'drawer.nextTitle': '下一个服务 (↓)',
    'drawer.closeAria': '关闭',
    'drawer.closeTitle': '关闭 (Esc)',
    'drawer.trend': '流量趋势',
    'drawer.modeHistory': '区间柱图',
    'drawer.modeLive': '实时 10m',
    'drawer.ports': '端口分布',
    'drawer.colDir': '方向',
    'drawer.colPort': '端口',
    'drawer.remotes': '对端 IP（Top）',
    'drawer.subnetShort': '网段',
    'drawer.colIP': 'IP / 反向域名',
    'settings.title': '计费周期与端口命名设置',
    'settings.sub': '配置保存在本地 SQLite 数据库中，修改后立即生效，无需重启服务',
    'settings.quotaLabel': '月流量配额（0 表示不限额）',
    'settings.quotaUnitAria': '配额单位',
    'settings.resetDayLabel': '每月账单重置日（1–28）',
    'settings.modeLabel': '服务商计费统计口径',
    'settings.modeSum': '双向合计 (入+出)',
    'settings.modeSumDesc': '入站与出站流量相加计入配额',
    'settings.modeOut': '仅计出站',
    'settings.modeOutDesc': '入站免费，仅出站上传计入配额',
    'settings.modeMax': '双向取大',
    'settings.modeMaxDesc': '取入站与出站中较大者计入配额',
    'settings.modeIn': '仅计入站',
    'settings.modeInDesc': '仅入站下载计入配额',
    'settings.rulesLabel': '本机入站端口自定义命名',
    'settings.rulesHint': '将无进程监听的内核态端口（如 WireGuard 51820）或特定入站端口归属为指定服务名',
    'settings.addRule': '+ 添加规则',
    'settings.rulesEmpty': '暂无自定义端口规则，点击右上角「+ 添加规则」创建',
    'settings.rulePortPlaceholder': '端口 (如 51820)',
    'settings.ruleNamePlaceholder': '服务名称 (如 wireguard)',
    'settings.ruleRemoveAria': '删除该规则',
    'settings.resetBtn': '恢复启动参数默认',
    'settings.cancel': '取消',
    'settings.save': '保存并生效',
    'settings.saved': '设置已保存并生效',
    'settings.resetDone': '已恢复为启动参数默认配置',
    'settings.badRule': '请填写有效的端口号（1–65535）与服务名称（不含逗号或等号）',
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
    statusPillAria: '查看采集探针状态与 conntrack 水位',
    statusOk: '采集正常',
    statusWarn: '采集受限',
    statusCtHigh: '连接表高水位',
    statusFlows: (n) => `${n.toLocaleString()} 连接`,
    popoverTitle: '内核与容器探针',
    probeConntrack: 'conntrack 跟踪',
    probeAccounting: '连接字节计数',
    probeEvents: '实时连接事件',
    probeDocker: 'Docker 引擎映射',
    probeCtCap: 'conntrack 表水位',
    loadFailed: (err) => `加载失败：${err}`,
    attrPill: (p) => `已归属 ${p}`,
    attrServicesTotal: '服务合计',
    totalSplit: (rx, tx) => `↓ ${rx} 入站 · ↑ ${tx} 出站`,
    noTraffic: '所选时间范围内暂无流量',
    svcAttr: (v) => `服务归属 ${v}`,
    deltaTitle: (prev) => `环比上一等长周期（前期 ${prev}）`,
    unattrPct: (p) => `占网卡 ${p}`,
    unattrGood: '对账正常',
    unattrWarn: '差额偏高',
    unattrCrit: '存在未跟踪',
    unattrSub: (p) => `服务覆盖 ${p} · 差额含 L2 帧头、ARP 与未跟踪包`,
    unattrNoNic: '无外网网卡数据，无法对账',
    billProj: (v, over) => (over ? `⚠ 预计月底 ${v}` : `预计月底 ${v}`),
    billNearLimit: '⚠ 即将用尽 · ',
    billOver80: '⚠ 已超 80% · ',
    billExceeded: (over) => `⚠ 已超出配额 ${over}`,
    billRemDaily: (start, end, days, daily) => `${start}–${end} · 剩 ${days} 天 · 日均可用 ${daily}`,
    billTickTip: (timeP, useP) => `周期时间已过 ${timeP} · 配额已用 ${useP}`,
    billNoQuota: '未设配额',
    billNoQuotaSub: (start, end, rx, tx) => `周期 ${start}–${end}（↓ ${rx} · ↑ ${tx}）`,
    rateWin: (sec) => `${sec}s 均值`,
    rateSub: (r) => `合计 ${r} · 实时刷新`,
    compTotal: (v) => `口径合计 ${v}`,
    compEmpty: '所选范围内暂无匹配口径的已归属流量',
    other: '其他',
    otherWithCount: (n) => `其他 (${n})`,
    otherTipTitle: (n) => `其他 ${n} 个服务`,
    compTipTotal: '当前口径流量',
    chartFocused: (name) => `已聚焦：${name}（点击图例取消）`,
    chartBrushTip: (a, b) => `松开鼠标缩放至：${a} — ${b}`,
    chartNicLegend: '网卡实测总量',
    chartSub: (step, canDrill) => canDrill
      ? `每根柱 = ${step} · 轴线以上入站、以下出站 · 拖拽框选或点击柱子可下钻`
      : `每根柱 = ${step} · 轴线以上为入站，以下为出站 · 折线为网卡实测总量`,
    chartEmpty: '暂无时间序列数据',
    chartAria: '各服务入站与出站流量柱状图',
    chartDirIn: '↓ 入站',
    chartDirOut: '↑ 出站',
    tipIn: '入站',
    tipOut: '出站',
    tipNic: '网卡总量',
    tipUnattr: '未归属',
    filterAll: '全部',
    rankEmptyFiltered: '没有匹配筛选条件的记录',
    rankEmptyAll: '所选范围内暂无流量数据',
    rankLoading: '正在聚合数据…',
    seenActive: '当前活跃',
    seenAgoMin: (m) => `最后活跃 ${m} 分钟前`,
    seenAgoHour: (h) => `最后活跃 ${h} 小时前`,
    seenAgoDay: (d) => `最后活跃 ${d} 天前`,
    ipCountBadge: (n) => `${n} IP`,
    moreSvcs: (n) => `+${n} 个服务`,
    namePortBtn: '命名',
    namePortTitle: (p) => `为入站端口 ${p} 设置服务名称`,
    ifaceEmpty: '暂无网卡数据',
    ifaceExt: '外网 · 计入',
    ifaceInt: '内部',
    liveEmpty: '等待实时数据点…',
    liveAria: '网卡实时速率曲线',
    liveTipIn: '网卡入站 ↓',
    liveTipOut: '网卡出站 ↑',
    liveTipSvcHdr: '当时活跃服务 (↓ / ↑)',
    liveSub: (min, rx, tx) => `最近 ${min} 分钟 · 峰值 ↓ ${rx} / ↑ ${tx} · 悬停看服务归属`,
    copied: (text) => `已复制 ${text}`,
    copyFail: '复制失败，请手动选中复制',
    drawerStatRx: '入站 · 下载',
    drawerStatTx: '出站 · 上传',
    drawerStatTotal: (share) => `合计 (${share})`,
    drawerStatLive: '实时速率',
    drawerConns: (n) => `${n} 连接`,
    drawerTrendMeta: (step) => `每柱 ${step}`,
    drawerLiveMeta: (min) => `近 ${min} 分钟 · 3s 采样`,
    drawerNoTrend: '暂无时间曲线',
    drawerNoLive: '该服务近 10 分钟暂无实时流量',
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
    pageTitle: 'NetWho · VPS Traffic Panel',
    'brand.githubTitle': 'View NetWho on GitHub',
    'lang.aria': 'Switch language',
    'host.connecting': 'Connecting…',
    'host.subDefault': 'Per-service VPS traffic telemetry',
    'action.settingsTitle': 'Billing & port naming settings',
    'action.settingsAria': 'Open panel settings',
    'action.refreshTitle': 'Refresh now (R)',
    'action.refreshAria': 'Refresh data',
    'action.themeTitle': 'Toggle light / dark theme (T)',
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
    'range.zoomBack': 'Zoom Out',
    'range.fromAria': 'Start time',
    'range.to': 'to',
    'range.toAria': 'End time',
    'range.apply': 'Apply',
    'unit.groupAria': 'Unit preferences',
    'unit.byteTitle': 'Toggle decimal GB (1000) / binary GiB (1024)',
    'unit.rateTitle': 'Toggle bit-rate (Mbps) / byte-rate (MB/s)',
    'kpi.aria': 'Key metrics',
    'kpi.total': 'Total Traffic (NIC)',
    'kpi.rx': 'Inbound · Rx',
    'kpi.tx': 'Outbound · Tx',
    'kpi.rate': 'Live Rate',
    'kpi.rateWaiting': 'Waiting for live samples…',
    'kpi.billing': 'Billing Cycle',
    'kpi.billEditTitle': 'Configure monthly quota & reset day',
    'kpi.unattr': 'Unattributed Traffic',
    'comp.title': 'Traffic Breakdown',
    'comp.sub': 'Combined inbound and outbound share by service. Click a service for details.',
    'comp.subTx': 'Outbound (upload) traffic share by service. Click a service for details.',
    'comp.subRx': 'Inbound (download) traffic share by service. Click a service for details.',
    'comp.subBill': 'Traffic share by current billing mode. Click a service for details.',
    'comp.basisAria': 'Breakdown traffic basis',
    'comp.basisSum': 'In + Out',
    'comp.basisTx': 'Outbound',
    'comp.basisRx': 'Inbound',
    'comp.basisBill': 'Billed',
    'chart.title': 'Traffic Over Time by Service',
    'chart.subDefault': 'Inbound above axis, outbound below; dashed line shows measured NIC total',
    'chart.hintDefault': 'Drag to zoom · Click bar to drill down · Click legend to focus',
    'rank.tabsAria': 'Aggregation dimension',
    'rank.tabServices': 'Top Services',
    'rank.tabRemotes': 'Remote IPs',
    'rank.tabPorts': 'Ports',
    'rank.sub': 'Click any row to inspect port distribution and top remote IPs',
    'rank.subRemotes': 'Cross-service remote IP totals & PTR hostnames, with /24 · /48 subnet grouping',
    'rank.subPorts': 'Cross-service port traffic breakdown; click a service chip to inspect or name inbound ports',
    'rank.subnetAria': 'Remote grouping granularity',
    'rank.subnetSingle': 'Single IP',
    'rank.subnetCidr': 'Subnet (/24·/48)',
    'rank.portDirAria': 'Port direction filter',
    'rank.searchPlaceholder': 'Filter services, IPs, or ports…',
    'rank.searchAria': 'Filter services, IPs, or ports',
    'rank.clearSearch': 'Clear search',
    'col.service': 'Service',
    'col.type': 'Type',
    'col.rx': 'Inbound',
    'col.tx': 'Outbound',
    'col.total': 'Total',
    'col.share': 'Share',
    'col.rate': 'Live ↓ / ↑',
    'col.conns': 'Conns',
    'col.ports': 'Top Ports',
    'col.peerIp': 'Remote IP / rDNS',
    'col.peerSvcs': 'Services',
    'col.portAction': 'Action',
    'live.title': 'Live Throughput (NIC)',
    'live.subDefault': 'Last 10 minutes · Hover for per-service rates',
    'iface.title': 'Network Interfaces',
    'iface.sub': 'External NICs count toward totals; internal interfaces like docker0 / wg0 are shown for reference',
    'iface.colName': 'Interface',
    'iface.colRole': 'Role',
    'foot.note': 'Per-service traffic is counted per connection via kernel conntrack (IP layer); NIC totals come from /proc/net/dev (including L2 headers, ARP, etc.). The difference is shown as Unattributed (typically 2–5%). Loopback and host↔container internal traffic are excluded.',
    'key.range': 'Range',
    'key.refresh': 'Refresh',
    'key.search': 'Search',
    'key.nav': 'Navigate',
    'key.close': 'Close',
    'drawer.aria': 'Service details',
    'drawer.prevAria': 'Previous service',
    'drawer.prevTitle': 'Previous service (↑)',
    'drawer.nextAria': 'Next service',
    'drawer.nextTitle': 'Next service (↓)',
    'drawer.closeAria': 'Close',
    'drawer.closeTitle': 'Close (Esc)',
    'drawer.trend': 'Traffic Trend',
    'drawer.modeHistory': 'Range Bars',
    'drawer.modeLive': 'Live 10m',
    'drawer.ports': 'Ports',
    'drawer.colDir': 'Dir',
    'drawer.colPort': 'Port',
    'drawer.remotes': 'Top Remote IPs',
    'drawer.subnetShort': 'Subnet',
    'drawer.colIP': 'IP / Reverse DNS',
    'settings.title': 'Billing & Port Naming Settings',
    'settings.sub': 'Saved in local SQLite and applied immediately without restarting NetWho',
    'settings.quotaLabel': 'Monthly Traffic Quota (0 = unlimited)',
    'settings.quotaUnitAria': 'Quota unit',
    'settings.resetDayLabel': 'Monthly Reset Day (1–28)',
    'settings.modeLabel': 'Provider Billing Basis',
    'settings.modeSum': 'Combined (In + Out)',
    'settings.modeSumDesc': 'Both inbound and outbound count toward quota',
    'settings.modeOut': 'Outbound Only',
    'settings.modeOutDesc': 'Inbound is free; only outbound counts',
    'settings.modeMax': 'Max(In, Out)',
    'settings.modeMaxDesc': 'Whichever direction is larger counts',
    'settings.modeIn': 'Inbound Only',
    'settings.modeInDesc': 'Only inbound download counts',
    'settings.rulesLabel': 'Inbound Port Naming Rules',
    'settings.rulesHint': 'Assign readable service names to local inbound ports (e.g. WireGuard udp/51820)',
    'settings.addRule': '+ Add Rule',
    'settings.rulesEmpty': 'No custom port rules yet. Click "+ Add Rule" to name an inbound port.',
    'settings.rulePortPlaceholder': 'Port (e.g. 51820)',
    'settings.ruleNamePlaceholder': 'Service name (e.g. wireguard)',
    'settings.ruleRemoveAria': 'Remove rule',
    'settings.resetBtn': 'Reset to CLI Defaults',
    'settings.cancel': 'Cancel',
    'settings.save': 'Save & Apply',
    'settings.saved': 'Settings saved and applied',
    'settings.resetDone': 'Reverted to CLI startup defaults',
    'settings.badRule': 'Enter a valid port (1–65535) and service name (without commas or "=")',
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
    statusPillAria: 'View collector probe status & conntrack usage',
    statusOk: 'Healthy',
    statusWarn: 'Degraded',
    statusCtHigh: 'Conntrack high',
    statusFlows: (n) => (n === 1 ? '1 flow' : `${n.toLocaleString()} flows`),
    popoverTitle: 'Kernel & Container Probes',
    probeConntrack: 'Conntrack tracking',
    probeAccounting: 'Flow byte accounting',
    probeEvents: 'Live flow events',
    probeDocker: 'Docker engine mapping',
    probeCtCap: 'Conntrack table',
    loadFailed: (err) => `Load failed: ${err}`,
    attrPill: (p) => `${p} attributed`,
    attrServicesTotal: 'Services total',
    totalSplit: (rx, tx) => `↓ ${rx} in · ↑ ${tx} out`,
    noTraffic: 'No traffic in selected range',
    svcAttr: (v) => `Attributed ${v}`,
    deltaTitle: (prev) => `vs previous equal period (${prev})`,
    unattrPct: (p) => `${p} of NIC`,
    unattrGood: 'Normal',
    unattrWarn: 'Elevated',
    unattrCrit: 'Untracked',
    unattrSub: (p) => `${p} covered · Diff includes L2 headers, ARP & untracked packets`,
    unattrNoNic: 'No external NIC data to reconcile',
    billProj: (v, over) => (over ? `⚠ Projected ${v}` : `Projected ${v}`),
    billNearLimit: '⚠ Near limit · ',
    billOver80: '⚠ Over 80% · ',
    billExceeded: (over) => `⚠ Exceeded quota by ${over}`,
    billRemDaily: (start, end, days, daily) => `${start}–${end} · ${days}d left · ${daily}/day avail`,
    billTickTip: (timeP, useP) => `${timeP} of cycle elapsed · ${useP} quota used`,
    billNoQuota: 'No quota',
    billNoQuotaSub: (start, end, rx, tx) => `Cycle ${start}–${end} (↓ ${rx} · ↑ ${tx})`,
    rateWin: (sec) => `${sec}s avg`,
    rateSub: (r) => `Total ${r} · Live`,
    compTotal: (v) => `Basis total ${v}`,
    compEmpty: 'No attributed traffic for selected basis',
    other: 'Other',
    otherWithCount: (n) => `Other (${n})`,
    otherTipTitle: (n) => (n === 1 ? '1 other service' : `Other ${n} services`),
    compTipTotal: 'Basis traffic',
    chartFocused: (name) => `Focused: ${name} (click legend to clear)`,
    chartBrushTip: (a, b) => `Release to zoom: ${a} — ${b}`,
    chartNicLegend: 'Measured NIC total',
    chartSub: (step, canDrill) => canDrill
      ? `${step} / bar · Inbound above, outbound below · Drag to zoom or click bar to drill down`
      : `${step} / bar · Inbound above, outbound below · Dashed line = NIC total`,
    chartEmpty: 'No time-series data',
    chartAria: 'Inbound and outbound traffic chart by service',
    chartDirIn: '↓ Inbound',
    chartDirOut: '↑ Outbound',
    tipIn: 'In',
    tipOut: 'Out',
    tipNic: 'NIC Total',
    tipUnattr: 'Unattributed',
    filterAll: 'All',
    rankEmptyFiltered: 'No entries match the current filter',
    rankEmptyAll: 'No traffic data in selected range',
    rankLoading: 'Aggregating telemetry…',
    seenActive: 'Active now',
    seenAgoMin: (m) => `Last seen ${m}m ago`,
    seenAgoHour: (h) => `Last seen ${h}h ago`,
    seenAgoDay: (d) => `Last seen ${d}d ago`,
    ipCountBadge: (n) => (n === 1 ? '1 IP' : `${n} IPs`),
    moreSvcs: (n) => `+${n} more`,
    namePortBtn: 'Name',
    namePortTitle: (p) => `Assign service name to inbound port ${p}`,
    ifaceEmpty: 'No interface data',
    ifaceExt: 'External · Counted',
    ifaceInt: 'Internal',
    liveEmpty: 'Waiting for live samples…',
    liveAria: 'Live NIC throughput chart',
    liveTipIn: 'NIC In ↓',
    liveTipOut: 'NIC Out ↑',
    liveTipSvcHdr: 'Active services (↓ / ↑)',
    liveSub: (min, rx, tx) => `Last ${min} min · Peak ↓ ${rx} / ↑ ${tx} · Hover for per-service rates`,
    copied: (text) => `Copied ${text}`,
    copyFail: 'Copy failed, please copy manually',
    drawerStatRx: 'Inbound · Rx',
    drawerStatTx: 'Outbound · Tx',
    drawerStatTotal: (share) => `Total (${share})`,
    drawerStatLive: 'Live Throughput',
    drawerConns: (n) => (n === 1 ? '1 flow' : `${n} flows`),
    drawerTrendMeta: (step) => `${step} / bar`,
    drawerLiveMeta: (min) => `Last ${min}m · 3s ticks`,
    drawerNoTrend: 'No timeline data',
    drawerNoLive: 'No live traffic for this service in the last 10m',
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

function loadPref(key, valid, fallback) {
  try {
    const v = localStorage.getItem(key);
    if (valid.includes(v)) return v;
  } catch {}
  return fallback;
}

const state = {
  lang: loadInitialLang(),
  byteBase: Number(loadPref(BYTE_BASE_KEY, ['1000', '1024'], '1000')),
  rateMode: loadPref(RATE_MODE_KEY, ['bit', 'byte'], 'bit'),
  compBasis: 'sum',
  rankTab: 'services',
  globalSubnet: false,
  drawerSubnet: false,
  drawerChartMode: 'history',
  portDir: 'all',
  range: '24h',
  from: 0,
  to: 0,
  zoomStack: [],
  meta: null,
  summary: null,
  series: null,
  billing: null,
  live: null,
  globalRemotes: null,
  globalPorts: null,
  rdns: {},
  rdnsPending: new Set(),
  orderedSvcKeys: [],
  selected: null,
  detailCache: null,
  settingsOpen: false,
  settingsData: null,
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

function updateUnitButtons() {
  const bBtn = $('byteUnitBtn');
  const rBtn = $('rateUnitBtn');
  if (bBtn) {
    const isGiB = state.byteBase === 1024;
    bBtn.textContent = isGiB ? 'GiB' : 'GB';
    bBtn.classList.toggle('alt', isGiB);
  }
  if (rBtn) {
    const isByte = state.rateMode === 'byte';
    rBtn.textContent = isByte ? (state.byteBase === 1024 ? 'MiB/s' : 'MB/s') : 'Mbps';
    rBtn.classList.toggle('alt', isByte);
  }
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
  updateUnitButtons();
}

function rerenderVisibleViews() {
  if (state.loggedOut) return;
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
    if (state.detailCache && state.detailCache.key === state.selected && state.detailCache.subnet === state.drawerSubnet) {
      renderDetailTables(state.detailCache.data);
    } else {
      openDetail(state.selected, false);
    }
  }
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
  rerenderVisibleViews();
  if (!state.loggedOut) {
    requestAnimationFrame(() => positionSegThumb(true));
  }
}

function toggleByteBase() {
  state.byteBase = state.byteBase === 1024 ? 1000 : 1024;
  try { localStorage.setItem(BYTE_BASE_KEY, String(state.byteBase)); } catch {}
  updateUnitButtons();
  rerenderVisibleViews();
}

function toggleRateMode() {
  state.rateMode = state.rateMode === 'bit' ? 'byte' : 'bit';
  try { localStorage.setItem(RATE_MODE_KEY, state.rateMode); } catch {}
  updateUnitButtons();
  if (!state.loggedOut) {
    renderLive();
    renderRates();
    if (state.selected) renderDetailView(state.selected);
  }
}

// ---------- formatting ----------
function splitBytes(b, digits) {
  if (!isFinite(b) || b <= 0) return { num: '0', unit: 'B' };
  const step = state.byteBase === 1024 ? 1024 : 1000;
  const u = step === 1024
    ? ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB']
    : ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  let i = 0;
  while (b >= step && i < u.length - 1) { b /= step; i++; }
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
  if (state.rateMode === 'byte') {
    if (!isFinite(bytesPerSec) || bytesPerSec <= 0) return { num: '0', unit: 'B/s' };
    const step = state.byteBase === 1024 ? 1024 : 1000;
    const u = step === 1024
      ? ['B/s', 'KiB/s', 'MiB/s', 'GiB/s']
      : ['B/s', 'KB/s', 'MB/s', 'GB/s'];
    let v = bytesPerSec;
    let i = 0;
    while (v >= step && i < u.length - 1) { v /= step; i++; }
    return { num: (v >= 100 || i === 0 ? v.toFixed(0) : v.toFixed(1)), unit: u[i] };
  }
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
function toLocalInputVal(sec) {
  const d = new Date(sec * 1000);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
function fmtStep(sec) {
  if (sec < 3600) return t('stepMin', Math.max(1, Math.round(sec / 60)));
  if (sec < 86400) return t('stepHour', Math.round(sec / 3600));
  return t('stepDay', Math.round(sec / 86400));
}
function portLabel(p) {
  if (p.port === 0 && (p.proto === 'tcp' || p.proto === 'udp')) {
    return t('portOther', p.proto, p.dir === 'in');
  }
  return p.dir === 'in' ? `${p.proto}/${p.port}` : `→ ${p.proto}/${p.port}`;
}
function fmtLastSeen(lastSeenSec, isActiveNow) {
  if (isActiveNow) return { text: t('seenActive'), live: true };
  if (!lastSeenSec) return null;
  const age = Math.max(0, Math.floor(Date.now() / 1000) - lastSeenSec);
  if (age < 900) return null; // recent within 15m needs no stale notice
  if (age < 3600) return { text: t('seenAgoMin', Math.max(1, Math.round(age / 60))), live: false };
  if (age < 86400) return { text: t('seenAgoHour', Math.round(age / 3600)), live: false };
  return { text: t('seenAgoDay', Math.round(age / 86400)), live: false };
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

// ---------- URL hash deep linking ----------
function syncHash() {
  const parts = [`r=${encodeURIComponent(state.range)}`];
  if (state.range === 'custom' && state.from && state.to) {
    parts.push(`from=${state.from}`, `to=${state.to}`);
  }
  if (state.rankTab !== 'services') {
    parts.push(`tab=${encodeURIComponent(state.rankTab)}`);
  }
  if (state.selected) {
    parts.push(`svc=${encodeURIComponent(state.selected)}`);
  }
  try { history.replaceState(null, '', '#' + parts.join('&')); } catch {}
}

function parseInitialHash() {
  const raw = location.hash.replace(/^#/, '');
  if (!raw) return {};
  const p = new URLSearchParams(raw);
  return {
    r: p.get('r'),
    from: parseInt(p.get('from') || '', 10),
    to: parseInt(p.get('to') || '', 10),
    tab: p.get('tab'),
    svc: p.get('svc'),
  };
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
  state.toastTimer = setTimeout(() => { el.hidden = true; }, 2100);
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
  const toVal = Date.parse($('cto').value) / 1000;
  if (f && toVal && toVal > f) {
    state.from = Math.floor(f);
    state.to = Math.floor(toVal);
  } else if (!state.from || !state.to || state.to <= state.from) {
    state.from = now - 86400;
    state.to = now + 60;
  }
}

async function fetchDashboardData() {
  if (!state.billing || state.range === 'month') {
    state.billing = await getJSON('api/billing');
  }
  computeRange();
  const q = `from=${state.from}&to=${state.to}`;
  const tz = -new Date().getTimezoneOffset() * 60;
  const tasks = [
    getJSON('api/meta'),
    getJSON(`api/summary?${q}`),
    getJSON(`api/series?${q}&tz=${tz}`),
    getJSON('api/billing'),
  ];
  if (state.rankTab === 'remotes') {
    tasks.push(getJSON(`api/remotes?${q}&subnet=${state.globalSubnet ? 1 : 0}`));
  } else if (state.rankTab === 'ports') {
    tasks.push(getJSON(`api/ports?${q}`));
  }
  const [meta, summary, series, billing, extra] = await Promise.all(tasks);
  Object.assign(state, { meta, summary, series, billing });
  state.globalRemotes = state.rankTab === 'remotes' ? extra : null;
  state.globalPorts = state.rankTab === 'ports' ? extra : null;
  assignColors(summary.services.map((x) => x.key));
}

async function loadTabDataIfNeeded() {
  if (state.loggedOut || !state.from || !state.to) return;
  const q = `from=${state.from}&to=${state.to}`;
  if (state.rankTab === 'remotes') {
    if (state.globalRemotes && state.globalRemotes.from === state.from && state.globalRemotes.to === state.to && state.globalRemotes.subnet === state.globalSubnet) {
      renderRankSection();
      return;
    }
    $('rankBody').replaceChildren(h('tr', { class: 'static-row' }, h('td', { colspan: 6, class: 'muted', style: 'text-align:center;padding:28px' }, t('rankLoading'))));
    try {
      state.globalRemotes = await getJSON(`api/remotes?${q}&subnet=${state.globalSubnet ? 1 : 0}`);
      if (!state.loggedOut && state.rankTab === 'remotes') renderRankSection();
    } catch (e) {
      if (!(e instanceof AuthError)) console.error(e);
    }
  } else if (state.rankTab === 'ports') {
    if (state.globalPorts && state.globalPorts.from === state.from && state.globalPorts.to === state.to) {
      renderRankSection();
      return;
    }
    $('rankBody').replaceChildren(h('tr', { class: 'static-row' }, h('td', { colspan: 7, class: 'muted', style: 'text-align:center;padding:28px' }, t('rankLoading'))));
    try {
      state.globalPorts = await getJSON(`api/ports?${q}`);
      if (!state.loggedOut && state.rankTab === 'ports') renderRankSection();
    } catch (e) {
      if (!(e instanceof AuthError)) console.error(e);
    }
  } else {
    renderRankSection();
  }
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
    updateStatusLiveCounters();
    if (state.selected) {
      renderDetailStatsOnly(state.selected);
      if (state.drawerChartMode === 'live') renderDetailChart(state.selected);
    }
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

// ---------- async reverse DNS (PTR) resolution ----------
function queueRDNS(ips) {
  const batch = [];
  for (const raw of ips) {
    if (!raw || raw.startsWith('(') || raw.includes('/')) continue;
    if (raw in state.rdns || state.rdnsPending.has(raw)) continue;
    state.rdnsPending.add(raw);
    batch.push(raw);
    if (batch.length >= 40) break;
  }
  if (!batch.length) return;
  getJSON(`api/rdns?ips=${encodeURIComponent(batch.join(','))}`)
    .then((res) => {
      for (const ip of batch) {
        state.rdnsPending.delete(ip);
        state.rdns[ip] = (res && res[ip]) || '';
      }
      for (const el of document.querySelectorAll('[data-ptr-ip]')) {
        const host = state.rdns[el.dataset.ptrIp];
        if (host) {
          el.textContent = host;
          el.title = host;
          el.hidden = false;
        }
      }
    })
    .catch(() => {
      for (const ip of batch) state.rdnsPending.delete(ip);
    });
}

function buildIPCell(ip, ipCount, showSubnetCount) {
  const label = remoteLabel(ip);
  const isSpecial = !ip || ip.startsWith('(');
  const isCidr = ip && ip.includes('/');
  const canCopy = !isSpecial;
  const copyBtn = canCopy ? h('button', {
    type: 'button',
    class: 'copy-btn',
    title: t('drawerCopyIpTitle'),
    'aria-label': t('drawerCopyIpAria', ip),
    onclick: (ev) => { ev.stopPropagation(); copyText(ip); },
  }, copyIconSVG()) : null;
  const countBadge = (showSubnetCount && isCidr && ipCount > 0)
    ? h('span', { class: 'cidr-badge' }, t('ipCountBadge', ipCount))
    : null;
  const knownHost = (!isSpecial && !isCidr) ? state.rdns[ip] : '';
  const ptrLine = (!isSpecial && !isCidr)
    ? h('span', {
      class: 'ptr-host',
      'data-ptr-ip': ip,
      title: knownHost || '',
      hidden: !knownHost,
    }, knownHost || '')
    : null;
  return h('span', { class: 'ip-stack' },
    h('span', { class: 'ip-cell' }, label, countBadge, copyBtn),
    ptrLine,
  );
}

// ---------- zoom stack (brush & bar click drill-down) ----------
function updateZoomButtons() {
  const hasZoom = state.zoomStack.length > 0;
  $('zoomBackBtn').hidden = !hasZoom;
  $('chartZoomOut').hidden = !hasZoom;
}

function zoomToRange(newFrom, newTo) {
  const now = Math.floor(Date.now() / 1000) + 60;
  let f = Math.floor(newFrom);
  let to = Math.min(now, Math.floor(newTo));
  if (to - f < 300) {
    const mid = Math.floor((f + to) / 2);
    f = mid - 150;
    to = Math.min(now, f + 300);
  }
  if (to <= f) return;
  state.zoomStack.push({ range: state.range, from: state.from, to: state.to });
  if (state.zoomStack.length > 12) state.zoomStack.shift();
  $('cfrom').value = toLocalInputVal(f);
  $('cto').value = toLocalInputVal(to);
  applyRangeUI('custom', false);
  state.from = f;
  state.to = to;
  updateZoomButtons();
  syncHash();
  hideTip();
  loadAll();
}

function zoomBack() {
  const prev = state.zoomStack.pop();
  updateZoomButtons();
  if (!prev) return;
  if (prev.range === 'custom') {
    $('cfrom').value = toLocalInputVal(prev.from);
    $('cto').value = toLocalInputVal(prev.to);
    state.from = prev.from;
    state.to = prev.to;
  }
  applyRangeUI(prev.range, false);
  syncHash();
  loadAll();
}

// ---------- rendering ----------
function renderAll() {
  if (!state.summary) return;
  if (state.focusKey && !state.topKeys.includes(state.focusKey) && state.focusKey !== OTHER) {
    state.focusKey = null;
  }
  updateZoomButtons();
  updateUnitButtons();
  renderStatus();
  renderKPIs();
  renderComposition();
  renderLegend();
  renderMainChart();
  renderRankSection();
  renderIfaces();
  positionSegThumb(false);

  const sm = state.summary;
  $('rangeLabel').textContent = `${fmtTime(sm.from, true)} — ${fmtTime(Math.min(sm.to, Date.now() / 1000), true)}`;
  if (state.meta?.version) {
    $('footVer').textContent = ` ${state.meta.version}`;
  }
}

function currentConntrackStats() {
  const st = state.meta?.status;
  const tracked = state.live?.tracked_flows ?? st?.tracked_flows ?? 0;
  const ctMax = state.live?.conntrack_max ?? st?.conntrack_max ?? 0;
  const ratio = ctMax > 0 ? tracked / ctMax : 0;
  return { tracked, ctMax, ratio };
}

function updateStatusLiveCounters() {
  const { tracked, ctMax, ratio } = currentConntrackStats();
  const flowEl = $('stFlowCount');
  if (flowEl) flowEl.textContent = t('statusFlows', tracked);
  const capVal = $('spCapVal');
  const capBar = $('spCapBar');
  const capMeter = $('spCapMeter');
  if (capVal && ctMax > 0) {
    capVal.textContent = `${tracked.toLocaleString()} / ${ctMax.toLocaleString()} (${pct(ratio)})`;
  }
  if (capBar && capMeter && ctMax > 0) {
    capBar.style.width = `${Math.min(100, ratio * 100).toFixed(1)}%`;
    capMeter.className = 'sp-meter' + (ratio >= 0.9 ? ' crit' : ratio >= 0.7 ? ' warn' : '');
  }
}

function renderStatus(err) {
  const box = $('status');
  box.replaceChildren();
  const m = state.meta;
  const dot = $('hostDot');
  $('logout').hidden = !m?.auth;

  if (m) {
    const st = m.status || {};
    const ifaces = st.external_ifaces?.join(', ') || t('noExtIfaces');
    $('host').textContent = st.hostname || 'NetWho';
    $('hostSub').textContent = t('hostSub', ifaces, m.interval_sec);

    const { tracked, ctMax, ratio } = currentConntrackStats();
    const probesOk = Boolean(st.conntrack && st.accounting && st.events);
    const ctHigh = ratio >= 0.8;
    const allOk = probesOk && !ctHigh;
    dot.className = 'pulse-dot' + (err ? ' err' : !allOk || (st.warnings?.length) ? ' warn' : '');

    const probeRow = (name, ok) => h('div', { class: 'sp-row' },
      h('span', {}, name),
      h('span', { class: 'sp-state ' + (ok ? 'ok' : 'off') },
        h('i', { class: 'sp-dot' }),
        ok ? t('probeOk') : t('probeOff')),
    );

    const capSection = ctMax > 0 ? h('div', { class: 'sp-cap' },
      h('div', { class: 'sp-cap-head' },
        h('span', {}, t('probeCtCap')),
        h('span', { class: 'sp-cap-val', id: 'spCapVal' }, `${tracked.toLocaleString()} / ${ctMax.toLocaleString()} (${pct(ratio)})`),
      ),
      h('div', {
        class: 'sp-meter' + (ratio >= 0.9 ? ' crit' : ratio >= 0.7 ? ' warn' : ''),
        id: 'spCapMeter',
      }, h('i', { id: 'spCapBar', style: `width:${Math.min(100, ratio * 100).toFixed(1)}%` })),
    ) : null;

    const statusLabel = !probesOk ? t('statusWarn') : ctHigh ? t('statusCtHigh') : t('statusOk');
    const statusWrap = h('div', { class: 'status-wrap' },
      h('button', { type: 'button', class: 'status-pill', 'aria-label': t('statusPillAria') },
        h('i', { class: 'pulse-dot' + (!allOk ? ' warn' : '') }),
        h('span', {}, statusLabel),
        h('span', { class: 'st-div', 'aria-hidden': 'true' }),
        h('span', { class: 'st-flows', id: 'stFlowCount' }, t('statusFlows', tracked)),
      ),
      h('div', { class: 'status-popover', role: 'tooltip' },
        h('div', { class: 'sp-title' }, t('popoverTitle')),
        probeRow(t('probeConntrack'), st.conntrack),
        probeRow(t('probeAccounting'), st.accounting),
        probeRow(t('probeEvents'), st.events),
        probeRow(t('probeDocker'), st.docker),
        capSection,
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

function mkDeltaBadge(cur, prev) {
  if (!state.summary?.prev_active || state.range === 'month') return null;
  if (!isFinite(prev) || prev <= 0 || !isFinite(cur)) return null;
  const diff = (cur - prev) / prev;
  const absP = Math.abs(diff) * 100;
  let cls = 'delta-pill';
  let txt = '≈ 0%';
  if (diff > 0.015) {
    cls += diff >= 0.5 ? ' up' : '';
    txt = `↑ +${absP >= 100 ? Math.round(absP) : absP.toFixed(0)}%`;
  } else if (diff < -0.015) {
    cls += ' down';
    txt = `↓ -${absP >= 100 ? Math.round(absP) : absP.toFixed(0)}%`;
  }
  return h('span', { class: cls, title: t('deltaTitle', fmtBytes(prev)) }, txt);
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

  const prevNicT = (sm.prev_nic?.rx || 0) + (sm.prev_nic?.tx || 0);
  const prevAttT = (sm.prev_attributed?.rx || 0) + (sm.prev_attributed?.tx || 0);
  const prevTotal = nicT ? prevNicT : prevAttT;
  const prevRx = nicT ? (sm.prev_nic?.rx || 0) : (sm.prev_attributed?.rx || 0);
  const prevTx = nicT ? (sm.prev_nic?.tx || 0) : (sm.prev_attributed?.tx || 0);

  setMetricBytes($('kTotal'), total);
  const attrRatio = nicT ? Math.min(1, attT / nicT) : 1;
  $('kAttrPill').textContent = nicT ? t('attrPill', pct(attrRatio)) : t('attrServicesTotal');

  const rxShare = total ? dispRx / total : 0.5;
  const txShare = total ? dispTx / total : 0.5;
  const splitBar = $('kSplitBar');
  splitBar.children[0].style.width = `${(rxShare * 100).toFixed(1)}%`;
  splitBar.children[1].style.width = `${(txShare * 100).toFixed(1)}%`;
  $('kTotalSub').replaceChildren(
    total ? t('totalSplit', pct(rxShare), pct(txShare)) : t('noTraffic'),
    total ? mkDeltaBadge(total, prevTotal) : null,
  );

  setMetricBytes($('kRx'), dispRx);
  $('kRxShare').textContent = total ? pct(rxShare) : '';
  $('kRxSub').replaceChildren(t('svcAttr', fmtBytes(attRx)), dispRx ? mkDeltaBadge(dispRx, prevRx) : null);

  setMetricBytes($('kTx'), dispTx);
  $('kTxShare').textContent = total ? pct(txShare) : '';
  $('kTxSub').replaceChildren(t('svcAttr', fmtBytes(attTx)), dispTx ? mkDeltaBadge(dispTx, prevTx) : null);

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
  const projOver = b.quota > 0 && b.projected > b.quota;
  const projEl = $('kBillProj');
  projEl.textContent = b.projected ? t('billProj', fmtBytes(b.projected), projOver) : '';
  projEl.style.color = projOver ? 'var(--warning)' : '';

  const meterWrap = $('kBillMeterWrap');
  const meter = $('kBillMeter');
  const tickEl = $('kBillTick');
  const nowSec = b.now || Math.floor(Date.now() / 1000);
  const timeRatio = Math.max(0, Math.min(1, (nowSec - b.start) / Math.max(1, b.end - b.start)));

  if (b.quota > 0) {
    const r = b.used / b.quota;
    meterWrap.hidden = false;
    meter.className = 'meter' + (r >= 0.95 ? ' critical' : r >= 0.8 ? ' warning' : '');
    meter.firstElementChild.style.width = `${Math.min(100, r * 100).toFixed(1)}%`;
    tickEl.hidden = false;
    tickEl.style.left = `${(timeRatio * 100).toFixed(1)}%`;
    tickEl.title = t('billTickTip', pct(timeRatio), pct(r));

    $('kBillRatio').textContent = `${pct(r)} / ${fmtBytes(b.quota)}`;
    if (b.used >= b.quota) {
      $('kBillSub').textContent = t('billExceeded', fmtBytes(b.used - b.quota));
    } else {
      const remSec = Math.max(1, b.end - nowSec);
      const remDays = Math.max(1, Math.ceil(remSec / 86400));
      const daily = (b.quota - b.used) / Math.max(0.25, remSec / 86400);
      const flag = r >= 0.95 ? t('billNearLimit') : r >= 0.8 ? t('billOver80') : '';
      $('kBillSub').textContent = flag + t(
        'billRemDaily',
        fmtTime(b.start, true, false),
        fmtTime(b.end, true, false),
        remDays,
        fmtBytes(daily),
      );
    }
  } else {
    meterWrap.hidden = true;
    tickEl.hidden = true;
    $('kBillRatio').textContent = t('billNoQuota');
    $('kBillSub').textContent = t('billNoQuotaSub', fmtTime(b.start, true, false), fmtTime(b.end, true, false), fmtBytes(b.rx), fmtBytes(b.tx));
  }
}

// ---------- traffic composition with basis switch ----------
function compValueOf(svc) {
  switch (state.compBasis) {
    case 'tx': return svc.tx;
    case 'rx': return svc.rx;
    case 'bill': {
      const mode = state.billing?.mode || 'sum';
      if (mode === 'out') return svc.tx;
      if (mode === 'in') return svc.rx;
      if (mode === 'max') return Math.max(svc.rx, svc.tx);
      return svc.rx + svc.tx;
    }
    default: return svc.rx + svc.tx;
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
  if (!sm) return;
  const billMode = state.billing?.mode || 'sum';
  const billBtn = document.querySelector('#compBasis button[data-basis="bill"]');
  if (billBtn) {
    billBtn.hidden = billMode !== 'max';
    if (billMode !== 'max' && state.compBasis === 'bill') state.compBasis = 'sum';
  }
  for (const b of document.querySelectorAll('#compBasis button')) {
    b.setAttribute('aria-checked', String(b.dataset.basis === state.compBasis));
  }
  const subKey = state.compBasis === 'tx'
    ? 'comp.subTx'
    : state.compBasis === 'rx'
      ? 'comp.subRx'
      : state.compBasis === 'bill'
        ? 'comp.subBill'
        : 'comp.sub';
  $('compSub').textContent = t(subKey);

  const parts = grouped(sm.services, compValueOf).filter((p) => p.v > 0);
  parts.sort((a, b) => (a.key === OTHER ? 1 : b.key === OTHER ? -1 : b.v - a.v));
  const total = parts.reduce((acc, p) => acc + p.v, 0);

  const bar = $('compBar');
  const lg = $('compLegend');
  bar.replaceChildren();
  lg.replaceChildren();
  $('compTotal').textContent = total ? t('compTotal', fmtBytes(total)) : '';

  if (!total) {
    bar.append(h('span', { class: 'muted', style: 'margin:auto;font-size:11.5px' }, t('compEmpty')));
    return;
  }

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

// ---------- main timeline chart (with drag brush zoom & bar drill-down) ----------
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
  const canDrill = ser.ts.length > 2 && ser.step > 60;
  $('chartSub').textContent = t('chartSub', fmtStep(ser.step), canDrill);
  drawMirror($('chart'), { ts: ser.ts, step: ser.step, layers: seriesLayers(ser), nic: ser.nic, zoomable: true });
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

// Mirrored stacked columns with column hover spotlight, NIC hover tracking dots, and optional brush zoom.
function drawMirror(el, { ts, step, layers, nic, zoomable = false }) {
  el.replaceChildren();
  el.classList.remove('col-hover', 'brushing');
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
    const tx = s('text', { x: m.l - 10, y: y + 3.5, 'text-anchor': 'end' });
    tx.textContent = Math.abs(v) < 1e-9 ? '0' : fmtBytes(Math.abs(v));
    svg.append(tx);
  }

  // Stacked columns grouped per time bucket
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

  // NIC smooth trace line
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

  // Direction labels
  const lblIn = s('text', { class: 'dirlabel rx', x: m.l + 6, y: m.t + 13 });
  lblIn.textContent = t('chartDirIn');
  const lblOut = s('text', { class: 'dirlabel tx', x: m.l + 6, y: H - m.b - 7 });
  lblOut.textContent = t('chartDirOut');
  svg.append(lblIn, lblOut);

  // X axis labels
  const multiDay = ts[n - 1] - ts[0] > 86400;
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(pw / 96))));
  for (let i = 0; i < n; i += every) {
    const tx = s('text', { x: m.l + i * band + band / 2, y: H - 6, 'text-anchor': 'middle' });
    tx.textContent = fmtTime(ts[i], multiDay && step < 86400, step < 86400);
    svg.append(tx);
  }

  // Hover vertical guide & brush overlay
  const guide = s('line', { class: 'base', y1: m.t, y2: m.t + ph, 'stroke-dasharray': '2 3', opacity: 0.55, visibility: 'hidden' });
  const brushRect = s('rect', { class: 'brush-sel', y: m.t, height: ph, rx: 5, visibility: 'hidden' });
  svg.append(guide, brushRect);

  let hotIdx = -1;
  let brushing = null;

  const clearHover = () => {
    if (brushing) return;
    el.classList.remove('col-hover');
    if (hotIdx >= 0 && colGroups[hotIdx]) colGroups[hotIdx].classList.remove('is-hot');
    hotIdx = -1;
    guide.setAttribute('visibility', 'hidden');
    if (nicDotRx) nicDotRx.setAttribute('visibility', 'hidden');
    if (nicDotTx) nicDotTx.setAttribute('visibility', 'hidden');
    hideTip();
  };

  const idxFromClientX = (clientX) => {
    const rect = svg.getBoundingClientRect();
    const rel = clientX - rect.left - m.l;
    return Math.max(0, Math.min(n - 1, Math.floor(rel / band)));
  };

  for (let i = 0; i < n; i++) {
    const hit = s('rect', {
      class: 'hit',
      x: m.l + i * band,
      y: m.t,
      width: band,
      height: ph,
      tabindex: -1,
      style: zoomable && (n > 2 || step > 60) ? 'cursor:pointer' : '',
    });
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
      if (brushing) return;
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

  if (zoomable && n > 1) {
    svg.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.pointerType === 'touch') return;
      const rect = svg.getBoundingClientRect();
      const lx = e.clientX - rect.left;
      const ly = e.clientY - rect.top;
      if (lx < m.l || lx > m.l + pw || ly < m.t || ly > m.t + ph) return;
      const startIdx = idxFromClientX(e.clientX);
      brushing = { startX: e.clientX, startIdx, curIdx: startIdx, moved: false };

      const onMove = (ev) => {
        if (!brushing) return;
        const curIdx = idxFromClientX(ev.clientX);
        brushing.curIdx = curIdx;
        if (!brushing.moved && Math.abs(ev.clientX - brushing.startX) > 6) {
          brushing.moved = true;
          el.classList.add('brushing');
          guide.setAttribute('visibility', 'hidden');
        }
        if (brushing.moved) {
          const i0 = Math.min(brushing.startIdx, curIdx);
          const i1 = Math.max(brushing.startIdx, curIdx);
          brushRect.setAttribute('x', (m.l + i0 * band).toFixed(1));
          brushRect.setAttribute('width', ((i1 - i0 + 1) * band).toFixed(1));
          brushRect.setAttribute('visibility', 'visible');
          showTip(ev, [{ t: t('chartBrushTip', fmtTime(ts[i0], true), fmtTime(ts[i1] + step, true)) }]);
        }
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        if (!brushing) return;
        const bState = brushing;
        brushing = null;
        el.classList.remove('brushing');
        brushRect.setAttribute('visibility', 'hidden');

        if (bState.moved) {
          const i0 = Math.min(bState.startIdx, bState.curIdx);
          const i1 = Math.max(bState.startIdx, bState.curIdx);
          if (i1 > i0 || step > 60) {
            zoomToRange(ts[i0], ts[i1] + step);
          }
        } else if (step > 60) {
          const idx = bState.startIdx;
          if (step >= 3600) {
            zoomToRange(ts[idx], ts[idx] + step);
          } else {
            const padSec = Math.max(900, step * 2);
            zoomToRange(ts[idx] - padSec, ts[idx] + step + padSec);
          }
        }
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    });
  }

  svg.addEventListener('pointerleave', clearHover);
  el.append(svg);
}

// ---------- multi-dimension ranking section (services | remotes | ports) ----------
function renderRankSection() {
  for (const btn of document.querySelectorAll('#rankTabs .view-tab')) {
    const on = btn.dataset.tab === state.rankTab;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-selected', String(on));
  }
  $('kindFilters').hidden = state.rankTab !== 'services';
  $('subnetToggle').hidden = state.rankTab !== 'remotes';
  $('portDirFilters').hidden = state.rankTab !== 'ports';

  for (const b of document.querySelectorAll('#subnetToggle button')) {
    b.setAttribute('aria-checked', String((b.dataset.sub === '1') === state.globalSubnet));
  }
  for (const b of document.querySelectorAll('#portDirFilters button')) {
    b.setAttribute('aria-checked', String(b.dataset.dir === state.portDir));
  }

  if (state.rankTab === 'remotes') {
    $('rankSub').textContent = t('rank.subRemotes');
    renderGlobalRemotes();
  } else if (state.rankTab === 'ports') {
    $('rankSub').textContent = t('rank.subPorts');
    renderGlobalPorts();
  } else {
    $('rankSub').textContent = t('rank.sub');
    renderKindFilters();
    renderRankServices();
  }
}

function renderKindFilters() {
  const wrap = $('kindFilters');
  wrap.replaceChildren();
  if (state.rankTab !== 'services') return;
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
      renderRankServices();
    });
    return b;
  };
  wrap.append(mkPill('all', t('filterAll')));
  for (const k of kinds) wrap.append(mkPill(k, kindLabel(k)));
}

function makeSortTh(key, labelKey, isNum = false, extraClass = '') {
  const on = state.sortKey === key;
  const cls = [
    isNum ? 'num' : '',
    'sortable',
    on ? 'active' : '',
    on ? state.sortDir : '',
    extraClass,
  ].filter(Boolean).join(' ');
  const th = h('th', { class: cls, 'data-sort': key },
    h('span', {}, t(labelKey)),
    h('i', { class: 'sort-ic' }),
  );
  th.addEventListener('click', () => {
    if (state.sortKey === key) {
      state.sortDir = state.sortDir === 'desc' ? 'asc' : 'desc';
    } else {
      state.sortKey = key;
      state.sortDir = key === 'name' ? 'asc' : 'desc';
    }
    renderRankSection();
  });
  return th;
}

function renderRankServices() {
  const sm = state.summary;
  const head = $('rankHead');
  const body = $('rankBody');
  head.replaceChildren(h('tr', {},
    makeSortTh('name', 'col.service'),
    h('th', {}, t('col.type')),
    makeSortTh('rx', 'col.rx', true),
    makeSortTh('tx', 'col.tx', true),
    makeSortTh('total', 'col.total', true),
    h('th', { class: 'share-col' }, t('col.share')),
    makeSortTh('rate', 'col.rate', true),
    makeSortTh('conns', 'col.conns', true),
    h('th', {}, t('col.ports')),
    h('th', { class: 'chev-col', 'aria-hidden': 'true' }),
  ));
  body.replaceChildren();
  if (!sm) return;

  const all = sm.services || [];
  const total = sm.attributed.rx + sm.attributed.tx;
  const { dt, svc: liveSvc } = recentRates();
  const activeFlows = state.live?.active_flows || {};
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
  const connsOf = (key) => activeFlows[key] || 0;

  const dir = state.sortDir === 'asc' ? 1 : -1;
  const locale = state.lang === 'zh' ? 'zh-CN' : 'en';
  filtered.sort((a, b) => {
    switch (state.sortKey) {
      case 'name': return svcName(a.name).localeCompare(svcName(b.name), locale) * dir;
      case 'rx': return (a.rx - b.rx) * dir;
      case 'tx': return (a.tx - b.tx) * dir;
      case 'rate': return (rateTotal(a.key) - rateTotal(b.key)) * dir;
      case 'conns': return (connsOf(a.key) - connsOf(b.key)) * dir;
      default: return ((a.rx + a.tx) - (b.rx + b.tx)) * dir;
    }
  });

  state.orderedSvcKeys = filtered.map((x) => x.key);
  $('svcCount').textContent = filtered.length === all.length ? String(all.length) : `${filtered.length} / ${all.length}`;

  if (!filtered.length) {
    body.append(h('tr', { class: 'static-row' }, h('td', { colspan: 10, class: 'muted', style: 'text-align:center;padding:28px' },
      all.length ? t('rankEmptyFiltered') : t('rankEmptyAll'))));
    updateDrawerNavState();
    return;
  }

  const multiHourRange = (sm.to - sm.from) > 3600;
  for (const x of filtered) {
    const tBytes = x.rx + x.tx;
    const share = total ? tBytes / total : 0;
    const ports = (x.ports || []).slice(0, 3);
    const portCell = ports.length
      ? h('span', { class: 'port-list' }, ...ports.map((p) => h('span', { class: 'port-chip' }, portLabel(p))))
      : h('span', { class: 'muted' }, '–');

    const isLiveNow = connsOf(x.key) > 0 || rateTotal(x.key) > 0;
    const seenInfo = multiHourRange ? fmtLastSeen(x.last_seen, isLiveNow) : null;
    const svcCell = h('span', { class: 'svc-wrap' },
      h('span', { class: 'svcname' },
        h('i', { class: 'swatch', style: `background:${colorOf(x.key)}` }),
        svcName(x.name)),
      (seenInfo && !seenInfo.live) ? h('span', { class: 'seen-sub' }, seenInfo.text) : null,
    );

    const cCount = connsOf(x.key);
    const tr = h('tr', {
      'data-key': x.key,
      tabindex: '0',
      class: state.selected === x.key ? 'sel' : '',
    },
      h('td', {}, svcCell),
      h('td', {}, h('span', { class: 'kind-badge', 'data-kind': x.kind }, kindLabel(x.kind))),
      h('td', { class: 'num' }, fmtBytes(x.rx)),
      h('td', { class: 'num' }, fmtBytes(x.tx)),
      h('td', { class: 'num total-val' }, fmtBytes(tBytes)),
      h('td', {}, h('div', { class: 'sharebar' },
        h('div', { class: 'track' }, h('div', { class: 'fill', style: `width:${(share * 100).toFixed(1)}%;background:${colorOf(x.key)}` })),
        h('span', {}, pct(share)))),
      h('td', { class: 'num rate-cell', 'data-rate': x.key }, '–'),
      h('td', { class: 'num conn-val', 'data-conns': x.key }, cCount > 0 ? String(cCount) : '–'),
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
  updateDrawerNavState();
}

function buildPeerServicesCell(services, svcCount) {
  const list = services || [];
  if (!list.length) return h('span', { class: 'muted' }, '–');
  const chips = list.slice(0, 3).map((ps) => h('button', {
    type: 'button',
    class: 'svc-mini-chip',
    onclick: (ev) => { ev.stopPropagation(); openDetail(ps.key); },
    title: `${svcName(ps.name)} (${fmtBytes(ps.rx + ps.tx)})`,
  },
    h('i', { style: `background:${colorOf(ps.key)}` }),
    svcName(ps.name),
  ));
  const extra = Math.max(0, (svcCount || list.length) - 3);
  if (extra > 0) chips.push(h('span', { class: 'muted', style: 'font-size:11px' }, t('moreSvcs', extra)));
  return h('span', { class: 'peer-svcs' }, ...chips);
}

function renderGlobalRemotes() {
  const head = $('rankHead');
  const body = $('rankBody');
  if (!['name', 'rx', 'tx', 'total'].includes(state.sortKey)) state.sortKey = 'total';

  head.replaceChildren(h('tr', {},
    makeSortTh('name', 'col.peerIp'),
    h('th', {}, t('col.peerSvcs')),
    makeSortTh('rx', 'col.rx', true),
    makeSortTh('tx', 'col.tx', true),
    makeSortTh('total', 'col.total', true),
    h('th', { class: 'share-col' }, t('col.share')),
  ));
  body.replaceChildren();

  if (!state.globalRemotes) {
    loadTabDataIfNeeded();
    return;
  }

  const all = state.globalRemotes.remotes || [];
  const grandTotal = all.reduce((a, r) => a + r.rx + r.tx, 0);
  const q = state.search.trim().toLowerCase();

  const filtered = all.filter((r) => {
    if (!q) return true;
    if (r.ip.toLowerCase().includes(q) || remoteLabel(r.ip).toLowerCase().includes(q)) return true;
    const ptr = state.rdns[r.ip];
    if (ptr && ptr.toLowerCase().includes(q)) return true;
    return (r.services || []).some((ps) => ps.name.toLowerCase().includes(q) || svcName(ps.name).toLowerCase().includes(q));
  });

  const dir = state.sortDir === 'asc' ? 1 : -1;
  filtered.sort((a, b) => {
    if (a.ip === '(其他)' && b.ip !== '(其他)') return 1;
    if (b.ip === '(其他)' && a.ip !== '(其他)') return -1;
    switch (state.sortKey) {
      case 'name': return a.ip.localeCompare(b.ip) * dir;
      case 'rx': return (a.rx - b.rx) * dir;
      case 'tx': return (a.tx - b.tx) * dir;
      default: return ((a.rx + a.tx) - (b.rx + b.tx)) * dir;
    }
  });

  $('svcCount').textContent = filtered.length === all.length ? String(all.length) : `${filtered.length} / ${all.length}`;

  if (!filtered.length) {
    body.append(h('tr', { class: 'static-row' }, h('td', { colspan: 6, class: 'muted', style: 'text-align:center;padding:28px' },
      all.length ? t('rankEmptyFiltered') : t('rankEmptyAll'))));
    return;
  }

  const ipsForPTR = [];
  for (const r of filtered) {
    const sum = r.rx + r.tx;
    const share = grandTotal ? sum / grandTotal : 0;
    const topSvcKey = r.services?.[0]?.key;
    const barColor = topSvcKey ? colorOf(topSvcKey) : 'var(--rx)';
    if (!state.globalSubnet && r.ip && !r.ip.startsWith('(') && !r.ip.includes('/')) {
      ipsForPTR.push(r.ip);
    }
    body.append(h('tr', { class: 'static-row' },
      h('td', {}, buildIPCell(r.ip, r.ip_count, state.globalSubnet)),
      h('td', {}, buildPeerServicesCell(r.services, r.svc_count)),
      h('td', { class: 'num' }, fmtBytes(r.rx)),
      h('td', { class: 'num' }, fmtBytes(r.tx)),
      h('td', { class: 'num total-val' }, fmtBytes(sum)),
      h('td', {}, h('div', { class: 'sharebar' },
        h('div', { class: 'track' }, h('div', { class: 'fill', style: `width:${(share * 100).toFixed(1)}%;background:${barColor}` })),
        h('span', {}, pct(share)))),
    ));
  }
  if (ipsForPTR.length) queueRDNS(ipsForPTR);
}

function renderGlobalPorts() {
  const head = $('rankHead');
  const body = $('rankBody');
  if (!['name', 'rx', 'tx', 'total'].includes(state.sortKey)) state.sortKey = 'total';

  head.replaceChildren(h('tr', {},
    makeSortTh('name', 'drawer.colPort'),
    h('th', {}, t('drawer.colDir')),
    h('th', {}, t('col.peerSvcs')),
    makeSortTh('rx', 'col.rx', true),
    makeSortTh('tx', 'col.tx', true),
    makeSortTh('total', 'col.total', true),
    h('th', { class: 'share-col' }, t('col.share')),
    h('th', { class: 'num' }, t('col.portAction')),
  ));
  body.replaceChildren();

  if (!state.globalPorts) {
    loadTabDataIfNeeded();
    return;
  }

  const all = state.globalPorts.ports || [];
  const grandTotal = all.reduce((a, p) => a + p.rx + p.tx, 0);
  const q = state.search.trim().toLowerCase();

  const filtered = all.filter((p) => {
    if (state.portDir !== 'all' && p.dir !== state.portDir) return false;
    if (!q) return true;
    const lbl = portLabel(p).toLowerCase();
    if (lbl.includes(q) || String(p.port).includes(q)) return true;
    return (p.services || []).some((ps) => ps.name.toLowerCase().includes(q) || svcName(ps.name).toLowerCase().includes(q));
  });

  const dir = state.sortDir === 'asc' ? 1 : -1;
  filtered.sort((a, b) => {
    if (a.port === 0 && b.port !== 0) return 1;
    if (b.port === 0 && a.port !== 0) return -1;
    switch (state.sortKey) {
      case 'name': return ((a.port - b.port) || a.proto.localeCompare(b.proto)) * dir;
      case 'rx': return (a.rx - b.rx) * dir;
      case 'tx': return (a.tx - b.tx) * dir;
      default: return ((a.rx + a.tx) - (b.rx + b.tx)) * dir;
    }
  });

  $('svcCount').textContent = filtered.length === all.length ? String(all.length) : `${filtered.length} / ${all.length}`;

  if (!filtered.length) {
    body.append(h('tr', { class: 'static-row' }, h('td', { colspan: 8, class: 'muted', style: 'text-align:center;padding:28px' },
      all.length ? t('rankEmptyFiltered') : t('rankEmptyAll'))));
    return;
  }

  for (const p of filtered) {
    const sum = p.rx + p.tx;
    const share = grandTotal ? sum / grandTotal : 0;
    const topSvcKey = p.services?.[0]?.key;
    const barColor = topSvcKey ? colorOf(topSvcKey) : 'var(--rx)';
    const canName = p.dir === 'in' && p.port > 0 && (p.proto === 'tcp' || p.proto === 'udp');
    const actionBtn = canName ? h('button', {
      type: 'button',
      class: 'port-name-btn',
      title: t('namePortTitle', `${p.proto}/${p.port}`),
      onclick: () => openSettingsModal({ proto: p.proto, port: p.port }),
    }, t('namePortBtn')) : h('span', { class: 'muted' }, '–');

    body.append(h('tr', { class: 'static-row' },
      h('td', {}, h('span', { class: 'port-chip' }, portLabel(p).replace(/^→ /, ''))),
      h('td', {}, h('span', { class: 'dir-mini ' + (p.dir === 'in' ? 'in' : 'out') }, p.dir === 'in' ? t('drawerDirIn') : t('drawerDirOut'))),
      h('td', {}, buildPeerServicesCell(p.services, p.svc_count)),
      h('td', { class: 'num' }, fmtBytes(p.rx)),
      h('td', { class: 'num' }, fmtBytes(p.tx)),
      h('td', { class: 'num total-val' }, fmtBytes(sum)),
      h('td', {}, h('div', { class: 'sharebar' },
        h('div', { class: 'track' }, h('div', { class: 'fill', style: `width:${(share * 100).toFixed(1)}%;background:${barColor}` })),
        h('span', {}, pct(share)))),
      h('td', { class: 'num' }, actionBtn),
    ));
  }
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

// ---------- live telemetry (smooth Bezier splines + per-service attribution) ----------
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
  const activeFlows = state.live?.active_flows || {};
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
  for (const td of document.querySelectorAll('td[data-conns]')) {
    const c = activeFlows[td.dataset.conns] || 0;
    td.textContent = c > 0 ? String(c) : '–';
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

function drawLiveSplineChart(el, pts, pairOf, { emptyMsg, ariaLabel, buildTooltip }) {
  el.replaceChildren();
  if (pts.length < 2) {
    el.append(h('div', { class: 'chart-empty' }, emptyMsg));
    return { maxUp: 0, maxDn: 0, spanMin: 0 };
  }

  const W = el.clientWidth || 520;
  const H = el.clientHeight || 215;
  const compact = W < 440;
  const m = compact ? { l: 56, r: 68, t: 16, b: 24 } : { l: 64, r: 82, t: 16, b: 24 };
  const pw = Math.max(80, W - m.l - m.r);
  const ph = Math.max(60, H - m.t - m.b);

  const rate = (p, i) => pairOf(p)[i] / (p.dt || 1);
  const t0 = pts[0].t;
  const t1 = pts[pts.length - 1].t;
  const maxUp = Math.max(...pts.map((p) => rate(p, 0)), 0);
  const maxDn = Math.max(...pts.map((p) => rate(p, 1)), 0);
  if (maxUp === 0 && maxDn === 0 && emptyMsg !== t('liveEmpty')) {
    el.append(h('div', { class: 'chart-empty' }, emptyMsg));
    return { maxUp: 0, maxDn: 0, spanMin: Math.round((t1 - t0) / 60000) || 1 };
  }
  const scalePeak = Math.max(maxUp, maxDn, 1);
  const tick = niceStep(scalePeak / 2);
  const topV = Math.max(tick, Math.ceil(maxUp / tick) * tick);
  const botV = Math.max(tick, Math.ceil(maxDn / tick) * tick);
  const k = ph / (topV + botV);
  const y0 = m.t + topV * k;
  const X = (tm) => m.l + ((tm - t0) / Math.max(1, t1 - t0)) * pw;

  const gradSuffix = el.id || 'live';
  const svg = s('svg', { width: W, height: H, role: 'img', 'aria-label': ariaLabel });

  const defs = s('defs');
  const mkGrad = (id, color, up) => {
    const g = s('linearGradient', { id, x1: '0', y1: up ? '0' : '1', x2: '0', y2: up ? '1' : '0' });
    g.append(
      s('stop', { offset: '0%', 'stop-color': color, 'stop-opacity': '0.30' }),
      s('stop', { offset: '100%', 'stop-color': color, 'stop-opacity': '0.01' }),
    );
    return g;
  };
  const rxGradId = `gradRx_${gradSuffix}`;
  const txGradId = `gradTx_${gradSuffix}`;
  defs.append(mkGrad(rxGradId, 'var(--rx)', true), mkGrad(txGradId, 'var(--tx)', false));
  svg.append(defs);

  for (let v = -botV; v <= topV + 1e-9; v += tick) {
    const y = Math.round(y0 - v * k) + 0.5;
    if (Math.abs(v) > 1e-9) {
      svg.append(s('line', { class: 'grid', x1: m.l, x2: m.l + pw, y1: y, y2: y }));
    }
    const tx = s('text', { x: m.l - 10, y: y + 3.5, 'text-anchor': 'end' });
    tx.textContent = Math.abs(v) < 1e-9 ? '0' : fmtRate(Math.abs(v));
    svg.append(tx);
  }

  const seriesCfg = [
    { i: 0, sign: 1, color: 'var(--rx)', grad: `url(#${rxGradId})`, prefix: '↓ ' },
    { i: 1, sign: -1, color: 'var(--tx)', grad: `url(#${txGradId})`, prefix: '↑ ' },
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
    svg.append(s('circle', { cx: X(t1), cy: ye, r: 7, fill: cfg.color, opacity: 0.2 }));
    svg.append(s('circle', { cx: X(t1), cy: ye, r: 3.5, fill: cfg.color, stroke: 'var(--surface-1)', 'stroke-width': 2 }));

    const ly = cfg.sign > 0 ? Math.min(ye + 4, y0 - 7) : Math.max(ye + 4, y0 + 15);
    const lbl = s('text', { x: X(t1) + 9, y: Math.max(m.t + 10, Math.min(H - m.b, ly)) });
    lbl.textContent = cfg.prefix + fmtRate(rate(last, cfg.i));
    lbl.setAttribute('style', `fill:${cfg.color};font-weight:600`);
    svg.append(lbl);
  }

  svg.append(s('line', { class: 'base', x1: m.l, x2: m.l + pw, y1: Math.round(y0) + 0.5, y2: Math.round(y0) + 0.5 }));

  for (const frac of [0, 0.5, 1]) {
    const tm = t0 + frac * (t1 - t0);
    const d = new Date(tm);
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

    showTip(e, buildTooltip(best, rate(best, 0), rate(best, 1)));
  });
  hit.addEventListener('pointerleave', () => {
    cross.setAttribute('visibility', 'hidden');
    rxDot.setAttribute('visibility', 'hidden');
    txDot.setAttribute('visibility', 'hidden');
    hideTip();
  });
  svg.append(hit);
  el.append(svg);

  return { maxUp, maxDn, spanMin: Math.round((t1 - t0) / 60000) || 1 };
}

function renderLive() {
  const pts = state.live?.points || [];
  const svcsMeta = state.live?.services || {};
  const { maxUp, maxDn, spanMin } = drawLiveSplineChart(
    $('liveChart'),
    pts,
    (p) => p.nic,
    {
      emptyMsg: t('liveEmpty'),
      ariaLabel: t('liveAria'),
      buildTooltip: (best, rxR, txR) => {
        const d = new Date(best.t);
        const dt = best.dt || 1;
        const rows = [
          { t: `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` },
          { line: 'var(--rx)', name: t('liveTipIn'), v: fmtRate(rxR) },
          { line: 'var(--tx)', name: t('liveTipOut'), v: fmtRate(txR) },
        ];
        const entries = Object.entries(best.svc || {})
          .map(([k, v]) => ({ k, rx: v[0] / dt, tx: v[1] / dt, sum: (v[0] + v[1]) / dt }))
          .filter((x) => x.sum > 0)
          .sort((a, b) => b.sum - a.sum);
        if (entries.length) {
          rows.push({ sep: true });
          rows.push({ hdr: true });
          const top = entries.slice(0, 4);
          for (const item of top) {
            const rawName = svcsMeta[item.k]?.name
              || state.summary?.services.find((s) => s.key === item.k)?.name
              || item.k;
            rows.push({
              key: item.k,
              name: svcName(rawName),
              v: fmtRate(item.rx),
              v2: fmtRate(item.tx),
            });
          }
          if (entries.length > 4) {
            const rest = entries.slice(4).reduce((a, x) => [a[0] + x.rx, a[1] + x.tx], [0, 0]);
            rows.push({
              key: OTHER,
              name: t('otherWithCount', entries.length - 4),
              v: fmtRate(rest[0]),
              v2: fmtRate(rest[1]),
            });
          }
        }
        return rows;
      },
    },
  );
  if (pts.length >= 2) {
    $('liveSub').textContent = t('liveSub', spanMin, fmtRate(maxUp), fmtRate(maxDn));
  }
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

// ---------- detail drawer (with ↑/↓ patrol, live 10m mode, subnet & rDNS, quick port naming) ----------
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(t('copied', text));
  } catch {
    showToast(t('copyFail'));
  }
}

function drawerNavList() {
  if (state.orderedSvcKeys.length) return state.orderedSvcKeys;
  return (state.summary?.services || []).map((x) => x.key);
}

function updateDrawerNavState() {
  if (!state.selected) return;
  const list = drawerNavList();
  const idx = list.indexOf(state.selected);
  const posEl = $('dPos');
  const prevBtn = $('dPrev');
  const nextBtn = $('dNext');
  if (idx >= 0 && list.length > 0) {
    posEl.textContent = `${idx + 1} / ${list.length}`;
    prevBtn.disabled = idx <= 0;
    nextBtn.disabled = idx >= list.length - 1;
  } else {
    posEl.textContent = '';
    prevBtn.disabled = true;
    nextBtn.disabled = true;
  }
}

function stepDetail(delta) {
  if (!state.selected) return;
  const list = drawerNavList();
  const idx = list.indexOf(state.selected);
  if (idx < 0) return;
  const nextIdx = idx + delta;
  if (nextIdx < 0 || nextIdx >= list.length) return;
  openDetail(list[nextIdx], true);
}

function renderDetailStatsOnly(key) {
  const sm = state.summary;
  if (!sm) return;
  const x = sm.services.find((q) => q.key === key) || { key, name: key, kind: '', rx: 0, tx: 0, last_seen: 0 };
  const total = sm.attributed.rx + sm.attributed.tx;
  const svcTotal = x.rx + x.tx;

  const { dt, svc: liveSvc } = recentRates();
  const lv = dt && liveSvc[key];
  const rxR = lv ? lv[0] / dt : 0;
  const txR = lv ? lv[1] / dt : 0;
  const conns = state.live?.active_flows?.[key] || 0;

  const seenEl = $('dSeen');
  const isLiveNow = conns > 0 || (rxR + txR) > 0;
  const seenInfo = fmtLastSeen(x.last_seen, isLiveNow);
  if (seenInfo) {
    seenEl.hidden = false;
    seenEl.className = 'seen-badge' + (seenInfo.live ? ' live' : '');
    seenEl.textContent = seenInfo.text;
  } else {
    seenEl.hidden = true;
  }

  const liveNode = (rxR > 0 || txR > 0)
    ? h('div', { class: 'value live-pair' },
      h('span', { style: 'color:var(--rx)' }, `↓ ${fmtRate(rxR)}`),
      h('span', { class: 'muted' }, '/'),
      h('span', { style: 'color:var(--tx)' }, `↑ ${fmtRate(txR)}`),
    )
    : h('div', { class: 'value muted' }, '–');

  $('dStats').replaceChildren(
    h('div', { class: 'dstat-tile rx' }, h('div', { class: 'label' }, t('drawerStatRx')), h('div', { class: 'value' }, fmtBytes(x.rx))),
    h('div', { class: 'dstat-tile tx' }, h('div', { class: 'label' }, t('drawerStatTx')), h('div', { class: 'value' }, fmtBytes(x.tx))),
    h('div', { class: 'dstat-tile' },
      h('div', { class: 'label' }, t('drawerStatTotal', total ? pct(svcTotal / total) : '–')),
      h('div', { class: 'value' }, fmtBytes(svcTotal))),
    h('div', { class: 'dstat-tile' },
      h('div', { class: 'label' },
        h('span', {}, t('drawerStatLive')),
        h('span', { class: 'mono' }, t('drawerConns', conns))),
      liveNode),
  );
}

function renderDetailChart(key) {
  for (const b of document.querySelectorAll('#dChartTabs button')) {
    b.setAttribute('aria-checked', String(b.dataset.mode === state.drawerChartMode));
  }
  const sm = state.summary;
  const x = sm?.services.find((q) => q.key === key) || { key, name: key };
  const displayName = svcName(x.name);

  if (state.drawerChartMode === 'live') {
    const pts = state.live?.points || [];
    const { spanMin } = drawLiveSplineChart(
      $('dChart'),
      pts,
      (p) => p.svc?.[key] || [0, 0],
      {
        emptyMsg: t('drawerNoLive'),
        ariaLabel: displayName,
        buildTooltip: (best, rxR, txR) => {
          const d = new Date(best.t);
          return [
            { t: `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` },
            { line: 'var(--rx)', name: t('drawerStatRx'), v: fmtRate(rxR) },
            { line: 'var(--tx)', name: t('drawerStatTx'), v: fmtRate(txR) },
          ];
        },
      },
    );
    $('dTrendMeta').textContent = t('drawerLiveMeta', spanMin || 10);
    return;
  }

  const ser = state.series?.services.find((q) => q.key === key);
  $('dTrendMeta').textContent = state.series ? t('drawerTrendMeta', fmtStep(state.series.step)) : '';
  if (ser) {
    const colorKey = state.topKeys.includes(key) ? key : OTHER;
    drawMirror($('dChart'), {
      ts: state.series.ts,
      step: state.series.step,
      layers: [{ key: colorKey, name: displayName, rx: ser.rx, tx: ser.tx }],
      nic: null,
      zoomable: false,
    });
  } else {
    $('dChart').replaceChildren(h('div', { class: 'chart-empty' }, t('drawerNoTrend')));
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

  for (const b of document.querySelectorAll('#dSubnetToggle button')) {
    b.setAttribute('aria-checked', String((b.dataset.sub === '1') === state.drawerSubnet));
  }

  updateDrawerNavState();
  renderDetailStatsOnly(key);
  renderDetailChart(key);
}

function renderDetailTables(d) {
  const maxPort = Math.max(...d.ports.map((p) => p.rx + p.tx), 1);
  $('dPortCount').textContent = t('drawerCount', d.ports.length);
  $('dPorts').replaceChildren(...d.ports.map((p) => {
    const heat = ((p.rx + p.tx) / maxPort * 100).toFixed(1);
    const canName = p.dir === 'in' && p.port > 0 && (p.proto === 'tcp' || p.proto === 'udp');
    const nameBtn = canName ? h('button', {
      type: 'button',
      class: 'port-name-btn',
      title: t('namePortTitle', `${p.proto}/${p.port}`),
      onclick: () => openSettingsModal({ proto: p.proto, port: p.port }),
    }, t('namePortBtn')) : null;
    return h('tr', { class: 'heat-row', style: `--heat:${heat}%` },
      h('td', {}, h('span', { class: 'dir-mini ' + (p.dir === 'in' ? 'in' : 'out') }, p.dir === 'in' ? t('drawerDirIn') : t('drawerDirOut'))),
      h('td', {}, h('span', { class: 'port-chip' }, portLabel(p).replace(/^→ /, ''))),
      h('td', { class: 'num' }, fmtBytes(p.rx)),
      h('td', { class: 'num' }, fmtBytes(p.tx)),
      h('td', { class: 'num' }, nameBtn),
    );
  }));
  if (!d.ports.length) {
    $('dPorts').append(h('tr', {}, h('td', { colspan: 5, class: 'muted' }, t('drawerNoPorts'))));
  }

  const maxRemote = Math.max(...d.remotes.map((r) => r.rx + r.tx), 1);
  $('dRemoteCount').textContent = t('drawerCount', d.remotes.length);
  const ipsForPTR = [];
  $('dRemotes').replaceChildren(...d.remotes.map((r) => {
    const sum = r.rx + r.tx;
    const heat = (sum / maxRemote * 100).toFixed(1);
    if (!state.drawerSubnet && r.ip && !r.ip.startsWith('(') && !r.ip.includes('/')) {
      ipsForPTR.push(r.ip);
    }
    return h('tr', { class: 'heat-row', style: `--heat:${heat}%` },
      h('td', {}, buildIPCell(r.ip, r.ip_count, state.drawerSubnet)),
      h('td', { class: 'num' }, fmtBytes(r.rx)),
      h('td', { class: 'num' }, fmtBytes(r.tx)),
      h('td', { class: 'num total-val' }, fmtBytes(sum)),
    );
  }));
  if (!d.remotes.length) {
    $('dRemotes').append(h('tr', {}, h('td', { colspan: 4, class: 'muted' }, t('drawerNoRemotes'))));
  }
  if (ipsForPTR.length) queueRDNS(ipsForPTR);
}

async function openDetail(key, fresh = true) {
  clearTimeout(state.drawerCloseTimer);
  state.selected = key;
  syncHash();
  for (const tr of document.querySelectorAll('#rankBody tr[data-key]')) {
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

  if (fresh || wasHidden) {
    state.detailCache = null;
    $('dPortCount').textContent = '';
    $('dRemoteCount').textContent = '';
    $('dPorts').replaceChildren(h('tr', {}, h('td', { colspan: 5, class: 'muted' }, t('drawerLoading'))));
    $('dRemotes').replaceChildren(h('tr', {}, h('td', { colspan: 4, class: 'muted' }, t('drawerLoading'))));
  }

  const wantSubnet = state.drawerSubnet;
  try {
    const d = await getJSON(`api/service?key=${encodeURIComponent(key)}&from=${state.from}&to=${state.to}&subnet=${wantSubnet ? 1 : 0}`);
    if (state.selected !== key || state.drawerSubnet !== wantSubnet) return;
    state.detailCache = { key, subnet: wantSubnet, data: d };
    renderDetailTables(d);
  } catch (e) {
    if (!(e instanceof AuthError)) console.error(e);
  }
}

function closeDetail() {
  state.selected = null;
  state.detailCache = null;
  syncHash();
  for (const tr of document.querySelectorAll('#rankBody tr[data-key]')) tr.classList.remove('sel');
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

// ---------- online settings modal ----------
function parseRulesString(str) {
  const rows = [];
  for (const part of String(str || '').split(',')) {
    const sPart = part.trim();
    if (!sPart) continue;
    const eq = sPart.indexOf('=');
    const sl = sPart.indexOf('/');
    if (eq <= 0 || sl <= 0 || sl >= eq) continue;
    const proto = sPart.slice(0, sl).trim().toLowerCase();
    const port = sPart.slice(sl + 1, eq).trim();
    const name = sPart.slice(eq + 1).trim();
    rows.push({ proto: proto === 'udp' ? 'udp' : 'tcp', port, name });
  }
  return rows;
}

function renderRulesEditor(rows) {
  const box = $('sRulesList');
  box.replaceChildren();
  if (!rows.length) {
    box.append(h('div', { class: 'rules-empty' }, t('settings.rulesEmpty')));
    return;
  }
  rows.forEach((row, idx) => {
    const protoSel = h('select', {},
      h('option', { value: 'tcp', selected: row.proto !== 'udp' ? 'selected' : null }, 'tcp'),
      h('option', { value: 'udp', selected: row.proto === 'udp' ? 'selected' : null }, 'udp'),
    );
    protoSel.value = row.proto === 'udp' ? 'udp' : 'tcp';
    protoSel.addEventListener('change', () => { row.proto = protoSel.value; });

    const portIn = h('input', {
      type: 'number',
      min: '1',
      max: '65535',
      placeholder: t('settings.rulePortPlaceholder'),
      value: String(row.port || ''),
    });
    portIn.addEventListener('input', () => { row.port = portIn.value.trim(); });

    const nameIn = h('input', {
      type: 'text',
      placeholder: t('settings.ruleNamePlaceholder'),
      value: row.name || '',
      'data-rule-name': idx,
    });
    nameIn.addEventListener('input', () => { row.name = nameIn.value; });

    const rmBtn = h('button', {
      type: 'button',
      class: 'icon-btn sm',
      'aria-label': t('settings.ruleRemoveAria'),
      onclick: () => {
        rows.splice(idx, 1);
        renderRulesEditor(rows);
      },
    }, '×');

    box.append(h('div', { class: 'rule-row' },
      protoSel,
      portIn,
      h('span', { class: 'rule-eq' }, '='),
      nameIn,
      rmBtn,
    ));
  });
}

function setSettingsModeUI(mode) {
  for (const b of document.querySelectorAll('#sModeGroup .mode-opt')) {
    b.setAttribute('aria-checked', String(b.dataset.mode === mode));
  }
}

async function openSettingsModal(prefillPort = null) {
  $('sErr').hidden = true;
  $('settingsBackdrop').hidden = false;
  $('settingsModal').hidden = false;
  state.settingsOpen = true;

  let payload = null;
  try {
    payload = await getJSON('api/settings');
  } catch (e) {
    if (e instanceof AuthError) return;
    const fallback = state.meta?.settings || {
      quota_gb: 0, quota_unit: 'gb', quota_mode: state.billing?.mode || 'sum', reset_day: 1, rules: '',
    };
    payload = { settings: fallback, defaults: fallback, customized: false };
  }

  const cur = payload.settings;
  const rows = parseRulesString(cur.rules);
  let focusRowIdx = -1;
  if (prefillPort) {
    const pStr = String(prefillPort.port);
    const pr = prefillPort.proto === 'udp' ? 'udp' : 'tcp';
    const existing = rows.findIndex((r) => r.proto === pr && String(r.port) === pStr);
    if (existing >= 0) {
      focusRowIdx = existing;
    } else {
      rows.push({ proto: pr, port: pStr, name: '' });
      focusRowIdx = rows.length - 1;
    }
  }

  state.settingsData = {
    mode: cur.quota_mode || 'sum',
    rows,
    customized: Boolean(payload.customized),
  };

  $('sQuota').value = cur.quota_gb > 0 ? String(cur.quota_gb) : '0';
  $('sQuotaUnit').value = cur.quota_unit === 'gib' ? 'gib' : 'gb';
  $('sResetDay').value = String(cur.reset_day || 1);
  $('sResetBtn').disabled = !payload.customized;
  setSettingsModeUI(state.settingsData.mode);
  renderRulesEditor(rows);

  requestAnimationFrame(() => {
    if (focusRowIdx >= 0) {
      const target = $('sRulesList').querySelector(`input[data-rule-name="${focusRowIdx}"]`);
      target?.focus();
    } else {
      $('sQuota').focus();
    }
  });
}

function closeSettingsModal() {
  state.settingsOpen = false;
  $('settingsModal').hidden = true;
  $('settingsBackdrop').hidden = true;
}

async function submitSettings(reset = false) {
  const errBox = $('sErr');
  errBox.hidden = true;
  const saveBtn = $('sSaveBtn');
  const resetBtn = $('sResetBtn');

  let body;
  if (reset) {
    body = { reset: true };
  } else {
    const quotaGB = parseFloat($('sQuota').value || '0');
    const quotaUnit = $('sQuotaUnit').value === 'gib' ? 'gib' : 'gb';
    const resetDay = parseInt($('sResetDay').value || '1', 10);
    const mode = state.settingsData?.mode || 'sum';
    const rows = state.settingsData?.rows || [];
    const ruleParts = [];
    for (const r of rows) {
      const portNum = parseInt(String(r.port || '').trim(), 10);
      const name = String(r.name || '').trim();
      if (!r.port && !name) continue;
      if (!portNum || portNum < 1 || portNum > 65535 || !name || name.includes(',') || name.includes('=')) {
        errBox.textContent = t('settings.badRule');
        errBox.hidden = false;
        return;
      }
      ruleParts.push(`${r.proto === 'udp' ? 'udp' : 'tcp'}/${portNum}=${name}`);
    }
    body = {
      quota_gb: isFinite(quotaGB) && quotaGB >= 0 ? quotaGB : 0,
      quota_unit: quotaUnit,
      quota_mode: mode,
      reset_day: Math.max(1, Math.min(28, isFinite(resetDay) ? resetDay : 1)),
      rules: ruleParts.join(','),
    };
  }

  saveBtn.disabled = true;
  resetBtn.disabled = true;
  try {
    const r = await fetch('api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (r.status === 401) {
      closeSettingsModal();
      showLogin();
      return;
    }
    const res = await r.json().catch(() => ({}));
    if (!r.ok) {
      errBox.textContent = res.error || `HTTP ${r.status}`;
      errBox.hidden = false;
      return;
    }
    // Sync display byte unit if user explicitly configured GiB quota!
    if (!reset && body.quota_gb > 0) {
      const wantBase = body.quota_unit === 'gib' ? 1024 : 1000;
      if (state.byteBase !== wantBase) {
        state.byteBase = wantBase;
        try { localStorage.setItem(BYTE_BASE_KEY, String(wantBase)); } catch {}
        updateUnitButtons();
      }
    }
    closeSettingsModal();
    showToast(t(reset ? 'settings.resetDone' : 'settings.saved'));
    state.billing = null;
    await loadAll();
  } catch (err) {
    errBox.textContent = err.message;
    errBox.hidden = false;
  } finally {
    saveBtn.disabled = false;
    resetBtn.disabled = false;
  }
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
  closeSettingsModal();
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
        if (state.selected) openDetail(state.selected, true);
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
    const nowSec = Math.floor(Date.now() / 1000);
    $('cto').value = toLocalInputVal(nowSec);
    $('cfrom').value = toLocalInputVal(nowSec - 2 * 86400);
  }
  positionSegThumb(instant);
}

function setRange(r, shouldLoad = true) {
  state.zoomStack = [];
  updateZoomButtons();
  applyRangeUI(r, false);
  syncHash();
  if (shouldLoad && !state.loggedOut) loadAll();
}

for (const b of document.querySelectorAll('#ranges button')) {
  b.setAttribute('role', 'radio');
  b.addEventListener('click', () => setRange(b.dataset.r, true));
}
$('capply').addEventListener('click', () => {
  computeRange();
  syncHash();
  loadAll();
});
$('zoomBackBtn').addEventListener('click', zoomBack);
$('chartZoomOut').addEventListener('click', zoomBack);
$('byteUnitBtn').addEventListener('click', toggleByteBase);
$('rateUnitBtn').addEventListener('click', toggleRateMode);
$('refreshBtn').addEventListener('click', () => { loadAll(); loadLive(); });
$('themeBtn').addEventListener('click', toggleTheme);
$('loginThemeBtn').addEventListener('click', toggleTheme);
$('settingsBtn').addEventListener('click', () => openSettingsModal());
$('billEditBtn').addEventListener('click', () => openSettingsModal());

$('dClose').addEventListener('click', closeDetail);
$('dPrev').addEventListener('click', () => stepDetail(-1));
$('dNext').addEventListener('click', () => stepDetail(1));
$('drawerBackdrop').addEventListener('click', closeDetail);

$('sClose').addEventListener('click', closeSettingsModal);
$('sCancelBtn').addEventListener('click', closeSettingsModal);
$('settingsBackdrop').addEventListener('click', closeSettingsModal);
$('sAddRule').addEventListener('click', () => {
  if (!state.settingsData) return;
  state.settingsData.rows.push({ proto: 'udp', port: '', name: '' });
  renderRulesEditor(state.settingsData.rows);
  const inputs = $('sRulesList').querySelectorAll('.rule-row input[type="number"]');
  inputs[inputs.length - 1]?.focus();
});
for (const b of document.querySelectorAll('#sModeGroup .mode-opt')) {
  b.addEventListener('click', () => {
    if (state.settingsData) state.settingsData.mode = b.dataset.mode;
    setSettingsModeUI(b.dataset.mode);
  });
}
$('settingsForm').addEventListener('submit', (e) => {
  e.preventDefault();
  submitSettings(false);
});
$('sResetBtn').addEventListener('click', () => submitSettings(true));

for (const b of document.querySelectorAll('#compBasis button')) {
  b.addEventListener('click', () => {
    state.compBasis = b.dataset.basis;
    renderComposition();
  });
}

for (const btn of document.querySelectorAll('#rankTabs .view-tab')) {
  btn.addEventListener('click', () => {
    const next = btn.dataset.tab;
    if (!VALID_TABS.includes(next) || state.rankTab === next) return;
    state.rankTab = next;
    syncHash();
    loadTabDataIfNeeded();
  });
}

for (const b of document.querySelectorAll('#subnetToggle button')) {
  b.addEventListener('click', () => {
    const next = b.dataset.sub === '1';
    if (state.globalSubnet === next) return;
    state.globalSubnet = next;
    state.globalRemotes = null;
    loadTabDataIfNeeded();
  });
}

for (const b of document.querySelectorAll('#portDirFilters button')) {
  b.addEventListener('click', () => {
    state.portDir = b.dataset.dir;
    renderRankSection();
  });
}

for (const b of document.querySelectorAll('#dChartTabs button')) {
  b.addEventListener('click', () => {
    state.drawerChartMode = b.dataset.mode;
    if (state.selected) renderDetailChart(state.selected);
  });
}

for (const b of document.querySelectorAll('#dSubnetToggle button')) {
  b.addEventListener('click', () => {
    const next = b.dataset.sub === '1';
    if (state.drawerSubnet === next) return;
    state.drawerSubnet = next;
    for (const x of document.querySelectorAll('#dSubnetToggle button')) {
      x.setAttribute('aria-checked', String((x.dataset.sub === '1') === next));
    }
    if (state.selected) openDetail(state.selected, true);
  });
}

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
  $('svcSearchClear').hidden = !state.search;
  renderRankSection();
});
$('svcSearchClear').addEventListener('click', () => {
  state.search = '';
  $('svcSearch').value = '';
  $('svcSearchClear').hidden = true;
  renderRankSection();
  $('svcSearch').focus();
});

document.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch' && !$('tip').hidden && !e.target.closest('.chart, .compbar')) {
    hideTip();
  }
});

const RANGE_KEYS = { '1': '1h', '2': '6h', '3': '24h', '4': '7d', '5': '30d', '6': 'month' };
document.addEventListener('keydown', (e) => {
  const tag = document.activeElement?.tagName;
  const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  if (e.key === 'Escape') {
    if (state.settingsOpen) { closeSettingsModal(); return; }
    if (state.selected) { closeDetail(); return; }
    if (typing) { document.activeElement.blur(); return; }
    hideTip();
    return;
  }
  if (state.loggedOut || state.settingsOpen || typing || e.metaKey || e.ctrlKey || e.altKey) return;

  if (state.selected && (e.key === 'ArrowUp' || e.key === 'k')) {
    e.preventDefault();
    stepDetail(-1);
    return;
  }
  if (state.selected && (e.key === 'ArrowDown' || e.key === 'j')) {
    e.preventDefault();
    stepDetail(1);
    return;
  }
  if (e.key === 'Backspace' && !state.selected && state.zoomStack.length > 0) {
    e.preventDefault();
    zoomBack();
    return;
  }
  if (RANGE_KEYS[e.key]) {
    setRange(RANGE_KEYS[e.key], true);
    return;
  }
  if (e.key === 'r' || e.key === 'R') {
    loadAll();
    loadLive();
  } else if (e.key === 't' || e.key === 'T') {
    toggleTheme();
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

// Apply initial language & unit buttons immediately before first paint.
applyStaticI18n();

// ---------- bootstrap ----------
(async function init() {
  wireSpotlights();

  const initHash = parseInitialHash();
  const initialRange = VALID_RANGES.includes(initHash.r) ? initHash.r : '24h';
  if (VALID_TABS.includes(initHash.tab)) state.rankTab = initHash.tab;
  if (initialRange === 'custom' && initHash.from > 0 && initHash.to > initHash.from) {
    state.from = initHash.from;
    state.to = initHash.to;
    $('cfrom').value = toLocalInputVal(initHash.from);
    $('cto').value = toLocalInputVal(initHash.to);
  }
  if (initHash.svc) state.selected = initHash.svc;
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
  await loadAll();
  startLiveLoop();
})();

setInterval(() => {
  if (state.range !== 'custom' && !document.hidden && !state.loggedOut && !state.settingsOpen) {
    loadAll();
  }
}, 30000);
