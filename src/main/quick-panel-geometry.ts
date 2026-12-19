/**
 * 快捷面板的窗口几何。
 *
 * 面板是 320×420 的透明无边框窗口。Windows 125% 等非整数缩放下，
 * 对这类窗口反复调用 `setPosition()` 会让实际窗口宽高每次多出约 1 DIP；
 * 面板跟随桌宠拖动或重复打开时会越变越大。移动时必须用 `setBounds()`
 * 显式带上固定的宽高，不能只改位置。
 */

export const QUICK_PANEL_WIDTH = 320;
export const QUICK_PANEL_HEIGHT = 420;

export interface QuickPanelPoint {
  x: number;
  y: number;
}

export interface QuickPanelArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface QuickPanelBounds extends QuickPanelPoint {
  width: number;
  height: number;
}

/** 给定坐标，返回尺寸固定的面板 bounds。 */
export function quickPanelBoundsAt(x: number, y: number): QuickPanelBounds {
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: QUICK_PANEL_WIDTH,
    height: QUICK_PANEL_HEIGHT,
  };
}

/**
 * 桌宠拖动 dx/dy 后，面板跟随同样位移并夹进当前显示器工作区。
 * 返回的宽高始终是 320×420，不随移动次数增长。
 */
export function quickPanelBoundsFollowing(
  panel: QuickPanelPoint,
  dx: number,
  dy: number,
  area: QuickPanelArea,
): QuickPanelBounds {
  const x = Math.min(
    Math.max(panel.x + dx, area.x),
    area.x + area.width - QUICK_PANEL_WIDTH,
  );
  const y = Math.min(
    Math.max(panel.y + dy, area.y),
    area.y + area.height - QUICK_PANEL_HEIGHT,
  );
  return quickPanelBoundsAt(x, y);
}
