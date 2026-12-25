# M5 验收记录 — Tauri 打包、配置持久化、首启引导与端到端冒烟

日期：2026-12-25 ｜ 提交范围：M1 `42cff29` · M2 `fd983c1` · M3 `c6a5336` · M3.5 `ec9cbb2` · M4 `7e62ac4` · M5 见 `git log`

## 1. 本阶段目标

把 GrassSky 从"浏览器里能跑"收尾成"可安装、可持久、可自动化验收"的完整交付物：

- `src-tauri/` 完整 Tauri 2 配置（窗口、CSP、最小权限、图标）与三平台打包流水线（Windows NSIS / macOS dmg / Linux deb）；
- 用户配置持久化（`localStorage`，带版本与逐字段校验钳制）；
- 首次启动引导（按键说明 + 初始画质选择）；
- 端到端冒烟脚本 `scripts/smoke-e2e.mjs`（`pnpm test:e2e`）：自起 vite + 无头 Chromium，走完"引导 → 开始 → 设置页 → 调试面板"全流程并截图；
- README 完整化与本验收记录。

## 2. 设计摘要

| 模块 | 职责 | 要点 |
|------|------|------|
| `src/core/storage.ts` | 配置读写 | 键 `grasssky.settings.v1`，`version: 1`；`sanitizeSettings` 对每个字段做类型检查、枚举校验、范围钳制（FOV 50–110、视距 500–6000、灵敏度 0.5–4、时间倍率 0.1–100、晃动 0–2、风 0–2.5、草密度 0.2–2）；坏 JSON / 旧版本 / 存储抛错 → 回退默认；`StorageLike` 可注入便于 Node 单测 |
| `src/app/settings-bindings.ts` | 装配胶水 | `mountAppSettings`（设置页依赖打包）、`createPersister`（250 ms 防抖，`immediate` 用于 `beforeunload` 强制落盘）、`maybeShowFirstRun` |
| `src/app/onboarding.ts` | 首启引导 | 拟物半透明卡片：按键表（WASD / 鼠标 / Shift / 空格 / Esc / F3）、画质按钮组（低/中/高/超高）、当前后端与环境标签、"开始漫游"；关闭时写 `grasssky.onboarding.v1 = seen`；`Enter` 等同开始 |
| `src/app/panel-info.ts` | 面板状态打包 | `buildPanelInit` / `buildPanelInfo`：把各系统运行态汇总为调试面板状态，`main.ts` 保持 < 400 行 |
| `src/world/terrain/tiles.ts` | **LOD 修复** | 细分策略由"深度优先"改为"屏幕空间误差（`spacing / max(距离,1)`）最大优先"的最大堆 best-first；视距外子瓦片入堆前即丢弃；修复 48 瓦片预算下 4096 m 根瓦片（64 m 间距）贴脸渲染成"巨型石墙"的问题 |
| `src-tauri/` | 桌面壳 | `tauri.conf.json`：productName `GrassSky`、1280×800（最小 960×600）、CSP（仅 `'self'` 脚本，样式允许内联、`connect-src ipc:`）、`frontendDist ../dist`、`devUrl http://localhost:5173`；`capabilities/default.json` 仅 `core:default`；`lib.rs` 暴露 `shell_info` 命令；`icons/` 含 PNG 32/128/256/512 + `icon.ico`（16–256 多尺寸）+ `icon.icns`（128–1024） |
| `.github/workflows/build.yml` | CI | `web`（typecheck → test → build → 上传 dist）、`e2e`（有 Chrome 时跑 `pnpm test:e2e` 并上传截图）、`tauri` 矩阵（windows-latest/NSIS、macos-latest/dmg、ubuntu-22.04/deb，装 WebKitGTK 4.1 依赖、Rust stable + 缓存、上传安装包） |
| `scripts/smoke-e2e.mjs` | e2e 冒烟 | 零依赖（Node 22 内置 fetch/WebSocket）：自动发现 Chrome/Chromium、临时用户目录、CDP 驱动；11 项断言；截图存 `docs/acceptance/screens/` |

## 3. 文件清单（M5 新增 / 修改）

新增：

```
src/core/storage.ts
src/app/onboarding.ts
src/app/panel-info.ts
src/app/settings-bindings.ts（M4 新增，M5 扩展 persister / first-run）
src-tauri/Cargo.toml
src-tauri/build.rs
src-tauri/src/main.rs
src-tauri/src/lib.rs
src-tauri/tauri.conf.json
src-tauri/capabilities/default.json
src-tauri/icons/{32x32.png,128x128.png,128x128@2x.png,icon.png,icon.ico,icon.icns}
scripts/smoke-e2e.mjs
tests/storage.test.ts
public/favicon.png
.github/workflows/build.yml
docs/acceptance/M5-acceptance.md
docs/acceptance/screens/m5-e2e-{onboarding,scene,settings,panel}.jpg
```

修改：

