import { afterEach, describe, expect, it, vi } from "vitest";
import { KakaoAuthError } from "@/lib/server/kakao";
import { fetchWalkLeg } from "@/lib/server/kakaoWalk";
import { POST } from "@/app/api/route-legs/route";
import type { Coord } from "@/lib/core/types";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const walkOk = (meters: number, seconds: number) => json({ status: "OK", route: { properties: { totalDistance: meters, totalTime: seconds } } });
const A: Coord = { lat: 37.4979, lng: 127.0276 };
const B: Coord = { lat: 37.5062, lng: 127.0345 };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("fetchWalkLeg — 한 구간", () => {
  it("성공하면 미터·초를 km·분으로 바꾼다 (실제 응답: 1555m, 1506초)", async () => {
    const f = vi.fn().mockResolvedValue(walkOk(1555, 1506)) as unknown as typeof fetch;
    expect(await fetchWalkLeg(A, B, "K", f)).toEqual({ ok: true, minutes: 25.1, km: 1.56 });
  });

  it("좌표를 start/end로, 키는 헤더로만 보낸다", async () => {
    const f = vi.fn().mockResolvedValue(walkOk(100, 100));
    await fetchWalkLeg(A, B, "SECRETKEY", f as unknown as typeof fetch);
    const [url, init] = f.mock.calls[0];
    const q = new URL(String(url)).searchParams;
    expect([q.get("start_x"), q.get("start_y"), q.get("end_x"), q.get("end_y")]).toEqual([String(A.lng), String(A.lat), String(B.lng), String(B.lat)]);
    expect(String(url)).not.toContain("SECRETKEY");
    expect((init as RequestInit).headers).toEqual({ Authorization: "KakaoAK SECRETKEY" });
  });

  it("같은 지점(SAME_POINT)은 0분·0km 성공이다", async () => {
    const f = vi.fn().mockResolvedValue(json({ status: "SAME_POINT", route: { properties: { totalDistance: 0, totalTime: 0 } } })) as unknown as typeof fetch;
    expect(await fetchWalkLeg(A, A, "K", f)).toEqual({ ok: true, minutes: 0, km: 0 });
  });

  it("너무 먼 구간(TOO_FAR_AWAY) 등은 상태값과 함께 실패로 돌려준다", async () => {
    for (const status of ["TOO_FAR_AWAY", "START_LINK_NOT_FOUND", "ROUTE_RESULT_NOT_FOUND"]) {
      const f = vi.fn().mockResolvedValue(json({ status, route: { properties: { totalDistance: 0, totalTime: 0 } } })) as unknown as typeof fetch;
      expect(await fetchWalkLeg(A, B, "K", f)).toEqual({ ok: false, status });
    }
  });

  it("401·403은 설정 문제라 오류를 던진다", async () => {
    for (const status of [401, 403]) {
      await expect(fetchWalkLeg(A, B, "K", vi.fn().mockResolvedValue(json({}, status)) as unknown as typeof fetch)).rejects.toBeInstanceOf(KakaoAuthError);
    }
  });

  it("서버 오류·네트워크 실패·이상한 응답은 상태 없는 실패", async () => {
    expect(await fetchWalkLeg(A, B, "K", vi.fn().mockResolvedValue(json({}, 500)) as unknown as typeof fetch)).toEqual({ ok: false, status: null });
    expect(await fetchWalkLeg(A, B, "K", vi.fn().mockRejectedValue(new Error("net")) as unknown as typeof fetch)).toEqual({ ok: false, status: null });
    expect(await fetchWalkLeg(A, B, "K", vi.fn().mockResolvedValue(new Response("not json")) as unknown as typeof fetch)).toEqual({ ok: false, status: null });
  });
});

describe("POST /api/route-legs", () => {
  const post = (body: unknown) => POST(new Request("http://localhost/api/route-legs", { method: "POST", body: JSON.stringify(body) }));

  it("키가 없으면 500", async () => {
    vi.stubEnv("KAKAO_REST_API_KEY", "");
    expect((await post({ points: [A, B], mode: "transit" })).status).toBe(500);
  });

  it("알 수 없는 수단은 400", async () => {
    vi.stubEnv("KAKAO_REST_API_KEY", "K");
    const res = await post({ points: [A, B], mode: "bike" });
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("UNSUPPORTED_MODE");
  });

  it("잘못된 지점은 400 (개수·숫자 아님·대한민국 밖)", async () => {
    vi.stubEnv("KAKAO_REST_API_KEY", "K");
    const bad = [
      { mode: "transit" },
      { mode: "transit", points: [A] },
      { mode: "transit", points: Array(33).fill(A) },
      { mode: "transit", points: [A, { lat: "x", lng: 1 }] },
      { mode: "transit", points: [A, { lat: 35.68, lng: 139.69 }] },
    ];
    for (const body of bad) expect((await post(body)).status).toBe(400);
  });

  it("키가 없어도 도보 요청은 500이 아니라 400이다 (수단 검사가 먼저)", async () => {
    vi.stubEnv("KAKAO_REST_API_KEY", "");
    const res = await post({ points: [A, B], mode: "walk" });
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("UNSUPPORTED_MODE");
  });

  it("도보는 이동 수단이 아니라 400 (2026-12-07 플랜 12: 도보를 없앴다)", async () => {
    vi.stubEnv("KAKAO_REST_API_KEY", "K");
    const res = await post({ points: [A, B], mode: "walk" });
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("UNSUPPORTED_MODE");
  });

  it("카카오가 설정 문제로 거부하면 502와 안내 문구 (키 값은 노출하지 않음)", async () => {
    vi.stubEnv("KAKAO_REST_API_KEY", "TOPSECRETKEY");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json({}, 403)));
    const res = await post({ points: [A, B], mode: "transit" });
    expect(res.status).toBe(502);
    const text = await res.text();
    expect(text).toContain("ROUTE_SERVICE_REJECTED");
    expect(text).not.toContain("TOPSECRETKEY");
  });
});
