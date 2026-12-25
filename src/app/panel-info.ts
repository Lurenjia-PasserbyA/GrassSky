/**
 * 面板状态打包（M5 从 main 抽离）：把各系统运行态汇总为 PanelStateInfo，供调试面板 2Hz 刷新。
 * 职责：仅做字段搬运与派生（区块标签），不修改任何状态、不触 DOM。
 */
import type { FeelPresetId } from '../config/controls';
import type { QualityId } from '../config/quality';
import type { WeatherId } from '../config/world';
import type { PanelInit, PanelStateInfo } from '../debug/panel';
import type { StatsSnapshot } from '../debug/stats';
import type { BackendKind } from '../utils/types';

export interface PanelInfoSource {
  snapshot: StatsSnapshot;
  streamer: { rendered: number; levels: readonly number[] };
  terrain: { builtCount: number; pendingCount: number };
  grass: { instances: number; pendingBlocks: number };
  player: { x: number; y: number; z: number };
  caps: { kind: BackendKind; adapterLabel: string };
  viewDistance: number;
  fovDeg: number;
  sensitivityScale: number;
  quality: QualityId;
  feelPreset: FeelPresetId;
  headBob: { enabled: boolean; scale: number };
  windScale: number;
  grassDensity: number;
  hours: number;
  day: number;
  sunAltitudeDeg: number;
  timeScale: number;
  timePaused: boolean;
  weather: WeatherId;
  waterTiles: number;
  waterLevel: number;
  waveScale: number;
  cloudsEnabled: boolean;
  fogEnabled: boolean;
  minTileSize: number;
}

export function buildPanelInfo(src: PanelInfoSource): PanelStateInfo {
  const s = src.player;
  return {
    snapshot: src.snapshot,
    tilesRendered: src.streamer.rendered,
    tilesBuilt: src.terrain.builtCount,
    pendingTiles: src.terrain.pendingCount,
    levels: src.streamer.levels,
    x: s.x,
    z: s.z,
    y: s.y,
    chunkLabel: `${Math.floor(s.x / src.minTileSize)} / ${Math.floor(s.z / src.minTileSize)}`,
    backendKind: src.caps.kind,
    adapterLabel: src.caps.adapterLabel,
    fovDeg: src.fovDeg,
    viewDistance: src.viewDistance,
    sensitivityScale: src.sensitivityScale,
    quality: src.quality,
    feelPreset: src.feelPreset,
    headBob: src.headBob,
    windScale: src.windScale,
    grassDensity: src.grassDensity,
    grassInstances: src.grass.instances,
    grassPending: src.grass.pendingBlocks,
    hours: src.hours,
    day: src.day,
    sunAltitudeDeg: src.sunAltitudeDeg,
    timeScale: src.timeScale,
    timePaused: src.timePaused,
    weather: src.weather,
    waterLevel: src.waterLevel,
    waveScale: src.waveScale,
    waterTiles: src.waterTiles,
    cloudsEnabled: src.cloudsEnabled,
    fogEnabled: src.fogEnabled,
  };
}

export interface PanelInitSource {
  quality: QualityId;
  fovDeg: number;
  viewDistance: number;
  sensitivityScale: number;
  feelPreset: FeelPresetId;
  headBob: { enabled: boolean; scale: number };
  windScale: number;
  grassDensity: number;
  timeScale: number;
  timePaused: boolean;
  weather: WeatherId;
  waterLevel: number;
  waveScale: number;
  cloudsEnabled: boolean;
  fogEnabled: boolean;
}

/** 构造调试面板初始状态（面板创建时一次性读取） */
export function buildPanelInit(src: PanelInitSource): PanelInit {
  return { ...src, headBob: { ...src.headBob } };
}