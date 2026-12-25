# GrassSky

第一人称自然观赏漫游游戏：超大地形、草海与风、昼夜天空与星空、湖面、云与天气。没有战斗、没有任务，只有漫步与看风景。

![GrassSky 场景](docs/acceptance/screens/m5-e2e-scene.jpg)

> 当前状态：**M0–M5 全部完成**（M1 地形漫游 · M2 草地与风 · M3 昼夜天空星空 · M3.5 水系统 · M4 云/雾/天气/设置页/自动降档 · M5 Tauri 打包配置、持久化、首启引导、e2e 冒烟与 CI）。验收记录见 [`docs/acceptance/M5-acceptance.md`](docs/acceptance/M5-acceptance.md)。

## 特性

- **地形**：四叉树叶瓦片 LOD（根 4096 m → 最细 64 m，65×65 网格 + 裙边），按屏幕空间误差优先细分（`spacing / 距离`），预算紧张时粗瓦片只留在最远处；解析高度/法线、种子化噪声、按高度与坡度着色（草/土/岩石/岸线沙地/水下压暗）。
- **第一人称漫游**：Pointer Lock 键鼠控制，固定步长 60 Hz 逻辑 + 渲染插值；两套手感预设（`relaxed` 舒缓写实 / `snappy` 轻快利落）、轻度行走视角晃动（可调可关）、坡度限制、涉水减速、贴地碰撞、跳跃。
- **草地与风**：确定性 CPU 分布 + 分帧构建（对象池复用 `Float32Array`），InstancedBufferGeometry 草叶（约 0.4 万～45 万株随档位），TSL 顶点摆动（全局风场 + 每株相位）、距离淡出、透光色调；全局风场（方向/强度/阵风/空间变化）统一驱动草、云、水面。
- **昼夜与星空**：真实感时间系统（1 现实分钟 = 1 游戏小时，倍率 0.1×–100×、可暂停/跳转）、太阳/月亮轨迹（纬度 30.5°，赤纬随年日）、月相与照亮比例、三层哈希星点 + 银河带 + 分形噪声尘带、黄昏/夜晚色板与雾色联动。
- **水系统**：全局水位（默认 −8 m，可调）与湖/海面，按瓦片池化重建，解析波浪法线、浅/深水色、岸线泡沫、菲涅尔天空反射、日/月光高光，风强驱动波纹。
- **云 / 雾 / 天气**：天空着色器内程序化云层（高度平面求交 + fbm + 风驱动漂移）；指数高度雾；`clear / mist / overcast` 三档天气 3 s 交叉过渡。
- **性能与回退**：WebGPU → WebGL2 自动回退（`?backend=webgl2` 强制）；四档画质 `low / medium / high / ultra` 热切换（无需重启）；`StatsCollector` 环形缓冲统计 + 持续慢帧（P95 > 20 ms）自动降一档并提示（`?autodegrade=0` 关闭）；软件渲染检测提示。
- **界面（中文、拟物半透明）**：始终显示小准星与底部操作提示；**F3 调试面板**（性能统计 / 时间·天气·水位·云·雾 / 相机与瓦片 LOD / 画质 / FOV / 视距 / 灵敏度 / 风强 / 草密度 / 手感 / 头部晃动）；**Esc 设置页**（画质 / FOV / 视距 / 灵敏度 / 时间流速 / 手感预设 / 头部晃动 / 云层 / 雾 / 导出日志 / 继续漫游）；**首启引导**（按键说明 + 初始画质）。
- **持久化**：全部设置自动保存到 `localStorage`（键 `grasssky.settings.v1`，逐字段校验与范围钳制，坏数据回退默认）；首次引导标记 `grasssky.onboarding.v1`。
- **桌面壳（Tauri 2）**：`src-tauri/` 完整配置（1280×800 窗口、CSP、最小权限 `core:default`、图标、NSIS / dmg / deb 打包）。

## 操作

| 按键 | 作用 |
|------|------|
| 点击画面 | 锁定鼠标开始漫游 |
| `W A S D` / 方向键 | 移动 |
| 鼠标 | 转向 |
| `Shift` | 冲刺 |
| `C` | 慢走 |
| `空格` | 跳跃 |
| `Esc` | 设置页（打开时释放鼠标） |
| `F3` | 调试面板开关 |

调试 URL 参数：`?backend=webgl2` 强制 WebGL2；`?hour=22` 指定起始时刻；`?autodegrade=0` 关闭自动降档；`?onboarding=1` 强制显示首启引导。

## 快速开始（浏览器开发）

要求 Node ≥ 22、pnpm 11。

```bash
pnpm install
pnpm dev            # http://localhost:5173
pnpm typecheck      # TypeScript 严格类型检查
pnpm test           # Vitest 单元测试（Node，无需 GPU）
pnpm build          # 类型检查 + 生产构建到 dist/
pnpm test:e2e       # 端到端冒烟：自起 vite(5199) + 无头 Chromium(9334)，截图写入 docs/acceptance/screens/
```

