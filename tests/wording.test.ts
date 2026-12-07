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

/**
 * 단정하는 말을 찾는다. '가장 짧은 방문 순서 · 동선 · 짧게'는 늘 단정이다.
 * '가장 짧은 순서'는 한계를 밝히는 말("…를 정확히", "…에 가까운", "…와 다를 수 있어요")일 때만 괜찮고, 뒤가 무엇이든 그 밖에는 단정이다
 * (예: "가장 짧은 순서를 추천해요 · 만들어요 · 계산해요 · 보여 줘요", 쉼표 · 제목 끝).
 */
export function findAssertive(text: string): string[] {
  const found: string[] = [];
  for (const m of text.matchAll(/가장 짧은 (방문 순서|동선|순서)|가장 짧게/g)) {
    const after = text.slice(m.index + m[0].length);
    const limit = m[1] === "순서" && /^(를 정확히|에 가까운|와 )/.test(after);
    if (!limit) found.push(m[0] + after.slice(0, 8));
  }
  return found;
}

describe("문구 — 최단을 단정하지 않는다", () => {
  for (const file of SCANNED) {
    it(`${file}`, () => {
      const text = readFileSync(join(ROOT, file), "utf8");
      expect(findAssertive(text), file).toEqual([]);
    });
  }

  it("찾는 방법 자체를 확인한다: 어떤 동사가 와도 단정이고, 한계를 밝히는 말만 괜찮다", () => {
    for (const bad of ["가장 짧은 순서를 추천해요", "가장 짧은 순서를 만들어요", "가장 짧은 순서를 계산하는 중", "가장 짧은 순서, 지도에서", ">가장 짧은 순서<", "가장 짧은 방문 순서를 보여 줘요", "가장 짧은 동선이 나오고", "총 소요 시간이 가장 짧게"]) {
      expect(findAssertive(bad), bad).not.toEqual([]);
    }
    for (const ok of ["12곳까지는 가장 짧은 순서를 정확히 구하고", "가장 짧은 순서에 가까운 순서를 찾아요", "실제로 가장 짧은 순서와 다를 수 있어요", "짧게 다닐 수 있는 방문 순서를 추천해요"]) {
      expect(findAssertive(ok), ok).toEqual([]);
    }
  });

  it("한계를 밝히는 문장은 남아 있다 (사용법 · README)", () => {
    for (const file of ["README.md", "components/guide/GuideHome.tsx", "components/guide/Chapters.tsx"]) {
      expect(readFileSync(join(ROOT, file), "utf8"), file).toMatch(/12곳까지는 가장 짧은 순서를 정확히/);
    }
  });
});
