import { BUBBLE_DURATION_MS } from "../shared/constants";

/**
 * 台词气泡。
 *
 * 行为：
 * - 显示一句话，停留 durationMs 后自动淡出
 * - 期间再次调用 show() 会直接替换文本并重置计时
 * - 不做打字机效果（会拉长停留时间，且对性能不友好）
 */
export class SpeechBubble {
  private el: HTMLElement;
  private hideTimer: number | null = null;
  /** 可点击气泡（例如聊天失败时 → 打开设置）的动作 */
  private action: (() => void) | null = null;

  constructor(
    el: HTMLElement,
    private readonly onActionableChange?: () => void,
  ) {
    this.el = el;
    this.el.addEventListener("click", () => {
      if (!this.action) return;
      const action = this.action;
      this.hide();
      action();
    });
  }

  show(text: string, durationMs = BUBBLE_DURATION_MS): void {
    if (!text) return;

    this.el.textContent = text;
    this.el.classList.add("visible");
    this.setAction(null);
    this.scheduleHide(durationMs);
  }

  /** 显示一个可点击的气泡（整块气泡可点，用于「点这里去设置」这类提示） */
  showAction(text: string, durationMs: number, action: () => void): void {
    if (!text) return;

    this.el.textContent = text;
    this.el.classList.add("visible");
    this.setAction(action);
    this.scheduleHide(durationMs);
  }

  private setAction(action: (() => void) | null): void {
    const changed = (this.action === null) !== (action === null);
    this.action = action;
    this.el.classList.toggle("clickable", action !== null);
    if (changed) this.onActionableChange?.();
  }

  private scheduleHide(durationMs: number): void {
    if (this.hideTimer !== null) window.clearTimeout(this.hideTimer);
    this.hideTimer = window.setTimeout(() => this.hide(), durationMs);
  }

  hide(): void {
    this.el.classList.remove("visible");
    this.setAction(null);
    if (this.hideTimer !== null) {
      window.clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
  }

  destroy(): void {
    this.hide();
  }
}
