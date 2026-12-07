// 플랜 13-5: 머리줄의 버전 꼬리표 — package.json의 version에서 앞 두 자리만, 1.0 전에는 '베타' (DESIGN 7.3)

import { describe, expect, it } from "vitest";
import { versionLabel } from "@/lib/core/version";

describe("versionLabel", () => {
  it("0.x는 '베타 v0.x'로, 앞 두 자리만 보인다", () => {
    expect(versionLabel("0.1.0")).toBe("베타 v0.1");
    expect(versionLabel("0.1.7")).toBe("베타 v0.1");
    expect(versionLabel("0.12.3")).toBe("베타 v0.12");
  });

  it("1.0부터는 '베타' 없이 보인다", () => {
    expect(versionLabel("1.0.0")).toBe("v1.0");
    expect(versionLabel("2.5.1")).toBe("v2.5");
  });

  it("읽을 수 없으면 꼬리표를 보이지 않는다(빈 글)", () => {
    for (const v of ["", "abc", "1", "x.y.z", undefined]) expect(versionLabel(v), String(v)).toBe("");
  });

  it("-beta 같은 꼬리가 붙어도 숫자만 읽는다", () => {
    expect(versionLabel("0.2.0-rc.1")).toBe("베타 v0.2");
  });
});
