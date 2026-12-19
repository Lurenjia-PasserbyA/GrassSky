# GrassSky

第一人称自然观赏漫游游戏：超大地形、草海与风、昼夜天空与星空、湖面、云与天气。无战斗、无任务，只有漫步与看风景。

> 当前状态：**M0 设计已完成，环境已就绪，待进入 M1（地形 + 第一人称漫游）**。

## 技术栈

- **壳**：Tauri 2（M5 正式打包；M1–M4 使用浏览器 `vite dev` 开发）
- **语言**：TypeScript（`strict`）
- **渲染**：Three.js `WebGPURenderer` + TSL 着色器；支持 WebGPU 时走 WebGPU，否则自动回退 WebGL2。后期性能优化阶段再转为原生多后端（`RendererBackend` / `RenderPass` 接口已预留）
- **构建 / 测试**：Vite 8、Vitest 5、pnpm

## 快速开始

```bash
pnpm install        # 安装依赖
pnpm dev            # 启动开发服务器 http://localhost:5173
pnpm typecheck      # TypeScript 严格类型检查
pnpm test           # 运行单元测试（Node 环境）
pnpm build          # 类型检查 + 生产构建到 dist/
```

开发调试：可在地址后加 `?backend=webgl2` 强制使用 WebGL2 后端（M1 起生效）。

## 许可协议

本项目采用 [Apache License 2.0](LICENSE) 开源协议。Copyright © 2026 Lurenjia-PasserbyA.

## 文档

- [`docs/PRD.md`](docs/PRD.md) — 需求文档（扩充版）
- [`docs/M0-design.md`](docs/M0-design.md) — M0 设计文档：技术决策 A1–A11、模块边界、接口签名、数据流、性能预算、M1–M5 里程碑与验收标准、风险与回退

### 已确认的核心决策（摘要）

| # | 结论 |
|---|------|
| A1 | 前期 Three.js `WebGPURenderer` + TSL，后期性能阶段转原生多后端 |
| A2 | M1–M4 浏览器 `vite dev` 开发，M5 正式打 Tauri 包 |
| A3 | 每个里程碑交付后停下，等确认再进下一个 |
| A4 | 完整验证：Windows（主）+ Linux（次），支持老硬件回退（WebGPU → WebGL2 → 低档/精简档） |
| A5 | 一昼夜 = 24 分钟现实时间；FPS 不设上限；FOV、视距可调；画面优先、感受优先 |
| A6 | 轻度行走视角晃动（默认开，可调可关） |
| A7 | 两套手感预设：`relaxed`（默认）/ `snappy` |
| A8 | M1 只做调试面板（F3），Esc 设置页 M4 再做 |
| A9 | 中文界面；始终显示小准星；未锁定鼠标时底部显示操作提示 |
| A10 | 风场统一驱动草/云/水；新增水系统（M3.5）；星空含银河/尘带/月相/流星 |
| A11 | 控制面板采用拟物风格（暂定，纯 CSS + SVG） |

## 里程碑

- **M0** 设计 ✅
- **M1** 地形 + 第一人称漫游
- **M2** 草地与风
- **M3** 昼夜循环、星空
- **M3.5** 水系统
- **M4** 云 / 雾 / 天气与性能优化、Esc 设置页
- **M5** Tauri 打包与配置档位

## 目录结构（规划）

```
src/
├─ main.ts          入口：初始化、装配、主循环
├─ config/          全部可调参数（质量档、渲染、世界、控制器）
├─ core/            固定步长循环、时间系统、事件总线、日志、对象池
├─ render/          后端接口与实现、passes、TSL 着色器
├─ world/           地形 / 草 / 水 / 天空 / 天气（纯数据与纯函数）
├─ player/          第一人称控制器、输入、碰撞
├─ debug/           性能统计、HUD、拟物调试面板
└─ utils/           数学、噪声、随机、异步工具
tests/              单元测试（vitest）
docs/               PRD 与设计文档
```