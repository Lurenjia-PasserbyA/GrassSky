# GrassSky — M0 设计文档

> 版本：v0.1（待确认）　|　日期：2026-12-19　|　对应文档：`PRD.md`（扩充版）
> 状态：**M0 设计阶段，不含实现代码**。确认本稿后进入 M1。

---

## 0. 已确认的决策记录（2026-12-19，用户逐项确认）

| # | 问题 | 结论 |
|---|------|------|
| A1 | 渲染路线 | 前期采用 Three.js `WebGPURenderer` + TSL（一套着色器覆盖 WebGPU / WebGL2）；**后期性能优化阶段再转为原生多后端**，`RendererBackend` / `RenderPass` 接口即为此预留，可按 pass 逐个替换 |
| A2 | 开发形态 | M1–M4 用 `vite dev` 在浏览器开发验证；M1 只放最小 Tauri 模板；M5 正式三平台打包 |
| A3 | 推进节奏 | 每个里程碑交付后停下，等用户验收确认再进入下一个 |
| A4 | 目标平台 | 完整验证：**Windows（主）+ Linux（次）**；必须支持**老硬件回退** |
| A5 | 默认体验 | **一昼夜 = 24 分钟现实时间**（1 现实分钟 = 1 游戏小时）；**FPS 不设上限**（不做人工限帧）；**FOV、视距可运行时调整**；**画面优先、感受优先**（默认高档画质） |
| A6 | 视角摇晃 | **轻度行走晃动**：移动时相机轻微上下起伏 + 左右摆动，幅度随速度（慢走/常速/冲刺）变化；静止不晃；幅度/频率可调、可关，默认开启 |
| A7 | 移动手感 | **两套预设可切换**：`relaxed`（舒缓写实，默认）与 `snappy`（轻快利落）；全部参数在 `config/controls.ts` |
| A8 | 面板 / 设置 | **M1 只做调试面板**（默认隐藏，F3 切换）：显示性能与状态，并可直接调画质/FOV/视距/灵敏度/时间流速/晃动；正式 Esc 设置页在 **M4** 做 |
| A9 | 界面风格 | **中文文案**、极简半透明；**始终显示小而半透明准星**；未锁定鼠标时屏幕底部一行中文操作提示，锁定后淡出 |
| A10 | 风 / 水 / 星空 | 由我自行补充细化：**新增水系统**（全局水位 + 岸线/浅深水着色 + 风驱动波纹，设为独立里程碑 **M3.5**）；**风**升级为全局风场（方向/强度/阵风/空间变化），统一驱动草、云、水面；**星空**补充星等/色温分布、轻微闪烁、银河与尘带、月亮相位与光晕、偶发流星；详见 2.3 数据流、4.4 接口、5.6 节、7 节 M3/M3.5 |
| A11 | 控制面板风格 | **拟物风格（暂定）**：实体旋钮/拨杆/机械按键/刻度盘 + 木纹/金属/磨砂底板（纯 CSS + SVG 实现，不引外部美术资源），全中文；中心准星保持极简，不拟物；详见 2.4 节 |

**由 A4 追加的老硬件回退链**：WebGPU → WebGL2 → 低档 / 精简档（关草、关云、降低渲染分辨率、缩短视距）→ 软件渲染检测提示。TSL 方案最低依赖 WebGL2，纯 WebGL1 设备不做渲染，只给出明确的不支持提示。M5 验收矩阵中 Linux（WebKitGTK，仅 WebGL2）与 Windows 低配机（核显/老驱动）各必须跑通一次。

**由 A5 追加的体验约定**：
- 时间：`dayLengthMinutes = 24`，起始 07:00（清晨光，可在面板/设置中跳转）；倍率 0.1×–100× 仍保留。
- 帧率：不设人为上限，能跑多快跑多快；浏览器 `requestAnimationFrame` 受显示器刷新率约束属平台限制（高刷屏可到 120/144+）；M5 在 Tauri/Windows 下可尝试关闭垂直同步（WebView2 启动参数），不作为验收硬指标。
- 可调项：FOV 50°–110°、视距 500 m–6000 m（改动后实时重建瓦片集与远平面）、鼠标灵敏度、时间流速，全部进设置面板并持久化（M5）。
- 画质：默认档位为 **高档（`high`）**；自动降档在“持续低于流畅阈值”时才触发，且优先牺牲草的密度/半径，尽量保留地形与天空的观感。
- 界面（A9）：中文文案、极简半透明；中心始终显示小准星（约 6 px、半透明，锁定后不变）；未锁定鼠标时底部显示提示“点击画面开始漫游 · WASD 移动 / 鼠标转向 / Shift 冲刺 / 空格跳跃 / Esc 释放”，锁定后淡出。调试面板默认隐藏，F3 切换。

---

## 1. 本阶段目标（一句话）

在写任何代码之前，敲定 GrassSky 的技术路线、模块边界、接口签名、数据流、性能预算、M1–M5 里程碑与回退方案，作为后续每个里程碑的施工图与验收依据。

---

## 2. 设计摘要

### 2.1 关键技术决策

| # | 决策点 | 结论 | 依据 | 回退 |
|---|--------|------|------|------|
| D1 | 渲染 API | **Three.js `WebGPURenderer` + TSL（Three.js Shading Language）** 作为唯一渲染实现：支持 WebGPU 时走 WebGPU 后端，否则自动回退 WebGL2 后端；着色器用 TSL 写一份，同时编译为 WGSL / GLSL ES 3.0 | ① 满足 PRD "首选 WebGPU、不可用回退 WebGL2"；② 一套着色器代码覆盖两条后端，避免两套 shader 长期漂移；③ Three.js 官方文档明确 `WebGPURenderer` 默认优先 WebGPU、不支持时回退 WebGL2，并提供 `forceWebGL` 开关 | 若 TSL 在某个特性（如实例属性、自定义雾）上遇到阻塞性 bug：在 `RendererBackend` 接口不变的前提下，把对应 pass 改为原生 WebGL2 GLSL 实现（M1 即保留此接口边界） |
| D2 | 壳 / 运行形态 | 目标壳 **Tauri 2**；但 **M1–M4 以 `vite dev` 在桌面浏览器（Chrome/Edge）中开发验证**，Tauri 只在 M1 放最小可启动模板、M5 做正式打包 | 浏览器 DevTools 迭代最快；Tauri 壳不改变前端代码 | 若 Tauri 打包或 WebView 出现无法绕过的兼容问题，前端代码可 100% 复用到 PWA / Electron 壳 |
| D3 | 平台能力预期（2026-12 现状） | Windows：WebView2 为 Chromium 内核，WebGPU 基本可用。macOS：WKWebView 仅在 macOS 26 / Safari 26 起支持 WebGPU。**Linux：WebKitGTK 无 WebGPU，只能走 WebGL2**，且 NVIDIA 驱动下可能需要 `WEBKIT_DISABLE_DMABUF_RENDERER=1`，WebGL 还可能静默落到软件光栅 | 见文末参考资料 [1][2][3]。这意味着 **WebGL2 不是"备胎"，而是大量真实安装环境下的默认路径**，必须从 M1 起作为一等公民验证 | 启动检测 + 自动回退（见 3.3）；Linux 图形异常时在文档中给出环境变量指引 |
| D4 | 逻辑/渲染分离 | 逻辑固定步长 60 Hz（累加器），渲染每帧用插值系数 `alpha` 插值相机姿态；所有世界生成（高度、瓦片选择、草分布、天体位置）都是**纯函数**，可在 Node 中单测 | PRD 2.2；纯函数便于 `vitest` 覆盖，也让 CPU 分帧生成不依赖 GPU | — |
| D5 | 地形数据结构 | **四叉树 LOD 瓦片**：根瓦片 4096 m，向下二分至最细 64 m；每个瓦片固定 65×65 顶点网格；高度来自**唯一的高度函数 `HeightField`**；邻级瓦片之间用**裙边（skirt）**消裂缝；法线由高度函数解析差分求得（跨瓦片天然一致） | 四叉树每层只增加常数个叶子，能同时做到"视距 4 km"与"同屏瓦片 ≤64"；单一高度源保证渲染网格、草贴地、角色贴地三者一致 | 若四叉树在 M1 调参困难，可退化为"方形环带 + 每环固定瓦片尺寸"，接口 `TileDescriptor[]` 不变 |
| D6 | 草 | GPU Instancing；**CPU 确定性生成实例缓冲（分帧任务）→ 一次性上传 GPU**；TSL 顶点着色器做风摆（全局风场 + 每株相位）；按距离分 4 圈降密度/降面数，最外圈缩放淡出；网格、缓冲按瓦片复用（对象池） | 每帧重建实例缓冲会引发 GC 抖动；分块上传满足 PRD 3.2 | WebGL2 下若实例上限吃紧：降低单株三角数（1 段 → 三角片），或缩短最远草半径 |
| D7 | 天空 / 大气 | 首版用**解析散射近似**（Preetham 类模型 + 黄昏米氏增强）做全屏射线重建天空，太阳/月亮圆盘与光晕；环境光、雾色、方向光色全部由同一份 `Environment` 参数块派生；星空为天球方向上的程序化哈希星点 + 银河带 fbm，随恒星时旋转 | 无需 LUT 资产、实现量小、日出日落色温可控；PRD 3.3 允许"至少保证日出日落色温、地平线渐变可信" | 预计算散射 LUT（Bruneton 简化版）留作高档质量选项 `skyLut`，作为性能/画质调优项 |
| D8 | 云 | 首版：天空着色器内**程序化云层**（平面求交 + fbm 噪声 + 朝太阳方向的双向光照近似），受风场驱动平移；体积 raymarch 不做首版 | PRD 3.4 "二选一先做简单可运行版" | 高档可加半分辨率 raymarch pass（`cloudLayer` 开关控制） |
| D9 | 雾 | 指数**高度雾** + 距离雾合并为一条沿视线积分的解析公式，在 TSL 公共函数中供地形/草/云共用；雾色取视线方位的天空地平线色 | 与天空色温自然一致 | — |
| D10 | 天气 | 三档状态机：`clear / mist / overcast`，档间按权重在 2–4 s 内交叉过渡；天气只改参数（雾密度、云量、太阳强度、饱和度），不新增渲染分支 | 范围可控 | — |
| D11 | 配置 | 所有可调参数集中在 `src/config/`，导出带默认值与取值范围的常量对象；调试面板可在运行时改时间倍率/天气/质量档/雾密度/风强/FOV/灵敏度 | PRD 2.2、3.6 | — |
| D12 | 测试 | 纯逻辑用 `vitest`（Node 环境，不依赖 GPU）；渲染与手感靠 `vite dev` + 调试面板 + 固定机位截图对比 + 手动录屏 | PRD 4.4 | M5 可加 Playwright 冒烟（启动、后端探测、无控制台报错） |