```
src/main.ts            接入持久化（启动恢复 + 防抖写回 + beforeunload 落盘）、首启引导、面板状态打包；389 行
src/world/terrain/tiles.ts   屏幕误差优先 LOD（见 §2）
tests/tiles.test.ts    新增回归用例"预算紧张时相机附近不会残留巨型粗瓦片"
src/debug/panel.css    新增 .gs-onboarding* 样式
package.json           version 0.5.0；新增 tauri / tauri:dev / tauri:build / test:e2e 脚本
index.html             description / theme-color / favicon
README.md              完整化
```

## 4. 关键实现说明

### 4.1 持久化数据流

```
启动：loadSettings() → sanitizeSettings() → 逐字段钳制 → 直接作为初始值
      （quality → QualityController 初始档；viewDistance → TerrainStreamer.setLimits；fov/sensitivity/feelPreset/headBob/timeScale/clouds/fog/wind/grass 同步注入）
修改：任意设置项 → sync(partial) → ①设置页控件同步 ②persist() 250ms 防抖 → saveSettings(读最新运行态)
卸载：beforeunload → persist(true) 立即落盘
```

恢复视距：若保存的 `viewDistance` 与档位默认值不同，初始化时用 `qc.setViewDistance(store.viewDistance)` 覆盖；切换档位时视距回到该档默认值并写回。

### 4.2 首启引导

`!loadOnboardingSeen() || ?onboarding=1` 时显示；选择档位后 `qc.autoDegradeAllowed = true; qc.apply(id, 'manual')`（引导选档保留自动降档兜底）；`close()` 先写 `seen` 再回调，因此刷新后不再出现。

### 4.3 LOD 修复（M5 期间发现）

现象：中档（视距 2800 m，48 瓦片）在出生点朝向西北约 900 m 处出现一面约 40 m 高的灰色"石墙"。

根因：旧 `select()` 深度优先遍历，相机所在根瓦片（0/0/0）子树耗尽预算后，紧邻相机的对角根瓦片 `0/-1/-1`（AABB 距离仅 120 m）未细分直接作为叶子渲染，4096 m 瓦片按 64 m 间距采样 → 327 m 高的山体只剩 ~6 个巨型三角面。高档在瓦片建完后同样受影响（M4 截图时该瓦片仍在构建队列中，未暴露）。

修复：堆顶始终取"顶点间距 / 距离"最大的叶子拆分（误差度量与 0.35×边长 的细分阈值同量纲，阈值判定不变）；视距外子瓦片入堆前丢弃；拆分预算 `已定叶子 + 堆内候选 + 4 ≤ maxTiles`。修复后各档位覆盖山体的瓦片间距均为 8 m，相机处 1 m；新增回归测试锁定"< 500 m 内 spacing ≤ 16 m、level 0 仅在 > 2000 m 外"。

## 5. 运行与验证

### 5.1 静态检查与单测

```
$ pnpm typecheck   → tsc --noEmit 通过（0 错误）
$ pnpm test        → 15 个测试文件 / 96 个用例全部通过
$ pnpm build       → 成功；dist/index.html 0.8 kB、CSS 11.3 kB、JS 900 kB（gzip 250 kB）
```

单测文件：height / tiles / loop / pool / collision / spawn / scatter / wind / grass-schedule / time / solar / environment / water / stats / storage + 其余。`storage.test.ts` 8 用例覆盖：默认值、roundtrip、越界钳制、非法枚举回退、坏 JSON/旧版本、存储抛错、`withSettings`、引导标记。

### 5.2 端到端冒烟（`pnpm test:e2e`）

环境：Ubuntu 22.04 无 GPU，Chromium 146 无头 + SwiftShader WebGL2（软件渲染约 4 FPS），vite 5199。

```
[e2e] PASS 启动进入可玩状态（boot 层已移除）
[e2e] PASS 无启动错误层
[e2e] PASS 画布已创建且非零尺寸 — {"w":1280,"h":720}
[e2e] PASS HUD 已挂载
[e2e] PASS 首次启动显示引导页
[e2e] PASS 引导开始后关闭并写入已看过标记
[e2e] PASS 初始画质写入持久化配置（medium） — medium
[e2e] PASS Esc 打开拟物设置页
[e2e] PASS 再次 Esc 关闭设置页
[e2e] PASS F3 打开调试面板并含关键读数
[e2e] PASS 无未捕获异常 / console.error
[e2e] 结果：11/11 通过
```

另以独立 CDP 脚本验证：刷新后不再弹引导、`grasssky.settings.v1` 恢复 `quality: medium / viewDistance: 2800`、设置页显示中档与 2.8 km；清空 `localStorage` 后首启引导重新出现。

截图存档：

| 文件 | 内容 |
|------|------|
| `docs/acceptance/screens/m5-e2e-onboarding.jpg` | 首启引导（按键表 + 画质选择 + 后端提示） |
| `docs/acceptance/screens/m5-e2e-scene.jpg` | 选择中档后开始漫游的清晨场景（云、草海、湖面、山体） |
| `docs/acceptance/screens/m5-e2e-settings.jpg` | Esc 拟物设置页 |
| `docs/acceptance/screens/m5-e2e-panel.jpg` | F3 调试面板 |

### 5.3 Tauri 配置校验

