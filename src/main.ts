/**
 * GrassSky 入口（脚手架占位）。
 * 职责：仅验证工具链（Vite + TypeScript strict + three 依赖解析）可运行。
 * M1 开始时会替换为真正的装配入口：探测渲染后端 → 创建系统 → 启动固定步长主循环。
 */
import * as THREE from 'three';

const statusEl = document.querySelector<HTMLDivElement>('#status');
const webgpuState = 'gpu' in navigator ? 'WebGPU 可用' : 'WebGPU 不可用（将回退 WebGL2）';

if (statusEl) {
  statusEl.textContent = `GrassSky 环境就绪 · three r${THREE.REVISION} · ${webgpuState}`;
}
console.info(`[Bootstrap] three r${THREE.REVISION}, ${webgpuState}`);