### 2.2 模块边界（依赖规则）

依赖方向严格单向，**下游不得反向 import 上游**：

```
config  utils  core            （无业务依赖，可被任何层引用）
        ↑
   world/*（纯数据与纯函数：高度、瓦片选择、草分布、天体、环境、天气、风；不 import render）
        ↑
   player/*（依赖 world/terrain/height + config + core）
        ↑
   render/*（backend 接口 + three-backend 实现 + passes；消费 world 的纯数据，不写业务状态）
        ↑
   debug/*（只读 core 的 stats/logger 与各系统 getter）
        ↑
   main.ts（唯一装配点）
```

| 模块 | 负责 | **不负责** |
|------|------|------------|
| `core/` | 固定步长循环、时间系统、事件总线、日志、对象池 | 任何图形或业务逻辑 |
| `world/terrain/height.ts` | 种子化噪声 → 高度/法线/坡度 | 生成网格、贴图 |
| `world/terrain/tiles.ts` | 相机位置 → 应渲染的四叉树叶瓦片列表（纯函数） | 创建/销毁 GPU 资源 |
| `world/terrain/streamer.ts` | 比较前后帧瓦片集，带滞后防抖地增删，发事件 | 网格构建细节 |
| `world/grass/` | 确定性草分布（纯函数）+ 分帧任务调度 | 实例化绘制、风摆着色 |
| `world/sky/` | 太阳/月亮轨迹、恒星时、`Environment` 参数求解 | 天空渲染、LUT 纹理 |
| `world/weather/` | 天气状态机与过渡权重、**全局风场 WindSystem**（方向/强度/阵风/空间采样） | 云/雾/水/草的渲染实现 |
| `world/water/` | 水位判定、瓦片是否需要水面、逐点水深（纯函数） | 水面着色、反射渲染 |
| `player/` | 输入快照、控制器运动学、贴地与坡度限制 | 地形生成、相机渲染矩阵（由 pass 从 `CameraState` 取） |
| `render/` | 后端探测与工厂、`RendererBackend` 实现、各 `RenderPass`、TSL 着色器 | 决定"画什么/画哪里"（只按 world 数据画） |
| `debug/` | 环形缓冲性能统计、DOM 调试面板 | 修改业务逻辑（只通过 config/事件） |
| `config/` | 全部常量、默认值、范围说明、质量档 | 任何逻辑 |

### 2.3 数据流图

```mermaid
flowchart TD
    A["输入(键鼠 / Pointer Lock)<br/>player/input.ts"] --> B["PlayerController<br/>player/controller.ts"]
    H["HeightField<br/>world/terrain/height.ts"] --> B
    H --> C["QuadtreeLod.select()<br/>world/terrain/tiles.ts"]
    B -->|"相机 XZ"| C
    C --> D["TerrainStreamer<br/>增删瓦片 + 滞后防抖"]
    D -->|"chunk:loaded / chunk:unloaded"| E["TerrainPass<br/>网格 + 裙边"]
    D -->|"chunk:loaded"| F["GrassScheduler<br/>分帧 scatter → 实例缓冲"]
    F --> G["GrassPass<br/>InstancedMesh + TSL 风摆"]
    T["TimeSystem<br/>core/time.ts"] --> S["solar.ts → environment.ts<br/>太阳/月亮/天空色/雾/曝光"]
    W["WeatherSystem + WindSystem"] --> S
    W --> G
    W --> WP["WaterPass<br/>水面瓦片 + 风驱动波纹"]
    H --> WP
    D -->|"chunk:loaded"| WP
    S --> E
    S --> G
    S --> K["SkyPass<br/>散射天空 + 星空/银河 + 云层"]
    S --> WP
    B -->|"CameraState(alpha)"| R["RendererBackend.render()"]
    E --> R
    G --> R
    K --> R
    WP --> R
    R --> O["屏幕 (WebGPU 或 WebGL2)"]
    R -->|"BackendStats"| ST["StatsCollector<br/>环形缓冲"]
    ST --> P["DebugPanel (F3)"]
```

**固定步长逻辑序列（每 tick，1/60 s）**：
`输入采样 → PlayerController.fixedUpdate → TerrainStreamer.update → GrassScheduler.update(时间片) → TimeSystem/Wind/Weather 更新 → Environment 求解`
**每帧渲染序列**：`插值相机 → 各 pass.update(FrameContext) → backend.render(frame) → StatsCollector.recordFrame`

**事件总线清单（`EventMap`）**：
`chunk:loaded` / `chunk:unloaded` / `grass:built` / `water:built` / `time:changed` / `weather:changed` / `quality:changed` / `backend:ready` / `log`

### 2.4 界面风格：拟物（暂定，A11）

- **适用范围**：调试面板（F3）、M4 的 Esc 设置页、底部提示条；**中心小准星保持极简**（约 6 px 半透明圆点/细十字），不拟物。
- **视觉语言**：深色胡桃木、拉丝金属、磨砂玻璃三种底板（CSS 多层渐变 + SVG 噪点纹理实现，不引入外部美术资源）；控件模拟实体设备：
  - 旋钮：FOV、视距、鼠标灵敏度、时间流速、风强（拖动旋转，旁带刻度与数值）；
  - 拨杆开关：头部晃动、云层、自动降档、星空；
  - 机械按键组：画质档 低 / 中 / 高 / 超高；
  - 刻度盘：时间 0–24 时，可拖动指针跳转；
  - 滑轨带内阴影与高光，按下有 1–2 px 位移与阴影变化，悬停有轻微高光。
- **文案**：全中文；标签贴近控件（"视场 FOV""视距""灵敏度""时间流速""头部晃动""风强"）；数值用等宽字体。
- **布局**：调试面板停靠右上角，可折叠成一个小金属铭牌（只显示 FPS）；展开宽约 320–360 px，不透明度约 0.9；面板数值每 0.5 s 刷新一次，避免每帧重排。
- **实现约束**：纯 DOM + CSS + SVG，无 UI 框架；样式集中放 `src/debug/panel.css`（不写内联样式）；过渡动画 ≤ 150 ms。
- **暂定说明**：拟物为暂定方向；若后续改风格只动 CSS 与控件模板，不影响逻辑与接口。

---

## 3. 项目结构与文件清单

> 行数为预估上限，超过 400 行必须在实现时拆分。`[Mx]` 表示该文件首次出现的里程碑。

