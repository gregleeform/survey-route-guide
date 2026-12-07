// 플랜 14-1: 예시 파일(public/sample/)을 앱의 읽기 규칙(readParcelFile · 합치기)으로 읽어 본다 (DESIGN 3.1)

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readParcelFile } from "@/lib/client/excel";
import { mergeDuplicateAddresses } from "@/lib/core/address";
import { FORMAT_EXAMPLE_ADDRESSES, SAMPLE_PARCEL_ADDRESSES } from "@/lib/core/sampleRows";

const SAMPLE_DIR = join(process.cwd(), "public", "sample");

function load(name: string): { file: File; bytes: Buffer } {
  const bytes = readFileSync(join(SAMPLE_DIR, name));
  return { file: new File([new Uint8Array(bytes)], name), bytes };
}

const SAMPLE_FILES = ["sample-parcels.xlsx", "sample-parcels.csv"] as const;

describe("예시 파일 — 올리면 5곳이 그대로 읽힌다", () => {
  const readings = new Map<string, string[]>();

  for (const name of SAMPLE_FILES) {
    it(`${name}: 5곳이 읽히고 읽지 못한 줄 · 빈 줄 · 합쳐진 주소가 없다`, async () => {
      const r = await readParcelFile(load(name).file);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.addresses).toHaveLength(5);
      expect(r.unreadableRows).toEqual([]);
      expect(r.blankCount).toBe(0);
      // 제목 행 없이 첫 줄부터 주소다
      expect(r.addresses[0].row).toBe(1);
      const merged = mergeDuplicateAddresses(r.addresses);
      expect(merged.mergedCount).toBe(0);
      expect(merged.parcels).toHaveLength(5);
      readings.set(name, r.addresses.map((a) => a.address));
    });
  }

  it("두 파일의 주소가 같다", () => {
    expect(readings.get("sample-parcels.csv")).toEqual(readings.get("sample-parcels.xlsx"));
  });

  it("파일의 주소는 화면이 아는 목록(SAMPLE_PARCEL_ADDRESSES)과 같고, ① 패널의 엑셀 칸 그림은 그 첫 3줄이다 (플랜 15)", () => {
    expect(readings.get("sample-parcels.xlsx")).toEqual([...SAMPLE_PARCEL_ADDRESSES]);
    expect([...FORMAT_EXAMPLE_ADDRESSES]).toEqual(SAMPLE_PARCEL_ADDRESSES.slice(0, 3));
  });

  it("주소는 '시 구 동 지번' 꼴이고 한글이 깨지지 않았다", () => {
    for (const address of readings.get("sample-parcels.xlsx") ?? []) {
      expect(address, address).toMatch(/^부산 \S+구 \S+동\d*가? \d+(-\d+)?$/);
    }
  });
});

describe("예시 CSV — 엑셀에서 한글이 덜 깨지게 UTF-8 BOM을 붙인다", () => {
  it("파일 맨 앞이 BOM(EF BB BF)이다", () => {
    const { bytes } = load("sample-parcels.csv");
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  });

  it("첫 열만 있고 쉼표가 없다 (다른 열을 읽지 않으니 두 번째 열도 두지 않는다)", () => {
    const text = load("sample-parcels.csv").bytes.toString("utf8").replace(/^﻿/, "");
    for (const line of text.split(/\r?\n/).filter(Boolean)) expect(line).not.toContain(",");
  });
});