```
$ pnpm tauri info      → 配置被 CLI 2.13.1 正常解析（CSP、frontendDist 均识别）
  ✔ rustc 1.100.1 / cargo 1.100.1 / node 22.24 / pnpm 11.7.0 / rsvg2 2.52.5
  ✘ webkit2gtk-4.1: not installed   ← 本机缺系统库，无法本机打包 Linux 安装包
```

本机（云主机）**未执行** `pnpm tauri build`：Ubuntu 22.04 软件源无 `libwebkit2gtk-4.1-dev`，也无 GPU 运行 WebKitGTK。三平台打包交由 `.github/workflows/build.yml` 在 GitHub Actions 上执行。

### 5.4 GitHub Actions 首次运行（提交 `c6a3c09` → run 51762948885，后续重跑同 run）

| Job | 结果 | 产物 / 说明 |
|-----|------|-------------|
| Web · 类型检查 / 单测 / 构建 | ✅ success（约 1 min） | `grasssky-web-dist` 280 KB（gzip 后） |
| 浏览器冒烟（CDP，无头 Chromium） | ✅ success（约 1 min） | runner 自带 Chrome + 软件渲染，`pnpm test:e2e` 11/11 通过；上传 `grasssky-e2e-screens` 245 KB |
| Tauri 打包 · Windows (NSIS) | ✅ success（约 3 分 55 秒） | `grasssky-windows` 3.17 MB（NSIS 安装包） |
| Tauri 打包 · Linux (deb) | ✅ success（约 2 分 46 秒） | `grasssky-linux` 5.75 MB（deb 安装包） |
| Tauri 打包 · macOS (dmg) | ⏳ 排队（首次运行在队列等待 15 分钟未分配到 `macos-latest` 运行器被 GitHub 取消；重跑后仍在排队） | 需在 macOS runner 可用时重跑 `gh run rerun <run-id>` 或本地 `pnpm tauri build` |

> 结论：Tauri 2 壳在 Windows 与 Linux 上已由 CI 证明可编译出安装包；macOS 仅受 GitHub 托管 runner 排队影响，尚未产出 dmg。

### 5.5 验收对照（M0 §M5）

| # | 验收项 | 结果 | 说明 |
|---|--------|------|------|
| 1 | 至少一个平台完成安装 → 启动 → 可玩；另两平台打包产物生成 | ⚠ 部分完成 | CI 已产出 Windows NSIS（3.17 MB）与 Linux deb（5.75 MB）安装包；macOS dmg 因 runner 排队未生成；"安装 → 启动 → 可玩"需在有 GPU 的实机确认（本机无 GPU/WebKitGTK） |
| 2 | 不支持 WebGPU 自动回退 WebGL2 并在日志/面板标明 | ✅ | 本机无 `navigator.gpu`，自动回退 WebGL2，日志 `渲染后端就绪：webgl2（…SwiftShader…）`、面板"渲染后端 webgl2 · …"、引导页后端行、软件渲染 Toast |
| 3 | 档位切换无需重启 | ✅ | 中/高/低档 e2e 与 M4 冒烟热切换验证；首启引导、设置页、F3 面板三处入口 |
| 4 | 启动到可玩 ≤ 5 s；安装包体积记录 | ⚠ 启动耗时未测 / 体积已记录 | 安装包：Windows NSIS 3.17 MB、Linux deb 5.75 MB、Web dist 280 KB（gzip）；本机 SwiftShader 4 FPS 无法代表真机启动耗时，需实机 GPU 验证 |
| 5 | 断网运行正常；无 GPU 环境提示不白屏 | ✅（无 GPU 部分）/ 离线待真机 | 页面零外部网络请求；SwiftShader 下正常渲染并 Toast 提示"检测到软件渲染…" |

## 6. 已知限制与下一步

1. **Tauri 安装包实机运行未验证**：云主机无 `libwebkit2gtk-4.1-dev`、无 GPU；CI 已成功产出 Windows NSIS 与 Linux deb 安装包（macOS dmg 因 runner 排队取消，需重跑）。后续在 Windows 主力机安装 NSIS 包完成"安装 → 启动 → 可玩"与启动耗时、WebGPU 路径验证，并在 macOS runner 可用时重跑 workflow 取得 dmg。
2. **VM 仅有 SwiftShader 软件 WebGL2（约 4 FPS）**：无法在真机验证 WebGPU 路径、帧率上限、自动降档从超高草密度触发（单帧即 ~250 ms，逻辑已在 `stats.test.ts` 单测覆盖，M4 冒烟已验证 P95 触发与冷却）。
3. **中档跨 LOD 接缝**：约 900 m 外 327 m 高山在 16 m/8 m 采样交界处可见裙边断面（高档/超高档 8 m 采样下不明显）；后续可把"子瓦片与邻居层级差 ≤ 1"作为约束或在裙边使用邻瓦片高度采样。
4. **M3 可选流星未实现**：其余星空要素（星等/闪烁、银河、尘带、月相与光晕）已完成。
5. **Tauri 壳日志文件**：目前日志保存在内存环形缓冲（`exportLogsText` / 设置页"导出日志"下载 `.txt`）；写入磁盘需引入 `tauri-plugin-log`，留待真机验证阶段决定。