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

export interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * BUG-034：Windows 上主窗口从托盘 hide() 后再 show()，Chromium 会丢掉
 * pointerdown / mousedown（pointermove、pointerup 仍会到达），桌宠看着可见却不能交互。
 * 在 show() 后同步做一次「宽度 +1px → 原 bounds」的原生 setBounds 抖动，
 * 可让输入事件重新送达。
 *
 * 纯函数只负责给出两次 setBounds 的目标，实际调用见 window.ts 的 rearmInputAfterShow()。
 * 注意：在 125% 缩放上这个 Electron 版本的 setBounds 有取整漂移，若把「当前 bounds」
 * 当恢复值，每次 rearm 会多 1 DIP（BUG-038 实测）。调用方必须用 baselineSize 来构造
 * restored，不能拿已经涨大的当前 bounds。
 */
export function getInputRearmBounds(bounds: WindowBounds): {
  temporary: WindowBounds;
  restored: WindowBounds;
} {
  return {
    temporary: { ...bounds, width: bounds.width + 1 },
    restored: { ...bounds },
  };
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

/**
 * 尺寸漂移容差（BUG-028）。
 *
 * 透明无边框窗口在 Windows 高 DPI 下会因系统取整多报 1–2px（125% 实测 320x341 → 320x343），
 * 这是正常误差，不是被拖大。超过 2px（如 BUG-014 的 320×340 → 390×464）才校正。
 */
export const SIZE_DRIFT_TOLERANCE = 2;

/** 窗口实际尺寸与基线尺寸是否差超过容差 */
export function isSizeDrifted(width: number, height: number, baseline: WindowSize): boolean {
  return (
    Math.abs(width - baseline.width) > SIZE_DRIFT_TOLERANCE ||
    Math.abs(height - baseline.height) > SIZE_DRIFT_TOLERANCE
  );
}

/**
 * 保存的窗口位置是否仍落在某个显示器允许的「角色中心可见」范围内（BUG-031）。
 *
 * 如果原显示器被拔掉 / 分辨率变小 / 手改过 settings.json，
 * 没有一块屏能原样容纳这个位置 → 调用方回退到默认右下角。
 */
export function isWindowPositionUsable(
  x: number,
  y: number,
  width: number,
  height: number,
  areas: WorkArea[],
): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(y) || areas.length === 0) return false;
  const centerX = x + width / 2;
  const centerY = y + height - PET_SIZE / 2;
  // 给透明窗口在 125%/150% 下的 1–3px 取整误差留余量；拖到屏幕边缘的
  // clamp 结果本身就在 PET_EDGE_MARGIN 上，仍在范围内。
  const SLACK = 8;
  return areas.some(
    (area) =>
      centerX >= area.x + PET_EDGE_MARGIN - SLACK &&
      centerX <= area.x + area.width - PET_EDGE_MARGIN + SLACK &&
      centerY >= area.y + PET_EDGE_MARGIN - SLACK &&
      centerY <= area.y + area.height - PET_EDGE_MARGIN + SLACK,
  );
}
