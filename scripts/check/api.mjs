// 서버 API 실제 호출 확인: 입장 → 위치 찾기 → 자차 시간표 → 구간 값.
// 실행: npm run check:api [-- 대상 주소]   (기본 http://localhost:3000)
// 구간 값은 방문 순서를 계산하지 않고 목록에 적힌 순서로 묻는다. 계산된 순서의 결과는 check:screen이 확인한다.

import { SAMPLE_ORIGIN, SAMPLE_PARCELS, createRun, seconds, targetUrl } from "./common.mjs";

const base = targetUrl();
const run = createRun(`서버 API 확인: ${base}`);
let cookie = "";

async function post(path, body) {
  const started = performance.now();
  const res = await fetch(base + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(body),
    redirect: "manual",
  });
  const data = await res.json().catch(() => null);
  return { res, data, ms: performance.now() - started };
}

const why = ({ res, data }) => `HTTP ${res.status}${data?.error?.message ? ` ${data.error.message}` : ""}`;

await run.main(async () => {
  // 접속 코드 관문
  const home = await fetch(`${base}/`, { redirect: "manual" });
  const location = home.headers.get("location") ?? "";
  run.check([302, 307].includes(home.status) && location.endsWith("/login"), "쿠키 없이 / 는 /login으로", `HTTP ${home.status}`);
  const blocked = await post("/api/matrix", { points: [], mode: "car" });
  run.check(blocked.res.status === 401, "쿠키 없이 /api/matrix 는 401", `HTTP ${blocked.res.status}`);

  const auth = await post("/api/auth", { code: run.accessCode });
  run.require(auth.res.ok, "입장", why(auth));
  cookie = auth.res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");

  // 위치 찾기
  const addresses = [SAMPLE_ORIGIN, ...SAMPLE_PARCELS];
  const geo = await post("/api/geocode", { addresses });
  run.require(geo.res.ok, "위치 찾기 요청", why(geo));
  const missing = geo.data.results.filter((r) => r.status !== "found");
  run.require(
    missing.length === 0,
    "위치 찾기",
    `${addresses.length - missing.length}/${addresses.length} · ${seconds(geo.ms)}${missing.map((r) => ` · ${r.address}: ${r.status}`).join("")}`,
  );
  const points = geo.data.results.map((r) => r.coord);

  // 자차 시간표
  const matrix = await post("/api/matrix", { points, mode: "car" });
  run.require(matrix.res.ok, "자차 시간표 요청", why(matrix));
  const size = points.length;
  const pairs = size * (size - 1);
  const estimated = matrix.data.estimated.flatMap((row, i) => row.filter((v, j) => i !== j && v)).length;
  run.check(estimated === 0, "자차 시간표", `${seconds(matrix.ms)} · 추정값 ${estimated}/${pairs}구간`);
  const roadEnds = matrix.data.roadEnds ?? [];
  run.note(`도로 끝으로 옮겨 계산한 지점 ${roadEnds.length}곳${roadEnds.map((r) => ` · ${addresses[r.index]} (약 ${r.meters}m)`).join("")}`);
  const noRoad = matrix.data.noRoad ?? [];
  run.note(`가까운 도로를 못 찾은 지점 ${noRoad.length}곳${noRoad.map((i) => ` · ${addresses[i]}`).join("")}`);

  // 구간 값: 앱처럼 도로 끝이 있는 필지는 도로 끝 좌표로 묻는다
  const moved = new Map(roadEnds.map((r) => [r.index, { lat: r.lat, lng: r.lng }]));
  const route = [...points.map((p, i) => moved.get(i) ?? p), points[0]];
  const legs = await post("/api/route-legs", { points: route, mode: "car" });
  run.require(legs.res.ok, "구간 값 요청", why(legs));
  const ok = legs.data.legs.filter((l) => l.ok);
  run.check(ok.length === route.length - 1, "구간 값", `${ok.length}/${route.length - 1} · ${seconds(legs.ms)}`);
  run.note(`도착점과 도로 끝의 거리(m): ${legs.data.legs.map((l) => (l.ok ? (l.endGapMeters ?? "-") : "실패")).join(", ")}`);
  const drawable = ok.filter((l) => l.path?.length >= 2).length;
  const vertices = ok.reduce((sum, l) => sum + (l.path?.length ?? 0), 0);
  run.check(drawable === ok.length, "경로 좌표", `${drawable}/${ok.length}구간 · 점 ${vertices}개 · 응답 ${(Buffer.byteLength(JSON.stringify(legs.data)) / 1024).toFixed(1)}KB`);
});
