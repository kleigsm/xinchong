import { PET_EDGE_MARGIN, PET_SIZE } from "../shared/constants";

/**
 * 窗口坐标计算的纯逻辑（不依赖 Electron，便于单测）。
 *
 * 轴心：桌宠角色的**中心点**必须留在工作区内，边距 PET_EDGE_MARGIN。
 * 多显示器 / 不同缩放（150%、200%）下，Electron 的 bounds、workArea 都是 DIP，
 * 这套公式与缩放无关；所以只要把"目标工作区"传进来，就能覆盖各种显示布局。
 */

export interface WorkArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WindowSize {
  width: number;
  height: number;
}

/** 把窗口位置夹到「角色中心仍在工作区内」 */
export function clampWindowToWorkArea(
  x: number,
  y: number,
  width: number,
  height: number,
  area: WorkArea,
): { x: number; y: number } {
  // 角色：水平居中、贴底
  const petCenterX = width / 2;
  const petCenterY = height - PET_SIZE / 2;

  const minX = area.x + PET_EDGE_MARGIN - petCenterX;
  const maxX = area.x + area.width - PET_EDGE_MARGIN - petCenterX;
  const minY = area.y + PET_EDGE_MARGIN - petCenterY;
  const maxY = area.y + area.height - PET_EDGE_MARGIN - petCenterY;

  return {
    x: Math.min(Math.max(x, minX), maxX),
    y: Math.min(Math.max(y, minY), maxY),
  };
}

/** 窗口实际尺寸与基线尺寸是否差超过容差（透明窗口在 Windows 上会多约 1px 边框） */
export function isSizeDrifted(width: number, height: number, baseline: WindowSize): boolean {
  return (
    Math.abs(width - baseline.width) > 1 || Math.abs(height - baseline.height) > 1
  );
}
