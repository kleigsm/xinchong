/**
 * 控制中心与桌宠的置顶层级联动。
 *
 * BUG-030：控制中心盖住桌宠时，临时把桌宠从置顶层放下来。
 * BUG-035：最小化不会触发 Electron 的 hide；如果只在 show/hide 切换，
 * 控制中心最小化后桌宠会一直停在非置顶状态，被其它窗口盖住而无法点击。
 *
 * 这里把事件到覆盖状态的映射单独收口，方便用纯事件序列做回归测试。
 */

export interface SettingsLayerWindow {
  isVisible(): boolean;
  isMinimized(): boolean;
  on(event: "show" | "restore" | "minimize" | "hide", listener: () => void): unknown;
}

/**
 * 绑定控制中心显示/隐藏/最小化/恢复事件。
 *
 * - show / restore：只有窗口真的可见且未最小化，才阻止桌宠置顶；
 * - minimize：立即释放桌宠置顶（不能等 isMinimized 状态刷新）；
 * - hide：释放置顶，并通知调用方清理 AI 雪碧图等临时任务。
 */
export function attachSettingsWindowLayer(
  win: SettingsLayerWindow,
  setCovering: (visible: boolean) => void,
  onHide?: () => void,
): void {
  const sync = (): void => setCovering(win.isVisible() && !win.isMinimized());

  win.on("show", sync);
  win.on("restore", sync);
  win.on("minimize", () => setCovering(false));
  win.on("hide", () => {
    setCovering(false);
    onHide?.();
  });
}