```
grasssky/
├─ package.json / tsconfig.json / vite.config.ts / index.html   [M1] 工程脚手架
├─ src-tauri/                        [M1 最小模板 / M5 正式打包] Tauri 2 壳
├─ src/
│  ├─ main.ts                        [M1] 唯一装配入口：探测后端、创建系统、启动循环、绑定面板
│  ├─ config/
│  │  ├─ quality.ts                  [M1] 质量档位（low/medium/high/ultra）+ 自动降档阈值
│  │  ├─ render.ts                   [M1] FOV、近远平面、DPR 上限、曝光基线、雾基线
│  │  ├─ world.ts                    [M1→M4] 种子、地形/草/天空/云/风/天气参数
│  │  ├─ controls.ts                 [M1] 移动速度、冲刺倍率、跳跃、阻尼、眼高、灵敏度、坡度上限
│  │  └─ index.ts                    [M1] 聚合导出 + 取值范围断言
│  ├─ core/
│  │  ├─ loop.ts                     [M1] 固定步长累加器 + rAF 驱动 + 插值 alpha
│  │  ├─ time.ts                     [M3] 可暂停/倍率/跳转的时间系统
│  │  ├─ events.ts                   [M1] 类型化事件总线
│  │  ├─ logger.ts                   [M1] 分级日志 + 模块标签 + 环形缓冲（供面板订阅）
│  │  └─ pool.ts                     [M1] 通用对象池
│  ├─ render/
│  │  ├─ backend.ts                  [M1] RendererBackend / RenderPass 接口、detectBackend、createBackend
│  │  ├─ three-backend.ts            [M1] 基于 THREE.WebGPURenderer 的实现（WebGPU/WebGL2 双路）
│  │  ├─ passes/
│  │  │  ├─ terrain-pass.ts          [M1] 瓦片几何（顶点/索引/裙边）+ 材质 + 增删同步
│  │  │  ├─ grass-pass.ts            [M2] 实例缓冲上传 + InstancedMesh + 材质
│  │  │  ├─ water-pass.ts            [M3.5] 水面网格（顶点水深/岸线吸附）+ 材质 + 瓦片同步
│  │  │  ├─ sky-pass.ts              [M3] 全屏天空穹顶（散射/日月/星空/银河/流星/云）
│  │  │  └─ post-pass.ts             [可选] 色调映射/曝光（首版可在 sky/材质里直接做）
│  │  └─ shaders/
│  │     ├─ terrain.ts               [M1] TSL：坡度着色（草/土/岩/岸线沙地混合）+ 雾
│  │     ├─ grass.ts                 [M2] TSL：风摆、距离淡出、色彩变化
│  │     ├─ water.ts                 [M3.5] TSL：水深渐变、菲涅尔天空色、日月光高光、风驱动波纹
│  │     ├─ sky.ts                   [M3] TSL：散射近似、星空/银河/流星、程序云
│  │     └─ fog.ts                   [M1] TSL：指数高度雾公共函数
│  ├─ world/
│  │  ├─ terrain/
│  │  │  ├─ height.ts                [M1] HeightField：sampleHeight / sampleNormal / sampleSlope
│  │  │  ├─ tiles.ts                 [M1] QuadtreeLod.select()（纯函数）
│  │  │  └─ streamer.ts              [M1] 瓦片生命周期与滞后防抖
│  │  ├─ grass/
│  │  │  ├─ scatter.ts               [M2] scatterGrass()（纯函数，确定性）
│  │  │  └─ schedule.ts              [M2] 分帧生成任务队列（每帧时间片）
│  │  ├─ sky/
│  │  │  ├─ solar.ts                 [M3] computeCelestial()：日月方向、月相、恒星时
│  │  │  └─ environment.ts           [M3] evaluateEnvironment()：统一环境参数块
│  │  ├─ water/
│  │  │  └─ water.ts                 [M3.5] waterDepthAt / evaluateWaterTile（纯函数）
│  │  └─ weather/
│  │     ├─ weather.ts               [M4] 三档天气状态机与过渡权重
│  │     └─ wind.ts                  [M2] 全局风场：基础风 + 阵风 + 空间采样 sample(x,z)
│  ├─ player/
│  │  ├─ input.ts                    [M1] 键鼠采集、Pointer Lock、每帧输入快照
│  │  ├─ controller.ts               [M1] 加速度/阻尼、冲刺/慢走、跳跃、落地缓冲、视角
│  │  └─ collision.ts                [M1] resolveHorizontalMove()：贴地、坡度限速/阻挡
│  ├─ debug/
│  │  ├─ stats.ts                    [M1] StatsCollector：600 帧环形缓冲，P50/P95/P99
│  │  ├─ hud.ts                      [M1] DOM 覆盖层：中心小准星 + 未锁定鼠标时的中文操作提示
│  │  ├─ panel.css                   [M1] 拟物风格样式（木纹/金属/磨砂底板、旋钮、拨杆、刻度盘、按键）
│  │  └─ panel.ts                    [M1→M4] DOM 调试面板（默认隐藏，F3 切换，拟物控件模板；M1 可调画质/FOV/视距/灵敏度/晃动/手感预设；M2+ 加草/风/时间/天气/水位控件）
│  └─ utils/
│     ├─ math.ts                     [M1] clamp/lerp/damp、无分配向量小工具
│     ├─ noise.ts                    [M1] 可设种子 simplex2D + fbm + ridged
│     ├─ rng.ts                      [M1] 哈希 / mulberry32 确定性随机
│     └─ async.ts                    [M1] 分帧任务器、加载状态
└─ tests/
   ├─ height.test.ts                 [M1] 高度连续性、法线有限差分一致性
   ├─ tiles.test.ts                  [M1] 叶子数 ≤ maxTiles、覆盖无洞、LOD 单调
   ├─ loop.test.ts                   [M1] 固定步数、累加上限、插值系数
   ├─ pool.test.ts                   [M1] 复用与重置
   ├─ collision.test.ts              [M1] 陡坡阻挡、贴地误差
   ├─ scatter.test.ts                [M2] 同种子结果一致、不悬空（y 来自 HeightField）
   ├─ wind.test.ts                   [M2] 阵风有界、sample(x,z) 有空间差异且确定性
   ├─ water.test.ts                  [M3.5] waterDepthAt 与 evaluateWaterTile 一致性、无水瓦片返回 null
   ├─ time.test.ts / environment.test.ts / solar.test.ts  [M3] 倍率、暂停、跳转、日出方位与正午高度
   ├─ weather.test.ts / stats.test.ts                     [M4] 过渡权重归一、P95 计算
   └─ e2e/smoke.spec.ts              [M5] Playwright：启动无报错、后端探测正确
```

**M0 阶段本次新增文件**：仅本设计文档 `GrassSky-M0设计文档.md`（无代码）。

---

## 4. 核心接口签名

> 所有接口以 TypeScript `strict: true` 编写，禁止 `any`。以下为对外签名（JSDoc 细节在实现时补全）。

### 4.1 `config/`（类型示例）

```ts
// config/quality.ts
export type QualityId = 'low' | 'medium' | 'high' | 'ultra';
export interface QualityPreset {
  readonly id: QualityId;
  readonly pixelRatioCap: number;          // 1 / 1 / 1.5 / 2
  readonly renderScale: number;            // 渲染分辨率缩放 0.5–1（老硬件回退用，默认 1）
  readonly antialias: boolean;
  readonly terrainViewDistance: number;    // m
  readonly terrainMaxTiles: number;        // 同屏瓦片上限
  readonly grassEnabled: boolean;
  readonly grassRadius: number;            // 草最远可见距离 m
  readonly grassMaxInstances: number;      // 单帧实例上限
  readonly grassDensityScale: number;      // 相对基线的密度倍率
  readonly cloudLayer: boolean;
  readonly skyLut: boolean;                // 预留：散射 LUT
  readonly autoDegrade: boolean;
}
export const QUALITY_PRESETS: Readonly<Record<QualityId, QualityPreset>>;
export const DEFAULT_QUALITY: QualityId = 'high';   // A5：画面优先，默认高档
/** 自动降档：默认仅在持续 P95 > 20 ms 时触发；优先降草密度/半径，其次瓦片数与云；用户手动选档后本次会话不再自动降 */
export const AUTO_DEGRADE: { windowMs: number; p95ThresholdMs: number; cooldownMs: number; minQuality: QualityId; respectManual: boolean };

// config/controls.ts
export interface ControlsConfig {
  readonly eyeHeight: number;          // 1.68 m
  readonly walkSpeed: number;          // 慢走 1.5 m/s
  readonly moveSpeed: number;          // 常速 3.2 m/s
  readonly sprintSpeed: number;        // 冲刺 6.0 m/s
  readonly groundAccel: number;        // 到达速度的时间常数倒数（1/s）
  readonly groundDamping: number;      // 松开按键后的阻尼（1/s）
  readonly airControl: number;         // 0..1
  readonly jumpHeight: number;         // 1.1 m
  readonly gravity: number;            // m/s²
  readonly landingDip: number;         // 落地相机下沉量 m（纯视觉缓冲）
  readonly maxSlopeRad: number;        // 可行走坡度上限（约 40°）
  readonly fovDeg: number;             // 70；运行时可在 50–110 间调整（A5）
  readonly mouseSensitivity: number;   // rad / px
  readonly pitchLimitRad: number;      // ±85°
  readonly lookDamping: number;        // 视角平滑（1/s）
  // —— A6 视角摇晃（仅作用于相机表现，不影响物理位置）——
  readonly headBob: {
    readonly enabled: boolean;           // 默认 true，面板可关
    readonly verticalAmp: number;        // 垂直幅度 m（基线 0.035）
    readonly lateralAmp: number;         // 左右幅度 m（基线 0.02）
    readonly frequencyPerMeter: number;  // 每走 1 m 的步频相位增量（基线 2π / 1.6 m）
    readonly sprintScale: number;        // 冲刺放大倍率（基线 1.4）
    readonly relaxRate: number;          // 停步后回中速率（1/s）
  };
  // —— A7 两套手感预设，运行时可切换，默认 relaxed ——
}
export type FeelPresetId = 'relaxed' | 'snappy';
export const FEEL_PRESETS: Readonly<Record<FeelPresetId, ControlsConfig>>;
export const DEFAULT_FEEL_PRESET: FeelPresetId = 'relaxed';

// config/world.ts 中视距与时间的默认值（A5 确认）
// terrainViewDistance 运行时可在 500–6000 m 间调整：改动后 TerrainStreamer 下一 tick 重建瓦片集，相机远平面同步更新
// sky.dayLengthMinutes = 24（1 现实分钟 = 1 游戏小时）；sky.startHour = 7；时间倍率 0.1–100 可暂停/跳转
// 以下分组由 A10 细化，全部带默认值与范围：
//   water: { waterLevel: -8 /*m*/, shallowDepth: 0.6, deepDepth: 6.0, waveStrength: 1.0, waveScale: 0.12, shorelineFoam: 0.5 }
//   wind:  { baseDirDeg: 45, baseStrength: 0.35, gustAmp: 0.35, gustPeriodSec: [3, 9], turnPeriodSec: 120, turnRangeDeg: 20, spatialWavelength: 12 }
//   sky:   { starDensity: 1.0, starBrightness: 1.0, twinkle: 0.25, milkyWayIntensity: 0.6, moonIntensity: 1.0, meteorRatePerMin: 0.25 }
```

