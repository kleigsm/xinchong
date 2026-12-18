import { nativeImage, type NativeImage } from "electron";
import {
  AI_SPRITE_CELL,
  AI_SPRITE_COLUMNS,
  AI_SPRITE_HEIGHT,
  AI_SPRITE_ROWS,
  AI_SPRITE_WIDTH,
} from "../shared/ai-sprite";
import {
  alphaBoundingBox,
  removeConnectedBackground,
  transparentRatio,
  type AlphaBox,
} from "../shared/ai-sprite-pixels";

/**
 * AI 雪碧图的图像后处理（主进程；用 Electron nativeImage）。
 *
 * 模型给我们的可能是：透明 PNG 或纯白底 1024×1024。
 * - 透明底：直接用 alpha；
 * - 白底：`removeConnectedBackground` 把与边缘连通的纯色背景抠透明；
 * - 每批的 2×2 四格图：切成四帧，统一按 alpha 包围盒裁边/等比缩放/底边居中；
 * - 最后拼成 4 列 × 5 行、1024×1280 的透明雪碧图，交给现有 L3 导入器校验。
 */

export interface PreparedFrame {
  width: number;
  height: number;
  /** nativeImage.toBitmap() 格式的 BGRA 原始字节 */
  bitmap: Buffer;
}

export type ImagePrepResult<T> =
  | ({ ok: true } & T)
  | { ok: false; error: string };

function decodeImage(buffer: Buffer): NativeImage | null {
  try {
    const image = nativeImage.createFromBuffer(buffer);
    return image.isEmpty() ? null : image;
  } catch {
    return null;
  }
}

/** 把一张图（可能白底）变成透明底 raw bitmap */
function ensureTransparent(
  image: NativeImage,
  label = "图片",
): ImagePrepResult<{ width: number; height: number; bitmap: Buffer }> {
  const { width, height } = image.getSize();
  if (width <= 0 || height <= 0) return { ok: false, error: `${label}读不出来（不是有效图片）` };
  let bitmap = Buffer.from(image.toBitmap());
  if (bitmap.length < width * height * 4) {
    return { ok: false, error: `${label}的像素数据不完整` };
  }
  if (transparentRatio(bitmap, width, height) < 0.03) {
    const matte = removeConnectedBackground(bitmap, width, height);
    if (!matte.ok) return { ok: false, error: `${label}${matte.reason ?? "无法自动抠图"}` };
    if (transparentRatio(bitmap, width, height) < 0.03) {
      return { ok: false, error: `${label}没有可用的透明区域，请确认模型返回白底单角色图` };
    }
  }
  // 透明像素的 RGB 清零，避免非预乘/预乘路径差异在缩放时产生白边。
  for (let i = 0; i < width * height; i += 1) {
    if (bitmap[i * 4 + 3] === 0) {
      bitmap[i * 4] = 0;
      bitmap[i * 4 + 1] = 0;
      bitmap[i * 4 + 2] = 0;
    }
  }
  return { ok: true, width, height, bitmap };
}

function cropBitmap(
  bitmap: Buffer,
  width: number,
  box: AlphaBox,
): PreparedFrame {
  const output = Buffer.alloc(box.width * box.height * 4);
  for (let y = 0; y < box.height; y += 1) {
    const sourceStart = ((box.y + y) * width + box.x) * 4;
    bitmap.copy(output, y * box.width * 4, sourceStart, sourceStart + box.width * 4);
  }
  return { width: box.width, height: box.height, bitmap: output };
}

/** 照片重绘的角色立绘：抠透明、裁掉空白边，保留透明 PNG（不超过 1024） */
export function prepareCharacterImage(
  buffer: Buffer,
): ImagePrepResult<{ png: Buffer; width: number; height: number }> {
  const image = decodeImage(buffer);
  if (!image) return { ok: false, error: "图像服务返回的内容不是可解码的图片" };
  const cleaned = ensureTransparent(image, "生成的角色立绘");
  if (!cleaned.ok) return cleaned;
  const box = alphaBoundingBox(cleaned.bitmap, cleaned.width, cleaned.height);
  if (!box) return { ok: false, error: "生成的角色立绘是空白的" };
  const cropped = cropBitmap(cleaned.bitmap, cleaned.width, box);
  if (Math.max(cropped.width, cropped.height) > 1024) {
    const tooBig = nativeImage.createFromBitmap(cropped.bitmap, { width: cropped.width, height: cropped.height });
    const scale = 1024 / Math.max(cropped.width, cropped.height);
    const resized = tooBig.resize({
      width: Math.round(cropped.width * scale),
      height: Math.round(cropped.height * scale),
      quality: "best",
    });
    const size = resized.getSize();
    return { ok: true, png: resized.toPNG(), width: size.width, height: size.height };
  }
  const png = nativeImage
    .createFromBitmap(cropped.bitmap, { width: cropped.width, height: cropped.height })
    .toPNG();
  return { ok: true, png, width: cropped.width, height: cropped.height };
}

