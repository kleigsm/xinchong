import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import { attachSettingsWindowLayer, type SettingsLayerWindow } from "./settings-window-layer";

type LayerEvent = "show" | "restore" | "minimize" | "hide";

class FakeSettingsWindow implements SettingsLayerWindow {
  visible = true;
  minimized = false;
  private readonly emitter = new EventEmitter();

  isVisible(): boolean {
    return this.visible;
  }

  isMinimized(): boolean {
    return this.minimized;
  }

  on(event: LayerEvent, listener: () => void): this {
    this.emitter.on(event, listener);
    return this;
  }

  emit(event: LayerEvent): void {
    this.emitter.emit(event);
  }
}

function setup() {
  const win = new FakeSettingsWindow();
  const states: boolean[] = [];
  let hideCleanups = 0;
  attachSettingsWindowLayer(
    win,
    (covering) => states.push(covering),
    () => {
      hideCleanups += 1;
    },
  );
  return { win, states, getHideCleanups: () => hideCleanups };
}

describe("BUG-035 控制中心最小化后的置顶联动", () => {
  it("最小化时释放桌宠置顶，恢复后重新让出；最小化中的 show 不再盖住桌宠", () => {
    const { win, states } = setup();

    win.emit("show");
    expect(states.at(-1)).toBe(true);

    win.minimized = true;
    win.emit("minimize");
    expect(states.at(-1)).toBe(false);

    // 某些 Windows 路径在最小化状态也可能派发 show；不能再把桌宠放下去。
    win.emit("show");
    expect(states.at(-1)).toBe(false);

    win.minimized = false;
    win.emit("restore");
    expect(states.at(-1)).toBe(true);
  });

  it("hide 仍释放置顶并触发 AI 临时任务清理", () => {
    const { win, states, getHideCleanups } = setup();

    win.emit("show");
    win.visible = false;
    win.emit("hide");

    expect(states.at(-1)).toBe(false);
    expect(getHideCleanups()).toBe(1);
  });
});
