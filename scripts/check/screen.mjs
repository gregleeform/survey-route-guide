// 화면 실제 확인: 입장 → 주소 붙여넣기 → 위치 찾기 → 전체선택 → 출발지 → 자차 동선 → 지도 → 탭 · 단계 → 인쇄 → 엑셀 내려받기.
// PC와 휴대폰 두 창 크기로 돈다. 화면의 요소는 글자가 아니라 이름표(data-testid)로 찾는다(디자인이 바뀌어도 이름표는 남긴다).
// 실행: npm run check:screen [-- 대상 주소] [--keep]   (기본 http://localhost:3000)
// 처음 한 번은 브라우저를 설치한다: npx playwright install chromium
// 받은 엑셀과 화면 캡처는 저장소 밖 임시 폴더에 두고 끝나면 지운다. --keep을 주면 남기고 위치를 알려 준다.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ExcelJS from "exceljs";
import { chromium } from "playwright";
import { SAMPLE_ORIGIN, SAMPLE_PARCELS, createRun, seconds, targetUrl } from "./common.mjs";

const base = targetUrl();
const keep = process.argv.includes("--keep");
const run = createRun(`화면 확인: ${base}`);
const WAIT_MS = 60_000;
const VIEWPORTS = [
  { name: "PC", id: "pc", width: 1440, height: 1000 },
  { name: "휴대폰", id: "mobile", width: 390, height: 844, mapHeight: 422 }, // 휴대폰 폭의 지도는 화면 높이의 절반
];

/** 주소에서 질문 문자열(키가 들어갈 수 있다)을 뺀 것 */
const bare = (url) => {
  const u = new URL(url);
  return u.origin + u.pathname;
};

