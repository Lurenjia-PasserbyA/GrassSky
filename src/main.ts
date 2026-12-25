/**
 * GrassSky 入口（M4）：唯一装配点 —— 后端 → 时间/天气/天体/风 → 流式/各 pass → 玩家/输入/HUD → 面板/设置 → 主循环。
 * 数据流：输入 → PlayerController → TerrainStreamer / GrassScheduler → passes → RendererBackend；Time+Weather+天体 → Environment → G。
 */
import './debug/panel.css';
import './debug/panel.css';
import { QUALITY_LABELS, QualityController } from './app/quality-controller';
import { FEEL_PRESETS, HEAD_BOB_SCALE_RANGE, KEYMAP, SENSITIVITY_RANGE, type FeelPresetId } from './config/controls';
import { AUTO_DEGRADE, QUALITY_PRESETS, TERRAIN_VIEW_DISTANCE_RANGE, type QualityId } from './config/quality';
import { RENDER } from './config/render';
import { GRASS, SPAWN, TIME, WATER, WEATHER, WIND, WORLD, type WeatherId } from './config/world';
import { EventBus, type EventMap } from './core/events';
import { createLogger } from './core/logger';
import { GameLoop } from './core/loop';
import { TimeSystem } from './core/time';
import { buildPanelInit, buildPanelInfo } from './app/panel-info';
import { createPersister, maybeShowFirstRun, mountAppSettings } from './app/settings-bindings';
import { createHud, hintIfSoftwareRenderer, showToast } from './debug/hud';
import { createDebugPanel } from './debug/panel';
import type { OnboardingHandle } from './app/onboarding';
import type { SettingsHandle, SettingsInit } from './debug/settings';
import { loadOnboardingSeen, loadSettings, type StoredSettings } from './core/storage';
import { StatsCollector } from './debug/stats';
import { PlayerController } from './player/controller';
import { InputSource } from './player/input';
import { createBackend, type BackendPreference, type FrameContext, type RenderPass } from './render/backend';
import { GrassPass } from './render/passes/grass-pass';
import { SkyPass } from './render/passes/sky-pass';
import { TerrainPass } from './render/passes/terrain-pass';
import { WaterPass } from './render/passes/water-pass';
import { syncGlobals } from './render/shaders/globals';
import { clamp } from './utils/math';
import type { CameraState, FrameCounters } from './utils/types';
import { GrassScheduler } from './world/grass/schedule';
import { createEnvironment, evaluateEnvironment } from './world/sky/environment';
import { computeCelestial, createCelestial } from './world/sky/solar';
import { createHeightField } from './world/terrain/height';
import { findSpawnPoint } from './world/terrain/spawn';
import { TerrainStreamer } from './world/terrain/streamer';
import { WeatherSystem } from './world/weather/weather';
import { WindSystem } from './world/weather/wind';

const log = createLogger('main');

