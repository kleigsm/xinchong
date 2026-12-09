import { describe, expect, it } from "vitest";
import { inflateRawSync } from "node:zlib";
import { crc32, createZip, type ZipEntry } from "./zip";

/**
 * ZIP 写入器的单测。
 *
 * 重点不是"能不能跑"，而是**产出的字节流本身合法**：
 * 本地头 / 中央目录 / EOCD 三个签名、CRC、以及用 zlib 解压后能和原文对上。
 * 真实解压验证（Windows 资源管理器）在 docs/log/2026-12-09-p2-15.md 里记了一次。
 */

function readLocalHeader(buffer: Buffer): {
  method: number;
  crc: number;
  compressedSize: number;
  size: number;
  nameLen: number;
  dataStart: number;
} {
  expect(buffer.readUInt32LE(0)).toBe(0x04034b50);
  const method = buffer.readUInt16LE(8);
  const crc = buffer.readUInt32LE(14);
  const compressedSize = buffer.readUInt32LE(18);
  const size = buffer.readUInt32LE(22);
  const nameLen = buffer.readUInt16LE(26);
  const extraLen = buffer.readUInt16LE(28);
  return { method, crc, compressedSize, size, nameLen, dataStart: 30 + nameLen + extraLen };
}

describe("crc32", () => {
  it("和 ZIP 规范里的已知值一致", () => {
    expect(crc32(Buffer.from("hello"))).toBe(0x3610a686);
    expect(crc32(Buffer.from(""))).toBe(0);
  });
});

describe("createZip", () => {
  const entries: ZipEntry[] = [
    { name: "system-info.txt", data: Buffer.from("app=0.1.1\nplatform=win32-x64\n") },
    { name: "崩溃记录.log", data: Buffer.from("[2026-12-09] render-process-gone\n") },
  ];

  it("三个关键签名都在（本地头 / 中央目录 / EOCD）", () => {
    const zip = createZip(entries);
    expect(zip.readUInt32LE(0)).toBe(0x04034b50);
    const eocdOffset = zip.length - 22;
    expect(zip.readUInt32LE(eocdOffset)).toBe(0x06054b50);
    expect(zip.readUInt16LE(eocdOffset + 8)).toBe(entries.length);
    // 中央目录签名出现在 EOCD 之前
    expect(zip.includes(Buffer.from([0x50, 0x4b, 0x01, 0x02]))).toBe(true);
  });

  it("每一条都能解压回原文，CRC 对得上", () => {
    const zip = createZip(entries);
    let offset = 0;
    for (const entry of entries) {
      // 注意：header 里的偏移是相对当前条目的，要加上 offset 才是整包坐标
      const header = readLocalHeader(zip.subarray(offset));
      const payload = zip.subarray(
        offset + header.dataStart,
        offset + header.dataStart + header.compressedSize,
      );
      const restored =
        header.method === 8 ? inflateRawSync(payload) : Buffer.from(payload);

      expect(restored.equals(entry.data)).toBe(true);
      expect(header.crc).toBe(crc32(entry.data));
      expect(header.size).toBe(entry.data.length);
      offset += header.dataStart + header.compressedSize;
    }
  });

  it("中文文件名用 UTF-8 标志位，不会乱码", () => {
    const zip = createZip(entries);
    const comma = zip.indexOf(Buffer.from("崩溃记录", "utf8"));
    expect(comma).toBeGreaterThan(0);
    // bit 11 = UTF-8
    expect(readLocalHeader(zip).method === 8 || readLocalHeader(zip).method === 0).toBe(true);
    expect(zip.readUInt16LE(6) & 0x0800).toBe(0x0800);
  });

  it("空内容也能打包（0 字节条目）", () => {
    const zip = createZip([{ name: "empty.txt", data: Buffer.alloc(0) }]);
    const header = readLocalHeader(zip);
    expect(header.size).toBe(0);
    expect(header.compressedSize).toBe(0);
    expect(header.crc).toBe(0);
  });
});
