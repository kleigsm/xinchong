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
export type UserVoiceLoader = (packId: string, key: string) => Promise<string | null>;

export class SpeechPlayer {
  private enabled = true;
  private volume = 1;
  /** 当前正在播的元素：新台词来了直接掐掉，不排队 */
  private current: HTMLAudioElement | null = null;
  /**
   * P2-8 延迟优化：按 URL 复用同一个 Audio 元素。
   *
   * 旧实现每次播放都 `new Audio(url)` → 每次重新解析/读文件/建元素，
   * 实测点击到播放 20–90ms，不能稳定满足 50ms。缓存 + 预热后同一资源的
   * play() 直接走已加载好的媒体，省掉重复初始化。
   */
  private audioCache = new Map<string, HTMLAudioElement>();
  /** 已预热过的「性格:URL」，避免每次切回同性格都重新 load 一遍 */
  private warmed = new Set<string>();
  /** 找不到的台词记下来，避免每次都去 glob 表里扫一遍 */
  private missing = new Set<string>();
  /**
   * P2-8 延迟优化：内置台词预热到 Web Audio 的 AudioBuffer。
   *
   * HTMLAudioElement 即使 cache/预热也会走媒体管线，play() promise 的 resolve
   * 仍有 20–100ms 抖动，无法稳定满足「点击后 50ms 内出声」。
   * AudioBufferSourceNode.start() 是同步调度，不受文件解析/解码影响。
   */
  private ctx: AudioContext | null = null;
  private output: GainNode | null = null;
  private bufferCache = new Map<string, AudioBuffer>();
  private bufferLoading = new Map<string, Promise<AudioBuffer | null>>();
  private activeSource: AudioBufferSourceNode | null = null;
  /** P2-9 当前用户声音包；null = 内置三套音色 */
  private packId: string | null = null;
  private packFiles: Record<string, string> = {};
  /** 台词哈希 → 用户音频 data URL 缓存 */
  private packCache = new Map<string, string>();
  private packLoading = new Map<string, Promise<string | null>>();
  /** 每播一次递增：异步加载回来时如果用户已经点了下一句，就丢弃旧结果 */
  private playSeq = 0;

