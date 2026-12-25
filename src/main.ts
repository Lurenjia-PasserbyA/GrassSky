/**
 * GrassSky 入口（M1：地形 + 第一人称漫游）。
 * 职责：唯一装配点 —— 探测后端 → 创建地形/流式/渲染 pass/玩家/输入/HUD/调试面板 → 启动固定步长主循环。
 * 数据流：输入 → PlayerController → TerrainStreamer → TerrainPass → RendererBackend → 屏幕；StatsCollector → DebugPanel。
 */
import './debug/panel.css';
import {
  DEFAULT_FEEL_PRESET,
  FEEL_PRESETS,
  HEAD_BOB_SCALE_RANGE,
  KEYMAP,
  SENSITIVITY_RANGE,
  type FeelPresetId,
} from './config/controls';
import {
  DEFAULT_QUALITY,
  QUALITY_PRESETS,
  TERRAIN_VIEW_DISTANCE_RANGE,
  type QualityId,
  type QualityPreset,
} from './config/quality';
import { RENDER } from './config/render';
import { SPAWN, WORLD } from './config/world';
import { EventBus, type EventMap } from './core/events';
import { createLogger } from './core/logger';
import { GameLoop } from './core/loop';
import { createHud } from './debug/hud';
import { createDebugPanel } from './debug/panel';
import { StatsCollector } from './debug/stats';
import { PlayerController } from './player/controller';
import { InputSource } from './player/input';
import { createBackend, type BackendPreference, type FrameContext, type RenderPass } from './render/backend';
import { TerrainPass } from './render/passes/terrain-pass';
import { clamp } from './utils/math';
import type { CameraState, FrameCounters } from './utils/types';
import { createHeightField } from './world/terrain/height';
import { findSpawnPoint } from './world/terrain/spawn';
import { TerrainStreamer } from './world/terrain/streamer';

const log = createLogger('main');