`config/world.ts` 分组：`terrain`（seed、rootSize=4096、minTileSize=64、gridN=64、splitFactor、leaveHysteresis=1.15、基础波长/振幅/八度数）、`grass`（分圈半径、密度、单株分段数、风摆幅度/频率）、`sky`（纬度=30.5°、dayOfYear、dayLengthMinutes=20、星空强度、银河强度）、`weather`（三档参数表、过渡时长）、`wind`（基础方向/强度、阵风周期与幅度）、`fog`（基线密度、高度衰减）。

### 4.2 `core/`

```ts
// core/loop.ts
export type FixedStepFn = (fixedDt: number, tick: number) => void;
export type RenderFn = (alpha: number, frameDtSec: number) => void;
export interface LoopOptions { fixedDt: number; maxStepsPerFrame: number; }
export class GameLoop {
  constructor(opts: LoopOptions, step: FixedStepFn, render: RenderFn);
  start(): void;
  stop(): void;
  readonly frameCount: number;
}

// core/time.ts
export interface TimeState { hours: number; paused: boolean; scale: number; dayLengthMinutes: number; }
export class TimeSystem {
  constructor(initial: Partial<TimeState>);
  update(fixedDtSec: number): void;   // hours += fixedDt / (dayLength*60) * 24 * scale
  pause(): void; resume(): void;
  setScale(scale: number): void;      // 允许 0.1–100，越界钳制
  jumpTo(hours: number): void;
  readonly state: Readonly<TimeState>;
}

// core/events.ts
export class EventBus<M extends Record<string, unknown>> {
  on<K extends keyof M>(type: K, fn: (payload: M[K]) => void): () => void;
  emit<K extends keyof M>(type: K, payload: M[K]): void;
}

// core/logger.ts
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export interface LogEntry { timeMs: number; level: LogLevel; module: string; message: string; }
export function createLogger(module: string): Record<LogLevel, (msg: string, data?: unknown) => void>;
export function subscribeLog(fn: (e: LogEntry) => void): () => void;

// core/pool.ts
export class ObjectPool<T> {
  constructor(factory: () => T, reset: (item: T) => void, initial?: number);
  acquire(): T;
  release(item: T): void;
  readonly idleCount: number;
}
```

### 4.3 `render/`

```ts
// render/backend.ts
export type BackendKind = 'webgpu' | 'webgl2';
export type BackendPreference = 'auto' | 'webgpu' | 'webgl2';

export interface BackendCaps {
  readonly kind: BackendKind;
  readonly adapterLabel: string;     // 仅诊断用；WebKitGTK 下会被屏蔽，不可用于能力判断
  readonly maxTextureSize: number;
}

export interface FrameContext {
  readonly cameraPosition: Vec3;
  readonly cameraQuaternion: Quat;
  readonly fovRad: number;
  readonly elapsedSec: number;       // 逻辑时间累计
  readonly fixedDtSec: number;
  readonly alpha: number;            // 0..1 渲染插值系数
  readonly quality: QualityPreset;
}

export interface BackendStats {
  drawCalls: number;
  triangles: number;
  instances: number;
  resourceBytes: number;             // CPU 侧记账的 GPU 缓冲/纹理估算
}

export interface RendererBackend {
  readonly caps: BackendCaps;
  init(canvas: HTMLCanvasElement, pref: BackendPreference, quality: QualityPreset): Promise<void>;
  resize(cssWidth: number, cssHeight: number, dpr: number): void;
  setQuality(q: QualityPreset): void;
  registerPass(pass: RenderPass): void;
  render(frame: FrameContext): void;
  getStats(): BackendStats;
  dispose(): void;
}

export interface RenderPass {
  readonly id: 'terrain' | 'grass' | 'water' | 'sky' | 'clouds' | 'post';
  readonly order: number;            // sky 0 → terrain 10 → water 15 → grass 20 → post 100
  attach(backend: RendererBackend): Promise<void>;
  update(frame: FrameContext): void;
  dispose(): void;
}

/** 探测：pref='webgl2' 直接返回；'auto' 下若 !navigator.gpu 或 requestAdapter 失败则 'webgl2' */
export async function detectBackend(pref: BackendPreference): Promise<BackendKind>;
/** 创建并 init；内部用 new THREE.WebGPURenderer({ canvas, forceWebGL: kind==='webgl2' })，
 *  init() 之后再以 renderer.backend.isWebGPUBackend 校正 caps.kind */
export async function createBackend(canvas: HTMLCanvasElement, pref: BackendPreference,
                                    quality: QualityPreset): Promise<RendererBackend>;
```

### 4.4 `world/`