/** 把一批返回的 2×2 四格帧图切成 4 个透明帧（每帧仍有原始像素尺寸，后面统一缩放） */
export function prepareAnimationGrid(
  buffer: Buffer,
): ImagePrepResult<{ frames: PreparedFrame[] }> {
  const image = decodeImage(buffer);
  if (!image) return { ok: false, error: "图像服务返回的内容不是可解码的图片" };
  const { width, height } = image.getSize();
  if (width !== height) {
    return { ok: false, error: `返回图是 ${width}×${height}，不是正方形，无法按 2×2 切成 4 帧` };
  }
  if (width < 128 || width % 2 !== 0) {
    return { ok: false, error: `返回图尺寸 ${width}×${height} 无法按 2×2 切成 4 帧` };
  }
  const cleaned = ensureTransparent(image, "返回的帧图");
  if (!cleaned.ok) return cleaned;
  const half = Math.floor(width / 2);
  const frames: PreparedFrame[] = [];
  for (let row = 0; row < 2; row += 1) {
    for (let col = 0; col < 2; col += 1) {
      const quad = Buffer.alloc(half * half * 4);
      for (let y = 0; y < half; y += 1) {
        const sourceStart = ((row * half + y) * width + col * half) * 4;
        cleaned.bitmap.copy(quad, y * half * 4, sourceStart, sourceStart + half * 4);
      }
      const box = alphaBoundingBox(quad, half, half);
      if (!box) return { ok: false, error: `2×2 帧图的第 ${row * 2 + col + 1} 格是空白的，无法组成动作` };
      frames.push({ width: half, height: half, bitmap: quad });
    }
  }
  return { ok: true, frames };
}

/**
 * 把 20 帧对齐拼成 4×5 雪碧图：
 * - 所有帧用同一个缩放系数（保持角色大小一致）；
 * - 内容底边对齐到每格底部上方 6px、水平居中；
 * - 每格 256×256 透明底。
 */
export function composeSpriteSheet(frames: PreparedFrame[]): ImagePrepResult<{ png: Buffer; width: number; height: number }> {
  const expected = AI_SPRITE_COLUMNS * AI_SPRITE_ROWS;
  if (frames.length !== expected) return { ok: false, error: `需要 ${expected} 帧，实际 ${frames.length} 帧` };
  const boxes: Array<AlphaBox> = [];
  for (let i = 0; i < frames.length; i += 1) {
    const box = alphaBoundingBox(frames[i].bitmap, frames[i].width, frames[i].height);
    if (!box) return { ok: false, error: `第 ${i + 1} 帧是空白的，无法拼成雪碧图` };
    boxes.push(box);
  }
  const maxW = Math.max(...boxes.map((box) => box.width));
  const maxH = Math.max(...boxes.map((box) => box.height));
  const margin = 6;
  const available = AI_SPRITE_CELL - margin * 2;
  const scale = Math.min(available / maxW, available / maxH);
  const sheet = Buffer.alloc(AI_SPRITE_WIDTH * AI_SPRITE_HEIGHT * 4);

  for (let i = 0; i < frames.length; i += 1) {
    const frame = frames[i];
    const cropped = cropBitmap(frame.bitmap, frame.width, boxes[i]);
    const source = nativeImage.createFromBitmap(cropped.bitmap, { width: cropped.width, height: cropped.height });
    const targetW = Math.max(1, Math.round(cropped.width * scale));
    const targetH = Math.max(1, Math.round(cropped.height * scale));
    const resized = source.resize({ width: targetW, height: targetH, quality: "best" });
    const size = resized.getSize();
    if (size.width > AI_SPRITE_CELL || size.height > AI_SPRITE_CELL) {
      return { ok: false, error: `第 ${i + 1} 帧缩放后超出 ${AI_SPRITE_CELL}px 格子` };
    }
    const pixels = resized.toBitmap();
    const col = i % AI_SPRITE_COLUMNS;
    const row = Math.floor(i / AI_SPRITE_COLUMNS);
    const x = col * AI_SPRITE_CELL + Math.round((AI_SPRITE_CELL - size.width) / 2);
    const y = row * AI_SPRITE_CELL + AI_SPRITE_CELL - margin - size.height;
    for (let sy = 0; sy < size.height; sy += 1) {
      const destStart = ((y + sy) * AI_SPRITE_WIDTH + x) * 4;
      const sourceStart = sy * size.width * 4;
      pixels.copy(sheet, destStart, sourceStart, sourceStart + size.width * 4);
    }
  }

  const png = nativeImage
    .createFromBitmap(sheet, { width: AI_SPRITE_WIDTH, height: AI_SPRITE_HEIGHT })
    .toPNG();
  return { ok: true, png, width: AI_SPRITE_WIDTH, height: AI_SPRITE_HEIGHT };
}
