// Design Ref: §3.3 · §8.3.2 — AWS Terrain Tiles(원자료 SRTM)에서 해발 높이를 읽는다 (서버 전용, 키 없음)
// 좌표는 밖으로 나가지 않는다: AWS에는 그 지점이 든 지도 칸(12단계, 약 8km)의 번호만 간다. 서버에 저장하거나 로그에 남기지 않는다.
// 칸 파일은 terrarium 형식의 256×256 PNG이고 높이 = R×256 + G + B/256 − 32768 (m).

import { inflateSync } from "node:zlib";
import type { Coord } from "@/lib/core/types";

const TILE_URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium";
export const TILE_ZOOM = 12;
const SIZE = 256;
const CALL_TIMEOUT_MS = 4000;
const BUDGET_MS = 8000;
const CONCURRENCY = 6;

type Tile = { channels: number; pixels: Uint8Array };

/** 8비트 RGB(A) PNG를 푼다. 그 밖의 모양이면 오류 */
function decodePng(bytes: Buffer): Tile {
  if (bytes.length < 8 || bytes.readUInt32BE(0) !== 0x89504e47) throw new Error("PNG가 아님");
  let channels = 0;
  const data: Buffer[] = [];
  for (let i = 8; i + 8 <= bytes.length; ) {
    const length = bytes.readUInt32BE(i);
    const type = bytes.toString("latin1", i + 4, i + 8);
    const body = bytes.subarray(i + 8, i + 8 + length);
    if (type === "IHDR") {
      const color = body[9];
      if (body.readUInt32BE(0) !== SIZE || body.readUInt32BE(4) !== SIZE || body[8] !== 8 || (color !== 2 && color !== 6) || body[12] !== 0) throw new Error("모르는 PNG");
      channels = color === 2 ? 3 : 4;
    } else if (type === "IDAT") data.push(body);
    i += 12 + length;
  }
  if (!channels) throw new Error("모르는 PNG");

  const stride = SIZE * channels;
  const raw = inflateSync(Buffer.concat(data), { maxOutputLength: (stride + 1) * SIZE });
  if (raw.length !== (stride + 1) * SIZE) throw new Error("잘린 PNG");
  const pixels = new Uint8Array(stride * SIZE);
  // PNG의 줄 부호화 되돌리기: 왼쪽(a) · 위(b) · 왼쪽 위(c)로 어림한 값을 더한다
  for (let y = 0; y < SIZE; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const at = y * stride + x;
      const a = x >= channels ? pixels[at - channels] : 0;
      const b = y > 0 ? pixels[at - stride] : 0;
      const c = x >= channels && y > 0 ? pixels[at - stride - channels] : 0;
      let guess = 0;
      if (filter === 1) guess = a;
      else if (filter === 2) guess = b;
      else if (filter === 3) guess = (a + b) >> 1;
      else if (filter === 4) {
        const q = a + b - c;
        const [pa, pb, pc] = [Math.abs(q - a), Math.abs(q - b), Math.abs(q - c)];
        guess = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      pixels[at] = raw[y * (stride + 1) + 1 + x] + guess; // Uint8Array가 256으로 나눈 나머지를 담는다
    }
  }
  return { channels, pixels };
}

/** 지점을 둘러싼 네 점(칸을 넘을 수 있다)과 섞는 비율 */
function samples({ lat, lng }: Coord) {
  const world = SIZE * 2 ** TILE_ZOOM;
  const px = ((lng + 180) / 360) * world - 0.5;
  const py = ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * world - 0.5;
  const [x0, y0] = [Math.floor(px), Math.floor(py)];
  const [fx, fy] = [px - x0, py - y0];
  return [
    [x0, y0, (1 - fx) * (1 - fy)],
    [x0 + 1, y0, fx * (1 - fy)],
    [x0, y0 + 1, (1 - fx) * fy],
    [x0 + 1, y0 + 1, fx * fy],
  ].map(([x, y, weight]) => ({ tile: `${Math.floor(x / SIZE)}/${Math.floor(y / SIZE)}`, x: x % SIZE, y: y % SIZE, weight }));
}

/** 지점들의 해발(정수 m, 0 아래는 0). 못 읽은 지점은 null — 오류를 던지지 않는다 */
export async function fetchElevations(
  points: readonly Coord[],
  options: { fetchImpl?: typeof fetch; budgetMs?: number; now?: () => number } = {},
): Promise<(number | null)[]> {
  const { fetchImpl = fetch, budgetMs = BUDGET_MS, now = Date.now } = options;
  const deadline = now() + budgetMs;
  const needed = points.map(samples);
  const names = [...new Set(needed.flatMap((s) => s.map((p) => p.tile)))];
  const tiles = new Map<string, Tile>();

  let next = 0;
  async function worker() {
    while (next < names.length) {
      const name = names[next++];
      const left = deadline - now();
      if (left <= 0) continue;
      try {
        const res = await fetchImpl(`${TILE_URL}/${TILE_ZOOM}/${name}.png`, { signal: AbortSignal.timeout(Math.min(CALL_TIMEOUT_MS, left)) });
        if (res.ok) tiles.set(name, decodePng(Buffer.from(await res.arrayBuffer())));
      } catch {
        // 못 받은 칸의 지점은 null로 남는다
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, names.length) }, worker));

  return needed.map((four) => {
    let height = 0;
    for (const { tile, x, y, weight } of four) {
      const t = tiles.get(tile);
      if (!t) return null;
      const at = (y * SIZE + x) * t.channels;
      height += weight * (t.pixels[at] * 256 + t.pixels[at + 1] + t.pixels[at + 2] / 256 - 32768);
    }
    return Math.max(0, Math.round(height));
  });
}