```ts
// world/terrain/height.ts —— 唯一高度数据源
export interface HeightField {
  readonly seed: number;
  /** 世界坐标 (x,z) 处地形高度（米）；纯函数、确定性、连续 */
  sampleHeight(x: number, z: number): number;
  /** 中心差分法线，步长可配（默认 0.25 m），写入 out 或返回新对象 */
  sampleNormal(x: number, z: number, out?: Vec3): Vec3;
  /** 坡度角（弧度，0=平地） */
  sampleSlope(x: number, z: number): number;
}
export function createHeightField(cfg: TerrainConfig): HeightField;

// world/terrain/tiles.ts —— 纯函数 LOD 选择
export interface TileDescriptor {
  readonly key: string;        // `${level}/${ix}/${iz}`
  readonly level: number;      // 0=根瓦片(4096m) … 6=最细(64m)
  readonly size: number;       // 世界边长 m
  readonly originX: number; readonly originZ: number;  // 西南角
  readonly gridN: number;      // 64（顶点 65×65）
  readonly spacing: number;    // size / gridN
}
export class QuadtreeLod {
  constructor(cfg: TerrainConfig);
  /** 每帧调用：从相机 XZ 出发递归细分，返回叶子瓦片（已剔除视锥外、超出视距）。
   *  保证 |result| ≤ cfg.maxTiles；超出时放弃最远节点的细分。 */
  select(camX: number, camZ: number, camForward?: Vec2): TileDescriptor[];
}

// world/terrain/streamer.ts
export interface StreamerStats { rendered: number; levels: number[]; }
export class TerrainStreamer {
  constructor(cfg: TerrainConfig, height: HeightField, bus: EventBus<EventMap>);
  /** 每 tick 调用；进圈加载、出圈 ×leaveHysteresis 才卸载；发 chunk:loaded/unloaded */
  update(camX: number, camZ: number, camForward?: Vec2): void;
  readonly active: ReadonlyMap<string, TileDescriptor>;
  readonly stats: StreamerStats;
}

// world/grass/scatter.ts —— 纯函数、确定性
export const GRASS_INSTANCE_STRIDE = 6;  // x, z, height, width, yaw, tintSeed
export interface GrassBuffer { tileKey: string; count: number; data: Float32Array; }
export interface ScatterRequest { tile: TileDescriptor; density: number; cameraX: number; cameraZ: number; }
export function scatterGrass(req: ScatterRequest, height: HeightField, cfg: GrassConfig): GrassBuffer;

// world/sky/solar.ts
export interface CelestialState {
  sunDir: Vec3; moonDir: Vec3;        // 单位向量，y 向上
  sunElevation: number;               // 弧度
  moonIllumination: number;           // 0..1
  siderealAngle: number;              // 天球旋转角（弧度）
}
export function computeCelestial(hours: number, cfg: SkyConfig, out?: CelestialState): CelestialState;

// world/sky/environment.ts
export interface Environment { /* 太阳/月亮方向与颜色强度、天顶/地平线色、环境光、雾色/密度/高度衰减、星空强度、曝光、天气权重 */ }
export function evaluateEnvironment(cel: CelestialState, hours: number,
  weather: WeatherState, out: Environment): Environment;   // 复用 out，零分配

// world/weather/weather.ts
export type WeatherId = 'clear' | 'mist' | 'overcast';
export interface WeatherState { current: WeatherId; from: WeatherId; t: number; weights: Record<WeatherId, number>; }
export class WeatherSystem {
  constructor(bus: EventBus<EventMap>);
  setWeather(id: WeatherId, blendSec?: number): void;
  update(fixedDtSec: number): void;
  readonly state: Readonly<WeatherState>;
}

// world/weather/wind.ts（A10 细化）
export interface WindState { dirRad: number; strength: number; gust: number; }   // strength/gust 归一 0..1
export interface WindSample { dirX: number; dirZ: number; strength: number; gust: number; }
export class WindSystem {
  constructor(cfg: WindConfig, seed: number);
  update(elapsedSec: number): void;        // 基础风向缓慢摆动 + 多频阵风
  readonly state: Readonly<WindState>;      // 全局风态（草/云/水面共用）
  /** 位置相关采样：叠加空间相位，避免整片草/水面同步摆动；无分配写入 out */
  sample(worldX: number, worldZ: number, out: WindSample): WindSample;
}

// world/water/water.ts（A10 新增，纯函数）
export interface WaterTileInfo { tileKey: string; minDepth: number; maxDepth: number; hasShore: boolean; }
/** 世界坐标 (x,z) 处水深（米）：waterLevel − sampleHeight(x,z)，>0 表示在水下 */
export function waterDepthAt(x: number, z: number, height: HeightField, cfg: WaterConfig): number;
/** 瓦片内若全部高于水位返回 null；否则返回该瓦片的水深范围与是否含岸线 */
export function evaluateWaterTile(tile: TileDescriptor, height: HeightField, cfg: WaterConfig): WaterTileInfo | null;
```

### 4.5 `player/`

```ts
// player/input.ts
export interface InputSnapshot { forward: number; right: number; sprint: boolean; walk: boolean; jump: boolean; }
export class InputSource {
  attach(canvas: HTMLCanvasElement): void;
  detach(): void;
  requestPointerLock(): void;
  readonly pointerLocked: boolean;
  /** 累积的鼠标位移由控制器在每个固定步按步数均分消费，避免高帧率下视角跳变 */
  consumeLook(steps: number): { yawDelta: number; pitchDelta: number };
  consumeMove(): InputSnapshot;
}

// player/collision.ts
export interface MoveResult { x: number; z: number; blocked: boolean; slopeRad: number; }
/** 水平位移解算：目标点坡度 > maxSlopeRad 时先尝试沿等高线滑动，仍超限则阻挡 */
export function resolveHorizontalMove(x: number, z: number, dx: number, dz: number,
  height: HeightField, cfg: ControlsConfig): MoveResult;

// player/controller.ts
export interface PlayerState {
  x: number; z: number; y: number;             // y = 脚底高度（贴地时为 sampleHeight）
  vx: number; vz: number; vy: number;
  yaw: number; pitch: number;
  grounded: boolean; sprinting: boolean;
  landOffset: number;                           // 落地缓冲下沉量（指数回弹到 0）
}
export interface CameraState { x: number; y: number; z: number; yaw: number; pitch: number; }
export class PlayerController {
  constructor(cfg: ControlsConfig, height: HeightField);
  fixedUpdate(dtSec: number, move: InputSnapshot, look: { yawDelta: number; pitchDelta: number }): void;
  /** 由上一 tick 与当前 tick 状态插值出渲染相机；无分配写入 out；头部晃动在此叠加（A6） */
  getCameraState(alpha: number, out: CameraState): void;
  /** 运行时切换手感预设 relaxed / snappy（A7） */
  setFeelPreset(id: FeelPresetId): void;
  teleport(x: number, z: number): void;
  readonly state: Readonly<PlayerState>;
}
```

### 4.6 `debug/`

```ts
// debug/stats.ts
export interface FrameCounters { chunksRendered: number; grassInstances: number; drawCalls: number; resourceBytes: number; }
export interface StatsSnapshot { fps: number; avgMs: number; p50Ms: number; p95Ms: number; p99Ms: number; counters: FrameCounters; }
export class StatsCollector {
  constructor(capacity?: number);              // 默认 600 帧环形缓冲，零分配
  recordFrame(frameMs: number, counters: FrameCounters): void;
  get snapshot(): StatsSnapshot;
  /** 每 ~0.5s 评估一次；P95 超过阈值触发回调（自动降档用） */
  onSustainedSlowP95(cb: (p95Ms: number) => void): () => void;
}

// debug/panel.ts
export interface DebugPanel {
  mount(): void; toggle(): void; readonly visible: boolean;
  setEnvironmentInfo(info: Readonly<Environment>): void;
  setTimeControl(t: TimeSystem): void;
  setWeatherControl(w: WeatherSystem): void;
  setQualityControl(apply: (id: QualityId) => void): void;
  setControlsControl(c: { setFov(v: number): void; setViewDistance(v: number): void; setSensitivity(v: number): void;
    setHeadBob(v: { enabled: boolean; scale: number }): void; setFeelPreset(id: FeelPresetId): void }): void;
}

/** DOM 覆盖层（A9）：中心小准星始终可见；未锁定 Pointer Lock 时显示底部中文操作提示并在锁定后淡出 */
export interface HudOverlay { mount(): void; setPointerLocked(locked: boolean): void; dispose(): void; }
```

---

## 5. 关键算法与数值基线（全部进 config，可调）

### 5.1 高度函数

`h(x,z) = 大陆/山脊掩码 × ridged fbm + 丘陵 fbm + 细节 fbm`，全部来自种子化 simplex2D，经 `domain warp` 扭曲避免规则感。
基线：波长 2048 m / 振幅 180 m（基础起伏）＋ 波长 512 m / 振幅 40 m（丘陵）＋ ridged 波长 1600 m / 振幅 260 m（山脊，由低频掩码加权）＋ 细节 64 m / 振幅 1.2 m。**M1 期间按可视化调参定稿**，本表仅作起点。法线用中心差分（步长 0.25 m），保证相邻瓦片法线连续。

### 5.2 四叉树 LOD 表（`gridN = 64`，每瓦片固定 65×65 顶点 / 8192 三角形）

| level | 瓦片边长 | 顶点间距 | 典型出现距离 |
|------:|---------:|--------:|-------------|
| 0 | 4096 m | 64 m | 视距远端（约 2–4 km） |
| 1 | 2048 m | 32 m | 1–2 km |
| 2 | 1024 m | 16 m | 0.5–1.2 km |
| 3 | 512 m | 8 m | 256–768 m |
| 4 | 256 m | 4 m | 128–384 m |
| 5 | 128 m | 2 m | 64–192 m |
| 6 | 64 m | 1 m | 0–96 m（脚边） |

- **细分规则**：相机到瓦片 AABB 的水平距离 `< splitFactor × size` 且 `level < maxLevel` 时细分（`splitFactor` 基线 0.35，M1 调参）。该规则下叶子数随层级线性增长（每层约 +3 个），在视距 4 km 时典型 **约 30–45 个瓦片**，远低于 64 上限；`select()` 单测断言 `≤ terrainMaxTiles`。
- **裂缝**：每个瓦片四条边各带一条向下延伸的裙边（深度 = 该边最大高度差 + 2 m 余量），并在 `tiles.test.ts` 中以"相邻叶子级差 ≤1、无重叠无空洞"断言覆盖。
- **抖动**：顶点位置在瓦片局部坐标系内计算后加上整米原点，避免大世界坐标 float32 精度丢失；相机近平面 0.1 m、远平面 = 视距 + 余量。

### 5.3 草分圈（中档基线，`grassMaxInstances = 150k`）

| 距离圈 | 单株形态 | 密度 | 估算实例数 |
|-------|---------|-----:|----------:|
| 0–20 m | 3 段、5 三角 | 25 株/m² | ≈ 31k |
| 20–40 m | 2 段、3 三角 | 10 株/m² | ≈ 38k |
| 40–70 m | 1 段、1 三角 | 4 株/m² | ≈ 42k |
| 70–100 m | 1 段、1 三角，开始缩放淡出 | 1.5 株/m² | ≈ 24k |
| 合计 | | | **≈ 135k ≤ 150k** |

