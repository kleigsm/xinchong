/**
 * P2-8 台词发声：把气泡里的台词变成声音。
 *
 * 方案（见 `docs/tasks/voice-plan.md` 阶段 1）：**离线预生成，运行时只播文件**
 * —— 不在客户端跑 TTS，模型几百 MB、延迟还高，和我们 136MB 的包体不相称。
 *
 * 文件命名用**文本哈希**而不是数组下标：
 * ```
 * assets/voice/shy/3f2a91c4.ogg
 * ```
 * 好处：以后改台词顺序、增删条目都不会错位（用下标就必须重新对齐整个数组）。
 *
 * **缺文件就静默**：没有对应音频时什么都不做，不回落 TTS、不报错、不占用 CPU。
 * 音色还没定稿时（当前状态），整条链路就是空跑，但点击响应和其它功能完全不受影响。
 */

/** 台词 → 文件名用的哈希（取 SHA-1 前 8 位十六进制） */
export function voiceKey(text: string): string {
  return sha1Hex(text.trim()).slice(0, 8);
}

/** 支持的音频扩展名：正式用 ogg，样片允许 wav/mp3（方便先丢几条试听） */
const EXTENSIONS = [".ogg", ".wav", ".mp3"] as const;

/** Vite 把 assets 里的音频都变成 URL；这里一次性收集，运行时按哈希查表 */
// 注意：glob 的路径是**相对当前文件**的。voice.ts 就在 src/renderer 下，
// 所以这里是 ./assets/...，写成 ../assets/... 会指到 src/assets（一个文件都匹配不到）。
const VOICE_FILES = import.meta.glob("./assets/voice/**/*.{ogg,wav,mp3}", {
  eager: true,
  query: "?url",
  import: "default",
}) as Record<string, string>;

/**
 * 从「路径 → URL」的表里挑出这条台词的音频地址。
 * 抽成纯函数是为了能单测（真正播放需要 Audio 元素）。
 */
export function resolveVoiceUrl(
  files: Record<string, string>,
  personality: string,
  text: string,
): string | null {
  const key = voiceKey(text);
  for (const ext of EXTENSIONS) {
    // 路径形如 ../assets/voice/shy/3f2a91c4.ogg
    const hit = Object.keys(files).find(
      (path) => path.endsWith(`/voice/${personality}/${key}${ext}`),
    );
    if (hit) return files[hit];
  }
  return null;
}

/**
 * 台词播放器。
 *
 * - 同一句连续出现时不叠音（后一句打断前一句）
 * - 静音 / 勿扰由调用方决定要不要调用（这里只负责"能放就放"）
 * - 音频元素复用：每句一个，播完回收，避免长跑用户攒一堆 Audio
 */
export class SpeechPlayer {
  private enabled = true;
  private volume = 1;
  /** 当前正在播的元素：新台词来了直接掐掉，不排队 */
  private current: HTMLAudioElement | null = null;
  /** 找不到的台词记下来，避免每次都去 glob 表里扫一遍 */
  private missing = new Set<string>();

  /** 是否已生成过音频；没生成时整条链路是空操作 */
  get hasAnyVoice(): boolean {
    return Object.keys(VOICE_FILES).length > 0;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.stop();
  }

  setVolume(volume: number): void {
    this.volume = Math.min(1, Math.max(0, Number.isFinite(volume) ? volume : 1));
    if (this.current) this.current.volume = this.volume;
  }

  /** 播一句台词。没有对应音频时静默返回 false */
  play(personality: string, text: string): boolean {
    if (!this.enabled) return false;

    const url = resolveVoiceUrl(VOICE_FILES, personality, text);
    if (!url) {
      if (!this.missing.has(text)) {
        this.missing.add(text);
        console.log(`[voice] 没有音频，静默：${text.slice(0, 12)}…（${voiceKey(text)}）`);
      }
      return false;
    }

    this.stop();
    const audio = new Audio(url);
    audio.volume = this.volume;
    this.current = audio;
    void audio.play().then(
      () => {
        console.log(`[voice] 播放 ${personality}/${voiceKey(text)}（${text.slice(0, 10)}）`);
      },
      (error: unknown) => {
        // 自动播放策略 / 文件损坏：都不该打断桌宠，记一行就够
        console.warn(`[voice] 播放失败：${String(error)}`);
      },
    );
    return true;
  }

  stop(): void {
    if (!this.current) return;
    this.current.pause();
    this.current = null;
  }
}

/* ---------------- SHA-1（同步、无依赖，Node 与浏览器都能跑） ---------------- */

/**
 * 为什么不用 `crypto.subtle.digest`：它是异步的，而"取哈希"要在气泡弹出的同一帧里完成；
 * 也不引第三方库——SHA-1 只有 40 行，且这里不用于安全场景，只当文件名。
 */
export function sha1Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);

  const h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  const ml = bytes.length * 8;

  // 补位：0x80 + 若干 0 + 64 位长度
  const withPad = new Uint8Array((((bytes.length + 9) >> 6) + 1) << 6);
  withPad.set(bytes);
  withPad[bytes.length] = 0x80;
  const view = new DataView(withPad.buffer);
  view.setUint32(withPad.length - 4, ml >>> 0, false);
  view.setUint32(withPad.length - 8, Math.floor(ml / 0x100000000), false);

  const w = new Uint32Array(80);
  for (let offset = 0; offset < withPad.length; offset += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 80; i += 1) {
      const x = w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16];
      w[i] = (x << 1) | (x >>> 31);
    }

    let [a, b, c, d, e] = h;
    for (let i = 0; i < 80; i += 1) {
      let f: number;
      let k: number;
      if (i < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (i < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }
      const temp = (((a << 5) | (a >>> 27)) + f + ((e >>> 0) + k) + w[i]) >>> 0;
      e = d;
      d = c;
      c = (b << 30) | (b >>> 2);
      b = a;
      a = temp;
    }

    h[0] = (h[0] + a) >>> 0;
    h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0;
    h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0;
  }

  return h.map((value) => value.toString(16).padStart(8, "0")).join("");
}