`test:e2e` 需要本机有 Chrome/Chromium（可用 `E2E_CHROME=/path/to/chrome` 指定；`E2E_HEADFUL=1` 有头运行；Linux 无 GPU 时自动加 SwiftShader 参数）。

## 桌面构建（Tauri 2）

```bash
# 前置：Rust stable；Linux 还需 libwebkit2gtk-4.1-dev 等（见 .github/workflows/build.yml）
pnpm tauri dev      # 开发：自动起 vite 并打开 Tauri 窗口
pnpm tauri build    # 打包：Windows → NSIS 安装包；macOS → dmg；Linux → deb
```

产物位于 `src-tauri/target/release/bundle/`。三平台打包由 GitHub Actions（`.github/workflows/build.yml`）在 `ubuntu-22.04` / `windows-latest` / `macos-latest` 上执行并上传安装包；push `v*` 标签或手动 `workflow_dispatch` 均可触发。

## 画质档位

| 档位 | 地形视距 | 瓦片上限 | 草地半径 / 上限 / 密度 | 像素比上限 | 渲染缩放 | AA |
|------|---------:|---------:|-----------------------|-----------:|---------:|----|
| 低 `low` | 1800 m | 48 | 关闭 | 1.0 | 0.85 | 否 |
| 中 `medium` | 2800 m | 48 | 100 m / 15 万 / 1.0 | 1.0 | 1.0 | 否 |
| 高 `high`（默认） | 4096 m | 64 | 130 m / 30 万 / 1.1 | 1.5 | 1.0 | 是 |
| 超高 `ultra` | 5200 m | 64 | 160 m / 45 万 / 1.4 | 2.0 | 1.0 | 是 |

档位可在 Esc 设置页或 F3 面板热切换（实时重建瓦片集/草/渲染分辨率，无需重启）；手动选档后本次会话不再自动降档，首启引导选档仍保留自动降档兜底。

## 项目结构

```
src/
├─ config/           全部可调参数（world / render / quality / controls）与范围
├─ core/             固定步长循环、时间、事件总线、日志、对象池、配置持久化 storage.ts
├─ utils/            math / rng / noise / color / async(TaskQueue) / types
├─ world/
│  ├─ terrain/       height（高度函数）、tiles（四叉树 LOD，屏幕误差优先）、streamer、spawn
│  ├─ sky/           solar（日月/恒星时）、environment（Environment 参数块）
│  ├─ weather/       weather（三档天气状态机）、wind（全局风场）
│  ├─ grass/         scatter（确定性分布）、schedule（分帧调度 + 缓冲池）
│  └─ water/         water（水深/瓦片判定，纯函数）
├─ player/           input（键鼠/Pointer Lock）、controller（运动学/晃动/涉水）、collision
├─ render/           backend（接口/探测/回退）、three-backend、passes/*、shaders/*（TSL）
├─ debug/            stats、hud、panel（F3）、panel-env、settings（Esc）、widgets、panel.css
├─ app/              quality-controller、settings-bindings、panel-info、onboarding
└─ main.ts           唯一装配点（< 400 行）
src-tauri/           Tauri 2 壳（Cargo.toml / tauri.conf.json / capabilities / icons）
tests/               Vitest 单测（15 个文件，96 用例）
scripts/smoke-e2e.mjs  CDP 端到端冒烟
docs/                PRD、M0 设计、验收记录与截图
.github/workflows/   CI：类型检查/单测/构建 + e2e + 三平台 Tauri 打包
```

## 文档

- [`docs/PRD.md`](docs/PRD.md) — 需求文档（扩充版）
- [`docs/M0-design.md`](docs/M0-design.md) — 设计文档：决策 A1–A11、模块边界、接口、性能预算、里程碑与风险
- [`docs/acceptance/M5-acceptance.md`](docs/acceptance/M5-acceptance.md) — M5 验收记录与已知限制
- [`docs/acceptance/screens/`](docs/acceptance/screens/) — e2e 冒烟截图（首启引导 / 场景 / 设置页 / 调试面板）

## 已知限制

- 本仓库的自动化验收环境为无 GPU 的 Ubuntu 22.04 云主机（仅有 SwiftShader 软件 WebGL2，约 4 FPS），**Tauri 安装包未在本机实机验证**，依赖 GitHub Actions 三平台流水线产出；详见 M5 验收记录。
- 中档预算下，900 m 外陡峭山体在跨 LOD 瓦片接缝处可见裙边断面（低/中档 16 m 采样 vs 相邻 8 m 采样），高档/超高档为 8 m 采样，接缝不明显。
- M3 计划中的偶发流星尚未实现（其余星空要素已完成）。

## 许可协议

本项目采用 [Apache License 2.0](LICENSE) 开源协议。Copyright © 2026 Lurenjia-PasserbyA.