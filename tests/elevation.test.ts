// 플랜 18: AWS Terrain Tiles에서 해발 받기 (서버) · /api/elevation · 브라우저 쪽 요청 (DESIGN 3.3 · 9장)

import { deflateSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/elevation/route";
import { requestHeights } from "@/lib/client/elevation";
import { fetchElevations, TILE_ZOOM } from "@/lib/server/elevation";

/** 모든 점의 높이가 height(m)인 256×256 terrarium PNG. filter를 주면 그 방식으로 줄을 부호화한다 */
function tilePng(height: number | ((x: number, y: number) => number), filter = 0): Uint8Array {
  const rows: Buffer[] = [];
  let prev = Buffer.alloc(768);
  for (let y = 0; y < 256; y++) {
    const raw = Buffer.alloc(768);
    for (let x = 0; x < 256; x++) {
      const v = (typeof height === "number" ? height : height(x, y)) + 32768;
      raw.set([Math.floor(v / 256), Math.floor(v % 256), Math.floor((v % 1) * 256)], x * 3);
    }
    const enc = Buffer.alloc(769);
    enc[0] = filter;
    for (let i = 0; i < 768; i++) {
      const a = i >= 3 ? raw[i - 3] : 0, b = prev[i], c = i >= 3 ? prev[i - 3] : 0;
      const q = a + b - c;
      const paeth = Math.abs(q - a) <= Math.abs(q - b) && Math.abs(q - a) <= Math.abs(q - c) ? a : Math.abs(q - b) <= Math.abs(q - c) ? b : c;
      enc[i + 1] = (raw[i] - [0, a, b, (a + b) >> 1, paeth][filter]) & 255;
    }
    rows.push(enc);
    prev = raw;
  }
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, "latin1");
    return Buffer.concat([head, data, Buffer.alloc(4)]); // CRC는 읽지 않는다
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(256, 0);
  ihdr.writeUInt32BE(256, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0))]));
}
const png = (bytes: Uint8Array) => new Response(bytes as BodyInit, { status: 200 });
const BUSAN = { lat: 35.1796, lng: 129.0756 };
const SEOUL = { lat: 37.5663, lng: 126.9779 };

afterEach(() => vi.unstubAllGlobals());

describe("fetchElevations — 지도 칸에서 높이 읽기", () => {
  it("좌표를 보내지 않고 칸 번호만 묻는다. 같은 칸은 한 번만", async () => {
    const tile = tilePng(123.4);
    const f = vi.fn<typeof fetch>(async () => png(tile));
    expect(await fetchElevations([BUSAN, BUSAN, { lat: 35.18, lng: 129.076 }], { fetchImpl: f as unknown as typeof fetch })).toEqual([123, 123, 123]);
    expect(TILE_ZOOM).toBe(12);
    expect(f.mock.calls.map((c) => c[0])).toEqual(["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/12/3516/1619.png"]);
  });

  it("PNG의 모든 줄 부호화 방식(0~4)을 푼다", async () => {
    const slope = (x: number, y: number) => 100 + ((x + y) % 7) * 3;
    const expected = await fetchElevations([BUSAN], { fetchImpl: (async () => png(tilePng(slope, 0))) as typeof fetch });
    for (const filter of [1, 2, 3, 4]) {
      expect(await fetchElevations([BUSAN], { fetchImpl: (async () => png(tilePng(slope, filter))) as typeof fetch }), `filter ${filter}`).toEqual(expected);
    }
    expect(expected[0]).toBeGreaterThanOrEqual(100);
  });

  it("0보다 낮은 값(바다 깊이가 섞인 바닷가)은 0으로 본다", async () => {
    expect(await fetchElevations([BUSAN], { fetchImpl: (async () => png(tilePng(-12))) as typeof fetch })).toEqual([0]);
  });

  it("한 칸을 못 받으면 그 칸의 지점만 null이다", async () => {
    const tile = tilePng(50);
    const f = (async (url: string) => (url.includes("/3516/") ? png(tile) : new Response("", { status: 500 }))) as unknown as typeof fetch;
    expect(await fetchElevations([BUSAN, SEOUL], { fetchImpl: f })).toEqual([50, null]);
  });

  it("네트워크 오류 · 이상한 파일도 null", async () => {
    expect(await fetchElevations([BUSAN], { fetchImpl: (async () => Promise.reject(new Error("x"))) as typeof fetch })).toEqual([null]);
    expect(await fetchElevations([BUSAN], { fetchImpl: (async () => new Response("not a png")) as typeof fetch })).toEqual([null]);
  });

  it("시간 예산이 지나면 묻지 않는다", async () => {
    const f = vi.fn();
    let t = 0;
    expect(await fetchElevations([BUSAN], { fetchImpl: f as unknown as typeof fetch, budgetMs: 100, now: () => (t += 1000) })).toEqual([null]);
    expect(f).not.toHaveBeenCalled();
  });
});

describe("POST /api/elevation", () => {
  const call = (body: unknown) => POST(new Request("http://x/api/elevation", { method: "POST", body: JSON.stringify(body) }));

  it("보낸 순서대로 높이를 돌려준다", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => png(tilePng(31))));
    const res = await call({ points: [BUSAN, BUSAN] });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ heights: [31, 31] });
  });

  it("지점이 없거나 61개를 넘거나 대한민국 밖이면 400", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    for (const points of [[], Array(62).fill(BUSAN), [{ lat: 48.8, lng: 2.3 }], "x", [{ lat: "1", lng: 2 }]]) {
      expect((await call({ points })).status).toBe(400);
    }
    expect((await POST(new Request("http://x/api/elevation", { method: "POST", body: "{" }))).status).toBe(400);
    expect(f).not.toHaveBeenCalled();
  });
});

describe("requestHeights — 브라우저에서 받기: 실패해도 던지지 않는다 (동선은 그대로)", () => {
  const two = [BUSAN, SEOUL];
  it("좌표만 보내고 높이를 받는다", async () => {
    const f = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ heights: [31, null] })));
    expect(await requestHeights(two, f as unknown as typeof fetch)).toEqual([31, null]);
    expect(f.mock.calls[0][0]).toBe("/api/elevation");
    expect(JSON.parse(String(f.mock.calls[0][1]?.body))).toEqual({ points: two });
  });

  it("오류 응답 · 연결 실패 · 모양이 틀린 응답이면 모두 null", async () => {
    for (const f of [async () => new Response("{}", { status: 401 }), async () => Promise.reject(new Error("x")), async () => new Response(JSON.stringify({ heights: [1] })), async () => new Response("x")]) {
      expect(await requestHeights(two, f as unknown as typeof fetch)).toEqual([null, null]);
    }
  });

  it("지점이 없으면 묻지 않는다", async () => {
    const f = vi.fn();
    expect(await requestHeights([], f as unknown as typeof fetch)).toEqual([]);
    expect(f).not.toHaveBeenCalled();
  });
});
