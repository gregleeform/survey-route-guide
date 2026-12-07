// 문구 규칙: 화면 · 안내 · 그림은 "가장 짧은 순서를 만들어요"처럼 최단을 단정하지 않는다 (2026-12-07 사용자 결정).
// 자차는 13곳부터, 대중교통은 늘 최단이 아닐 수 있다. "12곳까지는 가장 짧은 순서를 정확히"처럼 한계를 밝히는 문장은 괜찮다.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..");

function filesUnder(dir: string, exts: string[]): string[] {
  return readdirSync(join(ROOT, dir)).flatMap((name) => {
    const rel = join(dir, name);
    if (statSync(join(ROOT, rel)).isDirectory()) return filesUnder(rel, exts);
    return exts.some((e) => name.endsWith(e)) ? [rel] : [];
  });
}

const SCANNED = [
  "README.md",
  "CLAUDE.md",
  "docs/DESIGN.md",
  ...filesUnder("app", [".tsx", ".ts"]),
  ...filesUnder("components", [".tsx"]),
  ...filesUnder("public/guide", [".svg"]),
];

/** 단정하는 말: '가장 짧은 방문 순서 · 동선'과, 제목 · 목록 · 계산 중 문구의 '가장 짧은 순서' */
const ASSERTIVE = [/가장 짧은 (방문 순서|동선)/, /가장 짧은 순서(?=\s*[,<]|를 계산)/, /가장 짧게/];

describe("문구 — 최단을 단정하지 않는다", () => {
  for (const file of SCANNED) {
    it(`${file}`, () => {
      const text = readFileSync(join(ROOT, file), "utf8");
      for (const pattern of ASSERTIVE) expect(text.match(pattern)?.[0], `${file}: ${pattern}`).toBeUndefined();
    });
  }

  it("한계를 밝히는 문장은 남아 있다 (사용법 · README)", () => {
    for (const file of ["README.md", "components/guide/GuideHome.tsx", "components/guide/Chapters.tsx"]) {
      expect(readFileSync(join(ROOT, file), "utf8"), file).toMatch(/12곳까지는 가장 짧은 순서를 정확히/);
    }
  });
});
