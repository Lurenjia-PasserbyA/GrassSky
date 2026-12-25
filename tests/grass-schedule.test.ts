import { describe, expect, it } from 'vitest';
import { QUALITY_PRESETS } from '../src/config/quality';
import { GRASS, WORLD } from '../src/config/world';
import { GrassScheduler } from '../src/world/grass/schedule';
import { createHeightField } from '../src/world/terrain/height';

const height = createHeightField(WORLD.terrain);

describe('GrassScheduler（M2 草地块调度器）', () => {
  it('固定步更新 + 时间片构建后产出实例并推进版本号', () => {
    const s = new GrassScheduler(GRASS, height, WORLD.terrain.seed, QUALITY_PRESETS.medium);
    s.update(0, 0);
    for (let i = 0; i < 60; i++) {
      s.runSlice(4);
      s.update(0, 0);
    }
    const st = s.stats;
    expect(st.instances).toBeGreaterThan(0);
    expect(st.blocks).toBeGreaterThan(0);
    expect(s.revisionId).toBeGreaterThan(0);
    expect(s.buffer).not.toBeNull();
    expect(s.instanceCount).toBe(st.instances);
    expect(s.instanceCount).toBeLessThanOrEqual(QUALITY_PRESETS.medium.grassMaxInstances);
    s.dispose();
    expect(s.instanceCount).toBe(0);
  });

  it('小幅移动不触发重建，大位移后活动块集合改变', () => {
    const s = new GrassScheduler(GRASS, height, WORLD.terrain.seed, QUALITY_PRESETS.medium);
    s.update(0, 0);
    for (let i = 0; i < 80; i++) {
      s.runSlice(6);
      s.update(0, 0);
    }
    const rev1 = s.revisionId;
    const before = s.stats.instances;
    s.update(GRASS.rebuildMoveDist * 0.5, 0);
    s.runSlice(6);
    expect(s.revisionId).toBe(rev1);
    // 大位移后重建出新的活动块
    s.update(500, 500);
    for (let i = 0; i < 120; i++) {
      s.runSlice(6);
      s.update(500, 500);
    }
    expect(s.revisionId).toBeGreaterThan(rev1);
    expect(s.stats.instances).toBeGreaterThan(0);
    expect(s.stats.instances).not.toBe(before);
    s.dispose();
  });

  it('草密度倍率改变后实例数随之改变', () => {
    const run = (scale: number): number => {
      const s = new GrassScheduler(GRASS, height, WORLD.terrain.seed, QUALITY_PRESETS.medium);
      s.setDensityScale(scale);
      s.update(0, 0);
      for (let i = 0; i < 80; i++) {
        s.runSlice(6);
        s.update(0, 0);
      }
      const n = s.stats.instances;
      s.dispose();
      return n;
    };
    const low = run(0.5);
    const high = run(1.5);
    expect(low).toBeGreaterThan(0);
    expect(high).toBeGreaterThan(low);
  });

  it('low 质量档（不渲染草）不产出实例', () => {
    const s = new GrassScheduler(GRASS, height, WORLD.terrain.seed, QUALITY_PRESETS.low);
    s.update(0, 0);
    for (let i = 0; i < 20; i++) {
      s.runSlice(4);
      s.update(0, 0);
    }
    expect(s.stats.instances).toBe(0);
    expect(s.instanceCount).toBe(0);
    s.dispose();
  });

  it('水位很高时全部草被排除', () => {
    const s = new GrassScheduler(GRASS, height, WORLD.terrain.seed, QUALITY_PRESETS.medium);
    s.setWaterLevel(1e6, 0.15);
    s.update(0, 0);
    for (let i = 0; i < 60; i++) {
      s.runSlice(6);
      s.update(0, 0);
    }
    expect(s.stats.instances).toBe(0);
    s.dispose();
  });
});