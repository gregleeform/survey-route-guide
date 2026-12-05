// 화면 실제 확인: 입장 → 주소 붙여넣기 → 위치 찾기 → 전체선택 → 출발지 → 자차 동선 → 지도 → 엑셀 내려받기.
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
  { name: "휴대폰", id: "mobile", width: 390, height: 844 },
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
    await id("paste-input").fill(SAMPLE_PARCELS.join("\n"));
    await id("paste-add").click();
    await id("located-count").filter({ hasText: `${count}곳` }).waitFor();
    check(true, "붙여넣기 · 위치 찾기", `${count}/${count}`);
    await measure("목록 추가");
    await id("select-all").click();
    await id("selected-count").filter({ hasText: `${count}/30` }).waitFor();

    // 출발지 → 자차 동선
    await id("origin-input").fill(SAMPLE_ORIGIN);
    await id("origin-find").click();
    await id("origin-found").waitFor();
    check(true, "출발지 위치 찾기");

    const started = performance.now();
    await id("route-submit").click();
    const download = id("export-excel");
    await download.waitFor();
    const total = (await id("route-total").innerText()).replace(/\s+/g, " ");
    check((await id("route-row").count()) === count + 1, "자차 동선", `${seconds(performance.now() - started)} · ${total}`);
    const estimated = await id("badge-estimated").count();
    check(estimated === 0, "추정값 구간 없음", `${estimated}개`);
    run.note(`도로 끝 도보 필지 ${await id("badge-road-end").count()}곳`);

    // 지도: SDK · 지도 그림 · 마커 · 경로선 · 실패 문구
    await page.waitForLoadState("networkidle");
    await measure("동선");
    check(mapSdkStatus === 200, "지도 SDK", mapSdkStatus ? `HTTP ${mapSdkStatus}` : "요청이 없었음");
    const mapErrors = await id("map-error").allInnerTexts();
    check(mapErrors.length === 0, "지도 실패 문구 없음", mapErrors.join(" / "));
    const drawn = await map.evaluate((el) => {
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
        // 앱이 자차 경로선에 쓰는 파랑(#2563eb)
        lines: [...el.querySelectorAll("svg path")].filter((p) => p.style.stroke === "rgb(37, 99, 235)").length,
      };
    });
    check(drawn.tiles > 0, "지도 그림", `${drawn.tiles}장`);
    check(drawn.numbered === count, "번호 마커", `${drawn.numbered}/${count}`);
    // 구간 수 = 필지 수 + 복귀 1
    check(drawn.lines === count + 1, "경로선", `${drawn.lines}/${count + 1}개`);
    check(drawn.outside.length === 0, "마커가 모두 지도 안", drawn.outside.length ? `밖: ${drawn.outside.join(", ")}` : "");
    await page.screenshot({ path: join(folder, `result-${view.id}.png`) });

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

    // 날씨는 키를 설정하지 않아 실패하는 것만 정상이다. 키 거부 · 기상청 장애 같은 다른 실패는 모은다
    await id("weather-loading").waitFor({ state: "hidden" });
    const weatherCode = weather && weather.status() >= 400 ? (await weather.json().catch(() => null))?.error?.code : undefined;
    const noWeatherKey = weather?.status() === 500 && weatherCode === "NOT_CONFIGURED";
    if (weather && weather.status() >= 400 && !noWeatherKey) badResponses.push(`${weather.status()} /api/weather ${weatherCode ?? ""}`);
    run.note(`날씨 응답 ${weather?.status() ?? "없음"}${noWeatherKey ? " (키를 설정하지 않아 정상, 동선에는 영향 없음)" : ""}`);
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