  constructor(private readonly loadUserVoice?: UserVoiceLoader) {}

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
    if (this.output) this.output.gain.value = this.volume;
  }

  /**
   * P2-9：切换用户声音包。
   *
   * files 是 voice-pack.json 里的「台词哈希 → 文件名」白名单。
   * 声音包只覆盖它包含的台词；没有的条目继续用内置三套音色。
   */
  setVoicePack(packId: string | null, files: Record<string, string> | null): void {
    this.packId = packId;
    this.packFiles = files ? { ...files } : {};
    this.packCache.clear();
    this.packLoading.clear();
    this.stop();
  }

  /**
   * P2-8：预热某个性格会用到的全部台词音频。
   *
   * 只预热当前角色包真正会说的 58 条（每个音色目录里虽然存了全部 174 条，
   * 但当前性格只会用到自己的 58 条），不加载另外两个性格的音频。
   */
  warmUp(personality: string, texts: string[]): void {
    for (const text of texts) {
      const url = resolveVoiceUrl(VOICE_FILES, personality, text);
      if (!url) continue;
      const key = `${personality}:${url}`;
      if (this.warmed.has(key)) continue;
      this.warmed.add(key);
      void this.loadBuffer(url);
    }
  }

  /** 播一句台词。没有对应音频时静默返回 false */
  play(personality: string, text: string): boolean {
    if (!this.enabled) return false;
    const key = voiceKey(text);

    if (this.packId && this.packFiles[key]) {
      const packId = this.packId;
      const cached = this.packCache.get(key);
      if (cached) {
        this.playUrl(cached, personality, key, text, `声音包 ${packId}`);
        return true;
      }

      const seq = ++this.playSeq;
      this.stopCurrent();
      void this.loadPackVoice(packId, key).then((url) => {
        if (seq !== this.playSeq) return;
        if (url) {
          this.playUrl(url, personality, key, text, `声音包 ${packId}`);
          return;
        }
        // 用户包里的文件读不出来：静默回退内置音色，不打断桌宠
        console.log(`[voice] 声音包 ${packId} 读不到 ${key}，回退内置音色`);
        this.playBuiltIn(personality, key, text);
      });
      return true;
    }

    return this.playBuiltIn(personality, key, text);
  }

  private playBuiltIn(personality: string, key: string, text: string): boolean {
    const url = resolveVoiceUrl(VOICE_FILES, personality, text);
    if (!url) {
      if (!this.missing.has(text)) {
        this.missing.add(text);
        console.log(`[voice] 没有音频，静默：${text.slice(0, 12)}…（${key}）`);
      }
      return false;
    }

    const buffer = this.bufferCache.get(url);
    if (buffer) {
      this.playBuffer(buffer, url, personality, key, text);
      return true;
    }

    // 预热还没完成（比如刚启动就点击）：退回 HTMLAudio 路径先出声，不哑掉
    void this.loadBuffer(url);
    this.playUrl(url, personality, key, text);
    return true;
  }

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: "interactive" });
      this.output = this.ctx.createGain();
      this.output.gain.value = this.volume;
      this.output.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    return this.ctx;
  }

  private loadBuffer(url: string): Promise<AudioBuffer | null> {
    const cached = this.bufferCache.get(url);
    if (cached) return Promise.resolve(cached);
    const pending = this.bufferLoading.get(url);
    if (pending) return pending;

    const ctx = this.ensureContext();
    let promise: Promise<AudioBuffer | null>;
    promise = fetch(url)
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.arrayBuffer();
      })
      .then((data) => ctx.decodeAudioData(data))
      .then((buffer) => {
        this.bufferCache.set(url, buffer);
        return buffer;
      })
      .catch(() => null)
      .finally(() => {
        if (this.bufferLoading.get(url) === promise) this.bufferLoading.delete(url);
      });
    this.bufferLoading.set(url, promise);
    return promise;
  }

  private playBuffer(
    buffer: AudioBuffer,
    url: string,
    personality: string,
    key: string,
    text: string,
  ): void {
    this.stop();
    const ctx = this.ensureContext();
    if (ctx.state === "suspended") void ctx.resume();
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.output ?? ctx.destination);
    source.onended = () => {
      if (this.activeSource === source) this.activeSource = null;
    };
    this.activeSource = source;
    try {
      source.start();
    } catch (error) {
      console.warn(`[voice] 播放失败：${String(error)}`);
      this.activeSource = null;
      // 极少数设备上 WebAudio 起不来：退回 HTMLAudio，不能直接没声
      this.playUrl(url, personality, key, text);
      return;
    }
    console.log(`[voice] 播放 ${personality}/${key}（${text.slice(0, 10)}）`);
  }

  private playUrl(
    url: string,
    personality: string,
    key: string,
    text: string,
    userPack?: string,
  ): void {
    this.stop();
    const audio = this.audioForUrl(url);
    audio.volume = this.volume;
    try {
      audio.currentTime = 0;
    } catch {
      // 还没加载到可 seek 的状态时，直接从头 play 即可
    }
    this.current = audio;
    void audio.play().then(
      () => {
        const tag = userPack ? ` [${userPack}]` : "";
        console.log(`[voice] 播放 ${personality}/${key}（${text.slice(0, 10)}）${tag}`);
      },
      (error: unknown) => {
        // 自动播放策略 / 文件损坏：都不该打断桌宠，记一行就够
        console.warn(`[voice] 播放失败：${String(error)}`);
        if (this.current !== audio) return;
        this.current = null;
        // 用户声音包的音频损坏时回退内置，不让台词变成没声音
        if (userPack) this.playBuiltIn(personality, key, text);
      },
    );
  }

  private audioForUrl(url: string): HTMLAudioElement {
    let audio = this.audioCache.get(url);
    if (!audio) {
      audio = new Audio(url);
      audio.preload = "auto";
      this.audioCache.set(url, audio);
      // 某些 Chromium 版本只设 preload 不会立刻开始读；显式 load() 触发预热
      audio.load();
    }
    return audio;
  }

  private loadPackVoice(packId: string, key: string): Promise<string | null> {
    const cached = this.packCache.get(key);
    if (cached) return Promise.resolve(cached);
    const pending = this.packLoading.get(key);
    if (pending) return pending;
    if (!this.loadUserVoice) return Promise.resolve(null);

    let promise: Promise<string | null>;
    promise = this.loadUserVoice(packId, key)
      .then((url) => {
        if (url && this.packId === packId) this.packCache.set(key, url);
        return url;
      })
      .catch(() => null)
      .finally(() => {
        if (this.packLoading.get(key) === promise) this.packLoading.delete(key);
      });
    this.packLoading.set(key, promise);
    return promise;
  }

  private stopCurrent(): void {
    if (this.current) {
      this.current.pause();
      this.current = null;
    }
    if (this.activeSource) {
      try {
        this.activeSource.stop();
      } catch {
        // 已经播完 / 还没 start 的 source，stop 会抛，忽略
      }
      this.activeSource.disconnect();
      this.activeSource = null;
    }
  }

  stop(): void {
    this.playSeq += 1;
    this.stopCurrent();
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