function parseBackendPreference(params: URLSearchParams): BackendPreference {
  const p = params.get('backend');
  return p === 'webgl2' || p === 'webgpu' ? p : 'auto';
}

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('view');
  if (!(canvas instanceof HTMLCanvasElement)) throw new Error('页面缺少 #view 画布');

  const params = new URLSearchParams(window.location.search);
  const bus = new EventBus<EventMap>();
  const height = createHeightField(WORLD.terrain);
  const store = loadSettings(); // M5：上次会话保存的配置（逐字段校验/钳制）
  const initialQuality = QUALITY_PRESETS[store.quality];

  // —— 渲染后端（自动 WebGPU → WebGL2 回退；?backend=webgl2 强制） ——
  const backend = await createBackend(canvas, parseBackendPreference(params), initialQuality);
  log.info(`渲染后端就绪：${backend.caps.kind}（${backend.caps.adapterLabel}）`);
  bus.emit('backend:ready', { kind: backend.caps.kind });

  // —— 时间 / 天体 / 天气 / 环境 / 风 ——
  const env = createEnvironment();
  const time = new TimeSystem(TIME);
  time.setScale(store.timeScale);
  const hourParam = Number(params.get('hour'));
  if (params.has('hour') && Number.isFinite(hourParam)) time.jumpTo(hourParam);
  const weather = new WeatherSystem(WEATHER, WEATHER.defaultWeather);
  const celestial = createCelestial();
  const solarParams = { latitudeDeg: TIME.latitudeDeg, dayOfYear: TIME.dayOfYear, moonPhase: TIME.moonPhaseStart };
  const wind = new WindSystem(WIND, WORLD.terrain.seed);
  let windScale = store.windScale;
  wind.setStrengthScale(windScale);
  let waterLevel: number = WATER.waterLevel;
  let waveScale = 1;
  let cloudsEnabled = store.cloudsEnabled;
  let fogEnabled = store.fogEnabled;

  // —— 流式与渲染 pass：天空 → 地形 → 水 → 草 ——
  const streamer = new TerrainStreamer(WORLD.terrain, height, bus);
  streamer.setLimits(store.viewDistance, initialQuality.terrainMaxTiles);
  const terrainPass = new TerrainPass(WORLD.terrain, height, bus, initialQuality);
  const skyPass = new SkyPass();
  const grassScheduler = new GrassScheduler(GRASS, height, WORLD.terrain.seed, initialQuality);
  grassScheduler.setWaterLevel(waterLevel, WATER.grassShoreMargin);
  grassScheduler.setDensityScale(store.grassDensity);
  const grassPass = new GrassPass(grassScheduler, GRASS);
  const waterPass = new WaterPass(WATER, height, bus);
  for (const pass of [skyPass, terrainPass, waterPass, grassPass]) {
    await pass.attach(backend);
    backend.registerPass(pass);
  }
  const passes: RenderPass[] = [skyPass, terrainPass, waterPass, grassPass];

  // —— 输入与玩家 ——
  let feelPreset: FeelPresetId = store.feelPreset;
  let sensitivity = FEEL_PRESETS[feelPreset].mouseSensitivity;
  let sensitivityScale = store.sensitivityScale;
  let grassDensity = store.grassDensity;
  const input = new InputSource(sensitivity * sensitivityScale, KEYMAP);
  input.attach(canvas);
  const spawn = findSpawnPoint(height, { ...SPAWN, waterLevel: WATER.waterLevel });
  const player = new PlayerController(feelPreset, height, spawn.x, spawn.z);
  log.info(`出生点 (${spawn.x.toFixed(1)}, ${spawn.z.toFixed(1)})，坡度 ${((height.sampleSlope(spawn.x, spawn.z) * 180) / Math.PI).toFixed(1)}°`);
  let fovDeg: number = store.fovDeg;
  const headBob = { enabled: store.headBob.enabled, scale: store.headBob.scale };
  player.setHeadBob(headBob);
  player.setWaterInteraction(waterLevel, WATER.wadeDepth, WATER.wadeSlow);

  // —— HUD / 统计 / 帧数据 ——
  const hud = createHud();
  hud.mount();
  input.onPointerLockChange((locked) => hud.setPointerLocked(locked));
  const stats = new StatsCollector(600, {
    windowMs: AUTO_DEGRADE.windowMs,
    p95ThresholdMs: AUTO_DEGRADE.p95ThresholdMs,
    cooldownMs: AUTO_DEGRADE.cooldownMs,
  });
  const cameraState: CameraState = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
  const counters: FrameCounters = { drawCalls: 0, triangles: 0, instances: 0, resourceBytes: 0 };
  let aspect = 1;
  const resize = (): void => {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    aspect = w / h;
    backend.resize(w, h, window.devicePixelRatio || 1);
  };
  window.addEventListener('resize', resize);
  resize();

  // —— 质量档控制器（手动 + 自动降档） ——
  let panelRef: ReturnType<typeof createDebugPanel> | null = null;
  let settingsRef: SettingsHandle | null = null;
  const qc = new QualityController(initialQuality, {
    streamer,
    grassScheduler,
    backend,
    terrainPass,
    bus,
    resize,
    onChanged: (preset) => {
      panelRef?.setQuality(preset.id);
      settingsRef?.sync({ quality: preset.id, viewDistance: qc.viewDistance });
      persist();
    },
  });
  if (store.viewDistance !== qc.viewDistance) qc.setViewDistance(store.viewDistance);
  const persist = createPersister((): StoredSettings => ({
    version: 1, quality: qc.quality.id, fovDeg, viewDistance: qc.viewDistance, sensitivityScale, feelPreset,
    timeScale: time.state.scale, headBob: { ...headBob }, cloudsEnabled, fogEnabled, windScale, grassDensity,
  }));
  const sync = (p: Partial<SettingsInit>): void => {
    settingsRef?.sync(p);
    persist();
  };
  if (params.get('autodegrade') === '0') qc.autoDegradeAllowed = false;
  stats.onSustainedSlowP95((p95) => {
    const before = qc.quality.id;
    qc.handleSlow(p95);
    const after = qc.quality.id;
    if (after !== before) showToast(`检测到持续慢帧（P95 ${p95.toFixed(1)} ms），画质已自动降为「${QUALITY_LABELS[after]}」`, 4500);
  });
  const applyManualQuality = (id: QualityId): void => {
    qc.autoDegradeAllowed = false; // 用户手动选档：本次会话不再自动降档（A8）
    qc.apply(id, 'manual');
  };

  // —— 共享设置器（面板与设置页复用同一套回调） ——
  const setFov = (deg: number): void => {
    fovDeg = clamp(deg, RENDER.fovMinDeg, RENDER.fovMaxDeg);
    sync({ fovDeg });
  };
  const setViewDistance = (m: number): void => {
    qc.setViewDistance(clamp(m, TERRAIN_VIEW_DISTANCE_RANGE.min, TERRAIN_VIEW_DISTANCE_RANGE.max));
    sync({ viewDistance: qc.viewDistance });
  };
  const setSensitivity = (scale: number): void => {
    sensitivityScale = clamp(scale, SENSITIVITY_RANGE.min, SENSITIVITY_RANGE.max);
    input.setSensitivity(sensitivity * sensitivityScale);
    sync({ sensitivityScale });
  };
  const setHeadBob = (v: { enabled: boolean; scale: number }): void => {
    headBob.enabled = v.enabled;
    headBob.scale = clamp(v.scale, HEAD_BOB_SCALE_RANGE.min, HEAD_BOB_SCALE_RANGE.max);
    player.setHeadBob(headBob);
    sync({ headBob: { ...headBob } });
  };
  const setFeelPreset = (id: FeelPresetId): void => {
    feelPreset = id;
    player.setFeelPreset(id);
    sensitivity = FEEL_PRESETS[id].mouseSensitivity;
    input.setSensitivity(sensitivity * sensitivityScale);
    sync({ feelPreset: id });
    log.info(`手感预设 → ${id}`);
  };
  const setTimeScale = (scale: number): void => {
    time.setScale(scale);
    sync({ timeScale: time.state.scale });
    log.info(`时间倍率 → ${time.state.scale}×`);
  };
  const setCloudsEnabled = (on: boolean): void => {
    cloudsEnabled = on;
    sync({ cloudsEnabled: on });
  };
  const setFogEnabled = (on: boolean): void => {
    fogEnabled = on;
    sync({ fogEnabled: on });
  };

  // —— 调试面板（F3） ——
  const panel = createDebugPanel(
    buildPanelInit({
      quality: qc.quality.id, fovDeg, viewDistance: qc.viewDistance, sensitivityScale, feelPreset, headBob, windScale,
      grassDensity, timeScale: time.state.scale, timePaused: time.state.paused, weather: weather.current,
      waterLevel, waveScale, cloudsEnabled, fogEnabled,
    }),
    {
      setQuality: applyManualQuality,
      setFov,
      setViewDistance,
      setSensitivity,
      setHeadBob,
      setFeelPreset,
      setWindScale: (scale) => {
        windScale = clamp(scale, WIND.strengthScaleRange.min, WIND.strengthScaleRange.max);
        wind.setStrengthScale(windScale);
        persist();
      },
      setGrassDensity: (scale) => {
        grassDensity = clamp(scale, GRASS.densityScaleRange.min, GRASS.densityScaleRange.max);
        grassScheduler.setDensityScale(grassDensity);
        persist();
      },
      setTimePaused: (paused) => {
        if (paused) time.pause();
        else time.resume();
      },
      setTimeScale,
      jumpTime: (hours) => time.jumpTo(hours),
      setWeather: (id: WeatherId) => {
        weather.setWeather(id);
        bus.emit('weather:changed', { to: id });
        log.info(`天气 → ${WEATHER.presets[id].label}（${WEATHER.blendSec}s 过渡）`);
      },
      setWaterLevel: (level) => {
        waterLevel = clamp(level, WATER.levelRange.min, WATER.levelRange.max);
        waterPass.setWaterLevel(waterLevel);
        grassScheduler.setWaterLevel(waterLevel, WATER.grassShoreMargin);
        player.setWaterInteraction(waterLevel, WATER.wadeDepth, WATER.wadeSlow);
        log.info(`水位 → ${waterLevel.toFixed(1)} m`);
      },
      setWaveScale: (scale) => {
        waveScale = clamp(scale, WATER.strengthScaleRange.min, WATER.strengthScaleRange.max);
      },
      setCloudsEnabled,
      setFogEnabled,
    },
  );
  panelRef = panel;

  // —— Esc 设置页（拟物半透明覆盖层；打开时释放指针锁定） ——
  const settings = mountAppSettings({
    read: () => ({
      quality: qc.quality.id, fovDeg, viewDistance: qc.viewDistance, sensitivityScale, feelPreset,
      timeScale: time.state.scale, headBob: { ...headBob }, cloudsEnabled, fogEnabled,
    }),
    onOpen: () => {
      if (document.pointerLockElement) document.exitPointerLock();
    },
    setQuality: applyManualQuality,
    setFov,
    setViewDistance,
    setSensitivity,
    setFeelPreset,
    setTimeScale,
    setHeadBob,
    setCloudsEnabled,
    setFogEnabled,
  });
  settingsRef = settings;
  const onboarding: OnboardingHandle | null = maybeShowFirstRun(!loadOnboardingSeen() || params.get('onboarding') === '1', {
    initialQuality: qc.quality.id, backendKind: backend.caps.kind, adapterLabel: backend.caps.adapterLabel,
    onChoose: (id) => {
      qc.autoDegradeAllowed = true; // 引导选档仍保留自动降档（老硬件兜底）
      qc.apply(id, 'manual');
    },
  });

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
      time.update(dt);
      weather.update(dt);
      wind.update(elapsedSec);
      player.fixedUpdate(dt, input.consumeMove(), input.consumeLook());
      streamer.update(player.state.x, player.state.z, dt);
      grassScheduler.update(player.state.x, player.state.z);
    },
    (alpha, frameDtSec) => {
      const quality = qc.quality;
      player.getCameraState(alpha, cameraState);
      Object.assign(counters, { drawCalls: 0, triangles: 0, instances: 0, resourceBytes: 0 });

      computeCelestial(time.state.hours, solarParams, celestial);
      evaluateEnvironment(celestial, weather.weights, env);
      if (!cloudsEnabled) env.cloudCoverage = 0;
      if (!fogEnabled) env.fogDensity = 0;
      syncGlobals({
        elapsedSec, env, wind: wind.state, grassRadius: quality.grassRadius, waterLevel, waveScale: WATER.waveStrength * waveScale,
        siderealAngle: celestial.siderealAngle, moonIllumination: celestial.moonIllumination,
      });

      const frame: FrameContext = {
        camera: cameraState, fovDeg, viewDistance: qc.viewDistance, aspect, env, elapsedSec, fixedDtSec: fixedDt, alpha,
        quality, counters,
      };
      for (const p of passes) p.update(frame);
      backend.render(frame);
      stats.recordFrame(frameDtSec * 1000, counters);

      // 面板 2Hz 刷新，避免每帧倒腾 DOM
      if (elapsedSec - lastPanelUpdate >= 0.5) {
        lastPanelUpdate = elapsedSec;
        const s = player.state;
        const st = streamer.stats;
        const gst = grassScheduler.stats;
        panel.update(
          buildPanelInfo({
            snapshot: stats.snapshot, streamer: st, terrain: terrainPass, grass: gst, player: s, caps: backend.caps,
            viewDistance: qc.viewDistance, fovDeg, sensitivityScale, quality: quality.id, feelPreset, headBob,
            windScale, grassDensity, hours: time.state.hours, day: time.state.day, sunAltitudeDeg: celestial.sunAltitudeDeg,
            timeScale: time.state.scale, timePaused: time.state.paused, weather: weather.current, waterTiles: waterPass.stats.tiles,
            waterLevel, waveScale, cloudsEnabled, fogEnabled, minTileSize: minTile,
          }),
        );
      }
    },
  );

  const bootEl = document.getElementById('boot');
  if (bootEl) bootEl.remove();
  loop.start();
  log.info('M4 启动完成：昼夜天空/云、草地风场、水域、自动降档与设置页（点击画面漫游，F3 调试面板，Esc 设置）');
  if (hintIfSoftwareRenderer(backend.caps.adapterLabel, backend.caps.kind)) log.warn(`检测到软件渲染：${backend.caps.adapterLabel}`);

  window.addEventListener('beforeunload', () => {
    loop.stop();
    input.detach();
    hud.dispose();
    panel.dispose();
    settings.dispose();
    onboarding?.dispose();
    persist(true);
    skyPass.dispose();
    waterPass.dispose();
    grassPass.dispose();
    grassScheduler.dispose();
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