/** 창 크기 하나로 전체 흐름을 한 번 확인한다 */
async function checkView(browser, view, folder) {
  const check = (ok, label, detail) => run.check(ok, `[${view.name}] ${label}`, detail);
  const context = await browser.newContext({ viewport: { width: view.width, height: view.height }, locale: "ko-KR", timezoneId: "Asia/Seoul", acceptDownloads: true });
  const page = await context.newPage();
  page.setDefaultTimeout(WAIT_MS);
  const id = (name) => page.getByTestId(name);
  try {
    // 오류와 실패한 요청 모으기
    const errors = [];
    const badResponses = [];
    let mapSdkStatus = 0;
    let weather;
    page.on("pageerror", (e) => errors.push(`화면 오류: ${e.message}`));
    page.on("console", (m) => {
      // 실패한 응답은 아래에서 주소와 함께 따로 모은다
      if (m.type() === "error" && !m.text().startsWith("Failed to load resource")) errors.push(`콘솔: ${m.text()}`);
    });
    page.on("requestfailed", (r) => {
      const reason = r.failure()?.errorText ?? "";
      if (!reason.includes("ERR_ABORTED")) errors.push(`요청 실패: ${bare(r.url())} ${reason}`);
    });
    page.on("response", (r) => {
      const url = new URL(r.url());
      if (url.pathname === "/v2/maps/sdk.js") mapSdkStatus = r.status();
      if (url.pathname === "/api/weather") weather = r; // 아래에서 응답 내용까지 보고 판정한다
      else if (r.status() >= 400) badResponses.push(`${r.status()} ${bare(r.url())}`);
    });

    // 지도 상자 크기: 단계마다 재서 끝에서 모두 같은지 본다 (지도 상자 크기는 창 크기로만 정해진다)
    const map = id("map-box");
    const sizes = [];
    const measure = async (when) => {
      await map.waitFor({ state: "attached" });
      const size = await map.evaluate((el) => `${el.clientWidth}×${el.clientHeight}`);
      sizes.push({ when, size });
    };

    // 입장
    await page.goto(`${base}/`);
    run.require(new URL(page.url()).pathname === "/login", `[${view.name}] 쿠키 없이 열면 입장 화면`);
    await id("access-code").fill(run.accessCode);
    await id("login-submit").click();
    await id("paste-input").waitFor();
    check(true, "입장");
    await page.waitForLoadState("networkidle");
    await measure("입장");

    // 붙여넣기 → 위치 찾기 → 전체선택
    const count = SAMPLE_PARCELS.length;
    const currentStep = () => page.locator("[aria-current=step]").getAttribute("data-testid");
    await id("paste-input").fill(SAMPLE_PARCELS.join("\n"));
    await id("paste-add").click();
    await id("step-next").and(page.locator(":enabled")).waitFor();
    check((await currentStep()) === "step-1", "목록을 올려도 ①에 머묾", await currentStep());
    await id("step-next").click();
    await id("located-count").filter({ hasText: `${count}곳` }).waitFor();
    check(true, "붙여넣기 · 위치 찾기", `${count}/${count}`);
    await measure("② 고르기");
    await id("select-all").click();
    await id("selected-count").filter({ hasText: `${count}/30` }).waitFor();

    // 출발지 → 자차 동선
    await id("origin-input").fill(SAMPLE_ORIGIN);
    await id("origin-find").click();
    await id("origin-found").waitFor();
    check(true, "출발지 위치 찾기");

    const started = performance.now();
    await id("route-submit").click();
    await id("route-total").waitFor();
    const download = id("export-excel");
    check((await currentStep()) === "step-3", "동선을 만들면 ③", await currentStep());
    const total = (await id("route-total").innerText()).replace(/\s+/g, " ");
    check((await id("route-row").count()) === count + 1, "자차 동선", `${seconds(performance.now() - started)} · ${total}`);
    const estimated = await id("badge-estimated").count();
    check(estimated === 0, "추정값 구간 없음", `${estimated}개`);
    run.note(`도로 끝 도보 필지 ${await id("badge-road-end").count()}곳`);

    // 지도: SDK · 지도 그림 · 마커 · 경로선 · 실패 문구
    await page.waitForLoadState("networkidle");
    await measure("③ 동선");
    check(mapSdkStatus === 200, "지도 SDK", mapSdkStatus ? `HTTP ${mapSdkStatus}` : "요청이 없었음");
    const mapErrors = await id("map-error").allInnerTexts();
    check(mapErrors.length === 0, "지도 실패 문구 없음", mapErrors.join(" / "));
    const inspectMap = () => map.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const images = [...el.querySelectorAll("img")];
      const markers = images
        .filter((i) => i.src.startsWith("data:image/svg+xml"))
        .map((i) => {
          const r = i.getBoundingClientRect();
          // 마커 그림의 아래 가운데가 필지 위치다
          const x = r.left + r.width / 2;
          const inside = x >= box.left && x <= box.right && r.bottom >= box.top && r.bottom <= box.bottom;
          return { number: decodeURIComponent(i.src).match(/>(\d+)<\/text>/)?.[1], inside };
        });
      return {
        // 카카오 지도 타일은 mts로 시작하는 서버에서 온다
        tiles: images.filter((i) => /^https?:\/\/mts\d*\./.test(i.src) && i.naturalWidth > 0).length,
        numbered: markers.filter((m) => m.number).length,
        outside: markers.filter((m) => !m.inside).map((m) => (m.number ? `${m.number}번` : "출발지")),
        // 앱이 자차 경로선에 쓰는 파랑(#2563eb). 선마다 꼭짓점 수를 센다 (직선은 2개)
        lines: [...el.querySelectorAll("svg path")]
          .filter((p) => p.style.stroke === "rgb(37, 99, 235)")
          .map((p) => (p.getAttribute("d")?.match(/-?\d+(\.\d+)?/g)?.length ?? 0) / 2),
      };
    });
    const outsideText = (list) => (list.length ? `밖: ${list.join(", ")}` : "");
    const drawn = await inspectMap();
    check(drawn.tiles > 0, "지도 그림", `${drawn.tiles}장`);
    check(drawn.numbered === count, "번호 마커", `${drawn.numbered}/${count}`);
    // 구간 수 = 필지 수 + 복귀 1. 도로 끝에서 걷는 필지가 있으면 걷는 선이 하나씩 더 있다
    const legCount = count + 1;
    const lineCount = legCount + (await id("badge-road-end").count());
    check(drawn.lines.length === lineCount, "경로선", `${drawn.lines.length}/${lineCount}개`);
    const following = drawn.lines.filter((vertices) => vertices > 2).length;
    check(following === legCount, "경로선이 도로를 따라감", `${following}/${legCount}구간 · 꼭짓점 ${drawn.lines.join(", ")}`);
    check(drawn.outside.length === 0, "마커가 모두 지도 안", outsideText(drawn.outside));
    if (view.mapHeight) {
      const height = await map.evaluate((el) => el.clientHeight);
      check(Math.abs(height - view.mapHeight) <= 2, "지도 높이가 화면의 절반", `${height}px (기대 ${view.mapHeight}px)`);
    }
    await page.screenshot({ path: join(folder, `result-${view.id}.png`) });

    // 순서표 탭: 조사 기록을 적고 탭과 단계를 오가도 그대로인지
    await id("tab-table").click();
    const rowsShown = await id("route-row").first().isVisible();
    check(rowsShown, "순서표 탭에 방문 순서표");
    const memo = id("route-row").nth(1).locator('input[type="text"]').last();
    await memo.fill("확인용 메모");
    const order = () => id("route-row").locator("td:nth-child(3)").allInnerTexts();
    const before = await order();
    await measure("순서표 탭");
    await page.screenshot({ path: join(folder, `table-${view.id}.png`) });
    await id("tab-map").click();
    await id("edit-settings").click();
    check((await currentStep()) === "step-2", "설정 바꾸기를 누르면 ②", await currentStep());
    await measure("② 다시");
    await page.screenshot({ path: join(folder, `settings-${view.id}.png`) });
    await id("step-3").click();
    await id("tab-table").click();
    check((await memo.inputValue()) === "확인용 메모" && JSON.stringify(await order()) === JSON.stringify(before), "탭 · 단계를 오가도 순서와 조사 기록이 그대로");
    await id("tab-map").click();
    await measure("지도 탭으로");
    const back = await inspectMap();
    check(back.outside.length === 0 && back.lines.length === lineCount, "지도 탭으로 돌아오면 경로 전체가 보임", outsideText(back.outside));

    // 인쇄: 지도 탭에서 눌러도 순서표만 나온다
    await page.emulateMedia({ media: "print" });
    const printed = {
      table: await id("route-row").first().isVisible(),
      map: await map.isVisible(),
      panel: await id("panel").isVisible(),
    };
    await page.emulateMedia({ media: "screen" });
    check(printed.table && !printed.map && !printed.panel, "인쇄에는 순서표만", `순서표 ${printed.table} · 지도 ${printed.map} · 패널 ${printed.panel}`);

    // 엑셀 내려받기
    const [file] = await Promise.all([page.waitForEvent("download"), download.click()]);
    const excelPath = join(folder, `route-${view.id}.xlsx`);
    await file.saveAs(excelPath);
    const book = new ExcelJS.Workbook();
    await book.xlsx.readFile(excelPath);
    const sheet = book.worksheets[0];
    const header = sheet.getRow(1).values.slice(1);
    const wanted = ["순번", "지번 주소", "시각", "다음까지 거리(km)", "다음까지 시간(분)", "표시"];
    const absent = wanted.filter((w) => !header.includes(w));
    check(absent.length === 0, "엑셀 머리글", absent.length ? `없음: ${absent.join(", ")}` : wanted.join(" · "));
    let body = 0;
    while (sheet.getRow(body + 2).getCell(1).value !== null) body += 1;
    // 출발지 1줄 + 필지 + 복귀 1줄 (화면 기본값이 출발지 복귀)
    check(body === count + 2, "엑셀 표 줄 수", `${body}줄`);
    const notes = [];
    sheet.eachRow((row) => {
      const first = row.getCell(1).value;
      if (typeof first === "string" && first.startsWith("※")) notes.push(first);
    });
    check(notes.some((n) => n.includes("교통 상황")), "엑셀 교통 기준 안내", `안내 ${notes.length}줄`);
    await measure("엑셀 받기");
    check(new Set(sizes.map((s) => s.size)).size === 1, "지도 상자 크기가 늘 같음", sizes.map((s) => `${s.when} ${s.size}`).join(" → "));

    // 창 크기를 바꾸면 지도를 다시 맞춘다
    await page.setViewportSize({ width: view.width, height: view.height - 150 });
    await page.waitForLoadState("networkidle");
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 500)));
    const resized = await inspectMap();
    check(resized.outside.length === 0, "창을 줄여도 마커가 모두 지도 안", outsideText(resized.outside));
    await page.setViewportSize({ width: view.width, height: view.height });

    // 날씨는 키를 설정하지 않아 실패하는 것만 정상이다. 키 거부 · 기상청 장애 같은 다른 실패는 모은다
    await id("weather-loading").waitFor({ state: "hidden" });
    const weatherCode = weather && weather.status() >= 400 ? (await weather.json().catch(() => null))?.error?.code : undefined;
    const noWeatherKey = weather?.status() === 500 && weatherCode === "NOT_CONFIGURED";
    if (weather && weather.status() >= 400 && !noWeatherKey) badResponses.push(`${weather.status()} /api/weather ${weatherCode ?? ""}`);
    run.note(`날씨 응답 ${weather?.status() ?? "없음"}${noWeatherKey ? " (키를 설정하지 않아 정상, 동선에는 영향 없음)" : ""}`);
    // 주소를 덧붙여 위치를 찾는 동안에는 동선을 만들 수 없어야 한다 (위치 찾기 응답을 가짜로 늦춘다. 실제 호출 없음)
    let release;
    const held = new Promise((resolve) => (release = resolve));
    await page.route("**/api/geocode", async (route) => {
      await held;
      const results = route.request().postDataJSON().addresses.map((address) => ({ address, status: "notFound" }));
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ results }) });
    });
    await id("step-1").click();
    await id("paste-input").fill("확인용 덧붙임 주소 1");
    await id("paste-add").click();
    await id("step-2").click();
    const blocked = await id("route-submit").isDisabled();
    release();
    check(blocked, "위치를 찾는 동안에는 동선을 만들 수 없음");
    await id("route-submit").and(page.locator(":enabled")).waitFor();
    check(true, "위치를 다 찾으면 다시 만들 수 있음");

    check(errors.length === 0 && badResponses.length === 0, "오류 · 실패 요청 없음", [...errors, ...badResponses].join(" / "));
  } catch (e) {
    if (keep) await page.screenshot({ path: join(folder, `failure-${view.id}.png`) }).catch(() => {});
    throw e;
  } finally {
    await context.close();
  }
}

await run.main(async () => {
  const folder = await mkdtemp(join(tmpdir(), "survey-check-"));
  const browser = await chromium.launch();
  try {
    for (const view of VIEWPORTS) {
      run.note(`── ${view.name} ${view.width}×${view.height}`);
      // 한 크기에서 멈춰도 다른 크기는 확인한다
      await checkView(browser, view, folder).catch((e) => run.check(false, `[${view.name}] 실행`, e instanceof Error ? e.message : String(e)));
    }
  } finally {
    await browser.close();
    if (keep) run.note(`캡처 · 엑셀: ${folder} (확인한 뒤 지울 것)`);
    else await rm(folder, { recursive: true, force: true });
  }
});