- 低档：半径 50 m、密度 ×0.4（≈ 20k）；高档：半径 130 m、密度 ×1.0 并提高近圈密度（≈ 270k ≤ 300k）；超高：密度 ×1.3。
- 每株 y 由 `HeightField.sampleHeight(x,z)` 求得（禁止悬空）；坡面用 `sampleNormal` 对草叶朝向做轻微倾斜对齐；淡出 = 缩放 + 与地面色混合，无 alpha 排序问题。
- 风摆：顶点位移 ∝ `windStrength × (1+gust) × heightFactor² × (sin(ωt + k·pos + phase) + 0.4·sin(2.3ωt + 0.7·k·pos))`，`phase` 由实例哈希给出。

### 5.4 时间 / 天体 / 环境

- `dayLengthMinutes = 24`（1 现实分钟 = 1 游戏小时，A5 确认），起始 07:00；倍率 0.1–100，可暂停/跳转。
- 太阳：简化赤纬模型（纬度默认 30.5°，对应成都），由 `hours` 求时角 → 高度角/方位角；月亮方向取与太阳近似相对的轨道并叠加月相周期；`siderealAngle` 随 `hours` 线性增加驱动星空旋转。
- 环境求解顺序：太阳高度角 → 白天/蓝调/夜晚/月光权重 → 天空天顶/地平线色、方向光色与强度、环境光 → 叠加天气权重（雾密度/云量/曝光/饱和度）。**所有渲染 pass 只读这一份 `Environment`**，保证"天空与光照一致"。

### 5.5 控制器

- 水平速度用一阶响应 `v += (target - v) * (1 - exp(-accel * dt))`，松开后以 `groundDamping` 衰减；空中用 `airControl` 缩放加速度。无急停急转。
- 贴地：`grounded` 时 `y = sampleHeight(x,z)`；上坡直接跟随，下坡用垂直速度限制（不超过 `-2 m/s` 下落跟随）防弹跳；跳跃走 `vy -= gravity*dt` 抛物线，落地时给 `landOffset` 一个 0.08 m 的下沉再指数回弹（纯视觉）。
- 陡坡：`resolveHorizontalMove` 先算目标点坡度，> `maxSlopeRad` 则沿等高线投影剩余位移，若移动后仍为向上陡坡则 `blocked`。
- 视角：鼠标增量按固定步均分、经 `lookDamping` 一阶平滑后累加到 `yaw/pitch`，`pitch` 钳制 ±85°。
- 头部晃动（A6）：仅加在 `getCameraState` 的相机偏移上（垂直 + 左右横滚/侧移），不改变 `PlayerState` 物理值。步频相位 `phase += 每步移动距离 × frequencyPerMeter`；幅度按移动速度与 `sprintScale` 插值，前进/后退均有效；停步后以 `relaxRate` 指数回中。`enabled=false` 或静止时偏移恒为 0。
- 手感预设（A7）：`relaxed` = 慢走 1.5 / 常速 3.2 / 冲刺 6.0 m/s，加速与阻尼较柔，跳跃 1.15 m 偏高飘、落地下沉 0.10 m；`snappy` = 加速更快、阻尼更短、跳跃 0.95 m 更干脆、落地下沉 0.05 m。切换通过 `setFeelPreset`，无需重建控制器。

### 5.6 风、水与星空（A10 细化）

**风场（`world/weather/wind.ts`）**

- 全局状态：`dirRad` 方向、`strength` 强度（归一 0..1，各系统按自身系数缩放）、`gust` 阵风（0..1）。基础风向在 `turnPeriodSec`(120 s) 周期内缓慢摆动 ±`turnRangeDeg`(20°)；阵风由 2–3 个不同周期的正弦叠加（`gustPeriodSec` 3–9 s），幅度 `gustAmp`(0.35)。
- 空间变化：`sample(x,z)` 在全局状态上叠加波长约 `spatialWavelength`(12 m) 的位置相位偏移与 ±15% 强度扰动，避免整片草、水面"齐刷刷"同步。
- 消费者：草摆（幅度 ∝ strength × (1+gust)）、云层平移（速度 ∝ strength）、水面波纹（振幅/频率 ∝ strength，波纹方向对齐风向）、薄雾扩散梯度（可选，M4）；面板可调：风向、风强、阵风（M2 先给风强，M4 补齐）。

**水（`world/water/water.ts` + `WaterPass` + `shaders/water.ts`）**

- 水域来源：全局水位 `waterLevel`（默认 −8 m，可配）；地形 `sampleHeight(x,z) < waterLevel` 即为水域，天然形成湖泊/低洼水塘，不手工摆放。首版不做河流/流动水（预留 `waterFlow` 配置位）。
- 水面网格：地形瓦片加载后，若 `evaluateWaterTile()` 非空，则生成该瓦片的水面网格（33×33，顶点 y = `waterLevel`）；顶点属性 `depth = waterLevel − sampleHeight(x,z)`；`depth ≤ 0` 的顶点吸附到岸线并裁掉，避免水面悬在坡外/水下出现空水面。
- 着色：颜色 = `mix(浅滩青绿, 深水蓝, saturate(depth / deepDepth))`；菲涅尔 `F = F0 + (1−F0)(1−max(dot(N,V),0))^5` 混合 `Environment` 的天空地平线/天顶色；太阳/月亮高光随 `Environment` 方向与色温变化；法线 = 两层反向滚动噪声梯度（滚动速度与方向 ∝ 风向/风强）叠加细波；岸线浅水带半透明与少量白沫（`shorelineFoam`）；雾/曝光沿用全局。
- 交互：涉水减速（水深 > 0.25 m 时水平速度 ×0.75）；相机 y 仍 = 地形高度 + 眼高；不做游泳与水下渲染。草分布排除 `h < waterLevel + 0.15 m` 区域；地形着色在岸线附近混入沙地色。
- 反射：首版不做平面/屏幕空间反射，仅靠天空色 + 菲涅尔近似；若 M3.5 验收观感不足，再评估仅高档开启半分辨率平面反射。
- 渲染顺序：sky(0，含云层) → terrain(10) → water(15) → grass(20) → post(100)；水面在草之前写入深度，草已排除在水下区域，仅岸边交界需要处理遮挡。

**星空（`shaders/sky.ts`，并入 M3）**

- 天球坐标：星点、银河、月亮均由视方向经 `siderealAngle` 旋转到赤道坐标后求值；`siderealAngle` 随游戏时间线性增加（恒星日 ≈ 23 h 56 min 游戏时间），转身与加速时旋转一致。
- 星点：3 层哈希网格——亮星（少量，带柔和光晕）、普通星、暗星底噪；星等按幂律分布；色温取 3000–12000 K 黑体近似；地平线附近按大气消光渐隐并偏暖；闪烁幅度随高度降低并受风轻微扰动（`twinkle`）。
- 银河：沿银道面方向的带状 fbm，叠加暗尘带（低频噪声扣减亮度），偏冷白/微黄；强度 `milkyWayIntensity`，仅在夜晚权重下可见。
- 月亮：方向由 `solar.ts` 给出，圆盘带相位（`moonIllumination`）与柔和光晕，月相周期 29.5 游戏日；月光方向光冷色调，夜晚驱动地形/草/水面微弱高光。
- 流星（加分项）：夜晚权重 > 0.5 时平均每 2–4 分钟 1 颗（`meteorRatePerMin` 0.25），0.4–0.8 s 划过；在 sky 着色器内实现，不增加 draw call。
- 星/月亮度按太阳高度角平滑过渡（日落后渐显、日出前渐隐），与天空散射共用同一 `Environment`。

---

## 6. 性能预算表

### 6.1 验收指标（来自 PRD 4.2）

| 指标 | 中档目标 | 高档上限 | 采集方式 |
|------|---------|---------|---------|
| 帧率 | ≥ 60 FPS @ 1080p | ≥ 60 FPS @ 1440p | `StatsCollector`（rAF 时间差，600 帧滑窗） |
| 帧时间 P95 | ≤ 16.7 ms | ≤ 16.7 ms | 同上 |
| 同屏地形瓦片 | ≤ 48 | ≤ 64 | `TerrainStreamer.stats.rendered` |
| 草实例 | ≤ 15 万 | ≤ 30 万 | `BackendStats.instances` |
| DrawCall | ≤ 200 | ≤ 400 | `BackendStats.drawCalls` + 内部预算拆分 |
| 显存估算 | ≤ 1.5 GB | ≤ 3 GB | `BackendStats.resourceBytes` 记账（几何 + 实例缓冲 + 纹理） |
| 启动到可玩 | ≤ 5 s | ≤ 5 s | `performance.now()` 打点：脚本开始 → 首帧渲染 |

### 6.2 内部预算拆分（用来在设计期约束各系统）

