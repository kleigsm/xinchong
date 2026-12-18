/**
 * main.log 轮转的纯逻辑（BUG-033）。
 *
 * 主日志每个写入都 `appendFileSync`；没有上限时长时间运行会无限增长
 * （BUG-028 那种循环告警曾经 1 小时涨到 654KB）。超过 1MB 时把当前文件
 * 改名为 main.log.1，再写新的 main.log；只保留一代旧文件。
 */

export const MAX_MAIN_LOG_BYTES = 1024 * 1024;

/** 当前文件 + 即将写入的字节是否会超过上限（空文件不轮转，直接写） */
export function shouldRotateLog(
  currentBytes: number,
  incomingBytes: number,
  maxBytes: number = MAX_MAIN_LOG_BYTES,
): boolean {
  if (currentBytes <= 0 || incomingBytes <= 0 || maxBytes <= 0) return false;
  return currentBytes + incomingBytes > maxBytes;
}
