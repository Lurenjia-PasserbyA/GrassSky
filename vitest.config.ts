import { defineConfig } from 'vitest/config';

/**
 * Vitest 配置。
 * 职责：单元测试跑在 Node 环境（纯逻辑：噪声、高度、LOD、时间、对象池等），不依赖 GPU。
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});