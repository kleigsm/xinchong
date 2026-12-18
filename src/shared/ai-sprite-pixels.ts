/**
 * AI 雪碧图的像素级纯函数（不依赖 Electron，可在 Node 单测）。
 *
 * 约定：传入的是 Electron `nativeImage.toBitmap()` 的原始 BGRA 字节
 * （Windows 上每像素 B,G,R,A 四字节；alpha 在第 4 字节）。这里只做
 * 「找非透明包围盒」「把连通背景变透明」两件事，真正的缩放/拼图在主进程用 nativeImage 做。
 */

export interface AlphaBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 非透明像素（alpha ≥ threshold）的包围盒；全透明返回 null */
export function alphaBoundingBox(
  bitmap: Uint8Array,
  width: number,
  height: number,
  threshold = 16,
): AlphaBox | null {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (bitmap[(y * width + x) * 4 + 3] < threshold) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < minX || maxY < minY) return null;
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

/** 已经是透明底的图占比（alpha < 250 的像素比例，包含半透明边缘） */
export function transparentRatio(bitmap: Uint8Array, width: number, height: number): number {
  const total = width * height;
  if (total <= 0) return 0;
  let transparent = 0;
  for (let i = 3; i < bitmap.length; i += 4) {
    if (bitmap[i] < 250) transparent += 1;
  }
  return transparent / total;
}

function colorDistanceSq(bitmap: Uint8Array, pixel: number, r: number, g: number, b: number): number {
  const offset = pixel * 4;
  const dr = bitmap[offset + 2] - r;
  const dg = bitmap[offset + 1] - g;
  const db = bitmap[offset] - b;
  return dr * dr + dg * dg + db * db;
}

/**
 * 把「连通到图像边缘的均匀背景色」变成透明（自动抠图兜底）。
 *
 * 模型被要求输出纯白背景；但部分 OpenAI 兼容厂商不支持透明 PNG，会返回白底。
 * 这里从四边做 flood fill：只清掉与边缘连通、且颜色接近边缘平均值的像素，
 * 不会误删衣服/眼睛里的白色（它们被轮廓线包围，不与边缘连通）。
 * 已经是透明底的图直接返回 removed=false；背景不均匀时返回 ok=false（让上层重试）。
 */
export function removeConnectedBackground(
  bitmap: Uint8Array,
  width: number,
  height: number,
  tolerance = 40,
): { ok: boolean; removed: boolean; reason?: string } {
  if (width <= 0 || height <= 0 || bitmap.length < width * height * 4) {
    return { ok: false, removed: false, reason: "图片像素数据不完整" };
  }
  if (transparentRatio(bitmap, width, height) >= 0.03) {
    return { ok: true, removed: false };
  }

  // 取四条边（每隔几像素采样，避免超长边拖慢）
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let samples = 0;
  const sampleStep = Math.max(1, Math.floor(Math.max(width, height) / 128));
  const sample = (x: number, y: number): void => {
    const offset = (y * width + x) * 4;
    sumB += bitmap[offset];
    sumG += bitmap[offset + 1];
    sumR += bitmap[offset + 2];
    samples += 1;
  };
  for (let x = 0; x < width; x += sampleStep) {
    sample(x, 0);
    sample(x, height - 1);
  }
  for (let y = 0; y < height; y += sampleStep) {
    sample(0, y);
    sample(width - 1, y);
  }
  const r = Math.round(sumR / samples);
  const g = Math.round(sumG / samples);
  const b = Math.round(sumB / samples);

  // 背景须大致均匀：边缘像素绝大多数接近平均色
  let near = 0;
  let borderSamples = 0;
  const countBorder = (x: number, y: number): void => {
    if (colorDistanceSq(bitmap, y * width + x, r, g, b) <= tolerance * tolerance * 2) near += 1;
    borderSamples += 1;
  };
  for (let x = 0; x < width; x += sampleStep) {
    countBorder(x, 0);
    countBorder(x, height - 1);
  }
  for (let y = 0; y < height; y += sampleStep) {
    countBorder(0, y);
    countBorder(width - 1, y);
  }
  if (near / Math.max(1, borderSamples) < 0.65) {
    return { ok: false, removed: false, reason: "返回图没有透明底，且背景颜色不统一，无法自动抠图" };
  }

  const total = width * height;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;
  const toleranceSq = tolerance * tolerance;
  const enqueue = (index: number): void => {
    if (visited[index]) return;
    if (colorDistanceSq(bitmap, index, r, g, b) > toleranceSq) return;
    visited[index] = 1;
    queue[tail] = index;
    tail += 1;
  };
  for (let x = 0; x < width; x += 1) {
    enqueue(x);
    enqueue((height - 1) * width + x);
  }
  for (let y = 0; y < height; y += 1) {
    enqueue(y * width);
    enqueue(y * width + width - 1);
  }
  while (head < tail) {
    const index = queue[head];
    head += 1;
    const x = index % width;
    const y = (index - x) / width;
    if (x > 0) enqueue(index - 1);
    if (x < width - 1) enqueue(index + 1);
    if (y > 0) enqueue(index - width);
    if (y < height - 1) enqueue(index + width);
  }
  if (tail === 0) return { ok: false, removed: false, reason: "返回图没有可识别的背景" };
  for (let i = 0; i < tail; i += 1) {
    const offset = queue[i] * 4;
    // 透明像素的 RGB 也清零：部分 nativeImage 路径按预乘 alpha 处理，
    // 留下 (255,255,255,0) 这种无效预乘值会在缩放后变成不透明白块。
    bitmap[offset] = 0;
    bitmap[offset + 1] = 0;
    bitmap[offset + 2] = 0;
    bitmap[offset + 3] = 0;
  }
  return { ok: true, removed: true };
}
