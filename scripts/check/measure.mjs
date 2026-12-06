// 자차 동선 측정 (플랜 03-1): 목록 파일을 앱에 올려 동선을 만들고, 걸린 시간 · 추정값 비율 · 카카오 호출 수를 잰다.
// 실행: npm run build 뒤 npm run measure:car -- 목록.csv [목록.csv ...]
// - 빌드한 앱을 3000번 포트에 직접 띄우고(비어 있어야 한다) 서버의 카카오 호출을 센 뒤 끈다.
// - 실제 카카오 API를 불러 하루 호출 한도를 쓴다. 목록 하나는 한 번만 잰다.
// - 화면에는 숫자만 낸다. 응답 원본은 docs/testlist/results/(저장소에 넣지 않음)에 둔다.

import { spawn } from "node:child_process";
import { existsSync, openSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { SAMPLE_ORIGIN, createRun, seconds } from "./common.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const lists = process.argv.slice(2).filter((a) => !a.startsWith("--")).map((a) => resolve(a));
const base = "http://localhost:3000";
const run = createRun("자차 동선 측정");
const WAIT_MS = 180_000;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const reachable = () => fetch(`${base}/login`).then((r) => r.ok, () => false);
const percent = (part, whole) => (whole ? `${((part / whole) * 100).toFixed(0)}%` : "-");

async function startServer(folder) {
  run.require(existsSync(join(root, ".next/BUILD_ID")), "빌드", "먼저 npm run build");
  run.require(!(await reachable()), "3000번 포트", "다른 서버가 떠 있으면 끄고 다시");
  const log = join(folder, "kakao.log");
  await writeFile(log, "");
  const out = openSync(join(folder, "server.log"), "w");
  const child = spawn(process.execPath, [join(root, "node_modules/next/dist/bin/next"), "start", "-p", "3000"], {
    cwd: root,
    detached: true,
    stdio: ["ignore", out, out],
    env: { ...process.env, NODE_OPTIONS: `--import ${new URL("./countKakao.mjs", import.meta.url).href}`, KAKAO_COUNT_LOG: log },
  });
  const stop = () => {
    try {
      process.kill(-child.pid);
    } catch {
      // 이미 꺼졌다
    }
  };
  for (let i = 0; i < 60 && !(await reachable()); i++) await sleep(500);
  if (!(await reachable())) {
    stop();
    run.require(false, "서버", "30초 안에 뜨지 않음");
  }
  const calls = async () => (await readFile(log, "utf8")).split("\n").filter(Boolean).map((line) => JSON.parse(line));
  return { stop, calls };
}

async function measure(browser, server, file) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: "ko-KR" });
  const page = await context.newPage();
  page.setDefaultTimeout(WAIT_MS);
  const id = (name) => page.getByTestId(name);
  const api = [];
  const started = new Map();
  page.on("request", (r) => started.set(r, Date.now()));
  page.on("response", async (r) => {
    const path = new URL(r.url()).pathname;
    if (path !== "/api/matrix" && path !== "/api/route-legs") return;
    const at = started.get(r.request());
    const ms = Date.now() - at;
    api.push({ path, at, ms, status: r.status(), sent: r.request().postDataJSON(), body: await r.json().catch(() => null) });
  });

  await page.goto(`${base}/`);
  await id("access-code").fill(run.accessCode);
  await id("login-submit").click();
  await id("paste-input").waitFor();
  await page.locator('input[type="file"]').setInputFiles(file);
  await id("step-next").and(page.locator(":enabled")).waitFor();
  await id("step-next").click();
  const located = Number((await id("located-count").innerText()).replace(/\D/g, ""));
  await id("select-all").click();
  await id("origin-input").fill(SAMPLE_ORIGIN);
  await id("origin-find").click();
  await id("origin-found").waitFor();

  const wall = Date.now();
  await id("route-submit").click();
  await id("route-total").waitFor();
  const elapsed = Date.now() - wall;
  const total = (await id("route-total").innerText()).replace(/\s+/g, " ");
  const rows = (await id("route-row").count()) - 1;
  const estimatedBadges = await id("badge-estimated").count();
  const roadEndBadges = await id("badge-road-end").count();
  const summary = (await id("panel").innerText()).match(/이동 [^\n]+/)?.[0] ?? "";
  await sleep(2000); // 호출 기록이 다 적히기를 기다린다
  await context.close();

  const matrix = api.find((a) => a.path === "/api/matrix");
  const legs = api.find((a) => a.path === "/api/route-legs");
  const calls = (await server.calls()).filter((c) => c.t >= wall);
  const of = (kind) => calls.filter((c) => c.kind === kind);
  const probes = of("route").filter((c) => !legs || c.t < legs.at);

  // 시간표에서 추정값인 구간, 그리고 정해진 순서의 구간 가운데 추정값으로 순서를 정한 것
  let pairs = 0;
  let estimatedPairs = 0;
  let onRoute = { estimated: 0, legs: 0 };
  const roadEnds = matrix?.body?.roadEnds ?? [];
  if (matrix?.body?.estimated) {
    const grid = matrix.body.estimated;
    grid.forEach((row, i) => row.forEach((v, j) => {
      if (i === j) return;
      pairs++;
      if (v) estimatedPairs++;
    }));
    if (legs) {
      const points = matrix.sent.points.map((p, i) => roadEnds.find((r) => r.index === i) ?? p);
      const index = (p) => points.findIndex((q) => Math.abs(q.lat - p.lat) < 1e-9 && Math.abs(q.lng - p.lng) < 1e-9);
      const order = legs.sent.points.map(index);
      for (let k = 0; k + 1 < order.length; k++) {
        if (order[k] < 0 || order[k + 1] < 0) continue;
        onRoute.legs++;
        if (grid[order[k]][order[k + 1]]) onRoute.estimated++;
      }
    }
  }
  const failed = calls.filter((c) => c.status !== 200);
  const result = {
    list: basename(file),
    measuredAt: new Date(wall).toISOString(),
    parcels: rows,
    located,
    elapsed,
    matrixMs: matrix?.ms,
    legsMs: legs?.ms,
    pairs,
    estimatedPairs,
    onRoute,
    legCount: legs?.body?.legs?.length ?? 0,
    legFailed: legs?.body?.legs?.filter((l) => !l.ok).length ?? 0,
    estimatedBadges,
    roadEnds: roadEnds.map((r) => r.meters),
    noRoad: matrix?.body?.noRoad?.length ?? 0,
    roadEndBadges,
    calls: { multi: of("multi").length, supplement: of("supplement").length, probe: probes.length, leg: of("route").length - probes.length },
    failedCalls: failed.map((c) => ({ kind: c.kind, status: c.status, error: c.error, msg: c.msg })),
    total,
    summary,
  };
  return { result, raw: { result, api, calls } };
}

