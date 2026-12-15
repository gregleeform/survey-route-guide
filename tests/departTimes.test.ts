import { afterEach, describe, expect, it, vi } from "vitest";
import { loadDepartTimes, saveDepartTimes } from "@/lib/client/departTimeStorage";
import { addDepartTime, MAX_DEPART_TIMES, parseStoredDepartTimes } from "@/lib/core/departTimes";

// Design Ref: §3.3 최근 출발 시각 — 시:분만, 마지막에 쓴 것이 맨 앞, 3개까지 (플랜 22)
describe("최근 출발 시각", () => {
  it("마지막에 쓴 시각이 맨 앞이고 3개까지만 남는다", () => {
    const list = ["08:00", "09:00", "10:00", "11:00"].reduce<string[]>((acc, t) => addDepartTime(acc, t), []);
    expect(MAX_DEPART_TIMES).toBe(3);
    expect(list).toEqual(["11:00", "10:00", "09:00"]);
  });

  it("같은 시각은 하나로 합쳐 맨 앞으로 올린다", () => {
    expect(addDepartTime(["13:30", "09:00", "08:30"], "08:30")).toEqual(["08:30", "13:30", "09:00"]);
  });

  it("깨진 시각은 넣지 않는다", () => {
    expect(addDepartTime(["09:00"], "25:00")).toEqual(["09:00"]);
    expect(addDepartTime(["09:00"], "")).toEqual(["09:00"]);
  });

  it("저장된 글자에서 쓸 수 있는 시각만 읽는다", () => {
    expect(parseStoredDepartTimes(JSON.stringify(["08:30", "25:00", 900, "9:00", "08:30", "09:00", "10:00", "11:00"]))).toEqual(["08:30", "09:00", "10:00"]);
    for (const broken of [null, "", "{", JSON.stringify({ a: 1 }), "3"]) expect(parseStoredDepartTimes(broken)).toEqual([]);
  });
});

describe("최근 출발 시각 저장", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("저장한 것을 다시 읽는다", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) } });
    expect(saveDepartTimes(["08:30", "09:00"])).toBe(true);
    expect(loadDepartTimes()).toEqual(["08:30", "09:00"]);
  });

  it("브라우저가 저장을 막아도 오류 없이 빈 목록 · false", () => {
    const blocked = () => {
      throw new Error("blocked");
    };
    vi.stubGlobal("window", { localStorage: { getItem: blocked, setItem: blocked } });
    expect(loadDepartTimes()).toEqual([]);
    expect(saveDepartTimes(["08:30"])).toBe(false);
  });
});
