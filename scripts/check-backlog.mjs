#!/usr/bin/env node
/**
 * 校验 docs/BACKLOG.md 的表格有没有被写坏。
 *
 * 背景：2026-12-01 用脚本往任务板插行时，一行被 CR 劈成两行、
 * 另一行多写了一列——GitHub 上整张表直接错位。
 *
 * 检查两件事：
 * 1. 每张表的每一行，列数必须等于该表表头
 * 2. 不能有 `<<<<<<<` / `=======` / `>>>>>>>` 冲突残留
 *
 * 用法：pnpm run check:backlog
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const file = join(root, "docs/BACKLOG.md");
const lines = readFileSync(file, "utf8").split(/\r?\n/);

const cellsOf = (line) => line.split("|").length - 2;

let headerCols = 0;
const problems = [];

lines.forEach((line, index) => {
  const n = index + 1;

  if (/<<<<<<<|^=======$|>>>>>>>/.test(line)) {
    problems.push(`行 ${n}: 有合并冲突残留 → ${line.slice(0, 50)}`);
  }

  // 表头
  if (/^\|\s*ID\s*\|/.test(line)) {
    headerCols = cellsOf(line);
    return;
  }

  // 分隔行
  if (/^\|[\s-]+\|/.test(line)) return;

  // 任务行（以 | ID 形式开头）
  if (/^\|\s*(P[0-3]|C\d|T\d)/.test(line)) {
    const cols = cellsOf(line);
    if (cols !== headerCols) {
      problems.push(`行 ${n}: ${cols} 列，表头是 ${headerCols} 列 → ${line.slice(0, 50)}`);
    }
  }
});

if (problems.length === 0) {
  console.log(`\n✅ docs/BACKLOG.md 表格结构正常（${lines.length} 行）\n`);
} else {
  console.log(`\n❌ docs/BACKLOG.md 有 ${problems.length} 处问题：\n`);
  for (const p of problems) console.log("  " + p);
  console.log("");
  process.exitCode = 1;
}
