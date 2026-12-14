import { ipcMain } from "electron";
import {
  buildInteractiveRegions,
  sanitizeInteractiveRegions,
  type InteractiveRegion,
} from "../shared/interactive-regions";

/**
 * 主进程里保存的「当前交互区域」（P1-11）。
 *
 * 渲染层在输入条打开/关闭等状态变化时通过 `interactive-regions` 通道推过来；
 * `hit-test.ts` 只读这里，不再自己写死角色/输入条的形状。
 * 渲染层还没推送之前，默认只有角色圆——保证启动瞬间桌宠也是可点的。
 */
let regions: InteractiveRegion[] = buildInteractiveRegions({ chatInputOpen: false });

export function setInteractiveRegions(next: unknown): void {
  const cleaned = sanitizeInteractiveRegions(next);
  if (!cleaned) {
    console.warn("[hit] 忽略非法的交互区域推送");
    return;
  }
  regions = cleaned;
}

export function getInteractiveRegions(): readonly InteractiveRegion[] {
  return regions;
}

/** 重置为「只有角色」——窗口重建、渲染层刷新时用 */
export function resetInteractiveRegions(): void {
  regions = buildInteractiveRegions({ chatInputOpen: false });
}

export function registerInteractiveRegionIpc(): void {
  ipcMain.on("interactive-regions", (_event, next: unknown) => {
    setInteractiveRegions(next);
  });
}
