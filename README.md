# netwho — 谁用了我的 VPS 流量？按服务统计的流量面板

一个 Go 单文件程序（前端已内嵌），装在 VPS 上，用网页看：**哪个服务、在什么时间范围内、用了多少入站 / 出站流量**。

- 按服务归属：systemd 服务（`nginx`、`xray`…）、Docker 容器（按容器名）、裸进程（按进程名）、内核 socket（WireGuard）、转发流量（NAT / VPN 客户端 / iptables 端口中转）
- 每个服务下钻：端口（入站看本机端口，出站看目标端口）、Top 对端 IP、时间曲线
- 网卡实测总量对账：显示「未归属」差额，面板数据可以和服务商账单对得上
- 计费周期用量、配额进度、月底预测
- 登录鉴权：账号密码可用参数指定，未指定时随机生成；也可用 `-no-auth` 关闭登录
- 数据持久化到 SQLite：分钟明细默认保留 7 天，小时汇总 / 端口明细默认**永久保留**，对端 IP 明细保留 90 天（都可配置）

## 原理

| 数据 | 来源 | 说明 |
|---|---|---|
| 每条连接的字节数 | 内核 conntrack（`nf_conntrack_acct`） | 内核逐连接计数，开销很小。定时 dump 拿增量；连接结束时的 DESTROY 事件补上最后的字节，短连接不丢 |
| 连接 → 服务 | `/proc/net/{tcp,udp}*` → socket inode → `/proc/<pid>/fd` → `/proc/<pid>/cgroup` | cgroup 直接给出 `xxx.service` 或 Docker 容器 ID；连接 NEW 事件到达时立刻解析，此时 socket 还在 |
| Docker 容器 | Docker Engine API + 事件流 | 按容器 IP / 容器 ID 映射成容器名；容器退出后 IP 被新容器复用，也能分清 |
| 网卡总量 | `/proc/net/dev` | 默认路由所在网卡计为外网总量 |

方向判断：用 conntrack 的原始 / 回复两个元组，区分「别人连我」（入站服务）、「我连别人」（出站客户端）、DNAT 到容器、端口中转（字节进出网卡各一次，两个方向都计）和 VPN/NAT 转发。本机回环、主机↔容器的内部流量不计入总量。

## 已验证的场景（Linux 6.8，conntrack + Docker）

| 场景 | 实际传输 | 面板归属 |
|---|---|---|
| 会话里直接跑 `curl` 下载 | 50 MB | `curl`（进程）50.59 MB |
| `systemd-run --unit=bwtest-dl curl …` | 30 MB | `bwtest-dl`（systemd）30.38 MB |
| `curl` 上传 | 16.46 MB | `curl` 出站 16.62 MB |
| 3 个先后运行的 `docker run --rm` 容器（复用同一 IP） | 10 / 20 / 30 MB | `dl-rm1` / `dl-rm2` / `dl-rm3` 各 10.13 / 20.22 / 30.32 MB |
| 外部访问 systemd 服务 | 40 MB | `bwtest-web` 出站 40.06 MB，端口 tcp/8000 入 |
| 外部访问 Docker 映射端口 `-p 8081:8080` | 25 MB | `bw-httpd`（Docker）出站 25.05 MB，端口 tcp/8081 入 |
| iptables DNAT 端口中转 | 15 MB | `端口中转 tcp/9000 → …` 入 15.04 / 出 15.04 MB |

服务合计约等于网卡总量的 96–100%，差额是以太网帧头、ARP 等（conntrack 按 IP 层计数）。

## 安装

```bash
make linux                           # 生成 dist/netwho-linux-amd64、dist/netwho-linux-arm64（静态编译，无 cgo）
scp dist/netwho-linux-amd64 deploy/* root@your-vps:/root/netwho/
ssh root@your-vps 'cd /root/netwho && ./install.sh'
```

也可以用 Release 里的现成包：推送 `v*` 标签（如 `git tag v0.1.0 && git push origin v0.1.0`）后，GitHub Actions 会自动编译并发布 `netwho-<版本>-linux-{amd64,arm64}.tar.gz`（含二进制、`install.sh`、`netwho.service`）和 `SHA256SUMS`。传到 VPS 解压后进目录执行 `./install.sh` 即可。

默认只监听 `127.0.0.1:8090`，用 SSH 隧道打开：

```bash
ssh -L 8090:127.0.0.1:8090 root@your-vps    # 然后浏览器打开 http://127.0.0.1:8090
```

要对外开放：在 `/etc/default/netwho` 里改成 `-listen 0.0.0.0:8090`（建议放在 HTTPS 反代后面）。

## 登录

面板始终需要登录（网页登录表单，Cookie 会话，默认 7 天有效）：