await run.main(async () => {
  run.require(lists.length > 0 && lists.every((f) => existsSync(f)), "목록 파일", lists.length ? lists.map((f) => basename(f)).join(", ") : "인자로 주세요");
  const folder = await mkdtemp(join(tmpdir(), "survey-measure-"));
  const keep = join(root, "docs/testlist/results");
  await mkdir(keep, { recursive: true });
  // 서버를 띄운 뒤 무엇이 실패해도(브라우저가 안 뜸 포함) 서버를 끄고 임시 폴더를 지운다
  let server;
  let browser;
  try {
    server = await startServer(folder);
    browser = await chromium.launch();
    for (const file of lists) {
      run.note(`── ${basename(file)}`);
      const { result: r, raw } = await measure(browser, server, file);
      await writeFile(join(keep, `${r.measuredAt.replace(/[:.]/g, "-")}-${r.list}.json`), JSON.stringify(raw));
      run.check(r.matrixMs !== undefined && r.legCount > 0, "동선", `필지 ${r.parcels}/${r.located} · ${r.total} · ${r.summary}`);
      run.note(`계산 시간 ${seconds(r.elapsed)} (시간표 ${seconds(r.matrixMs ?? 0)} · 구간 값 ${seconds(r.legsMs ?? 0)})`);
      run.note(`시간표 추정값 ${r.estimatedPairs}/${r.pairs}구간 (${percent(r.estimatedPairs, r.pairs)}) · 정해진 순서 가운데 추정값으로 정한 구간 ${r.onRoute.estimated}/${r.onRoute.legs}`);
      run.note(`구간 값 실패 ${r.legFailed}/${r.legCount} · 결과의 추정값 표시 ${r.estimatedBadges}`);
      run.note(`도로 끝으로 옮긴 필지 ${r.roadEnds.length}곳${r.roadEnds.length ? ` (${r.roadEnds.join(", ")}m)` : ""} · 도로를 못 찾음 ${r.noRoad}곳 · '도로 끝에서 도보' 표시 ${r.roadEndBadges}곳`);
      const c = r.calls;
      run.note(`카카오 호출: 여러 목적지 ${c.multi} · 반경 밖 단건 ${c.supplement} · 도로 끝 찾기 ${c.probe} · 구간 값 ${c.leg}`);
      const kinds = r.failedCalls.reduce((acc, f) => ({ ...acc, [`${f.kind} ${f.status || f.error}`]: (acc[`${f.kind} ${f.status || f.error}`] ?? 0) + 1 }), {});
      run.note(`실패한 호출 ${r.failedCalls.length}${r.failedCalls.length ? ` (${Object.entries(kinds).map(([k, n]) => `${k}: ${n}`).join(", ")})` : ""}`);
      if (r.failedCalls[0]?.msg) run.note(`  첫 실패의 안내 글: ${r.failedCalls[0].msg}`);
    }
  } finally {
    await browser?.close();
    server?.stop();
    await rm(folder, { recursive: true, force: true });
  }
});