| 子项 | 中档预算 | 高档预算 | 约束手段 |
|------|---------:|---------:|---------|
| 地形几何 | ≤ 48 瓦片 × 8192 三角 ≈ 39 万三角，≤ 48 draw | ≤ 64 瓦片 ≈ 52 万三角，≤ 64 draw | 四叉树 + `maxTiles` 硬上限 |
| 草 | ≤ 15 万株（约 51 万三角），≤ 32 draw | ≤ 30 万株（约 102 万三角），≤ 40 draw | 分圈密度 + 同瓦片合并实例缓冲 |
| 水面（M3.5） | ≤ 12 draw（仅含水瓦片，33×33 网格） | ≤ 20 draw | 仅 `minHeight < waterLevel` 的瓦片生成水面 |
| 天空/日月/星空/云 | 1 draw（全屏三角） | 1 draw（+ 可选半分辨率云 pass） | 单 pass 合成 |
| 合计 DrawCall | **≤ 100**（远低于 200 上限） | **≤ 120**（远低于 400 上限） | 每瓦片一次 draw |
| CPU 逻辑/帧（固定步 + 插值） | ≤ 4 ms | ≤ 4 ms | 纯函数、无分配热路径 |
| 地形瓦片网格重建 | ≤ 2 ms/帧（分帧预算） | ≤ 2 ms/帧 | 时间片队列 |
| 草分布生成 | ≤ 1.5 ms/帧（分帧预算） | ≤ 1.5 ms/帧 | `GrassScheduler` 时间片 |
| 显存记账 | ≤ 800 MB | ≤ 1.8 GB | `resourceBytes` 累计，面板显示 |
| 自动降档阈值 | 2 s 窗口内 P95 > 20 ms → 降一档（先降草密度/半径，再降瓦片与云），冷却 5 s；只降不弹；用户手动选档后本次会话不再自动降 | 同左 | `StatsCollector.onSustainedSlowP95` |
| 帧率上限 | 不设人工上限（A5）；浏览器内受 rAF/刷新率约束 | 同左 | 不锁帧 |

> 说明：基准机性能未定义前，上述"≥60 FPS"以开发基准机（独显或 Apple Silicon）为准；M1 验收时把基准机 GPU/CPU 型号写入验收记录，后续里程碑沿用同一台。

---

## 7. 里程碑计划（M1–M5）与验收标准

> 每个里程碑独立可运行，严格"一次只做一个里程碑"。每个里程碑开工前只输出该阶段的文件清单+接口变更，再写代码。

### M1 — 地形 + 第一人称漫游

- **范围**：Vite + TS strict + three 工程脚手架；`config/*`、`core/{loop,events,logger,pool}`；`HeightField`、`QuadtreeLod`、`TerrainStreamer`、`TerrainPass`（含裙边、坡度着色、高度雾）；`InputSource`、`PlayerController`（含头部晃动、手感预设）、`collision`；`RendererBackend` + `createBackend`（WebGPU 自动回退 WebGL2，可用 `?backend=webgl2` 强制）；`StatsCollector` + 调试面板（拟物风格，见 2.4 节；F3，默认隐藏，可折叠为 FPS 小铭牌；显示 FPS/P50/P95/P99、瓦片数、坐标、后端类型，并可调画质档/FOV/视距/鼠标灵敏度/晃动开关与幅度/手感预设）；DOM 覆盖层：中心小准星 + 未锁定鼠标时的中文操作提示；最小 Tauri 模板（可选，只验证能打开窗口）。
- **不做**：草、天空散射/星空、云、天气、时间倍率（时间系统 M3）、自动降档（M4）。
- **验收**：
  1. 手动 + 脚本模拟输入连续漫游 ≥ 5 分钟：`|y − sampleHeight| < 0.01 m`（无穿地）、落地无弹跳；固定机位沿道路录屏无明显裂缝/跳变。
  2. 直线行走 ≥ 2 km：同屏瓦片数始终 ≤ 档位上限，`chunk:loaded/unloaded` 成对出现；10 分钟内存采样（`performance.memory` 或 DevTools Heap）无持续上升趋势。
  3. 中档 1080p 平均 ≥ 60 FPS、P95 ≤ 16.7 ms（WebGL2 与 WebGPU 各自记录）。
  4. 修改 `config/controls.ts` 的速度/跳跃高度/灵敏度后行为即时变化（无需改源码逻辑）。
  5. `vitest` 全绿：高度连续性、LOD 选择上限与无洞覆盖、循环固定步、池复用、陡坡阻挡。
  6. 后端探测：强制 `webgl2` 必成功；`auto` 在支持的机器上显示 `webgpu`，在不支持处不报错回退。
- **测试方法**：`pnpm test`；`pnpm dev` 后手动漫游 + 录屏；DevTools Performance 10 分钟内存曲线；面板截图存档。
- **主要风险**：TSL 在实例/自定义雾上的 API 变化 → 见风险表 R3。

### M2 — 草地与风

- **范围**：`utils/rng` 扩展、`world/grass/scatter.ts`、`grass/schedule.ts`、`render/passes/grass-pass.ts`、`shaders/grass.ts`、`world/weather/wind.ts`（全局风场：方向/强度/阵风 + `sample(x,z)` 空间采样）、质量档位的草参数与面板控件（密度/风强可调）。
- **验收**：
  1. 近处草逐株贴地（抽检 1000 株：草根 y 与高度差 < 0.02 m），陡坡不悬空。
  2. 无风/微风/强风三档风摆自然，阵风有起伏；帧率波动 < 10%。
  3. 100 m 处草通过缩放淡出消失，录屏/连拍无硬切。
  4. 低/中/高档切换：实例数与帧率符合 5.3 表；低档帧率回升。
  5. 实例数与帧时间在 6.2 预算内；`scatter.test.ts` 同种子结果一致。
- **测试**：各档位对比截图；面板实例计数；陡坡/水边（低洼）边界检查；1 分钟漫游帧时间 P95 记录。

### M3 — 昼夜循环与星空

- **范围**：`core/time.ts`、`world/sky/solar.ts`、`environment.ts`、`render/passes/sky-pass.ts`、`shaders/sky.ts`（散射近似 + 日月 + 星空/银河/流星，按 5.6 节细化：星等/色温、闪烁、银河尘带、月亮相位光晕、偶发流星）、环境光/雾色接入地形与草、时间控制面板（刻度盘 + 暂停/倍率/跳转）。
- **验收**：
  1. 10× 倍率完整观察 24 h（20 min 真实时长 × 10 倍率 ≈ 2 min）无跳变；日出/正午/日落/蓝调/午夜五个固定时刻截图色温可信。
  2. 夜晚星空随 `siderealAngle` 与视角一致旋转：固定时间下原地转 360° 星图回到原位；加速时星空与月亮同步移动；银河带在无光污染夜空可见。
  3. 暂停/0.1×/10×/100× 生效；暂停时天空、光照、雾色静止；跳转到任意小时立即一致。
  4. 日出时太阳方位角与 `solar.test.ts` 期望一致（误差 < 1°），正午高度角符合纬度公式。
  5. 天空 pass ≤ 1 draw；帧率不因天空下降 > 2%。
- **测试**：固定机位 × 固定时刻的基准截图集；倍率 10× 录屏；`time.test.ts`/`solar.test.ts`/`environment.test.ts`。

### M3.5 — 水系统（A10 追加）

- **范围**：`world/water/water.ts`（`waterDepthAt`、`evaluateWaterTile`）、`render/passes/water-pass.ts`、`shaders/water.ts`、`config/world.ts` 的 `water` 分组、`terrain.ts` 岸线沙地混合、`scatter.ts` 排除水位以下草、面板加水位/波纹强度控件。
- **验收**：
  1. 默认种子下至少出现 3 处自然水域；岸线与地形贴合，固定机位截图无悬空、无缝隙、无"水下空水面"。
  2. 风强 0 → 强：水面由近乎镜面过渡到明显波纹，波纹方向与风向一致；帧率下降 ≤ 3%。
  3. 日出/正午/日落/夜晚四个时刻水面颜色与高光与天空一致（不出现"水面比天空亮/暗一整块"）。
  4. 涉水无穿地、不卡顿；`water.test.ts` 断言 `waterDepthAt` 与 `evaluateWaterTile` 一致、无水瓦片返回 null。
- **测试**：固定机位岸线截图集（三个时刻）；风速对比连拍；`water.test.ts`。
- **主要风险**：WebGL2 下水面透明混合排序 → 水面独立 pass（order 20）且不做 alpha 排序，用深度混合 + 颜色近似；观感不足时仅高档加平面反射。

### M4 — 云 / 雾 / 天气与性能优化