- 用户名默认 `admin`，可用 `-user` 或环境变量 `NETWHO_USER` 修改
- 密码用 `-password` 或环境变量 `NETWHO_PASSWORD` 指定；**都不设时自动随机生成**，保存在 `/var/lib/netwho/password`（不会打印到日志，用 `cat /var/lib/netwho/password` 查看）。删掉该文件并重启即重新生成
- 同一 IP 15 分钟内输错 10 次（登录表单和 Basic 认证合计）锁定 5 分钟。经本机反代访问时按反代追加的 `X-Forwarded-For` 最后一跳区分 IP；反代不传该头时所有访客共用一个计数，被锁时重启程序即可解除。另有全局上限：所有来源合计每分钟输错 30 次后，该分钟内暂停密码校验（已登录的会话不受影响），防止轮换 IP 或伪造 `X-Forwarded-For` 绕过
- 会话保存在内存中，程序重启后需要重新登录；改密码后旧会话随重启失效
- 脚本访问 API 可直接带 HTTP Basic 认证：`curl -u admin:密码 http://127.0.0.1:8090/api/summary`
- 通过 HTTPS 反代访问时，反代需传 `X-Forwarded-Proto: https`，Cookie 才会带 `Secure` 标记

**关闭登录（bypass）**：加 `-no-auth`，适合放在已有鉴权的反代（如 Cloudflare Access、带 basic auth 的 nginx）后面。此时若只监听本机，面板只接受 Host 为 `localhost` / `127.0.0.1` / `[::1]` 的请求（防 DNS rebinding），反代需把 Host 改写成上游地址（nginx 默认 `proxy_set_header Host $proxy_host` 即可；Caddy 需 `header_up Host {upstream_hostport}`），否则返回 403；若对外监听，任何能访问到端口的人都能看面板，启动日志会给出警告。

## 本地试用（任何系统）

```bash
make demo        # 模拟 30 天数据，打开 http://127.0.0.1:8090
```

demo 模式会在启动日志里直接打印登录密码（数据是模拟的）。

## 常用参数

| 参数 | 默认 | 说明 |
|---|---|---|
| `-listen` | `127.0.0.1:8090` | 监听地址 |
| `-user` / `NETWHO_USER` | `admin` | 登录用户名 |
| `-password` / `NETWHO_PASSWORD` | 空 | 登录密码；为空时随机生成到 `<data>/password` |
| `-no-auth` | `false` | 关闭登录（bypass），见上文「登录」 |
| `-session-ttl` | `168h` | 登录有效期 |
| `-interval` | `3s` | 采集间隔 |
| `-iface` | 自动 | 计入总量的外网网卡，如 `eth0` |
| `-rules` | 空 | 给本机服务端口命名（只作用于入站），如 `udp/51820=wireguard` |
| `-quota-gb` / `-quota-mode` / `-reset-day` | 0 / `sum` / 1 | 服务商月流量配额；`sum` 入+出、`out` 仅出、`in` 仅入、`max` 取大 |
| `-retention-minute` | `168h` | 分钟明细保留时长（0 = 永久） |
| `-retention-hour` | `0` | 小时汇总保留时长（0 = 永久） |
| `-retention-remote` | `2160h` | 对端 IP 明细保留时长（0 = 永久） |
| `-top-ports` / `-top-remotes` | 30 / 50 | 每小时每个服务保留的端口 / 对端 IP 数，其余合并为「其他」。另有写入时的硬上限（每服务每小时最多 max(20×N, 1000) 个端口 / max(20×N, 2000) 个对端 IP，先到先记），防止扫描或伪造源 IP 洪水撑爆内存和数据库 |
| `-ensure-conntrack` | `true` | 自动加载 nf_conntrack、开启字节计数，并添加一个只计数不过滤的 nft 表 `inet netwho`，保证连接被跟踪；程序退出时删除 |

## 数据存储

- 数据库：`/var/lib/netwho/netwho.db`（SQLite WAL），重启不丢；备份直接拷贝该文件即可（或 `sqlite3 netwho.db ".backup x.db"`）
- 表：`svc_min` / `svc_hour`（服务每分钟 / 每小时入出字节）、`nic_min` / `nic_hour`（网卡）、`port_hour`（服务 × 端口 × 方向）、`remote_hour`（服务 × 对端 IP，每小时只保留 Top 50，其余合并为「(其他)」）
- 写入：内存中按分钟累计，每 10 秒增量写入一次；程序停止时会先写完再退出
- 体积：小时级数据每年约十几万行（几十 MB 以内）

## 已知限制

- 需要 root（读 conntrack、所有进程的 fd），仅支持 Linux（KVM / 独立内核；OpenVZ/LXC 容器型 VPS 通常拿不到 conntrack）
- 被 `NOTRACK` 的流量不经过 conntrack，会落入「未归属」
- 程序未运行期间的流量只体现在网卡计数里（重启时以当前计数为基线，不会把旧字节算进来）
- 对端 IP 明细与端口明细按小时汇总，选很短的范围时会包含整点开始的数据；每小时每个服务只保留 Top 30 端口 / Top 50 对端 IP，其余合并为「其他」
- 首次开启 `nf_conntrack_acct` 之前就已建立的连接没有字节计数，要等它们重连后才会计入（例如长连的 WireGuard 握手、SSH 会话），期间这部分流量在「未归属」里
- 没有进程监听的端口上的入站流量（扫描、被拒绝的连接）统一归到「未识别 (入站)」，具体端口在下钻里看
- 尚未在真实环境验证：IPv6、cgroup v1 老系统、`--network host` 容器、docker-proxy 用户态转发、内核 WireGuard（若识别不到，可用 `-rules udp/51820=wireguard` 命名）
