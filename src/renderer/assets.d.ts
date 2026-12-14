// 这个文件不能有顶层 import/export，否则 declare module 会变成模块扩展而失效。

declare module "*.png" {
  const src: string;
  export default src;
}

declare module "*.webp" {
  const src: string;
  export default src;
}

// 音效文件（C2）：Vite 会把它们转成 URL 字符串
declare module "*.wav" {
  const src: string;
  export default src;
}

declare module "*.ogg" {
  const src: string;
  export default src;
}

declare module "*.mp3" {
  const src: string;
  export default src;
}

declare module "*.css" {
  const content: string;
  export default content;
}

/**
 * Vite 的 `import.meta.glob`（P2-8 台词发声用它一次性收集音频文件）。
 * 项目没装 vite/client 类型，手写一个最小声明即可。
 */
interface ImportMeta {
  glob<T = unknown>(
    pattern: string | string[],
    options?: {
      eager?: boolean;
      import?: string;
      query?: string;
      exhaustive?: boolean;
    },
  ): Record<string, T>;
}