function parseBackendPreference(): BackendPreference {
  const p = new URLSearchParams(window.location.search).get('backend');
  return p === 'webgl2' || p === 'webgpu' ? p : 'auto';
}

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('view');
  if (!(canvas instanceof HTMLCanvasElement)) throw new Error('页面缺少 #view 画布');

  const bus = new EventBus<EventMap>();
  const height = createHeightField(WORLD.terrain);
  let quality: QualityPreset = QUALITY_PRESETS[DEFAULT_QUALITY];
  let viewDistance: number = quality.terrainViewDistance;

  // —— 渲染后端（自动 WebGPU → WebGL2 回退；?backend=webgl2 强制） ——
  const backend = await createBackend(canvas, parseBackendPreference(), quality);
  log.info(`渲染后端就绪：${backend.caps.kind}（${backend.caps.adapterLabel}）`);
  bus.emit('backend:ready', { kind: backend.caps.kind });

  // —— 地形流式 + 地形 pass ——
  const streamer = new TerrainStreamer(WORLD.terrain, height, bus);
  streamer.setLimits(viewDistance, quality.terrainMaxTiles);
  const terrainPass = new TerrainPass(WORLD.terrain, height, bus, quality);
  await terrainPass.attach(backend);
  backend.registerPass(terrainPass);

  // —— 输入与玩家 ——
  let feelPreset: FeelPresetId = DEFAULT_FEEL_PRESET;
  let sensitivity = FEEL_PRESETS[feelPreset].mouseSensitivity;
  let sensitivityScale = 1;
  const input = new InputSource(sensitivity * sensitivityScale, KEYMAP);
  input.attach(canvas);

  const spawn = findSpawnPoint(height, SPAWN);
  const player = new PlayerController(feelPreset, height, spawn.x, spawn.z);
  log.info(`出生点 (${spawn.x.toFixed(1)}, ${spawn.z.toFixed(1)})，坡度 ${((height.sampleSlope(spawn.x, spawn.z) * 180) / Math.PI).toFixed(1)}°`);
  let fovDeg: number = RENDER.defaultFovDeg;
  const headBob = { enabled: FEEL_PRESETS[feelPreset].headBob.enabled, scale: 1 };
  player.setHeadBob(headBob);

  // —— HUD ——
  const hud = createHud();
  hud.mount();
  input.onPointerLockChange((locked) => hud.setPointerLocked(locked));

  // —— 统计 ——
  const stats = new StatsCollector(600);

  // —— 渲染帧数据（复用对象，避免每帧分配） ——
  const cameraState: CameraState = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
  const counters: FrameCounters = { drawCalls: 0, triangles: 0, instances: 0, resourceBytes: 0 };
  const passes: RenderPass[] = [terrainPass];

  const resize = (): void => {
    backend.resize(Math.max(1, window.innerWidth), Math.max(1, window.innerHeight), window.devicePixelRatio || 1);
  };
  window.addEventListener('resize', resize);
  resize();

  // —— 质量档切换（A8：面板可调，无需重启） ——
  let panelRef: ReturnType<typeof createDebugPanel> | null = null;
  const applyQuality = (id: QualityId): void => {
    if (id === quality.id) return;
    const from = quality.id;
    quality = QUALITY_PRESETS[id];
    viewDistance = quality.terrainViewDistance;
    streamer.setLimits(viewDistance, quality.terrainMaxTiles);
    backend.setQuality(quality);
    terrainPass.setQuality(quality);
    resize();
    bus.emit('quality:changed', { from, to: id, reason: 'manual' });
    panelRef?.setQuality(id);
    log.info(`质量档位 → ${id}（视距 ${viewDistance} m，瓦片上限 ${quality.terrainMaxTiles}）`);
  };

  const panel = createDebugPanel(
    {
      quality: quality.id,
      fovDeg,
      viewDistance,
      sensitivityScale,
      headBob: { ...headBob },
      feelPreset,
    },
    {
      setQuality: (id) => applyQuality(id),
      setFov: (deg) => {
        fovDeg = clamp(deg, RENDER.fovMinDeg, RENDER.fovMaxDeg);
      },
      setViewDistance: (m) => {
        viewDistance = clamp(m, TERRAIN_VIEW_DISTANCE_RANGE.min, TERRAIN_VIEW_DISTANCE_RANGE.max);
        streamer.setLimits(viewDistance, quality.terrainMaxTiles);
      },
      setSensitivity: (scale) => {
        sensitivityScale = clamp(scale, SENSITIVITY_RANGE.min, SENSITIVITY_RANGE.max);
        input.setSensitivity(sensitivity * sensitivityScale);
      },
      setHeadBob: (v) => {
        headBob.enabled = v.enabled;
        headBob.scale = clamp(v.scale, HEAD_BOB_SCALE_RANGE.min, HEAD_BOB_SCALE_RANGE.max);
        player.setHeadBob(headBob);
      },
      setFeelPreset: (id) => {
        feelPreset = id;
        player.setFeelPreset(id);
        sensitivity = FEEL_PRESETS[id].mouseSensitivity;
        input.setSensitivity(sensitivity * sensitivityScale);
        log.info(`手感预设 → ${id}`);
      },
    },
  );
  panelRef = panel;

  window.addEventListener('keydown', (e) => {
    if (e.code === 'F3') {
      e.preventDefault();
      panel.toggle();
    }
  });

  // —— 固定步长主循环 ——
  const fixedDt = 1 / 60;
  const minTile = WORLD.terrain.minTileSize;
  let elapsedSec = 0;
  let lastPanelUpdate = -1;

  const loop = new GameLoop(
    { fixedDt, maxStepsPerFrame: 5 },
    (dt) => {
      elapsedSec += dt;
      player.fixedUpdate(dt, input.consumeMove(), input.consumeLook());
      streamer.update(player.state.x, player.state.z, dt);
    },
    (alpha, frameDtSec) => {
      player.getCameraState(alpha, cameraState);
      counters.drawCalls = 0;
      counters.triangles = 0;
      counters.instances = 0;
      counters.resourceBytes = 0;

      const frame: FrameContext = {
        camera: cameraState,
        fovDeg,
        viewDistance,
        elapsedSec,
        fixedDtSec: fixedDt,
        alpha,
        quality,
        counters,
      };
      for (const p of passes) p.update(frame);
      backend.render(frame);
      stats.recordFrame(frameDtSec * 1000, counters);

      // 面板 2Hz 刷新，避免每帧倒腾 DOM
      if (elapsedSec - lastPanelUpdate >= 0.5) {
        lastPanelUpdate = elapsedSec;
        const s = player.state;
        const st = streamer.stats;
        panel.update({
          snapshot: stats.snapshot,
          tilesRendered: st.rendered,
          tilesBuilt: terrainPass.builtCount,
          pendingTiles: terrainPass.pendingCount,
          levels: st.levels,
          x: s.x,
          z: s.z,
          y: s.y,
          chunkLabel: `${Math.floor(s.x / minTile)} / ${Math.floor(s.z / minTile)}`,
          backendKind: backend.caps.kind,
          adapterLabel: backend.caps.adapterLabel,
          fovDeg,
          viewDistance,
          sensitivityScale,
          quality: quality.id,
          feelPreset,
          headBob: { ...headBob },
        });
      }
    },
  );

  // 启动提示在首帧渲染前移除
  const bootEl = document.getElementById('boot');
  if (bootEl) bootEl.remove();

  loop.start();
  log.info('M1 启动完成：点击画面进入第一人称漫游（F3 调试面板）');

  window.addEventListener('beforeunload', () => {
    loop.stop();
    input.detach();
    hud.dispose();
    panel.dispose();
    terrainPass.dispose();
    backend.dispose();
  });
}

bootstrap().catch((err: unknown) => {
  console.error('[GrassSky] 启动失败', err);
  const bootEl = document.getElementById('boot');
  if (bootEl) bootEl.remove();
  const errEl = document.getElementById('boot-error');
  if (errEl) {
    errEl.hidden = false;
    errEl.textContent = `GrassSky 启动失败：${err instanceof Error ? err.message : String(err)}\n请确认浏览器支持 WebGL2（可尝试在地址后加 ?backend=webgl2）`;
  }
});