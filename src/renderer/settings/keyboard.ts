/**
 * P1-14 设置面板可访问性：键盘导航与高对比度的纯逻辑。
 *
 * 放在单独文件里是为了能单测——窗口焦点、prefers-contrast 这些在测试环境里没有，
 * 但"下一个该聚焦谁""要不要开高对比度"本身是纯判断。
 */

/** 导航项里的方向键行为：上/下循环，Home/End 跳到首尾 */
export type NavKey = "ArrowDown" | "ArrowUp" | "Home" | "End";

/**
 * 根据当前索引和按键算出下一个索引。
 * 越界时**循环**：在最后一项按 ↓ 回到第一项（比卡住更符合直觉，也和浏览器标签页一致）。
 */
export function nextNavIndex(current: number, total: number, key: NavKey): number {
  if (total <= 0) return 0;
  if (current < 0 || current >= total) return key === "ArrowUp" || key === "End" ? total - 1 : 0;

  switch (key) {
    case "ArrowDown":
      return (current + 1) % total;
    case "ArrowUp":
      return (current - 1 + total) % total;
    case "Home":
      return 0;
    case "End":
      return total - 1;
  }
}

/**
 * 是否启用高对比度：**手动开关或系统设置，任一为真就开**。
 *
 * 为什么不只靠 CSS 的 `@media (prefers-contrast: more)`：
 * 用户可能在系统里没开、但就是想给这个桌宠开高对比度；也可能反之。
 * 两者取"或"，覆盖两种情况。
 */
export function shouldUseHighContrast(setting: boolean | undefined, prefersMore: boolean): boolean {
  return setting === true || prefersMore;
}

/** Esc 的第一下应该做什么：正在输入框里编辑时先退出输入，别直接关窗 */
export function escapeAction(activeTagName: string | null | undefined): "blur" | "close" {
  const tag = (activeTagName ?? "").toUpperCase();
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" ? "blur" : "close";
}

/**
 * 重渲染后滚动位置（BUG-029）。
 *
 * 设置项改动会 reload 整页；同一个 tab 重渲染要留在原地，
 * 只有切到别的 tab 才回到页顶。
 */
export function scrollTopAfterRender(previousPage: string, nextPage: string, currentScrollTop: number): number {
  if (previousPage !== nextPage) return 0;
  return Number.isFinite(currentScrollTop) && currentScrollTop > 0 ? currentScrollTop : 0;
}
