<div align="center">

# netwho

**谁用了我的 VPS 流量？**  
轻量级、单文件部署的 Linux VPS 按服务流量观测面板。

[![Release](https://img.shields.io/github/v/release/Tiath/netwho?style=flat-square&color=84a4b8)](https://github.com/Tiath/netwho/releases)
[![Go Version](https://img.shields.io/github/go-mod/go-version/Tiath/netwho?style=flat-square&color=8faa96)](go.mod)
[![Platform](https://img.shields.io/badge/platform-Linux%20amd64%20%7C%20arm64-8b8780?style=flat-square)](https://github.com/Tiath/netwho/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-b295a8?style=flat-square)](LICENSE)

[English](README.md) · **简体中文**

</div>

---

**netwho** 是一个纯 Go 静态编译的单文件程序（无 cgo、前端页面已内嵌），安装在 Linux VPS 上即可通过浏览器清晰查看：**哪个服务、在什么时间范围内、用了多少入站与出站流量**。

## 核心特性

- **精准服务归属**：自动按 **systemd 服务**（`nginx`、`xray`…）、**Docker 容器**（按容器名映射，短生命周期 `--rm` 复用 IP 也能准确区分）、**裸进程**、**内核 socket**（如 WireGuard）以及**转发流量**（NAT / VPN 客户端 / iptables 端口中转）归属流量。
- **多维排行与明细下钻**：支持在**服务排行**、**全局对端 IP**、**全局端口**三大视角间切换；点击服务可查看区间柱图与近 10 分钟实时曲线、实时活跃连接数、端口分布、异步反向 DNS（PTR）域名以及 `/24` · `/48` 网段聚合。
- **网卡对账与内核连接表水位**：将服务归属合计与外网网卡计数（`/proc/net/dev`）实时对账，透明展示「未归属」差额，并在探针浮层实时展示内核 `conntrack` 表容量水位（`tracked_flows / nf_conntrack_max`）。
- **计费周期、环比与在线配置**：支持按服务商计费口径（`sum` / `out` / `in` / `max`）及 `GB` / `GiB` 单位统计配额，提供时间进度对比游标、剩余日均可用额度、KPI 周期环比涨跌，并支持在网页端直接修改配额与入站端口命名规则（免重启立即生效）。
- **零外部依赖的现代面板**：手绘 SVG 图表（支持拖拽框选放大、单柱点击下钻、实时曲线服务归属悬浮提示）、`GB/GiB` 与 `Mbps/MB/s` 一键切换、**`EN | 中文`** 双语切换、浅色 / 深色双主题（Champagne Slate × 莫兰迪点缀色）与全套键盘快捷键（`1–6` 范围、`R` 刷新、`/` 搜索、`↑/↓` 抽屉巡检、`Esc` 关闭）。
- **开箱即用的安全鉴权**：默认启用网页登录（`HttpOnly` Cookie 会话），未设密码时自动随机生成；支持脚本 HTTP Basic 认证、按 IP 与全局双层防爆破锁定，以及 `-no-auth` 本机监听时的防 DNS rebinding `Host` 校验。
- **轻量 SQLite 持久化**：WAL 模式落盘，数据保留时长均可配置（默认分钟明细 7 天、小时汇总与端口明细**永久保留**、对端 IP 明细 90 天）。

## 快速开始

### 方式一：从 GitHub Releases 安装（推荐）

从 [Releases](https://github.com/Tiath/netwho/releases) 下载对应架构（`amd64` 或 `arm64`）的压缩包（内含二进制、`install.sh` 与 `netwho.service`），解压后以 `root` 身份执行安装脚本：

```bash
# 按需替换为最新版本号及架构（amd64 / arm64）
VERSION=v0.3.0
ARCH=amd64

curl -LO "https://github.com/Tiath/netwho/releases/download/${VERSION}/netwho-${VERSION}-linux-${ARCH}.tar.gz"
tar -xzf "netwho-${VERSION}-linux-${ARCH}.tar.gz"
cd "netwho-${VERSION}-linux-${ARCH}"
sudo ./install.sh
```

安装脚本会自动部署 `/usr/local/bin/netwho`、生成 `/etc/default/netwho` 配置文件，并启用 `netwho.service` systemd 服务。

### 方式二：源码交叉编译安装

```bash
make linux                           # 生成静态二进制 dist/netwho-linux-amd64 与 dist/netwho-linux-arm64（无 cgo）
scp dist/netwho-linux-amd64 deploy/* root@your-vps:/root/netwho/
ssh root@your-vps 'cd /root/netwho && ./install.sh'
```

### 本地试用（Demo 模式，支持任意系统）

无需 root 权限或 Linux 内核，可在 macOS / Linux / Windows 本地体验完整面板：

```bash
make demo        # 自动模拟 30 天流量数据并监听 http://127.0.0.1:8090
```

demo 模式下启动日志会直接打印临时登录密码。

### 访问面板

默认仅监听 `127.0.0.1:8090`，推荐通过 SSH 隧道安全访问：

```bash
ssh -L 8090:127.0.0.1:8090 root@your-vps
# 随后在浏览器打开 http://127.0.0.1:8090
```

如需对外开放，可编辑 `/etc/default/netwho` 修改为 `-listen 0.0.0.0:8090` 并执行 `systemctl restart netwho`（强烈建议前置 HTTPS 反向代理）。

## 登录与安全

面板默认开启鉴权（网页表单登录，基于内存 `HttpOnly` Cookie 会话，默认有效期 7 天）：

- **用户名**：默认为 `admin`，可通过 `-user` 或环境变量 `NETWHO_USER` 修改。
- **密码**：可通过 `-password` 或环境变量 `NETWHO_PASSWORD` 指定；**均未设置时自动随机生成**并保存至 `/var/lib/netwho/password`（权限 `0600`，不会打印到日志）。通过 `cat /var/lib/netwho/password` 查看，删掉该文件并重启即可重新生成。
- **防爆破锁定**：
  - **按 IP 锁定**：同一 IP（IPv6 按 `/64` 合并）在 15 分钟内失败 10 次（网页登录与 Basic 认证合计）锁定 5 分钟。经本机反代访问时按反代追加的 `X-Forwarded-For` 最后一跳区分来源 IP；若反代未传该头则共享计数，重启程序可立即解除锁定。
  - **全局上限**：所有来源合计每分钟失败达到 30 次时，该分钟内暂停密码校验（不影响已登录会话），防止通过轮换 IP 或伪造 `X-Forwarded-For` 绕过锁定。
- **会话管理**：会话仅存内存，重启程序或修改密码重启后需重新登录。
- **脚本访问 API**：可直接使用 HTTP Basic 认证：
  ```bash
  curl -u admin:<密码> http://127.0.0.1:8090/api/summary
  ```
- **HTTPS 反代配置**：反代需透传 `X-Forwarded-Proto: https`，会话 Cookie 才会附带 `Secure` 标记。

> **关闭登录（`-no-auth`）**  
> 仅适用于前置已有统一鉴权的反代场景（如 Cloudflare Access、带 Basic Auth 的 nginx / Caddy）。开启 `-no-auth` 且仅监听本机时，面板仍强制校验请求 `Host` 为 `localhost` / `127.0.0.1` / `[::1]` 以防 DNS rebinding，反代需将 `Host` 改写为上游地址（nginx 使用 `proxy_set_header Host $proxy_host;`，Caddy 使用 `header_up Host {upstream_hostport}`），否则返回 `403`；若同时对外监听，任何可访问端口的人都能直接查看面板，启动日志会给出警告。

## 配置参数

可通过命令行参数传入，或在 `/etc/default/netwho` 的 `NETWHO_ARGS` 中配置（修改后执行 `systemctl restart netwho` 生效）：

| 参数 / 环境变量 | 默认值 | 说明 |
|---|---|---|
| `-listen` | `127.0.0.1:8090` | HTTP 监听地址 |
| `-data` | `/var/lib/netwho` | 数据目录，存放 `netwho.db` 与随机生成的 `password`（`-demo` 模式默认 `./data-demo`） |
| `-user` / `NETWHO_USER` | `admin` | 登录用户名 |
| `-password` / `NETWHO_PASSWORD` | *（空）* | 登录密码；为空时自动随机生成到 `<data>/password` |
| `-no-auth` | `false` | 关闭登录鉴权（详见[登录与安全](#登录与安全)） |
| `-session-ttl` | `168h` | 登录会话有效期 |
| `-interval` | `3s` | 流量采集间隔 |
| `-iface` | *（自动）* | 计入总量的外网网卡，逗号分隔（默认取含默认路由的网卡） |
| `-rules` | *（空）* | 为本机入站服务端口命名，如 `udp/51820=wireguard,tcp/8443=api` |
| `-quota-gb` | `0` | 服务商月流量配额（GB，`0` 表示不启用配额条） |
| `-quota-mode` | `sum` | 计费统计口径：`sum`（入+出）、`out`（仅出站）、`in`（仅入站）、`max`（入出取大） |
| `-reset-day` | `1` | 计费周期每月重置日（`1`–`28`） |
| `-retention-minute` | `168h` | 分钟级明细保留时长（`0` = 永久） |
| `-retention-hour` | `0` | 小时汇总与端口明细保留时长（`0` = 永久） |
| `-retention-remote` | `2160h` | 对端 IP 明细保留时长（`0` = 永久） |
| `-top-ports` / `-top-remotes` | `30` / `50` | 每小时每个服务保留的端口 / 对端 IP 数，其余合并为「其他」。写入阶段另设每服务每小时硬上限 `max(20×N, 1000)` 端口 / `max(20×N, 2000)` 对端 IP，防止端口扫描或伪造源 IP 洪水打爆内存与磁盘 |
| `-ensure-conntrack` | `true` | 自动加载 `nf_conntrack`、开启 `nf_conntrack_acct`，并添加仅计数不过滤的 nft 表 `inet netwho` 确保连接被跟踪（程序退出时自动清理） |
| `-docker-sock` | `/var/run/docker.sock` | Docker Engine API Unix Socket 路径 |
| `-demo` | `false` | 启用模拟流量模式（支持任意操作系统） |
| `-version` | `false` | 输出版本号并退出 |

## 工作原理

| 数据 | 来源 | 说明 |
|---|---|---|
| 每条连接的字节数 | 内核 conntrack（`nf_conntrack_acct`） | 内核级逐连接计数，CPU 开销极低；定时 dump 获取活跃连接增量，配合 netlink `DESTROY` 事件补齐连接关闭前的最终字节，短连接不丢失。 |
| 连接 → 服务归属 | `/proc/net/{tcp,udp}*` → inode → `/proc/<pid>/fd` → `/proc/<pid>/cgroup` | 通过 cgroup 直接识别 systemd 单元（`*.service`）和 Docker 容器 ID；在连接 `NEW` 事件到达时即时解析，确保 socket 仍存活。 |
| Docker 容器映射 | Docker Engine API + `/events` 事件流 | 按容器 IP / ID 映射为可读容器名；容器退出后 IP 被新容器复用也能清晰区分。 |
| 外网网卡总量 | `/proc/net/dev` | 默认路由所在网卡计入外网总量，`docker0`、`wg0` 等内部虚拟网卡仅作参考展示。 |

**方向与转发判定**：基于 conntrack 的原始 / 回复双向元组，准确区分外部访问本机服务（入站）、本机进程主动外连（出站）、DNAT 到容器、iptables 端口中转（流量进出外网网卡各一次，双向均计入）以及 NAT/VPN 转发。本机回环及主机↔容器内部流量不计入外网总量。

### 实测验证场景（Linux 6.8，conntrack + Docker）

| 测试场景 | 实际传输量 | `netwho` 面板归属 |
|---|---|---|
| 终端直接运行 `curl` 下载 | 50 MB | `curl`（进程）50.59 MB |
| `systemd-run --unit=bwtest-dl curl …` | 30 MB | `bwtest-dl`（systemd）30.38 MB |
| `curl` 上传 | 16.46 MB | `curl` 出站 16.62 MB |
| 3 个依次运行的 `docker run --rm` 容器（复用同一 IP） | 10 / 20 / 30 MB | `dl-rm1` / `dl-rm2` / `dl-rm3` 分别 10.13 / 20.22 / 30.32 MB |
| 外部客户端访问 systemd 服务 | 40 MB | `bwtest-web` 出站 40.06 MB，端口 `tcp/8000` 入 |
| 外部客户端访问 Docker `-p 8081:8080` | 25 MB | `bw-httpd`（Docker）出站 25.05 MB，端口 `tcp/8081` 入 |
| iptables DNAT 端口中转 | 15 MB | `端口中转 tcp/9000 → …` 入 15.04 MB / 出 15.04 MB |

服务归属合计通常占外网网卡总量的 **96–100%**，其余约 2–5% 差额为以太网 L2 帧头、ARP 等非 IP 层开销（conntrack 统计的是 IP 层字节）。

## 数据存储

- **数据库路径**：`/var/lib/netwho/netwho.db`（SQLite WAL 模式），直接拷贝文件或使用 `sqlite3 netwho.db ".backup backup.db"` 即可备份。
- **核心表结构**：`svc_min` / `svc_hour`（服务每分钟 / 每小时入出字节）、`nic_min` / `nic_hour`（网卡计数）、`port_hour`（服务 × 端口 × 方向）、`remote_hour`（服务 × 对端 IP，每小时压缩保留 Top N，其余归入 `(其他)`）。
- **写入机制**：内存中按分钟聚合，每 10 秒增量刷盘一次，进程正常退出前会落盘所有缓冲数据。
- **资源占用**：小时级历史数据每年约数十 MB；systemd 服务默认配置 `Nice=10` 与 `MemoryMax=256M`。

## 已知限制

- 需以 **root** 权限运行于 **Linux** 系统（读取 conntrack 及全部进程 fd），适用于 KVM / 独立内核 VPS；OpenVZ / LXC 容器型 VPS 通常无法使用内核 conntrack。
- 命中 `NOTRACK` 规则的流量不会经过 conntrack，会归入「未归属」。
- 程序未运行期间产生的流量无法按服务归属（重启时以当前计数为基线，2 分钟内的快速重启会保留网卡总计数连续性）。
- 端口与对端 IP 明细按小时分桶存储，选择极短时间范围时会包含当前整点起始的数据。
- 首次开启 `nf_conntrack_acct` 之前已建立的长连接没有字节计数（如旧的 WireGuard 握手、长连 SSH），需待重连后开始计入服务，期间计入「未归属」。
- 无进程监听端口上的入站探测/扫描流量统一归入「未识别 (入站)」，可在明细抽屉中查看具体端口。
- 尚未在真实环境充分验证：纯 IPv6 环境、老版本 cgroup v1、`--network host` 模式容器、`docker-proxy` 用户态转发以及部分内核态 WireGuard 场景（如未自动识别，可用 `-rules udp/51820=wireguard` 命名）。

## 开发与发布

```bash
go test ./...     # 运行单元测试
make vet          # 执行本机及 GOOS=linux 静态检查
make build        # 编译本地可执行文件至 dist/netwho
make linux        # 交叉编译 linux-amd64 / linux-arm64 静态二进制
```

推送版本标签（如 `git tag v0.3.0 && git push origin v0.3.0`）会自动触发 [release 工作流](.github/workflows/release.yml)，完成 `go vet` 与单元测试、跨架构编译、生成 `SHA256SUMS` 并发布 GitHub Release。

## 开源授权

本项目基于 [MIT License](LICENSE) 开源授权。  
Copyright © 2026 Tiath.