- **范围**：`world/weather/weather.ts`、`shaders/sky.ts` 云层、雾参数化与高度衰减调优、`render/passes/cloud-layer.ts`（如独立）、自动降档（`StatsCollector` → `quality:changed`）、对象池全面接入（瓦片描述符、草缓冲包装、临时向量）、`panel.ts` 完整（时间/天气/质量/雾/风/相机/瓦片/LOD 分布/显存估算）；**Esc 设置页**（正式设置界面：继续/画质/FOV/视距/灵敏度/手感预设/时间流速，中文极简半透明风格，A8）。
- **验收**：
  1. `clear / mist / overcast` 三档可切换且 2–4 s 过渡平滑，截图视觉可信（薄雾能见度下降、阴天无硬阴影、云量增加）。
  2. 自动降档：人为压高负载（超高密度草 + 100× 时间）→ 2 s 内 P95 超 20 ms 后降一档并记录日志，帧时间回落；冷却期内不连续降档。
  3. 压力测试 5 分钟：P95 ≤ 16.7 ms（中档）、无周期性卡顿（帧时间标准差稳定）、GC 无持续增长。
  4. 调试面板覆盖 PRD 3.6 全部条目；`quality:changed` 热生效无需重启；Esc 设置页（拟物风格、全中文）可调画质/FOV/视距/灵敏度/手感预设/时间流速并即时生效。
- **测试**：天气三档截图；压力脚本；`weather.test.ts`/`stats.test.ts`；P95 监控导出 CSV。

### M5 — Tauri 打包与配置档位

- **范围**：`src-tauri/` 完整配置（窗口、权限、CSP）、三平台构建脚本（Win: NSIS、macOS: dmg、Linux: deb/AppImage）、启动检测与回退写入日志和面板、用户配置持久化（Tauri store 或 JSON 文件）、错误上报（本地日志文件 + 可选远端）、首启引导（按键说明/画质选择）、Playwright 冒烟。
- **验收**：
  1. 至少一个平台完成干净环境安装 → 启动 → 可玩；另两平台打包产物生成成功。
  2. 不支持 WebGPU 的环境自动回退 WebGL2 并在日志/面板标明；支持者走 WebGPU。
  3. 档位切换无需重启；确需重启的项在面板上明确标注。
  4. 启动到可玩 ≤ 5 s；安装包体积记录在验收文档。
  5. 断网运行正常；无 GPU 环境（软件渲染）给出明确提示而不白屏。
- **测试**：干净虚拟机安装运行；`?backend=webgl2`/禁 GPU 场景；档位矩阵（低/中/高/超高 × 三天气）各截一张图。

---

## 8. 技术风险与回退方案

| # | 风险 | 概率 | 影响 | 触发信号 | 缓解 / 回退 |
|---|------|:---:|:---:|---------|------------|
| R1 | Tauri WebView 不支持 WebGPU | 高（Linux 必现；旧 macOS 必现；Windows 少见） | 首选栈的 WebGPU 路径在这些平台不可用 | `navigator.gpu` 缺失或 `requestAdapter()` 返回 null | 把 WebGL2 当一等后端从 M1 起验证；启动自动回退（D3）。若 Linux WebGL2 性能不达标：接受 Linux 为"低画质可用"，或 M5 后评估 Rust/wgpu 原生壳 |
| R2 | Linux WebKitGTK 图形异常 / WebGL 静默走软件光栅 | 中 | 白屏、闪屏、低帧率 | 日志出现 `AcceleratedSurfaceDMABuf` 报错、FPS 异常低 | 文档给出 `WEBKIT_DISABLE_DMABUF_RENDERER=1`；面板显示后端与适配器标签；软件渲染检测到低 FPS 时自动降到低档并提示 |
| R3 | Three.js TSL / WebGPURenderer API 仍在演进（项目 r18x） | 中 | 升级 breaking、个别特性缺失 | 升级后编译失败或某 pass 报错 | 锁定 three 小版本；所有着色器局限在 `shaders/*.ts`；若某 pass 无法用 TSL 实现，允许该 pass 单独以 WebGL2 GLSL 实现（`RendererBackend` 接口不变） |
| R4 | 草实例过多导致掉帧（尤其 WebGL2 + 核显） | 高 | 体验下降 | 草圈内 P95 > 16.7 ms | 质量档位 + 自动降档 + 远圈降面数/淡出；最坏情况再砍近圈密度 30% 或最远圈半径 |
| R5 | 地形接缝/抖动/穿地 | 中 | 眩晕、穿帮 | 固定机位截图有裂缝；相机 y 偏差 | 裙边 + 统一高度源 + 解析法线 + 瓦片局部坐标；`tiles.test.ts`/`height.test.ts` 回归；M1 内必须清零 |
| R6 | 天空散射解析近似"不像"或性能高 | 中 | 氛围不达标 | 日落色温发灰、ps 帧耗高 | 先用 Preetham 类 + 手工黄昏增强；若仍不满意，切换为预计算 LUT（高档 `skyLut`），低档保留解析式 |
| R7 | 星空旋转错误（"贴图不转"） | 中 | 夜晚体验假 | 转身/加速时星星不动 | 天球坐标系（赤道坐标 × `siderealAngle` × 本地地平转换）由 `solar.test.ts` 锁定；M3 验收做"原地转 360° 回原位"测试 |
| R8 | 单文件膨胀 / 魔法数字 | 中 | 不可维护 | 单文件 > 400 行、散落数字 | 每个里程碑结束做一次行数与常量审计；PR checklist 纳入交付格式 |
| R9 | 固定步长与渲染帧不同步造成相机抖动 | 中 | 行走顿挫 | 60 Hz 显示器外的高刷屏明显 | 插值 `alpha` + 鼠标增量按步均分；M1 在 60/120/144 Hz 屏上目测 + 录屏帧分析 |
| R10 | 启动超时（>5 s） | 低 | 验收不达标 | `performance.now()` 打点 | 首帧只建最小场景（当前瓦片），其余系统分帧就绪；Vite 生产构建 + 代码分割 |

---

## 9. 代码规范与工程约定

- **TypeScript**：`strict: true`、`noUncheckedIndexedAccess: true`、`noImplicitOverride: true`；禁止 `any`（外部未类型化输入用 `unknown` + 类型守卫）。
- **命名**：文件 kebab-case；类 PascalCase；函数/变量 camelCase；常量 UPPER_SNAKE。
- **注释**：每个模块顶部写职责与依赖；关键算法（高度函数、四叉树选叶、风摆公式、星空坐标变换）写思路与复杂度；公开接口写 JSDoc。
- **配置**：一律进 `src/config/`，带默认值与范围注释；实现文件不得出现未解释的数值字面量（除 0/1/-1 等语义显然者）。
- **热路径零分配**：固定步与渲染每帧路径不 `new` 对象/数组；使用 `out` 参数与对象池。
- **错误处理**：后端初始化失败给出可见提示（页面 DOM 文案 + 日志），不静默黑屏；异步任务失败降级并记 `warn`。
- **包管理 / 脚本**：pnpm；`pnpm dev`、`pnpm build`、`pnpm test`、`pnpm test:e2e`、`pnpm tauri build`（M5）。（若团队偏好 npm 可切换，仅 lockfile 差异。）
- **提交粒度**：每里程碑独立可运行；提交信息 `M1: <scope>`。

---

## 10. 本阶段交付格式

1. **本阶段目标**：完成 M0 设计（技术路线、模块边界、接口、数据流、预算、里程碑、风险），不写实现代码。
2. **设计摘要**：见第 2 节（12 项关键决策、模块依赖规则、数据流图）与第 5 节（数值基线）。
3. **文件清单**：新增 `GrassSky-M0设计文档.md`（本文件）；项目目录树与各文件职责见第 3 节。
4. **代码**：本阶段无。
5. **运行与验证**：本阶段无运行物；审阅点见下方"待确认事项"。
6. **已知限制与下一步**：见下。

### 已知限制

- 基准机型号未定，性能预算的"数值验收"需在 M1 开工时确定基准机并记录。
- 草密度/地形振幅等数值是基线，预计 M1–M2 调参会有 ±30% 浮动，结构不变。
- 体积云、LUT 散射、存档、多人等按 PRD 非目标不做。

### 待确认事项

十一项决策已确认（见第 0 节 A1–A11）。包管理器按推荐默认使用 **pnpm**，如需改用 npm 可在进入 M1 时提出。**确认本稿后即进入 M1（地形 + 第一人称漫游）。**

---

## 参考资料

[1] Three.js `WebGPURenderer` 文档：默认优先 WebGPU，不支持时回退 WebGL2；`forceWebGL` 可强制 WebGL2。https://threejs.org/docs/pages/WebGPURenderer.html
[2] WebGPU 实现状态（2026-08）：Safari 26 起 macOS/iOS 默认启用；Linux 浏览器仍在推进。https://webgpu.io
[3] Tauri Linux 图形问题（WebKitGTK、NVIDIA DMABUF、WebGL 静默走软件路径）。https://tauri.app/zh-cn/develop/debug/linux-graphics/
[4] WebKit Features in Safari 26.0（WebGPU 支持）。https://webkit.org/blog/17333/webkit-features-in-safari-26-0/