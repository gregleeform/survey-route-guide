// 화면 실제 확인: 입장 → 주소 붙여넣기 → 위치 찾기 → 전체선택 → 출발지 → 자차 동선 → 지도 → 탭 · 단계 → 인쇄 → 엑셀 내려받기.
// PC와 휴대폰 두 창 크기로 돈다. 화면의 요소는 글자가 아니라 이름표(data-testid)로 찾는다(디자인이 바뀌어도 이름표는 남긴다).
// 실행: npm run check:screen [-- 대상 주소] [--keep]   (기본 http://localhost:3000)
// 처음 한 번은 브라우저를 설치한다: npx playwright install chromium
// 받은 엑셀과 화면 캡처는 저장소 밖 임시 폴더에 두고 끝나면 지운다. --keep을 주면 남기고 위치를 알려 준다.

import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import ExcelJS from "exceljs";
import { chromium, devices } from "playwright";
import { SAMPLE_ORIGIN, SAMPLE_PARCELS, createRun, seconds, targetUrl } from "./common.mjs";

const base = targetUrl();
const keep = process.argv.includes("--keep");
const run = createRun(`화면 확인: ${base}`);
const WAIT_MS = 60_000;
// 머리줄의 버전 꼬리표: package.json의 version 앞 두 자리 (lib/core/version.ts와 같은 규칙, 0.x는 '베타')
const [, MAJOR, MINOR] = /^(\d+)\.(\d+)/.exec(JSON.parse(readFileSync("./package.json", "utf8")).version) ?? [];
const EXPECTED_VERSION = `${MAJOR === "0" ? "베타 " : ""}v${MAJOR}.${MINOR}`;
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
      if (r.status() >= 400) badResponses.push(`${r.status()} ${bare(r.url())}`);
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
    // 입장 화면: 짧고 작은 소개와 사용법 링크(새 탭). 사용법은 접속 코드 없이 열린다 (DESIGN 7.2)
    const intro = await id("login-intro").evaluate((el) => ({ text: el.innerText, size: parseFloat(getComputedStyle(el).fontSize), lines: Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)) }));
    check(intro.text.includes("짧게 다닐 수 있는 방문 순서") && !intro.text.includes("가장 짧은") && intro.size <= 12.5 && intro.lines <= 3, "입장 화면: 짧고 작은 소개", `${intro.size}px · ${intro.lines}줄`);
    check((await id("login-guide").getAttribute("href")) === "/guide" && (await id("login-guide").getAttribute("target")) === "_blank", "입장 화면: 사용법 링크는 새 탭으로 /guide");
    const [guideTab] = await Promise.all([context.waitForEvent("page"), id("login-guide").click()]);
    await guideTab.waitForLoadState();
    check(new URL(guideTab.url()).pathname === "/guide" && (await guideTab.getByRole("heading", { name: "목차" }).count()) === 1, "입장 화면: 링크를 누르면 코드 없이 사용법이 열림", guideTab.url());
    await guideTab.close();
    await page.bringToFront();
    await id("access-code").fill(run.accessCode);
    await id("login-submit").click();
    await id("paste-input").waitFor();
    check(true, "입장");
    await page.waitForLoadState("networkidle");
    await measure("입장");

    // 머리줄: 버전 꼬리표 · 사용법 링크(새 탭) · [나가기]가 한 줄(휴대폰은 첫 줄)에 화면 안으로 들어간다 (DESIGN 7.3)
    check((await id("app-version").innerText()).trim() === EXPECTED_VERSION, "머리줄: 버전 꼬리표가 package.json의 version", `${(await id("app-version").innerText()).trim()} (기대 ${EXPECTED_VERSION})`);
    check((await id("guide-link").getAttribute("href")) === "/guide" && (await id("guide-link").getAttribute("target")) === "_blank", "머리줄: 사용법 링크는 새 탭으로 /guide");
    const head = await page.evaluate(() => {
      const box = (el) => el.getBoundingClientRect();
      const header = document.querySelector("header");
      const [title, version, guide, logout] = [header.querySelector("h1"), document.querySelector('[data-testid="app-version"]'), document.querySelector('[data-testid="guide-link"]'), [...header.querySelectorAll("button")].find((b) => b.textContent.trim() === "나가기")];
      const [t, v, g, l] = [title, version, guide, logout].map(box);
      return { inside: [t, v, g, l].every((b) => b.left >= -0.5 && b.right <= innerWidth + 0.5), oneRow: Math.abs(t.top - g.top) < 30 && Math.abs(g.top - l.top) < 4, apart: v.right <= g.left + 0.5 && g.right <= l.left + 0.5, tall: header.getBoundingClientRect().height, sideways: document.documentElement.scrollWidth - innerWidth };
    });
    check(head.inside && head.oneRow && head.apart && head.sideways <= 1, "머리줄: 이름 · 버전 · 사용법 · 나가기가 겹치지 않고 화면 안에 한 줄", `높이 ${head.tall}px · 옆으로 ${head.sideways}px`);
    const [guideFromApp] = await Promise.all([context.waitForEvent("page"), id("guide-link").click()]);
    await guideFromApp.waitForLoadState();
    check(new URL(guideFromApp.url()).pathname === "/guide", "머리줄: 사용법 링크를 누르면 새 탭에 사용법", guideFromApp.url());
    await guideFromApp.close();
    await page.bringToFront();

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

    // 이동 수단은 자차 · 대중교통 · 도보 셋이다 (플랜 17)
    const modes = await page.locator('input[name="travel-mode"]').locator("xpath=..").allInnerTexts();
    check(modes.map((m) => m.trim()).join(",") === "자차,대중교통,도보", "설정의 이동 수단은 자차 · 대중교통 · 도보 셋", modes.join(","));

    const started = performance.now();
    await id("route-submit").click();
    await id("route-total").waitFor();
    const download = id("export-excel");
    check((await currentStep()) === "step-3", "동선을 만들면 ③", await currentStep());
    check(!(await id("group-save").isVisible()) && !(await id("group-list").isVisible()) && !(await id("group-empty").isVisible()), "③에는 묶음 창이 없음");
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
        // 앱이 자차 경로선에 쓰는 파랑(#2563eb). 선마다 꼭짓점 수를 센다 (직선은 2개). 라벨까지 잇는 2px 선과, 엇갈리는 곳에 덧그린 토막(진하기 1, 구간의 선은 0.95)은 뺀다
        lines: [...el.querySelectorAll("svg path")]
          .filter((p) => p.style.stroke === "rgb(37, 99, 235)" && parseFloat(p.style.strokeWidth) >= 3 && p.style.strokeOpacity !== "1")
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
    // 실제 해발: 번호 아래 높이와 출처 (해발은 동선 뒤에 따로 온다)
    await id("legend-heights").waitFor();
    const elevations = await map.evaluate((el) => [...el.querySelectorAll("img")].map((i) => (i.src.startsWith("data:image/svg+xml") ? /(\d+m)<\/text>/.exec(decodeURIComponent(i.src))?.[1] : null)).filter(Boolean));
    check(elevations.length === count, "번호 아래에 실제 해발", elevations.join(" "));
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
    await id("step-back").click();
    check((await currentStep()) === "step-2", "'← 뒤로'를 누르면 ②", await currentStep());
    await measure("② 다시");
    await page.screenshot({ path: join(folder, `settings-${view.id}.png`) });
    await id("step-3").click();
    await id("tab-table").click();
    check((await memo.inputValue()) === "확인용 메모" && JSON.stringify(await order()) === JSON.stringify(before), "탭 · 단계를 오가도 순서와 조사 기록이 그대로");
    await id("tab-map").click();
    await measure("지도 탭으로");
    const back = await inspectMap();
    check(back.outside.length === 0 && back.lines.length === lineCount, "지도 탭으로 돌아오면 경로 전체가 보임", outsideText(back.outside));

    // 방향 화살표: 있고, 끄면 사라진다
    const arrows = () => id("route-arrow").count();
    const shownArrows = await arrows();
    await id("show-arrows").uncheck();
    const hiddenArrows = await arrows();
    await id("show-arrows").check();
    check(shownArrows > 0 && hiddenArrows === 0 && (await arrows()) > 0, "방향 화살표 켜고 끄기", `${shownArrows}개 → ${hiddenArrows}개`);

    // 확대 단계에 맞춘 크기: 가까이 볼 때의 선과 마커가 멀리 볼 때보다 굵고 크다
    const sizes_ = () => map.evaluate((el) => ({
      line: Math.max(...[...el.querySelectorAll("svg path")].filter((p) => p.style.stroke === "rgb(37, 99, 235)").map((p) => parseFloat(p.style.strokeWidth))),
      marker: Math.max(...[...el.querySelectorAll("img")].filter((i) => i.src.startsWith("data:image/svg+xml") && />\d+<\/text>/.test(decodeURIComponent(i.src))).map((i) => i.getBoundingClientRect().width)),
    }));
    // 1번 마커를 가운데 두고 확대 · 축소한다 (번호 마커가 화면에 남게)
    const first = () => map.evaluate((el) => {
      const img = [...el.querySelectorAll("img")].find((i) => i.src.startsWith("data:image/svg+xml") && decodeURIComponent(i.src).includes(">1</text>"));
      const r = img?.getBoundingClientRect();
      return r ? { x: r.left + r.width / 2, y: r.bottom } : null;
    });
    const zoom = async (direction, times) => {
      for (let i = 0; i < times; i++) {
        const box = await map.boundingBox();
        const at = (await first()) ?? { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        await page.mouse.move(at.x, at.y);
        await page.mouse.wheel(0, direction * 100);
        await page.waitForLoadState("networkidle");
        await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 600)));
      }
    };
    await zoom(1, 3);
    const far = await sizes_();
    await page.screenshot({ path: join(folder, `zoom-far-${view.id}.png`) });
    await zoom(-1, 7);
    const near = await sizes_().catch(() => null);
    await page.screenshot({ path: join(folder, `zoom-near-${view.id}.png`) });
    check(near !== null && near.line > far.line && near.marker > far.marker, "확대 단계에 맞춘 선 · 마커 크기", `멀리 선 ${far.line} · 마커 ${far.marker} → 가까이 선 ${near?.line} · 마커 ${near?.marker}`);
    await id("tab-table").click();
    await id("tab-map").click();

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

/** 지도에서 서로 겹친 번호 라벨의 짝 수 (1px 넘게 겹친 것) */
const overlaps = (map) => map.evaluate((el) => {
  const boxes = [...el.querySelectorAll("img")]
    .filter((i) => i.src.startsWith("data:image/svg+xml") && />[\d-]+<\/text>/.test(decodeURIComponent(i.src)))
    .map((i) => i.getBoundingClientRect());
  let pairs = 0;
  boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => {
    if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) pairs += 1;
  }));
  return pairs;
});

/** 가짜 길찾기 응답으로 20곳을 두 날로 나눈 결과 화면을 만든다(실제 호출 없음). legs로 구간 조회를 늦추고 횟수를 센다 */
async function makeDays(page, { roadEndAt, count = 20, split = true, address = (n) => `확인용 지점 ${n}`, spread, transit = false, noHeights = false, heightAt, estimate = false, heightGate } = {}) {
  const id = (name) => page.getByTestId(name);
  const legs = { delay: 0, calls: 0, fail: estimate }; // estimate: 시간표와 구간 값을 모두 추정값으로
  const json = (body, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
  // 대부분은 한 동네에 몰고 마지막 두 곳만 멀리 둔다: 한 화면에 맞추면 번호 라벨이 겹치기 쉬운 상황
  const spot = (n) => spread ? spread(n) : (n >= 19 ? { lat: 35.15 + (n - 18) * 0.05, lng: 129.04 + (n - 18) * 0.06 } : { lat: 35.15 + (n % 5) * 0.007, lng: 129.04 + Math.floor(n / 5) * 0.008 });
  await page.route("**/api/geocode", (r) => r.fulfill(json({ results: r.request().postDataJSON().addresses.map((address) => ({ address, status: "found", coord: spot(Number(address.match(/\d+$/)[0])) })) })));
  await page.route("**/api/matrix", (r) => {
    const { points } = r.request().postDataJSON();
    const grid = (f) => points.map((_, i) => points.map((__, j) => f(i, j)));
    // roadEndAt번 지점은 도로 끝(필지에서 남서쪽 300m쯤)에서 걸어야 하는 곳으로 만든다
    const roadEnds = roadEndAt ? [{ index: roadEndAt, lat: spot(roadEndAt).lat - 0.002, lng: spot(roadEndAt).lng - 0.002, meters: 300 }] : [];
    return r.fulfill(json({ minutes: grid((i, j) => (i === j ? 0 : 3 + Math.abs(i - j))), km: grid((i, j) => (i === j ? 0 : 1)), estimated: grid((i, j) => estimate && i !== j), roadEnds, noRoad: [] }));
  });
  // 해발: 북동쪽일수록 높아지게 해서(출발지 100m) 걸어 오르는 구간이 생기게 한다
  await page.route("**/api/elevation", async (r) => {
    await heightGate; // 있으면 열어 줄 때까지 해발을 늦게 보낸다
    return r.fulfill(noHeights ? json({}, 500) : json({ heights: r.request().postDataJSON().points.map((p) => Math.round(heightAt ? heightAt(p) : 100 + (p.lat - 35.15) * 3000 + (p.lng - 129.04) * 3000)) }));
  });
  // 구간 조회는 늦게 오게 할 수 있다(확인 중 검사)
  await page.route("**/api/route-legs", async (r) => {
    const { points } = r.request().postDataJSON();
    legs.calls += 1;
    if (legs.delay) await new Promise((resolve) => setTimeout(resolve, legs.delay));
    if (legs.fail) return r.fulfill(json({ legs: points.slice(1).map(() => ({ ok: false })) }));
    const ride = transit ? { transfers: 3, lines: ["2호선", "동해선", "급행 1003번", "기장군 마을버스 8-1"] } : {};
    return r.fulfill(json({ legs: points.slice(1).map((to, i) => ({ ok: true, minutes: 5, km: 1.5, endGapMeters: 5, path: [points[i], { lat: to.lat, lng: points[i].lng }, to], ...ride })) }));
  });

  await page.goto(`${base}/`);
  await id("access-code").fill(run.accessCode);
  await id("login-submit").click();
  await id("paste-input").fill(Array.from({ length: count }, (_, i) => address(i + 1)).join("\n"));
  await id("paste-add").click();
  await id("step-next").and(page.locator(":enabled")).click();
  await id("select-all").click();
  await id("origin-input").fill("확인용 지점 0");
  await id("origin-find").click();
  await id("origin-found").waitFor();
  if (transit) await page.getByText("대중교통", { exact: true }).click();
  await id("route-submit").click();
  await id("route-total").waitFor();
  if (split) {
    await page.getByRole("button", { name: "여러 날로 나누기" }).click();
    await id("day-visible-2").waitFor();
  }
  return legs;
}

/** 이동 수단 비교 탭 (플랜 08 · 17): 가짜 길찾기 응답으로 실제 호출 없이, 두 날로 나눈 20곳의 자차 결과를 대중교통 · 도보와 비교한다 */
async function checkCompare(browser, view, folder) {
  const check = (ok, label, detail) => run.check(ok, `[${view.name}] 비교 탭: ${label}`, detail);
  const context = await browser.newContext({ viewport: { width: view.width, height: view.height }, locale: "ko-KR" });
  const page = await context.newPage();
  page.setDefaultTimeout(WAIT_MS);
  const id = (name) => page.getByTestId(name);
  try {
    const legs = await makeDays(page);
    await id("export-excel").and(page.locator(":enabled")).waitFor(); // 나누며 새로 생긴 구간의 확인이 끝난 뒤부터 센다
    const modes = [];
    page.on("request", (r) => {
      if (r.url().endsWith("/api/route-legs")) modes.push(r.postDataJSON().mode);
      if (r.url().endsWith("/api/matrix")) modes.push("matrix");
    });
    const status = (mode) => id(`compare-card-${mode}`).getAttribute("data-status");
    const total = () => id("route-total").innerText().then((t) => t.replace(/\s+/g, " "));
    const carTotal = await total();

    // 탭: 한 줄에 화면 안
    const row = await page.evaluate(() => {
      const tabs = [...document.querySelectorAll('[role="tablist"][aria-label="결과 보기"] [role="tab"]')];
      const bar = tabs[0].closest('[role="tablist"]').parentElement;
      return { count: tabs.length, rows: new Set(tabs.map((t) => Math.round(t.getBoundingClientRect().top))).size, sideways: bar.scrollWidth - bar.clientWidth, page: document.documentElement.scrollWidth - innerWidth };
    });
    check(row.count === 3 && row.rows === 1 && row.sideways <= 1 && row.page <= 1, "탭 줄이 한 줄에 화면 안 — 3개", `${row.count}개 · ${row.rows}줄 · 줄 안 옆으로 ${row.sideways}px · 화면 ${row.page}px`);

    await id("tab-compare").click();
    await id("compare").waitFor();
    check((await status("car")) === "current" && (await status("transit")) === "none", "처음에는 자차가 지금 보는 결과, 대중교통은 계산 안 함", `${await status("car")} · ${await status("transit")}`);
    const callsText = await id("compare-card-transit").innerText();
    check(/약 22회/.test(callsText) && callsText.includes("참고: 하루 한도 1,000회"), "누르기 전에 길찾기 횟수의 어림(약 22회: 19 + 3)과 작은 한도 안내", callsText.replace(/\s+/g, " ").slice(0, 80));
    check(!modes.includes("transit") && !modes.includes("walk"), "누르기 전에는 대중교통 · 도보를 계산하지 않음", `호출 ${modes.length}번`);
    check((await status("walk")) === "none" && /약 22회/.test(await id("compare-card-walk").innerText()), "도보 카드도 처음에는 계산 안 함 · 횟수 어림(약 22회)");

    // 계산하는 동안 날마다의 필지가 바뀌면(하나로 합치기) 그 결과는 쓰지 않고 알려 준다
    legs.delay = 1500;
    await id("compare-calc-transit").click();
    await page.getByRole("button", { name: "하나로 합치기" }).click(); // 계산이 끝나기 전에 묶음을 바꾼다
    await id("compare-note").waitFor();
    legs.delay = 0;
    check((await status("transit")) === "none" && /계산하는 동안/.test(await id("compare-note").innerText()), "계산하는 동안 묶음이 바뀌면 그 결과를 쓰지 않고 알려 줌", `${await status("transit")} · ${(await id("compare-note").innerText()).replace(/\s+/g, " ")}`);
    await page.getByRole("button", { name: "여러 날로 나누기" }).click(); // 아래 확인을 위해 두 날로 되돌린다
    await id("export-excel").and(page.locator(":enabled")).waitFor();
    await id("tab-compare").click();

    // 계산해 보기: 날마다 한 번씩 대중교통 구간 값을 묻고, 시간표(matrix)는 부르지 않는다
    const before = modes.length;
    await id("compare-calc-transit").click();
    await id("compare-total-transit").waitFor();
    const asked = modes.slice(before);
    check(asked.length === 2 && asked.every((m) => m === "transit"), "대중교통은 날마다 구간 값만 물음 (시간표 없음)", asked.join());
    check((await status("transit")) === "saved" && (await id("compare-bar-transit").evaluate((el) => parseFloat(el.style.width))) > 0, "계산한 카드 · 막대가 보임");
    const hint = await id("compare-card-transit").innerText();
    check(hint.includes("순서는 직선거리로 어림했어요") && /환승/.test(hint) && /도보 구간/.test(hint), "대중교통 카드: 직선거리 어림 안내 · 환승 · 도보 구간", hint.replace(/\s+/g, " ").slice(0, 100));
    check((await total()) === carTotal, "계산해 보는 동안 지금 결과는 그대로", await total());
    await page.screenshot({ path: join(folder, `compare-${view.id}.png`), fullPage: true });

    // 이 수단으로 보기
    await id("compare-use-transit").click();
    await id("compare-note").waitFor();
    check((await status("transit")) === "current" && (await status("car")) === "saved", "누르면 대중교통이 지금 보는 결과, 자차는 카드로 남음", `${await status("transit")} · ${await status("car")}`);
    check((await id("compare-kept-car").count()) === 1, "바꾸기 전 결과(자차) 카드에 안내가 붙음");
    check((await page.getByTestId("panel").innerText()).includes("대중교통") && (await id("day-visible-2").count()) === 1, "패널은 대중교통 · 나눈 두 날 그대로");
    check((await id("nav-send").count()) === 0, "대중교통 결과에는 [내비로 보내기]가 없음");
    // 다시 자차로: 바꾸기 전 결과 그대로, 다시 묻지 않는다
    const again = modes.length;
    await id("compare-use-car").click();
    check((await total()) === carTotal && modes.length === again, "자차로 돌아가면 처음 결과 그대로 · 다시 묻지 않음", `${await total()} · 새 호출 ${modes.length - again}번`);

    // 도보도 따로 계산한다: 날마다 한 번씩 구간 값만 묻고, 그 수단으로 볼 수 있다. [내비로 보내기]는 없다
    const beforeWalk = modes.length;
    await id("compare-calc-walk").click();
    await id("compare-total-walk").waitFor();
    const askedWalk = modes.slice(beforeWalk);
    check(askedWalk.length === 2 && askedWalk.every((m) => m === "walk"), "도보는 날마다 구간 값만 물음 (시간표 없음)", askedWalk.join());
    check((await id("compare-card-walk").innerText()).includes("순서는 직선거리로 어림했어요"), "도보 카드: 직선거리 어림 안내");
    check((await status("transit")) === "saved" && (await status("car")) === "current", "도보를 계산해도 대중교통 카드는 남음", `${await status("transit")} · ${await status("car")}`);
    await id("compare-use-walk").click();
    await id("compare-note").waitFor();
    check((await status("walk")) === "current" && (await status("car")) === "saved", "누르면 도보가 지금 보는 결과, 자차는 카드로 남음", `${await status("walk")} · ${await status("car")}`);
    check((await page.getByTestId("panel").innerText()).includes("도보") && (await id("nav-send").count()) === 0, "패널은 도보 · [내비로 보내기] 없음");
    await id("tab-table").click();
    const walkLink = await id("route-row").nth(1).locator("a").getAttribute("href");
    check(walkLink?.includes("/link/by/walk/"), "도보 결과의 주소를 누르면 카카오맵 도보 길찾기", walkLink?.slice(0, 45));
    await id("tab-compare").click();
    await id("compare-use-car").click();
    check((await total()) === carTotal, "자차로 돌아가면 처음 결과 그대로", await total());

    // 날마다의 필지가 바뀌면(하나로 합치기) 계산해 둔 결과는 맞지 않아 보이지 않고, 다시 같은 묶음이 되면 돌아온다
    const merge = page.getByRole("button", { name: "하나로 합치기" });
    await merge.click();
    await id("export-excel").and(page.locator(":enabled")).waitFor();
    await id("tab-compare").click();
    check((await status("transit")) === "none" && (await status("car")) === "current" && (await id("compare-kept-transit").count()) === 0, "하나로 합치면 두 날 기준으로 계산해 둔 카드가 보이지 않음", `${await status("transit")} · ${await status("car")}`);
    await page.getByRole("button", { name: "여러 날로 나누기" }).click();
    await id("export-excel").and(page.locator(":enabled")).waitFor();
    await id("tab-compare").click();
    check((await status("transit")) === "saved", "다시 두 날로 나누면 같은 묶음이라 카드가 돌아옴", await status("transit"));

    // 설정을 바꾸면 비교한 결과는 버려진다. 설정 폼은 지금 결과의 수단을 가리킨다
    await id("step-back").click();
    const picked = await page.locator('input[name="travel-mode"]:checked').locator("xpath=..").innerText();
    check(picked.trim() === "자차", "설정 폼의 이동 수단이 결과의 수단을 따라감", picked.trim());
    await page.locator('label:has(input[name="travel-mode"])', { hasText: "대중교통" }).click();
    await id("tab-compare").click();
    check((await status("transit")) === "none" && (await status("car")) === "current", "설정을 바꾸면 계산해 둔 카드는 버려짐", `${await status("transit")} · ${await status("car")}`);

    // 확인 중인 구간이 있으면 끝난 뒤에 비교한다
    legs.delay = 3000;
    await id("tab-table").click();
    await id("route-row").nth(2).getByRole("button", { name: /한 칸 아래로/ }).click();
    await id("table-checking-legs").waitFor();
    await id("tab-compare").click();
    const blocked = await id("compare-calc-transit").evaluate((el) => ({ disabled: el.disabled, text: el.textContent }));
    check(blocked.disabled && blocked.text === "확인이 끝나면 눌러요", "확인 중에는 [계산해 보기]가 눌리지 않음", blocked.text);
    legs.delay = 0;
    await id("table-checking-legs").waitFor({ state: "detached" });
    check(await id("compare-calc-transit").isEnabled(), "확인이 끝나면 다시 눌림");

    // 도보 길찾기가 모두 실패해도 순서를 직선거리로 정했다고 알리고, 실제 길로 쟀다고 말하지 않는다
    legs.fail = true;
    await id("compare-calc-walk").click();
    await id("compare-total-walk").waitFor();
    const failedCard = await id("compare-card-walk").innerText();
    check(failedCard.includes("길찾기로 잰 구간이 없어") && !failedCard.includes("실제 길로 쟀"), "도보가 모두 실패하면 카드가 모두 추정값이라고 말함", failedCard.replace(/\s+/g, " ").slice(0, 120));
    await id("compare-use-walk").click();
    await id("compare-note").waitFor();
    await id("tab-table").click();
    const failedPanel = await id("result").innerText();
    check(failedPanel.includes("방문 순서는 직선거리로 어림해 정했어요") && !failedPanel.includes("길찾기로 확인했어요"), "모두 추정값인 도보 결과에도 순서를 어떻게 정했는지 안내", failedPanel.replace(/\s+/g, " ").slice(0, 160));
    legs.fail = false;

    const bad = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(bad <= 1, "화면이 옆으로 밀리지 않음", `${bad}px`);
  } finally {
    await context.close();
  }
}

/** 지형 보기 (플랜 18): 가짜 길찾기 · 해발 응답으로 — 3번 필지는 차 세우는 곳에서 12m 걸어 오른다. 도보로 바꾸면 모든 구간이 걷는 구간이다 */
async function checkTerrain(browser, view, folder) {
  const check = (ok, label, detail) => run.check(ok, `[${view.name}] 지형: ${label}`, detail);
  const context = await browser.newContext({ viewport: { width: view.width, height: view.height }, locale: "ko-KR" });
  const page = await context.newPage();
  page.setDefaultTimeout(WAIT_MS);
  const id = (name) => page.getByTestId(name);
  const tags = () => id("map-box").evaluate((el) => [...el.querySelectorAll("img")].map((i) => (i.src.startsWith("data:image/svg+xml") ? /(\d+m)<\/text>/.exec(decodeURIComponent(i.src))?.[1] : null)).filter(Boolean));
  try {
    await makeDays(page, { roadEndAt: 3, count: 8, split: false });
    await id("parking").filter({ hasText: "▲" }).waitFor();
    const spot = await id("parking").innerText();
    check(spot.includes("▲12m") && (await id("climb-chip").count()) === 0, "자차의 오르막은 P의 글에 적음 (칩이 P를 덮지 않게)", spot.replace(/\s+/g, " "));
    await id("view-parking").click();
    await id("climb-chip").first().waitFor();
    const chips = await id("climb-chip").allInnerTexts();
    check(chips.join() === "▲12m", "P를 끄면 차 세우는 곳 → 필지의 선에 칩 (차로 오르는 길에는 없음)", chips.join());
    await id("view-parking").click();
    const heights = await tags();
    check(heights.length === 8, "번호 여덟 곳 아래에 해발이 보임", heights.join(" "));
    check((await id("legend-heights").innerText()).includes("SRTM"), "범례에 해발 · 오르막 설명과 높이 자료의 출처");
    const car = await id("elevation-card").innerText();
    check((await id("climb-total").innerText()) === "걸어서 ↑12m ↓0m" && car.includes("▲") && car.includes("SRTM") && (await id("elevation-card").locator("line[data-climb]").count()) === 0, "자차의 그래프: 걸어 오른 합계와 ▲, 차로 온 선은 굵게 긋지 않음", await id("climb-total").innerText());
    await page.screenshot({ path: join(folder, `terrain-car-${view.id}.png`) });

    // 내비 목록: [내비로 보내기]의 링크에 오른 높이가 담겨, 그 필지에 배지가 뜬다
    await id("nav-send").click();
    const link = await id("nav-send-link").inputValue();
    await id("nav-send-close").click();
    const list = await context.newPage();
    await list.goto(link);
    await list.getByTestId("go-title").waitFor();
    const badges = await list.getByTestId("go-climb").allInnerTexts();
    check(badges.join() === "▲ 오르막 12m · 걸어서 약 300m", "내비 목록: 걸어 오르는 필지에 오르막 배지", badges.join(" | "));
    await list.screenshot({ path: join(folder, `terrain-go-${view.id}.png`), fullPage: true });
    await list.close();

    await id("tab-compare").click();
    await id("compare-calc-walk").click();
    await id("compare-total-walk").waitFor();
    await id("compare-use-walk").click();
    await id("compare-note").waitFor();
    await id("tab-map").click();
    await id("climb-chip").first().waitFor();
    await page.waitForTimeout(800); // 지도를 다시 맞춘 뒤의 화살표
    const walkChips = await id("climb-chip").count();
    const climbArrows = await page.locator('[data-testid="route-arrow"][data-climb]').count();
    const flatArrows = await page.locator('[data-testid="route-arrow"]:not([data-climb])').count();
    check(walkChips >= 1 && climbArrows > 0 && flatArrows > 0, "도보는 걸어 오르는 구간마다 칩, 그 선의 화살표만 겹 꺾쇠", `칩 ${walkChips} · 겹 ${climbArrows} · 홑 ${flatArrows}`);
    await page.screenshot({ path: join(folder, `terrain-walk-${view.id}.png`) });

    // 고도 그래프: ③ 패널에 합계와 함께, 번호를 누르면 지도와 양쪽이 같이 진해진다
    const total = await id("climb-total").innerText();
    check(/^걸어서 ↑\d+m ↓\d+m$/.test(total) && (await id("elevation-card").locator("line[data-climb]").count()) === walkChips, "도보 합계와 그래프의 굵은 선(오르막 구간 수만큼)", `${total} · 굵은 선 ${await id("elevation-card").locator("line[data-climb]").count()} · 칩 ${walkChips}`);
    const focused = () => id("map-box").evaluate((el) => [...el.querySelectorAll("img")].flatMap((i) => {
      const svg = i.src.startsWith("data:image/svg+xml") ? decodeURIComponent(i.src) : "";
      return svg.includes("stroke-width='3.5'") ? [/>([\d-]+)<\/text>/.exec(svg)?.[1]] : [];
    }));
    await id("graph-point-3").click();
    check((await focused()).join() === "3" && (await id("graph-read").innerText()).startsWith("3번"), "그래프의 3번을 누르면 지도의 3번이 진해짐", `${(await focused()).join()} · ${await id("graph-read").innerText()}`);
    await id("elevation-card").scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(folder, `graph-${view.id}.png`) });
    await id("graph-point-3").click();
    check((await focused()).length === 0, "다시 누르면 풀림");
    const five = await id("map-box").evaluate((el) => {
      const img = [...el.querySelectorAll("img")].find((i) => i.src.startsWith("data:image/svg+xml") && decodeURIComponent(i.src).includes(">5</text>"));
      img.scrollIntoView({ block: "center" });
      const r = img.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + 10 };
    });
    await page.mouse.click(five.x, five.y);
    await id("label-menu").waitFor();
    check((await focused()).join() === "5" && (await id("graph-read").innerText()).startsWith("5번") && (await id("graph-point-5").getAttribute("aria-pressed")) === "true", "지도의 5번을 누르면 그래프가 따라옴", `${(await focused()).join()} · ${await id("graph-read").innerText()}`);
    await id("menu-close").click();
    check((await focused()).length === 0, "작은 창을 닫으면 풀림");
    await id("graph-point-2").click();
    const blank = await id("map-box").boundingBox();
    await page.mouse.click(blank.x + 30, blank.y + blank.height - 60);
    await page.waitForTimeout(500);
    check((await focused()).length === 0, "지도의 빈 곳을 누르면 풀림", (await focused()).join());

  } finally {
    await context.close();
  }

  // 해발을 못 받아도 동선은 그대로다
  const plain = await browser.newContext({ viewport: { width: view.width, height: view.height }, locale: "ko-KR" });
  try {
    const bare = await plain.newPage();
    bare.setDefaultTimeout(WAIT_MS);
    await makeDays(bare, { roadEndAt: 3, count: 8, split: false, noHeights: true });
    await bare.getByTestId("parking").first().waitFor();
    await bare.waitForTimeout(800);
    const shown = (await bare.getByTestId("climb-chip").count()) + (await bare.getByTestId("legend-heights").count()) + (await bare.getByTestId("elevation-card").count());
    check(shown === 0 && (await bare.getByTestId("route-total").count()) === 1, "해발을 못 받으면 높이 표시만 빠지고 동선은 그대로");
  } finally {
    await plain.close();
  }
}

/** 출발지(0번)의 위(북)와 아래(남)에 필지 여덟 곳. 북쪽일수록 높은 비탈이라 오르막을 따지면 순서가 달라진다 */
const HILL = [[0, 0], [-0.001, 0.0002], [-0.002, -0.0002], [-0.003, 0.0003], [0.002, -0.0003], [0.0028, 0.0004], [0.0036, -0.0002], [0.0043, 0.0003], [0.005, 0]];
const hillSpot = (n) => ({ lat: 35.15 + HILL[n][0], lng: 129.04 + HILL[n][1] });
const hillHeight = (p) => 100 + (p.lat - 35.15) * 20000;

/** 높은 곳 먼저 (플랜 19): 도보 · 대중교통에만 있는 옵션, 켜면 알림, 해발이 없으면 옵션 없이 만들고 알림. 길찾기 · 해발은 가짜 응답 */
async function checkHighFirst(browser, view, folder) {
  const check = (ok, label, detail) => run.check(ok, `[${view.name}] 높은 곳 먼저: ${label}`, detail);
  const open = async (options) => {
    const context = await browser.newContext({ viewport: { width: view.width, height: view.height }, locale: "ko-KR" });
    const page = await context.newPage();
    page.setDefaultTimeout(WAIT_MS);
    await makeDays(page, { count: 8, split: false, spread: hillSpot, heightAt: hillHeight, ...options });
    await page.getByTestId("step-back").click();
    return { context, page, id: (name) => page.getByTestId(name) };
  };
  const pick = (page, mode) => page.locator('label:has(input[name="travel-mode"])', { hasText: mode }).click();
  const up = async (id) => Number((await id("climb-total").innerText()).match(/↑(\d+)m/)?.[1]);

  const first = await open();
  try {
    const { page, id } = first;
    check((await id("high-first").count()) === 0, "자차에는 옵션이 없음");
    await pick(page, "대중교통");
    check((await id("high-first").count()) === 1 && !(await id("high-first").isChecked()), "대중교통에 있고 처음에는 꺼져 있음");
    await pick(page, "도보");
    await id("more-toggle").click();
    await page.locator("label", { hasText: "마지막 필지에서 끝내기" }).click();
    await id("route-submit").click();
    await id("climb-total").waitFor();
    const without = await up(id);
    check((await id("high-first-note").count()) === 0 && (await id("order-compare").count()) === 0, "끄고 만들면 알림 · 순서 비교가 없음");
    await id("step-back").click();
    await id("high-first").check();
    await page.screenshot({ path: join(folder, `high-first-form-${view.id}.png`) });
    await id("route-submit").click();
    await id("high-first-note").waitFor();
    await id("climb-total").waitFor();
    const note = await id("high-first-note").innerText();
    check(note.includes("높은 곳 먼저로 정한 순서예요") && /(약 .+ 더|이동 시간이 같아요)/.test(note) && (await up(id)) < without, "켜면 알림이 뜨고 걸어 오르는 높이가 줆", `${note} · ↑${without}m → ↑${await up(id)}m`);
    const table = (await id("order-compare").innerText()).replace(/\s+/g, " ");
    const [highUp, plainUp] = [...table.matchAll(/↑(\d+)m/g)].map((m) => Number(m[1]));
    check((await id("plain-line").count()) === 1 && highUp < plainUp && highUp === (await up(id)), "높낮이 카드에 점선과 표로 두 순서를 비교 (표의 ↑는 머리글과 같음)", table.slice(0, 90));
    await id("elevation-card").scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(folder, `high-first-result-${view.id}.png`) });
    await id("step-back").click();
    await pick(page, "자차");
    check((await id("high-first").count()) === 0, "자차로 바꾸면 옵션이 사라짐");
    await id("route-submit").click();
    await id("route-total").waitFor();
    check((await id("high-first-note").count()) === 0 && (await id("high-first-skipped").count()) === 0, "자차 결과에는 알림이 없음");
  } finally {
    await first.context.close();
  }

  const second = await open({ noHeights: true });
  try {
    const { page, id } = second;
    await pick(page, "도보");
    await id("more-toggle").click();
    await id("high-first").check();
    await id("route-submit").click();
    await id("high-first-skipped").waitFor();
    check((await id("route-total").count()) === 1 && (await id("high-first-note").count()) === 0, "해발을 못 받으면 옵션 없이 만들고 그렇게 알림");
  } finally {
    await second.context.close();
  }
}

/** 사용법 /guide: 접속 코드 없이 열림 · 목차 → 장 하나씩 · 이전/다음 · 뒤로 가기 · 소제목 주소 · 그림 · 옆으로 안 밀림. 길찾기를 쓰지 않는다 */
async function checkGuide(browser, view) {
  const check = (ok, label, detail) => run.check(ok, `[${view.name}] 사용법: ${label}`, detail);
  const context = await browser.newContext({ viewport: { width: view.width, height: view.height }, locale: "ko-KR" });
  const page = await context.newPage();
  page.setDefaultTimeout(WAIT_MS);
  const failed = [];
  page.on("response", (r) => {
    if (new URL(r.url()).pathname.startsWith("/guide") && r.status() >= 400) failed.push(`${r.status()} ${bare(r.url())}`);
  });
  const chapter = async (hash) => {
    await page.waitForFunction((h) => location.hash === h, hash);
    await page.locator(`section${hash}`).waitFor({ state: "visible" });
  };
  const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  try {
    await page.goto(`${base}/guide`);
    await page.waitForLoadState("networkidle");
    check(new URL(page.url()).pathname === "/guide", "쿠키 없이 열림(입장 화면으로 가지 않음)", page.url());
    const home = await page.evaluate(() => ({ imgs: [...document.querySelectorAll("img")].map((i) => i.complete && i.naturalWidth > 0), chapters: document.querySelectorAll("ol a[href^='#']").length, open: document.querySelectorAll("article").length }));
    check(home.open === 0 && home.chapters === 8 && home.imgs.length === 2 && home.imgs.every(Boolean), "처음에는 목차 8장과 그림 2장만", `장 ${home.chapters}개 · 그림 ${home.imgs.length}장`);
    await page.getByRole("link", { name: /쓰는 법/ }).first().click();
    await chapter("#how");
    check((await page.locator("article section:visible").count()) === 1 && (await page.title()).startsWith("쓰는 법"), "장을 누르면 그 장만, 탭 제목도 그 장 이름", await page.title());
    await page.getByRole("navigation", { name: "장 이동" }).getByRole("link", { name: /다음/ }).click();
    await chapter("#read");
    await page.goBack();
    await chapter("#how");
    check(true, "[다음]과 뒤로 가기가 장을 따라감");
    await page.goto(`${base}/guide#field-navi`);
    await page.reload();
    await page.locator("section#field").waitFor({ state: "visible" });
    await page.waitForTimeout(400);
    const top = await page.locator("#field-navi").evaluate((e) => Math.round(e.getBoundingClientRect().top));
    check(top >= 0 && top < view.height - 100, "소제목 주소(#field-navi)로 열면 그 자리가 화면 안", `위에서 ${top}px`);
    // 손으로 고친 잘못된 # (퍼센트 인코딩이 깨진 것)은 오류 없이 목차로
    const hashErrors = [];
    page.on("pageerror", (e) => hashErrors.push(e.message));
    for (const bad of ["%E0%A4%A", "how-%E0%A4%A", "%"]) {
      hashErrors.length = 0;
      await page.goto(`${base}/guide#${bad}`);
      await page.reload();
      await page.getByRole("heading", { name: "목차" }).waitFor();
      await page.waitForTimeout(300);
      check(hashErrors.length === 0 && (await page.locator("article").count()) === 0, `깨진 #${bad}는 화면 오류 없이 목차`, hashErrors[0]);
    }
    for (const id of ["how", "read", "field", "trouble", "gallery"]) {
      await page.goto(`${base}/guide#${id}`);
      await page.reload();
      await page.locator(`section#${id}`).waitFor({ state: "visible" });
      await page.waitForLoadState("networkidle");
      const broken = await page.locator(`section#${id} img`).evaluateAll((els) => els.filter((e) => !(e.complete && e.naturalWidth > 0)).length);
      check(broken === 0 && (await sideways()) <= 1, `#${id}: 그림이 모두 뜨고 화면이 옆으로 밀리지 않음`, `깨진 그림 ${broken} · 옆 ${await sideways()}px`);
    }
    check(failed.length === 0, "/guide 파일 요청이 모두 성공", failed.join(", "));
  } finally {
    await context.close();
  }
}

/** 예시 파일: 접속 코드 없이 받기 · 사용법 1장과 ① 패널의 링크 · 내려받은 이름 · 받은 파일을 올리면 5곳이 읽힘. 길찾기를 쓰지 않는다 */
async function checkSamples(browser, view, folder) {
  const check = (ok, label, detail) => run.check(ok, `[${view.name}] 예시 파일: ${label}`, detail);
  const context = await browser.newContext({ viewport: { width: view.width, height: view.height }, locale: "ko-KR", acceptDownloads: true });
  const page = await context.newPage();
  page.setDefaultTimeout(WAIT_MS);
  const id = (name) => page.getByTestId(name);
  const json = (body) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  try {
    // 1. 접속 코드 없이 받는다 (입장 화면으로 넘어가지 않고 파일이 온다)
    const xlsx = await context.request.get(`${base}/sample/sample-parcels.xlsx`, { maxRedirects: 0 });
    const csv = await context.request.get(`${base}/sample/sample-parcels.csv`, { maxRedirects: 0 });
    const xlsxBytes = await xlsx.body();
    const csvBytes = await csv.body();
    check(xlsx.status() === 200 && xlsxBytes.subarray(0, 2).toString() === "PK", "쿠키 없이 xlsx가 받아짐", `${xlsx.status()} · ${xlsxBytes.length}바이트`);
    check(csv.status() === 200 && csvBytes[0] === 0xef && csvBytes[1] === 0xbb && csvBytes[2] === 0xbf, "쿠키 없이 csv가 받아짐(UTF-8 BOM)", `${csv.status()} · ${csvBytes.length}바이트`);
    const other = await context.request.get(`${base}/sample/nothing.csv`, { maxRedirects: 0 });
    check(other.status() === 404, "없는 파일은 입장 화면이 아니라 404", String(other.status()));

    // 2. 사용법 1장: 링크 · 작고 연한 경고 문구 · 내려받은 이름
    await page.goto(`${base}/guide#start`);
    await page.reload();
    await page.locator("section#start").waitFor({ state: "visible" });
    const note = await id("sample-csv-note").evaluate((el) => ({ text: el.innerText, size: parseFloat(getComputedStyle(el).fontSize), main: parseFloat(getComputedStyle(el.closest("section")).fontSize) }));
    check(note.text.includes("한글이 깨져 보일 수 있어요") && note.text.includes("xlsx") && note.size <= 12 && note.size < note.main, "사용법 1장: CSV 옆 경고 문구는 작은 글씨", `${note.size}px (본문 ${note.main}px)`);
    const [xlsxDownload] = await Promise.all([page.waitForEvent("download"), id("sample-xlsx").click()]);
    check(xlsxDownload.suggestedFilename() === "sample-parcels.xlsx", "사용법 1장: xlsx 링크가 파일로 내려받아짐(열리지 않고)", xlsxDownload.suggestedFilename());
    const xlsxPath = join(folder, `sample-${view.id}.xlsx`);
    await xlsxDownload.saveAs(xlsxPath);
    const [csvDownload] = await Promise.all([page.waitForEvent("download"), id("sample-csv").click()]);
    check(csvDownload.suggestedFilename() === "sample-parcels.csv", "사용법 1장: csv 링크가 파일로 내려받아짐(열리지 않고)", csvDownload.suggestedFilename());
    const csvPath = join(folder, `sample-${view.id}.csv`);
    await csvDownload.saveAs(csvPath);
    check((await sideways()) <= 1, "사용법 1장: 화면이 옆으로 밀리지 않음", `${await sideways()}px`);

    // 3. 입장한 뒤 ① 패널에도 같은 링크가 있고, 받은 두 파일을 올리면 5곳이 읽힌다
    await page.route("**/api/geocode", (r) => r.fulfill(json({ results: r.request().postDataJSON().addresses.map((address, i) => ({ address, status: "found", coord: { lat: 35.1 + i * 0.01, lng: 129 + i * 0.01 } })) })));
    await page.goto(`${base}/`);
    await id("access-code").fill(run.accessCode);
    await id("login-submit").click();
    await id("paste-input").waitFor();
    check((await id("sample-xlsx").getAttribute("href")) === "/sample/sample-parcels.xlsx" && (await id("sample-csv-note").isVisible()), "① 패널: 예시 파일 링크와 CSV 경고 문구가 보임");
    const noteSize = await id("sample-csv-note").evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    check(noteSize <= 12, "① 패널: 경고 문구는 작은 글씨", `${noteSize}px`);
    for (const [label, path] of [["xlsx", xlsxPath], ["csv", csvPath]]) {
      await page.locator('input[type="file"]').setInputFiles(path);
      await id("upload-result").waitFor();
      await page.waitForFunction(() => document.querySelector('[data-testid="upload-result"]')?.innerText.includes("읽었어요"));
      const text = await id("upload-result").innerText();
      check(text.includes("주소 5곳을 읽었어요") && !text.includes("합쳤") && !text.includes("읽지 못했어요") && !text.includes("빈 줄"), `받은 ${label}을 올리면 5곳이 그대로 읽힘 (합침 · 읽지 못한 줄 없음)`, text.replace(/\s+/g, " "));
    }
  } finally {
    await context.close();
  }
}

/** 필지 묶음의 자리 (플랜 21): ①은 불러오기 · 이름 바꾸기 · 삭제, ②는 고른 바로 아래에서 저장. 불러오면 ②로 간다. 길찾기를 쓰지 않는다 */
async function checkGroups(browser, view, folder) {
  const check = (ok, label, detail) => run.check(ok, `[${view.name}] 필지 묶음: ${label}`, detail);
  const context = await browser.newContext({ viewport: { width: view.width, height: view.height }, locale: "ko-KR" });
  const page = await context.newPage();
  page.setDefaultTimeout(WAIT_MS);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const id = (name) => page.getByTestId(name);
  const json = (body) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  const currentStep = () => page.locator("[aria-current=step]").getAttribute("data-testid");
  const shown = (name) => id(name).isVisible();
  const text = async (name) => ((await shown(name)) ? (await id(name).innerText()).replace(/\s+/g, " ").trim() : "");
  const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  try {
    await page.route("**/api/geocode", (r) => r.fulfill(json({ results: r.request().postDataJSON().addresses.map((address, i) => ({ address, status: "found", coord: { lat: 35.1 + i * 0.01, lng: 129 + i * 0.01 } })) })));
    await page.goto(`${base}/`);
    await id("access-code").fill(run.accessCode);
    await id("login-submit").click();
    await id("paste-input").waitFor();
    check((await text("group-empty")).includes("저장한 묶음이 없어요") && !(await shown("group-list")) && !(await shown("group-save")), "저장한 묶음이 없으면 ①에는 한 줄만, 저장 칸 없음", await text("group-empty"));

    await id("paste-input").fill(["확인용 지점 1", "확인용 지점 2", "확인용 지점 3"].join("\n"));
    await id("paste-add").click();
    await id("step-next").and(page.locator(":enabled")).click();
    const saveInPick = await page.locator('section[aria-labelledby="sec-pick"] [data-testid="group-save"]').count();
    check(saveInPick === 1 && !(await shown("group-list")) && !(await shown("group-empty")), "②는 '필지 고르기' 카드 안에 저장 줄, 따로 있는 묶음 카드 없음", `저장 줄 ${saveInPick}`);
    check((await id("group-save-open").isDisabled()) && (await text("group-save")).includes("필지를 고르면 묶음으로 저장할 수 있어요"), "고른 필지가 0곳이면 단추가 꺼지고 이유가 보임", await text("group-save"));

    await id("select-all").click();
    check((await text("group-save")).includes("고른 3곳을 다음에도 쓰려면") && (await id("group-save-open").isEnabled()) && (await id("group-name").count()) === 0, "고르면 곳 수가 보이고 단추가 켜짐, 이름 칸은 접혀 있음", await text("group-save"));
    await id("group-save-open").click();
    check((await text("group-save")).includes("고른 3곳을 묶음으로 저장") && (await id("group-name").evaluate((el) => el === document.activeElement)), "[묶음으로 저장]을 누르면 이름 칸이 나오고 바로 적을 수 있음", await text("group-save"));
    await id("group-name").fill("확인용 묶음");
    await id("group-save-button").click();
    check((await text("group-save")).includes("'확인용 묶음' 묶음을 저장했어요") && (await id("group-name").count()) === 0, "저장 결과가 저장 줄에 보이고 이름 칸이 접힘", await text("group-save"));
    check((await sideways()) <= 1, "②: 옆으로 넘치지 않음");
    await id("group-save").scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(folder, `groups-${view.id}-2-save.png`) });
    await id("select-all").click();
    await page.getByRole("button", { name: "선택 해제" }).click();
    check(!(await text("group-save")).includes("저장했어요"), "선택이 바뀌면 지난 저장 안내를 지움", await text("group-save"));

    // ① 새로 열면 목록은 비고 묶음은 남는다. 불러오면 ②로 가고 그 필지가 골라져 있다
    await page.reload();
    await id("source-groups").waitFor();
    check(!(await shown("group-list")) && (await shown("paste-input")) && (await text("source-groups")) === "저장한 묶음 1", "①: 처음에는 '새 목록 올리기', 탭에 묶음 수", await text("source-groups"));
    await id("source-groups").click();
    check((await shown("group-list")) && !(await shown("paste-input")), "'저장한 묶음'을 누르면 목록만 보임");
    check((await currentStep()) === "step-1" && (await id("group-row").count()) === 1 && (await text("group-row")).includes("3곳"), "①의 목록에 저장한 묶음(이름 · 곳 수 · 날)", await text("group-row"));
    check((await id("group-rename").count()) === 0 && (await id("group-delete").count()) === 0 && (await id("group-list").locator("input").count()) === 0, "①: 저장 칸이 없고 이름 바꾸기 · 삭제는 접혀 있음");
    await id("group-list").scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(folder, `groups-${view.id}-1-load.png`) });
    await id("group-load").click();
    await id("selected-count").filter({ hasText: "3/30" }).waitFor();
    check((await currentStep()) === "step-2", "불러오면 바로 ②", await currentStep());
    check((await text("group-loaded")).includes("'확인용 묶음' 묶음의 3곳을 골랐어요"), "불러온 결과를 ②에서 알림", await text("group-loaded"));
    const seen = await id("group-loaded").evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { top: Math.round(r.top), bottom: Math.round(r.bottom), height: innerHeight, on: el.contains(document.elementFromPoint(r.left + 4, r.top + r.height / 2)) };
    });
    check(seen.on && seen.top >= 0 && seen.bottom <= seen.height, "불러온 안내가 스크롤하지 않아도 화면에 보임", JSON.stringify(seen));
    await page.screenshot({ path: join(folder, `groups-${view.id}-2-loaded.png`) });

    // ① 이름 바꾸기 · 삭제
    await id("step-1").click();
    await id("group-manage").click();
    check((await id("group-rename").count()) === 1 && (await id("group-delete").count()) === 1 && (await id("group-load").count()) === 0, "'이름 바꾸기 · 삭제'를 누르면 줄마다 두 단추");
    await page.screenshot({ path: join(folder, `groups-${view.id}-1-manage.png`) });
    check((await sideways()) <= 1, "①: 옆으로 넘치지 않음");
    await id("group-rename").click();
    await id("group-list").getByRole("textbox").fill("바꾼 이름");
    await id("group-list").getByRole("button", { name: "확인" }).click();
    check((await text("group-row")).includes("바꾼 이름"), "이름 바꾸기", await text("group-row"));
    page.once("dialog", (d) => d.accept());
    await id("group-delete").click();
    await id("group-empty").waitFor();
    check((await shown("paste-input")) && (await id("source-groups").count()) === 0, "묶음이 없으면 탭도 없음");
    check((await text("group-empty")).includes("저장한 묶음이 없어요") && (await text("group-notice")).includes("지웠어요"), "모두 삭제하면 올리기와 한 줄 안내로 돌아감", `${await text("group-empty")} · ${await text("group-notice")}`);
    check(errors.length === 0, "화면 오류 없음", errors.join(" | "));
  } finally {
    await context.close();
  }
}

/** 뒤로 가기 (플랜 27): '← 뒤로'와 브라우저의 뒤로 가기가 같은 일을 한다. 목록 · 결과 · 기록은 남는다. 길찾기는 가짜 응답이다 */
async function checkBack(browser, view) {
  const check = (ok, label, detail) => run.check(ok, `[${view.name}] 뒤로 가기: ${label}`, detail);
  const context = await browser.newContext({ viewport: { width: view.width, height: view.height }, locale: "ko-KR" });
  const page = await context.newPage();
  page.setDefaultTimeout(WAIT_MS);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const id = (name) => page.getByTestId(name);
  const currentStep = () => page.locator("[aria-current=step]").getAttribute("data-testid");
  /** 단계가 바뀌기를 잠깐 기다린 뒤, 기록까지 자리 잡았는지 본다 */
  const at = async (step, label) => {
    await page.locator(`[data-testid=step-${step}][aria-current=step]`).waitFor({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(150);
    const now = await currentStep();
    const depth = await page.evaluate(() => history.state?.step ?? 1);
    check(now === `step-${step}` && depth === step, label, `${now} · 기록 ${depth}`);
  };
  try {
    let asked = 0;
    page.on("request", (r) => (asked += new URL(r.url()).pathname === "/api/matrix" ? 1 : 0));
    await makeDays(page, { count: 5, split: false });
    const [url, total] = [page.url(), await id("route-total").innerText()];
    await id("tab-table").click();
    const memo = id("route-row").nth(1).locator('input[type="text"]').last();
    await memo.fill("확인용 메모");
    await id("tab-map").click();
    await at(3, "동선을 만들면 ③");

    await id("step-back").click();
    await at(2, "'← 뒤로': ③ → ②");
    await id("step-back").click();
    await at(1, "'← 뒤로': ② → ①");
    check((await id("step-back").count()) === 0, "①에는 '← 뒤로'가 없음");

    // 단계 표시로 ①에서 ③으로 건너뛰어도, 뒤로 가기는 바로 앞 단계다
    await id("step-3").click();
    await at(3, "단계 표시로 ① → ③");
    await page.goBack();
    await at(2, "브라우저 뒤로 가기: ③ → ②");
    await page.goBack();
    await at(1, "브라우저 뒤로 가기: ② → ①");
    await page.goForward();
    await at(2, "브라우저 앞으로 가기: ① → ②");
    await id("step-3").click();
    await at(3, "다시 ③");
    await id("step-1").click();
    await at(1, "단계 표시로 ③ → ①");
    await id("step-next").click();
    await at(2, "[다음]으로 ②");
    await page.goBack();
    await at(1, "③을 거쳤어도 ②에서 뒤로 가면 ①");
    await id("step-3").click();
    check((await id("route-total").innerText()) === total && (await memo.inputValue()) === "확인용 메모" && page.url() === url && asked === 1, "결과 · 조사 기록 · 주소가 그대로이고 길찾기를 다시 묻지 않음", `길찾기 ${asked}번`);

    // 창이 열려 있으면 그 창만 닫는다
    await id("print").click();
    await id("print-close").waitFor();
    await page.goBack();
    await id("print-close").waitFor({ state: "detached", timeout: 3000 }).catch(() => {});
    check((await id("print-close").count()) === 0, "인쇄 미리보기가 열려 있으면 미리보기만 닫음");
    await at(3, "미리보기를 닫은 뒤에도 ③");
    if (view.id === "pc") {
      await id("nav-send").click();
      await id("nav-send-dialog").waitFor();
      await page.goBack();
      await id("nav-send-dialog").waitFor({ state: "detached", timeout: 3000 }).catch(() => {});
      check((await id("nav-send-dialog").count()) === 0, "[내비로 보내기] 창도 창만 닫음");
      await at(3, "내비 창을 닫은 뒤에도 ③");
    }

    // 빠르게 두 번 눌러도 한 단계만. 붙어 있는 단추는 다음 단계의 단추와 같은 자리다
    await id("step-back").dblclick();
    await at(2, "'← 뒤로'를 두 번 눌러도 한 단계");
    await id("step-back").click();
    await at(1, "①로");
    await id("step-next").dblclick();
    await at(2, "[다음]을 두 번 눌러도 동선을 만들지 않고 ②");
    check(asked === 1, "두 번 누르기로 길찾기를 부르지 않음", `길찾기 ${asked}번`);

    // 결과를 버린 뒤: 앞으로 가기로 없는 결과에 가지 않고, 뒤로 가기는 바로 앞 단계
    await id("step-3").click();
    await id("step-back").click();
    await at(2, "③ → ②");
    await page.getByRole("button", { name: "선택 해제" }).click();
    await page.goForward();
    await at(2, "결과를 버렸으면 앞으로 가기를 눌러도 ②");
    await page.goBack();
    await at(1, "그 뒤의 뒤로 가기는 ①");

    // 새로 열면 목록이 비어 ①이다. 남은 기록이 있어도 ①에 맞춘다
    await id("step-next").click();
    await at(2, "다시 ②");
    await page.reload();
    await id("paste-input").waitFor();
    await at(1, "②에서 새로 열면 ①, 기록도 ①");
    check(errors.length === 0, "화면 오류 없음", errors.join(" | "));
  } finally {
    await context.close();
  }
}

/** 긴 목록과 단추 크기 (플랜 27): 묶음 20개 · 필지 30곳에서도 붙어 있는 단추가 보인다. PC는 노트북 크기 창으로 본다. 길찾기를 쓰지 않는다 */
async function checkLongLists(browser, view, folder) {
  const check = (ok, label, detail) => run.check(ok, `[${view.name}] 긴 목록: ${label}`, detail);
  const pc = view.id === "pc";
  const context = await browser.newContext({ viewport: pc ? { width: 1366, height: 700 } : { width: view.width, height: view.height }, locale: "ko-KR", timezoneId: "Asia/Seoul" });
  const page = await context.newPage();
  page.setDefaultTimeout(WAIT_MS);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const id = (name) => page.getByTestId(name);
  /** 스크롤하지 않아도 화면 안에 있고 다른 것에 가리지 않는지 */
  const seen = (locator) => locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return r.top >= 0 && r.bottom <= innerHeight + 0.5 && el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
  });
  const height = async (locator) => Math.round((await locator.boundingBox()).height);
  const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  const groups = Array.from({ length: 20 }, (_, i) => ({
    id: `g-${i}`,
    name: i === 19 ? "이름을 서른 글자까지 길게 적은 확인용 묶음 스무 번째" : `확인용 묶음 ${i + 1}`,
    savedAt: new Date(Date.UTC(2026, 0, 1 + i, 3)).toISOString(),
    parcels: Array.from({ length: 30 }, (_, j) => ({ address: `확인용 지점 ${j + 1}`, lat: 35.1 + j * 0.002, lng: 129 + i * 0.002 })),
  }));
  try {
    await page.route("**/api/geocode", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ results: r.request().postDataJSON().addresses.map((address, i) => ({ address, status: "found", coord: { lat: 35.1 + i * 0.002, lng: 129 } })) }) }));
    await page.addInitScript((saved) => localStorage.setItem("survey-parcel-groups-v1", saved), JSON.stringify(groups));
    await page.goto(`${base}/`);
    await id("access-code").fill(run.accessCode);
    await id("login-submit").click();
    await id("source-groups").waitFor();
    check(await seen(id("step-next")), "①: 묶음이 20개여도 [다음]이 스크롤 없이 보임");
    await id("paste-input").fill(Array.from({ length: 30 }, (_, i) => `확인용 지점 ${i + 1}`).join("\n"));
    await id("paste-add").click();
    await id("step-next").and(page.locator(":enabled")).waitFor();
    await id("source-groups").click();
    const names = await id("group-row").allInnerTexts();
    check(names.length === 20 && names[0].startsWith("이름을 서른 글자") && names[19].startsWith("확인용 묶음 1\n"), "묶음은 최근에 저장한 것부터", `${names[0].replace(/\s+/g, " ")} … ${names[19].replace(/\s+/g, " ")}`);
    check((await seen(id("step-next"))) && (await sideways()) <= 1, "'저장한 묶음'에서도 [다음]이 보이고 옆으로 넘치지 않음");
    if (!pc) await id("group-list").evaluate((el) => el.scrollIntoView());
    const rows = await id("group-row").evaluateAll((els) => {
      const foot = document.querySelector('[data-testid="panel-foot"]').getBoundingClientRect().top;
      return { shown: els.filter((el) => el.getBoundingClientRect().bottom <= foot).length, height: Math.round(els[0].getBoundingClientRect().height), scroll: document.querySelector('[data-testid="panel-body"]').scrollHeight - document.querySelector('[data-testid="panel-body"]').clientHeight };
    });
    check(rows.height <= (pc ? 37 : 45) && rows.shown >= (pc ? 11 : 12) && (!pc || rows.scroll <= 0), "묶음 한 줄에 하나, 한눈에 열 개 넘게 보임 (PC는 목록 안에서만 스크롤)", `줄 ${rows.height}px · ${rows.shown}개`);
    await page.screenshot({ path: join(folder, `long-${view.id}-1.png`) });
    await id("group-row").last().scrollIntoViewIfNeeded();
    await id("group-load").last().click({ trial: true });
    check(true, "맨 아래 묶음까지 내려가 누를 수 있음");

    // 이름을 두 번 눌러도 두 번째 누름이 ②의 필지 체크 칸에 닿지 않는다
    if (!pc) await page.evaluate(() => scrollTo(0, 0));
    await id("panel-body").evaluate((el) => el.scrollTo(0, 0));
    await id("group-load").nth(pc ? 3 : 0).dblclick();
    await id("selected-count").filter({ hasText: /\/30/ }).waitFor();
    await page.waitForTimeout(200);
    check((await id("selected-count").innerText()) === "30/30", "묶음 이름을 두 번 눌러도 필지가 빠지지 않음", await id("selected-count").innerText());
    check((await seen(id("route-submit"))) && (await seen(id("step-back"))), "②: 필지가 30곳이어도 '← 뒤로'와 [동선 만들기]가 스크롤 없이 보임");
    check((await id("route-summary").innerText()).includes("출발지를 아직 정하지 않았어요"), "[동선 만들기] 위에 지금 설정 한 줄 (출발지 없음)", await id("route-summary").innerText());
    await id("route-submit").click();
    await page.waitForTimeout(200);
    const alert = page.locator('section[aria-labelledby="sec-settings"] [role="alert"]').first();
    check(await seen(alert), "빠진 값이 있으면 그 칸이 보이게 스크롤", await alert.innerText());
    await id("origin-input").fill("확인용 지점 0");
    await id("origin-find").click();
    await id("origin-found").waitFor();
    const summary = await id("route-summary").textContent();
    check(summary === "자차 · 확인용 지점 0에서 09:00 출발", "출발지를 정하면 한 줄도 바뀜", summary);
    await id("panel-body").evaluate((el) => el.scrollTo(0, 0));
    if (!pc) await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({ path: join(folder, `long-${view.id}-2.png`) });
    const size = { button: await height(id("select-all")), field: await height(id("origin-input")), main: await height(id("route-submit")), row: await height(id("parcel-list").locator("li").first()) };
    const tap = pc ? 34 : 40;
    check(size.button === tap && size.field === tap && size.main === 44 && size.row <= tap + 2, "단추 크기: 보통 단추 · 입력 칸은 작게, [동선 만들기]만 44px", JSON.stringify(size));
    check((await sideways()) <= 1, "②: 옆으로 넘치지 않음");
    check(errors.length === 0, "화면 오류 없음", errors.join(" | "));
    if (pc) {
      // 폭이 넓어도 손가락으로 쓰는 태블릿은 휴대폰 크기를 쓴다
      const tablet = await browser.newContext({ viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: true, locale: "ko-KR" });
      const login = await tablet.newPage();
      await login.goto(`${base}/login`);
      const value = await login.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--tap").trim());
      check(value === "40px", "태블릿(손가락)은 폭이 넓어도 40px", value);
      await tablet.close();
    }
  } finally {
    await context.close();
  }
}

/** 동선 설정 줄이기 (플랜 22): 접힌 카드, 최근 출발지 · 출발 시각 미리 넣기, 출발지 ▾, 시각 ▾, 더 보기. 길찾기는 가짜 응답이다 */
async function checkSettingsCard(browser, view, folder) {
  const check = (ok, label, detail) => run.check(ok, `[${view.name}] 동선 설정: ${label}`, detail);
  const context = await browser.newContext({ viewport: { width: view.width, height: view.height }, locale: "ko-KR", timezoneId: "Asia/Seoul" });
  const page = await context.newPage();
  page.setDefaultTimeout(WAIT_MS);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const id = (name) => page.getByTestId(name);
  const json = (body) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  const card = page.locator('section[aria-labelledby="sec-settings"]');
  const height = async () => Math.round((await card.boundingBox()).height);
  const shoot = async (name) => {
    await card.scrollIntoViewIfNeeded();
    await card.screenshot({ path: join(folder, `settings-${view.id}-${name}.png`) });
  };
  const text = async (name) => ((await id(name).isVisible()) ? (await id(name).innerText()).replace(/\s+/g, " ").trim() : "");
  const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  const time = page.locator("#depart-time");
  const addresses = [];
  const toStep2 = async () => {
    await id("paste-input").fill(["확인용 지점 1", "확인용 지점 2", "확인용 지점 3"].join("\n"));
    await id("paste-add").click();
    await id("step-next").and(page.locator(":enabled")).click();
    await id("select-all").click();
  };
  const make = async () => {
    await id("route-submit").click();
    await id("route-total").waitFor();
    await id("step-2").click();
  };
  try {
    await page.route("**/api/geocode", (r) => {
      const asked = r.request().postDataJSON().addresses;
      addresses.push(...asked);
      return r.fulfill(json({ results: asked.map((address) => ({ address, status: "found", coord: { lat: 35.15 + Number(address.match(/\d+$/)[0]) * 0.005, lng: 129.04 + Number(address.match(/\d+$/)[0]) * 0.004 } })) }));
    });
    await page.route("**/api/matrix", (r) => {
      const { points } = r.request().postDataJSON();
      const grid = (f) => points.map((_, i) => points.map((__, j) => f(i, j)));
      return r.fulfill(json({ minutes: grid((i, j) => (i === j ? 0 : 3)), km: grid((i, j) => (i === j ? 0 : 1)), estimated: grid(() => false), roadEnds: [], noRoad: [] }));
    });
    await page.route("**/api/route-legs", (r) => {
      const { points } = r.request().postDataJSON();
      return r.fulfill(json({ legs: points.slice(1).map((to, i) => ({ ok: true, minutes: 5, km: 1.5, endGapMeters: 5, path: [points[i], to] })) }));
    });
    await page.route("**/api/elevation", (r) => r.fulfill(json({ heights: r.request().postDataJSON().points.map(() => 100) })));
    await page.goto(`${base}/`);
    await id("access-code").fill(run.accessCode);
    await id("login-submit").click();
    await toStep2();

    // 처음 쓰는 브라우저: 빈 출발지, 09:00, 접힌 카드
    await shoot("1-first");
    const folded = await height();
    check(folded < 560, "접힌 카드의 높이", `${folded}px`);
    check((await id("origin-input").inputValue()) === "" && (await time.inputValue()) === "09:00" && (await id("time-more").count()) === 0, "처음에는 빈 출발지 · 09:00 · 시각 ▾ 없음");
    check((await id("more-toggle").getAttribute("aria-expanded")) === "false" && !(await page.locator("#inspect-minutes").isVisible()) && (await text("more-summary")) === "출발지로 돌아오기 · 필지당 10분", "더 보기는 접혀 있고 지금 값을 한 줄로", await text("more-summary"));
    check((await text("route-submit")) === "동선 만들기 · 3곳", "단추에 곳 수", await text("route-submit"));
    check((await id("origin-panel").count()) === 0 && !(await id("origin-map-pick").isVisible()), "출발지 ▾는 접혀 있음");

    // 한 번 만들고 새로 열면 출발지 · 시각이 들어 있다
    await id("origin-input").fill("확인용 지점 0");
    await id("origin-find").click();
    await id("origin-found").waitFor();
    await time.fill("08:30");
    await make();
    addresses.length = 0;
    await page.reload();
    await id("paste-input").waitFor();
    // 필지가 없고 출발지만 미리 들어 있는 첫 화면: 사무실로 당기지 않고 넓게 비춘다 (캡처로 본다)
    await page.waitForLoadState("networkidle");
    await page.screenshot({ path: join(folder, `settings-${view.id}-0-step1.png`) });
    await toStep2();
    check((await id("origin-input").inputValue()) === "확인용 지점 0" && (await text("origin-found")).includes("최근 출발지를 넣었어요"), "최근 출발지가 들어 있음", await text("origin-found"));
    check(!addresses.includes("확인용 지점 0"), "최근 출발지는 다시 찾지 않음", addresses.join(","));
    check((await time.inputValue()) === "08:30", "마지막에 쓴 시각이 들어 있음", await time.inputValue());
    // 시각 칸의 글자가 잘리지 않는다: 칸이 글자를 다 담는 너비(max-content) 이상
    const widths = await time.evaluate((el) => {
      const probe = el.cloneNode();
      probe.value = el.value;
      probe.style.cssText = "position:absolute;visibility:hidden;width:max-content;min-width:0";
      el.parentElement.append(probe);
      const need = probe.offsetWidth;
      probe.remove();
      return { has: el.offsetWidth, need };
    });
    check(widths.has >= widths.need, "시각 ▾가 있어도 시각 칸의 글자가 잘리지 않음", JSON.stringify(widths));
    await shoot("2-filled");

    // 시각 ▾
    await time.fill("13:30");
    await make();
    await id("time-more").click();
    const chips = await id("time-chip").allInnerTexts();
    check(chips.join(",") === "13:30,08:30", "시각 ▾에 최근 시각(마지막 것이 앞)", chips.join(","));
    await shoot("3-time");
    await id("time-chip").nth(1).click();
    check((await time.inputValue()) === "08:30" && (await id("time-panel").count()) === 0, "고르면 그 시각이 들어가고 접힘", await time.inputValue());

    // 더 보기
    await id("more-toggle").click();
    check((await page.locator("#inspect-minutes").isVisible()) && (await page.locator('input[name="end-mode"]').count()) === 2, "더 보기를 열면 끝내는 곳 · 조사 시간");
    await shoot("4-more");
    await page.locator("#inspect-minutes").fill("300");
    await id("more-toggle").click();
    check((await text("more-summary")).includes("필지당 300분"), "접으면 고친 값이 요약에", await text("more-summary"));
    await id("route-submit").click();
    check((await id("more-toggle").getAttribute("aria-expanded")) === "true" && (await card.innerText()).includes("0~240분 사이의 숫자"), "안의 값이 틀리면 저절로 펼쳐 오류를 보임");
    await page.locator("#inspect-minutes").fill("10");
    await id("more-toggle").click();
    await page.locator("label", { hasText: "대중교통" }).click();
    check((await text("more-summary")) === "출발지로 돌아오기 · 필지당 10분 · 높은 곳 먼저 끔", "대중교통이면 요약에 높은 곳 먼저", await text("more-summary"));
    await page.locator("label", { hasText: "자차" }).click();

    // 출발지 ▾: 최근 · 지도에서 찍기 · 등록 · 모두 지우기
    await id("origin-more").click();
    const panel = await text("origin-panel");
    check(panel.includes("확인용 지점 0") && panel.includes("지도에서 직접 찍기") && panel.includes("지금 출발지 등록") && panel.includes("모두 지우기"), "▾에 최근 출발지 · 지도에서 찍기 · 등록 · 모두 지우기", panel);
    await id("origin-panel").getByRole("button", { name: "★ 지금 출발지 등록" }).click();
    await id("origin-panel").getByRole("textbox").fill("회사");
    await id("origin-panel").getByRole("button", { name: "등록", exact: true }).click();
    check((await text("origin-panel")).includes("회사"), "즐겨찾기 등록", await text("origin-panel"));
    await shoot("5-origin");
    check((await sideways()) <= 1, "옆으로 넘치지 않음");
    await id("origin-panel").getByRole("button", { name: "회사", exact: true }).click();
    check((await id("origin-panel").count()) === 0 && (await id("origin-input").inputValue()) === "확인용 지점 0", "즐겨찾기를 고르면 접힘");

    // 미리 넣은 출발지를 지도에서 새로 찍으면 옛 주소 글은 남기지 않는다
    await page.reload();
    await id("paste-input").waitFor();
    await toStep2();
    await id("origin-more").click();
    await id("origin-map-pick").click();
    await page.evaluate(() => window.scrollTo(0, 0));
    await id("map-box").click({ position: { x: 60, y: 160 } });
    await id("origin-found").waitFor();
    check((await id("origin-input").inputValue()) === "" && !(await text("origin-found")).includes("최근"), "지도에서 새로 찍으면 옛 주소를 지움", `"${await id("origin-input").inputValue()}" ${await text("origin-found")}`);

    // 모두 지우고 새로 열면 빈칸
    await id("origin-more").click();
    await id("origin-panel").getByRole("button", { name: "모두 지우기" }).click();
    await page.reload();
    await id("paste-input").waitFor();
    await toStep2();
    check((await id("origin-input").inputValue()) === "" && (await time.inputValue()) === "13:30", "기록을 지우면 출발지는 빈칸, 시각은 남음", await time.inputValue());
    check(errors.length === 0, "화면 오류 없음", errors.join(" | "));
  } finally {
    await context.close();
  }
}

/** 동선 만드는 중 표시 (플랜 23): [동선 만들기] 동안 지도 위에 창이 뜨고 단계가 바뀌며 결과와 함께 사라진다. 길찾기는 가짜 응답이고 열어 주기 전까지 붙잡아 둔다 */
async function checkRouteLoading(browser, view, folder) {
  const check = (ok, label, detail) => run.check(ok, `[${view.name}] 만드는 중 표시: ${label}`, detail);
  const context = await browser.newContext({ viewport: { width: view.width, height: view.height }, locale: "ko-KR", timezoneId: "Asia/Seoul" });
  const page = await context.newPage();
  page.setDefaultTimeout(WAIT_MS);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const id = (name) => page.getByTestId(name);
  const json = (body) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  const text = async (name) => ((await id(name).count()) ? (await id(name).first().innerText()).replace(/\s+/g, " ").trim() : "");
  const states = () => id("route-loading-step").evaluateAll((els) => els.map((el) => el.getAttribute("data-state")).join(","));
  const stage = () => id("route-loading").getAttribute("data-stage");
  const sizeOfMap = async () => {
    const b = await id("map-box").boundingBox();
    return `${Math.round(b.width)}×${Math.round(b.height)}`;
  };
  // 붙잡아 두는 문: 열기 전까지 해당 길찾기 응답을 보내지 않는다
  const gate = () => {
    let open;
    const promise = new Promise((resolve) => (open = resolve));
    return { promise, open };
  };
  let matrixGate = gate();
  let legsGate = gate();
  try {
    await page.route("**/api/geocode", (r) => r.fulfill(json({ results: r.request().postDataJSON().addresses.map((address) => ({ address, status: "found", coord: { lat: 35.15 + Number(address.match(/\d+$/)[0]) * 0.005, lng: 129.04 + Number(address.match(/\d+$/)[0]) * 0.004 } })) })));
    await page.route("**/api/matrix", async (r) => {
      await matrixGate.promise;
      const { points } = r.request().postDataJSON();
      const grid = (f) => points.map((_, i) => points.map((__, j) => f(i, j)));
      return r.fulfill(json({ minutes: grid((i, j) => (i === j ? 0 : 3)), km: grid((i, j) => (i === j ? 0 : 1)), estimated: grid(() => false), roadEnds: [], noRoad: [] }));
    });
    await page.route("**/api/route-legs", async (r) => {
      await legsGate.promise;
      const { points } = r.request().postDataJSON();
      return r.fulfill(json({ legs: points.slice(1).map((to, i) => ({ ok: true, minutes: 5, km: 1.5, endGapMeters: 5, path: [points[i], to] })) }));
    });
    await page.goto(`${base}/`);
    await id("access-code").fill(run.accessCode);
    await id("login-submit").click();
    await id("paste-input").fill(["확인용 지점 1", "확인용 지점 2", "확인용 지점 3"].join("\n"));
    await id("paste-add").click();
    await id("step-next").and(page.locator(":enabled")).click();
    await id("select-all").click();
    await id("origin-input").fill("확인용 지점 0");
    await id("origin-find").click();
    await id("origin-found").waitFor();
    await page.evaluate(() => {
      window.__stages = [];
      const note = () => {
        const s = document.querySelector('[data-testid="route-loading"]')?.getAttribute("data-stage");
        if (s && window.__stages.at(-1) !== s) window.__stages.push(s);
      };
      new MutationObserver(note).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-stage"] });
    });
    check((await id("route-loading").count()) === 0, "만들기 전에는 창이 없음");
    const mapBefore = await sizeOfMap();

    // 자차: ① 구간 시간 받기에서 붙잡아 둔다
    await id("route-submit").click();
    await id("route-loading").waitFor();
    check((await stage()) === "times" && (await text("route-loading-line")).includes("구간 시간을 받는 중"), "자차는 첫 단계가 '구간 시간 받기'", `${await stage()} · ${await text("route-loading-line")}`);
    check((await id("route-loading-step").count()) === 3 && (await states()) === "now,todo,todo", "자차는 세 단계, 지금 단계만 굵게", await states());
    check((await text("route-loading")).includes("동선을 만드는 중이에요"), "제목 글", await text("route-loading"));
    const during = await page.evaluate(() => {
      const map = document.querySelector('[data-testid="map-box"]').getBoundingClientRect();
      const box = document.querySelector('[data-testid="route-loading"]');
      const card = box.querySelector('[role="status"]').getBoundingClientRect();
      const top = document.elementFromPoint(map.left + map.width / 2, map.top + map.height / 2);
      const logo = box.querySelector("svg .rl-ok");
      return {
        blocks: box.contains(top),
        inside: card.left >= map.left - 1 && card.right <= map.right + 1 && card.top >= map.top - 1 && card.bottom <= map.bottom + 1,
        animation: getComputedStyle(logo).animationName,
        role: box.querySelector('[role="status"]') !== null,
      };
    });
    check(during.blocks, "창이 지도를 덮어 지도가 눌리지 않음");
    check(during.inside && during.role, "창이 지도 상자 안에 들어가고 role=status", JSON.stringify(during));
    check(during.animation === "rl-ok", "움직임 줄이기를 켜지 않으면 ㄹ이 움직임", during.animation);
    check((await sizeOfMap()) === mapBefore, "지도 상자 크기가 그대로", `${mapBefore} → ${await sizeOfMap()}`);
    await id("route-loading").screenshot({ path: join(folder, `loading-${view.id}-1-times.png`) });
    await page.screenshot({ path: join(folder, `loading-${view.id}-1-page.png`) });
    matrixGate.open();
    await page.waitForFunction(() => document.querySelector('[data-testid="route-loading"]')?.getAttribute("data-stage") === "draw");
    check((await states()) === "done,done,now" && (await text("route-loading-line")).includes("길을 그리는 중"), "시간표를 받으면 '길 그리기'로 바뀜(지난 단계는 done)", `${await states()} · ${await text("route-loading-line")}`);
    await id("route-loading").screenshot({ path: join(folder, `loading-${view.id}-2-draw.png`) });
    legsGate.open();
    await id("route-total").waitFor();
    check((await id("route-loading").count()) === 0, "결과가 나오면 창이 사라짐");
    const seen = await page.evaluate(() => window.__stages);
    check(seen.join(",") === "times,order,draw", "화면에 그려진 단계가 times → order → draw 순서 그대로(순서 정하기도 한 번은 그려짐)", seen.join(" → "));

    // 도보 + 움직임 줄이기: 두 단계
    await page.emulateMedia({ reducedMotion: "reduce" });
    matrixGate = gate();
    legsGate = gate();
    await id("step-2").click();
    await page.locator('label:has(input[name="travel-mode"])', { hasText: "도보" }).click();
    await id("route-submit").click();
    await id("route-loading").waitFor();
    await page.waitForFunction(() => document.querySelector('[data-testid="route-loading"]')?.getAttribute("data-stage") === "draw");
    check((await id("route-loading-step").count()) === 2 && (await states()) === "done,now", "도보는 두 단계(순서 정하기 → 길 그리기)", await states());
    const calm = await page.evaluate(() => {
      const css = (sel) => getComputedStyle(document.querySelector(`[data-testid="route-loading"] ${sel}`));
      return { ok: css(".rl-ok").animationName, okOpacity: css(".rl-ok").opacity, tangle: css(".rl-s0").display, circle: css(".rl-x0").display };
    });
    check(calm.ok === "none" && calm.okOpacity === "1" && calm.tangle === "none" && calm.circle === "none", "움직임 줄이기를 켜면 움직이지 않고 다 풀린 ㄹ만 보임", JSON.stringify(calm));
    await id("route-loading").screenshot({ path: join(folder, `loading-${view.id}-3-calm.png`) });
    legsGate.open();
    await id("route-total").waitFor();
    check((await id("route-loading").count()) === 0, "도보도 결과가 나오면 사라짐");

    // 비교 탭의 계산에는 창이 뜨지 않는다
    matrixGate = gate();
    await id("tab-compare").click();
    await id("compare-calc-car").click();
    await page.waitForFunction(() => document.querySelector('[data-testid="compare-card-car"]')?.getAttribute("data-status") === "loading");
    check((await id("route-loading").count()) === 0, "[계산해 보기] 중에는 창이 뜨지 않음(카드의 '계산 중'만)");
    matrixGate.open();
    legsGate.open();
    check(errors.length === 0, "화면 오류 없음", errors.join(" | "));
  } finally {
    matrixGate.open();
    legsGate.open();
    await context.close();
  }
}

/** 첫 화면 안내(빈 목록): ① 패널의 엑셀 칸 그림 · 지도 위 소개 카드 · ×로 닫기 · 지도 클릭 통과 · 지도 크기 그대로 · 목록이 생기면 사라짐. 길찾기를 쓰지 않는다 */
async function checkIntro(browser, view, folder) {
  const check = (ok, label, detail) => run.check(ok, `[${view.name}] 첫 화면 안내: ${label}`, detail);
  const context = await browser.newContext({ viewport: { width: view.width, height: view.height }, locale: "ko-KR" });
  const page = await context.newPage();
  page.setDefaultTimeout(WAIT_MS);
  const id = (name) => page.getByTestId(name);
  const json = (body) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  const box = (name) => id(name).evaluate((el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; });
  try {
    await page.route("**/api/geocode", (r) => r.fulfill(json({ results: r.request().postDataJSON().addresses.map((address, i) => ({ address, status: "found", coord: { lat: 35.1 + i * 0.01, lng: 129 + i * 0.01 } })) })));
    await page.goto(`${base}/`);
    await id("access-code").fill(run.accessCode);
    await id("login-submit").click();
    await id("paste-input").waitFor();
    await id("map-intro").waitFor();
    await page.waitForLoadState("networkidle");

    // ① 패널: 엑셀 칸 그림 · 규칙 · 사용법 링크(새 탭)
    const label = await id("format-example").getAttribute("aria-label");
    const sheet = await id("format-example").innerText();
    check((await id("upload-guide").isVisible()) && label.includes("제목 줄은 없어요") && sheet.includes("부산 연제구 연산동 1000") && sheet.includes("A") && sheet.includes("C"), "① 패널에 엑셀 칸 그림(A열 · 3줄)과 이름표", label);
    check((await id("upload-guide").innerText()).includes("제목 줄은 두지 않고") && (await id("panel-guide").getAttribute("href")) === "/guide" && (await id("panel-guide").getAttribute("target")) === "_blank", "① 패널: 규칙 문장과 사용법 링크(새 탭)");
    check((await id("upload-guide").locator('[data-testid="sample-xlsx"]').count()) === 1, "① 패널: 예시 파일 받기가 안내 상자 안에 있음");

    // 지도 위 카드: 글 · 단정하지 않는 문구 · 지도 안에 들어옴 · 지도를 다 덮지 않음
    const text = await id("map-intro").innerText();
    check(text.includes("추천해요") && !text.includes("가장 짧은") && text.includes("A4 인쇄"), "지도 위 카드: 문구(단정하지 않음)", text.replace(/\s+/g, " ").slice(0, 60));
    const map = await box("map-box");
    const card = await id("map-intro").locator("[role=note]").evaluate((el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; });
    check(card.x >= map.x && card.y >= map.y && card.x + card.w <= map.x + map.w && card.y + card.h <= map.y + map.h, "카드가 지도 상자 안에 있음", JSON.stringify({ card, map }));
    check(card.h * card.w < map.h * map.w * 0.5, "카드가 지도의 절반 넘게 덮지 않음", `${Math.round(100 * card.h * card.w / (map.h * map.w))}%`);
    check((await id("map-intro-close").evaluate((el) => { const r = el.getBoundingClientRect(); return r.width >= 44 && r.height >= 44; })), "× 단추는 44px 이상");
    check((await id("map-intro-guide").getAttribute("href")) === "/guide" && (await id("map-intro-guide").getAttribute("target")) === "_blank", "카드의 사용법 링크는 새 탭");

    // 클릭 통과: 카드 글자 위의 점은 지도가 받고, ×는 단추가 받는다
    const hit = await page.evaluate(() => {
      const note = document.querySelector('[data-testid="map-intro"] [role=note]').getBoundingClientRect();
      const lead = document.querySelector('[data-testid="map-intro"] p').getBoundingClientRect();
      const at = document.elementFromPoint(lead.left + lead.width / 2, lead.top + lead.height / 2);
      const close = document.querySelector('[data-testid="map-intro-close"]').getBoundingClientRect();
      const x = document.elementFromPoint(close.left + close.width / 2, close.top + close.height / 2);
      return { textInIntro: !!at?.closest('[data-testid="map-intro"]'), closeIsButton: x?.closest('[data-testid="map-intro-close"]') !== null, note: note.width };
    });
    check(!hit.textInIntro && hit.closeIsButton, "카드 글자 위의 클릭은 지도로 통과하고, ×와 링크만 카드가 받음", JSON.stringify(hit));
    check((await sideways()) <= 1, "화면이 옆으로 밀리지 않음", `${await sideways()}px`);
    await page.screenshot({ path: join(folder, `intro-${view.id}.png`) });

    // ×로 닫기: 카드만 사라지고 지도 크기 · 패널 안내는 그대로
    await id("map-intro-close").click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="map-intro"]'));
    const after = await box("map-box");
    check(JSON.stringify(after) === JSON.stringify(map), "×로 닫아도 지도 상자 크기가 같음", `${JSON.stringify(map)} → ${JSON.stringify(after)}`);
    check(await id("upload-guide").isVisible(), "× 뒤에도 ① 패널 안내는 그대로");

    // 새로 열면(저장하지 않음) 다시 보인다
    await page.reload();
    await id("map-intro").waitFor();
    check(true, "새로 열면 빈 목록에서 카드가 다시 보임");

    // 목록이 생기면 둘 다 사라지고 패널은 짧은 안내 문단만
    await id("paste-input").fill("부산 연제구 연산동 1000\n부산 동구 초량동 1187-1");
    await id("paste-add").click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="map-intro"]'));
    const panel = await id("panel").innerText();
    check((await id("upload-guide").count()) === 0 && panel.includes("첫 번째 시트의 첫 번째 열에 지번 주소만"), "필지가 생기면 카드가 사라지고 패널은 짧은 안내만 남음");
    const grown = await box("map-box");
    // 휴대폰은 붙여넣기 단추를 누르면 화면이 스크롤되어 y가 달라진다. 크기(w · h)만 본다
    check(grown.w === map.w && grown.h === map.h, "목록이 생겨도 지도 상자 크기가 같음", `${map.w}×${map.h} → ${grown.w}×${grown.h}`);
  } finally {
    await context.close();
  }
}

/** 로고 아이콘 (플랜 23): 쿠키 없이도 받아지고, 입장 화면 · 메인 머리에 로고가 있고 머리 높이가 그대로다 */
async function checkLogo(browser, view, folder) {
  const check = (ok, label, detail) => run.check(ok, `[${view.name}] 로고: ${label}`, detail);
  const context = await browser.newContext({ viewport: { width: view.width, height: view.height }, locale: "ko-KR" });
  try {
    if (view.id === "pc") {
      const svg = await context.request.get(`${base}/icon.svg`, { maxRedirects: 0 });
      check(svg.status() === 200 && (svg.headers()["content-type"] ?? "").includes("svg"), "쿠키 없이 /icon.svg가 받아짐", `${svg.status()} · ${svg.headers()["content-type"]}`);
      const apple = await context.request.get(`${base}/apple-icon.png`, { maxRedirects: 0 });
      const bytes = await apple.body();
      check(apple.status() === 200 && (apple.headers()["content-type"] ?? "").startsWith("image/png") && bytes.readUInt32BE(16) === 180 && bytes.readUInt32BE(20) === 180, "쿠키 없이 /apple-icon.png가 180×180 PNG로 받아짐", `${apple.status()} · ${apple.headers()["content-type"]} · ${bytes.length}바이트`);
      const ico = await context.request.get(`${base}/favicon.ico`, { maxRedirects: 0 });
      check(ico.status() === 200, "쿠키 없이 /favicon.ico가 받아짐", String(ico.status()));
    }
    const page = await context.newPage();
    page.setDefaultTimeout(WAIT_MS);
    await page.goto(`${base}/`);
    await page.getByTestId("access-code").waitFor();
    const icons = await page.evaluate(() => [...document.querySelectorAll('link[rel~="icon"], link[rel="apple-touch-icon"]')].map((l) => `${l.getAttribute("rel")}:${new URL(l.href).pathname}`));
    check(icons.some((x) => x.endsWith(":/icon.svg")) && icons.some((x) => x.startsWith("apple-touch-icon:")), "입장 화면의 <head>에 새 아이콘이 걸려 있음", icons.join(" "));
    check((await page.getByTestId("logo").count()) === 1 && (await page.getByTestId("logo").isVisible()), "입장 화면 제목 옆에 로고");
    await page.getByTestId("access-code").fill(run.accessCode);
    await page.getByTestId("login-submit").click();
    await page.getByTestId("paste-input").waitFor();
    const header = await page.evaluate(() => {
      const h = document.querySelector("header");
      const logo = h.querySelector('[data-testid="logo"]');
      const title = h.querySelector("h1").getBoundingClientRect();
      const box = logo?.getBoundingClientRect();
      return { height: Math.round(h.getBoundingClientRect().height), logo: !!logo, size: box ? Math.round(box.width) : 0, beside: box ? box.right <= title.left + 1 && Math.abs(box.top + box.height / 2 - (title.top + title.height / 2)) < 8 : false, sideways: document.documentElement.scrollWidth - innerWidth };
    });
    check(header.logo && header.beside && header.size >= 16, "메인 머리의 제목 옆에 로고", JSON.stringify(header));
    check(header.height === (view.id === "pc" ? 57 : 97), "머리 높이가 그대로(PC 57 · 휴대폰 97)", `${header.height}px`);
    check(header.sideways <= 1, "옆으로 넘치지 않음", `${header.sideways}px`);
    await page.getByTestId("app-version").waitFor();
    await page.locator("header").screenshot({ path: join(folder, `logo-${view.id}-header.png`) });
  } finally {
    await context.close();
  }
}


/** 링크 미리보기(og): 접속 코드 없이 그림이 받아지고, 봇이 읽는 /login 의 태그에 이름 · 설명 · 그림 주소가 있다. 길찾기를 쓰지 않는다 */
async function checkOg(browser) {
  const context = await browser.newContext({ locale: "ko-KR" });
  try {
    const img = await context.request.get(`${base}/og.png`, { maxRedirects: 0 });
    const bytes = await img.body();
    run.check(img.status() === 200 && (img.headers()["content-type"] ?? "").startsWith("image/png") && bytes.readUInt32BE(16) === 1200 && bytes.readUInt32BE(20) === 630, "[링크 미리보기] 쿠키 없이 /og.png가 1200×630 PNG로 받아짐", `${img.status()} · ${img.headers()["content-type"]} · ${bytes.length}바이트`);
    // 미리보기 봇은 / 를 부르면 /login 으로 넘어간 곳의 태그를 읽는다
    const page = await context.newPage();
    await page.goto(`${base}/`);
    const og = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('meta[property^="og:"]')].map((m) => [m.getAttribute("property"), m.getAttribute("content")])));
    run.check(new URL(page.url()).pathname === "/login", "[링크 미리보기] 봇이 가는 곳은 /login", page.url());
    run.check(og["og:title"] === "실태조사 길잡이" && (og["og:description"] ?? "").includes("직원용 · 접속 코드 필요") && !(og["og:description"] ?? "").includes("가장 짧은"), "[링크 미리보기] 제목과 설명(직원용 · 접속 코드 필요)", `${og["og:title"]} · ${og["og:description"]}`);
    run.check((og["og:image"] ?? "").startsWith("https://") && new URL(og["og:image"]).pathname === "/og.png" && og["og:image:width"] === "1200" && og["og:image:height"] === "630", "[링크 미리보기] 그림 주소는 https 절대 주소 · 크기 1200×630", `${og["og:image"]} ${og["og:image:width"]}×${og["og:image:height"]}`);
  } finally {
    await context.close();
  }
}

/** 두 날로 나눈 동선의 지도: 길찾기 응답을 가짜로 만들어 실제 호출 없이 확인한다 */
async function checkDays(browser, view, folder) {
  const check = (ok, label, detail) => run.check(ok, `[${view.name}] ${label}`, detail);
  const context = await browser.newContext({ viewport: { width: view.width, height: view.height }, locale: "ko-KR" });
  const page = await context.newPage();
  page.setDefaultTimeout(WAIT_MS);
  const id = (name) => page.getByTestId(name);
  try {
    const legs = await makeDays(page);
    const map = id("map-box");
    const settle = async () => {
      await page.waitForLoadState("networkidle");
      await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 800)));
    };
    const drawn = () => map.evaluate((el) => {
      const labels = [...el.querySelectorAll("img")].filter((i) => i.src.startsWith("data:image/svg+xml")).map((i) => decodeURIComponent(i.src).match(/>(\d-\d+)<\/text>/)?.[1]).filter(Boolean);
      const lines = (color) => [...el.querySelectorAll("svg path")].filter((p) => p.style.stroke === color && parseFloat(p.style.strokeWidth) >= 3 && p.style.strokeOpacity !== "1").length; // 진하기 1은 엇갈리는 곳에 덧그린 토막
      return { day1: labels.filter((l) => l.startsWith("1-")).length, day2: labels.filter((l) => l.startsWith("2-")).length, blue: lines("rgb(29, 78, 216)"), orange: lines("rgb(194, 65, 12)") };
    });
    await settle();
    const all = await drawn();
    check(all.day1 === 18 && all.day2 === 2, "두 날의 번호를 일차-순번으로 함께 표시", `1일차 ${all.day1} · 2일차 ${all.day2}`);
    check(all.blue === 19 && all.orange === 3, "날짜별 색의 경로선", `파랑 ${all.blue}구간 · 주황 ${all.orange}구간`);
    const pairs = await overlaps(map);
    check(pairs === 0, "번호 라벨이 서로 겹치지 않음", `겹친 짝 ${pairs}개`);
    const legend = id("legend");
    const inPanel = (await legend.count()) === 1 && (await legend.evaluate((el) => !!el.closest("aside")));
    check(inPanel, "범례는 왼쪽 패널에 있어 지도를 가리지 않음");
    const legendText = (await legend.evaluate((el) => [...el.children].filter((c) => c.dataset.testid !== "legend-heights").map((c) => c.textContent).join(" ")).catch(() => "")).replace(/\s+/g, " ");
    check(legendText.includes("도로를 따라간 길") && !legendText.includes("추정값") && !legendText.includes("걸어서"), "범례에는 그린 선 모양만", legendText);
    const size = () => map.evaluate((el) => `${el.clientWidth}×${el.clientHeight}`);
    const before = await size();
    await page.screenshot({ path: join(folder, `days-${view.id}.png`) });
    await id("day-visible-2").uncheck();
    await settle();
    const one = await drawn();
    check(one.day1 === 18 && one.day2 === 0 && one.orange === 0, "날을 끄면 그날의 선과 번호가 사라짐", `2일차 번호 ${one.day2} · 주황 ${one.orange}`);
    await id("day-visible-2").check();
    await settle();
    check((await drawn()).day2 === 2 && (await size()) === before, "다시 켜면 돌아오고 지도 크기는 그대로");
    // 모두 끄면 남은 것(출발지)에 지도를 맞춘다. 출발지는 지점 무리의 한쪽 끝이라, 다시 맞추지 않으면 가운데에 오지 않는다
    await id("day-visible-1").uncheck();
    await id("day-visible-2").uncheck();
    await settle();
    const offset = await map.evaluate((el) => {
      const origin = [...el.querySelectorAll("img")].find((i) => i.src.startsWith("data:image/svg+xml") && decodeURIComponent(i.src).includes("fill='#111827'") && !decodeURIComponent(i.src).includes("</text>"));
      if (!origin) return null;
      const [o, box] = [origin.getBoundingClientRect(), el.getBoundingClientRect()];
      return Math.max(Math.abs(o.left + o.width / 2 - (box.left + box.width / 2)) / box.width, Math.abs(o.top + o.height / 2 - (box.top + box.height / 2)) / box.height);
    });
    check(offset !== null && offset < 0.05, "모두 끄면 남은 출발지에 지도를 맞춤", offset === null ? "출발지 마커가 지도에 없음" : `가운데에서 ${Math.round(offset * 100)}% 벗어남`);
    await id("day-visible-1").check();
    await id("day-visible-2").check();
    await settle();
    const again = await drawn();
    check(again.day1 === 18 && again.day2 === 2, "다시 모두 켜면 두 날이 보임", `1일차 ${again.day1} · 2일차 ${again.day2}`);

    // 지도를 끌어도 라벨 자리를 다시 정해, 지도 안에 있는 필지의 라벨은 잘리거나 지도 종류 단추 밑에 들어가지 않는다
    const hiddenLabels = async () => {
      const button = await id("map-type").boundingBox();
      return map.evaluate((el, button) => {
        const box = el.getBoundingClientRect();
        const images = [...el.querySelectorAll("img[title]")].filter((i) => i.src.startsWith("data:image/svg+xml"));
        const isLabel = (i) => />[\d-]+<\/text>/.test(decodeURIComponent(i.src));
        const dots = new Map(images.filter((i) => !isLabel(i)).map((i) => [i.title, i.getBoundingClientRect()]));
        return images.filter(isLabel).filter((label) => {
          const dot = dots.get(label.title);
          if (!dot || !dot.width) return false; // 지도 밖의 점은 크기가 없다
          const [x, y] = [dot.left + dot.width / 2, dot.top + dot.height / 2];
          if (x < box.left || x > box.right || y < box.top || y > box.bottom) return false; // 필지가 지도 밖이면 라벨도 밖이어도 된다
          const r = label.getBoundingClientRect();
          const cut = r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 1 || r.bottom > box.bottom + 1;
          const covered = Math.min(r.right, button.x + button.width) - Math.max(r.left, button.x) > 1 && Math.min(r.bottom, button.y + button.height) - Math.max(r.top, button.y) > 1;
          return cut || covered;
        }).length;
      }, button);
    };
    await page.evaluate(() => window.scrollTo(0, 0));
    /** 지도를 끌 때는 번호 라벨(끌면 교환한다)을 피해 빈 곳을 짚는다 */
    const clearOfLabels = (p) => page.evaluate(([x, y]) => {
      for (let step = 0; step < 40; step++) {
        const at = [x + (step % 8) * 12 - 42, y + Math.floor(step / 8) * 14];
        const onLabel = [...document.querySelectorAll('[data-testid="map-box"] img')].some((i) => {
          const r = i.getBoundingClientRect();
          return i.src.startsWith("data:image/svg+xml") && at[0] > r.left - 8 && at[0] < r.right + 8 && at[1] > r.top - 8 && at[1] < r.bottom + 8;
        });
        if (!onLabel) return { x: at[0], y: at[1] };
      }
      return { x, y };
    }, [p.x, p.y]);
    let bad = 0;
    let worstPairs = 0;
    for (const [dx, dy] of [[0, -0.22], [0.22, 0], [-0.4, 0], [0, 0.4], [0.3, -0.25]]) {
      const area = await map.boundingBox();
      const from = await clearOfLabels({ x: area.x + area.width * (0.5 - dx / 2), y: area.y + area.height * (0.6 - dy / 2) });
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(from.x + area.width * dx, from.y + area.height * dy, { steps: 10 });
      await page.mouse.up();
      await settle();
      bad += await hiddenLabels();
      worstPairs = Math.max(worstPairs, await overlaps(map));
    }
    await page.screenshot({ path: join(folder, `panned-${view.id}.png`) });
    check(bad === 0, "지도를 끈 뒤에도 라벨이 잘리거나 단추에 가리지 않음", `잘리거나 가린 라벨 ${bad}개`);
    check(worstPairs === 0, "지도를 끈 뒤에도 라벨이 겹치지 않음", `겹친 짝 ${worstPairs}개`);

    // 길찾기를 기다리지 않고 계속 바꾼다: 확인 중에도 순서표에서 또 바꿀 수 있고, 엑셀 받기만 확인이 끝난 뒤에 된다
    await id("export-excel").and(page.locator(":enabled")).waitFor();
    legs.delay = 4000;
    await id("tab-table").click();
    const order = () => id("route-row").locator("td:nth-child(3)").allInnerTexts();
    const start = await order();
    const down = (row) => id("route-row").nth(row).getByRole("button", { name: /한 칸 아래로/ });
    const up = (row) => id("route-row").nth(row).getByRole("button", { name: /한 칸 위로/ });
    await down(2).click();
    await id("table-checking-legs").waitFor();
    check(await id("export-excel").isDisabled(), "확인 중에는 엑셀 받기가 막힘");
    const asked = legs.calls;
    await page.waitForFunction(() => document.querySelector('[data-testid="table-checking-legs"]'));
    await page.waitForTimeout(1200); // 0.5초를 지나 길찾기에 물은 뒤
    const inFlight = legs.calls - asked;
    check((await down(6).isEnabled()) && (await up(6).isEnabled()), "확인 중에도 순서 바꾸기 단추가 눌림");
    await down(6).click();
    const changed = await order();
    check(changed.join() !== start.join() && inFlight > 0, "확인 중에 또 바꿀 수 있음", `먼저 물은 구간 ${inFlight}개`);
    await id("table-checking-legs").waitFor({ state: "detached" });
    const estimated = await id("route-row").filter({ hasText: /추정값|확인 중/ }).count();
    check(estimated === 0 && (await id("export-excel").isEnabled()), "확인이 끝나면 추정값 구간이 없고 엑셀 받기가 됨", `추정값 · 확인 중 ${estimated}줄`);
    // 아는 구간은 다시 묻지 않는다: 두 번 되돌려 처음 순서로
    const before2 = legs.calls;
    await up(7).click();
    await up(3).click();
    await page.waitForTimeout(1500);
    check((await order()).join() === start.join() && legs.calls === before2, "아는 순서로 돌아가면 다시 묻지 않음", `새 조회 ${legs.calls - before2}번`);
    // 빠르게 연달아 바꾸면 마지막 순서만 묻는다
    legs.delay = 0;
    const before3 = legs.calls;
    await down(10).click();
    await down(11).click();
    await down(12).click();
    await page.waitForTimeout(1500);
    check(legs.calls - before3 > 0 && legs.calls - before3 <= 3, "연달아 바꾸면 지나간 순서는 묻지 않음", `조회 ${legs.calls - before3}번`);
  } finally {
    await context.close();
  }
}

/** 지도 상자에 그려진 구간의 선 · 엇갈리는 곳의 토막을 읽는다. 덧그린 토막은 진하기가 1이라 구간의 선(0.95)과 갈린다 */
const drawnLanes = (box) => box.evaluate((el) => {
  const paths = [...el.querySelectorAll("svg path")].filter((p) => p.style.stroke);
  const points = (p) => [...p.getAttribute("d").matchAll(/(-?[\d.]+)[ ,]+(-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
  const line = (p) => ["rgb(37, 99, 235)", "rgb(29, 78, 216)", "rgb(194, 65, 12)"].includes(p.style.stroke) && parseFloat(p.style.strokeWidth) >= 2.4;
  return {
    legs: paths.filter((p) => line(p) && p.style.strokeOpacity !== "1").map(points),
    // 덧그린 토막: 그림자 두 겹 뒤에 흰 테두리와 색선이 온다
    shadows: paths.filter((p) => p.style.stroke === "rgb(11, 27, 58)").length / 2,
    over: paths.filter((p, i) => line(p) && p.style.strokeOpacity === "1" && paths.slice(0, i).some((q) => q.style.stroke === "rgb(11, 27, 58)")).length,
  };
});
/** 동서로 갔다가 되돌아오는 두 선: 가운데에서 떨어진 거리(가운데가 든 조각을 직선으로 이어 잰다), 필지에서 이어지는지 */
function laneGap([out, home]) {
  const x = (out[0][0] + out.at(-1)[0]) / 2;
  const yAt = (points) => {
    const i = points.findIndex((p, k) => k > 0 && (points[k - 1][0] - x) * (p[0] - x) <= 0);
    const [a, b] = [points[i - 1], points[i]];
    return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
  };
  const last = out.at(-1);
  return { gap: yAt(out) - yAt(home), joint: Math.hypot(last[0] - home[0][0], last[1] - home[0][1]) };
}

/** 지도에서 번호를 끌어 교환하기: PC는 마우스, 휴대폰은 손가락으로 꾹 눌러 */
// 겹친 경로 풀기(플랜 26): 오가는 길은 나란히, 엇갈리는 곳은 그림자. 응답을 가짜로 해 길찾기 호출은 없다
async function checkLanes(browser, view, folder) {
  const check = (ok, label, detail) => run.check(ok, `[${view.name}] ${label}`, detail);
  const drawn = (page) => drawnLanes(page.getByTestId("map-box"));
  const settle = async (page) => {
    await page.waitForLoadState("networkidle");
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 800)));
  };
  const open = async (options) => {
    const context = await browser.newContext({ viewport: { width: view.width, height: view.height }, locale: "ko-KR" });
    const page = await context.newPage();
    page.setDefaultTimeout(WAIT_MS);
    await makeDays(page, options);
    await settle(page);
    return { context, page };
  };

  // 한 곳에 갔다가 같은 길로 출발지에 되돌아온다
  const line = await open({ count: 1, split: false, spread: (n) => ({ lat: 35.15, lng: 129.04 + n * 0.04 }) });
  try {
    const measure = async () => {
      const { legs, shadows } = await drawn(line.page);
      return { count: legs.length, shadows, ...laneGap(legs) };
    };
    const whole = await measure();
    const box = await line.page.getByTestId("map-box").boundingBox();
    await line.page.screenshot({ path: join(folder, `lanes-${view.id}.png`) });
    await line.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await line.page.mouse.wheel(0, 120);
    await settle(line.page);
    const wide = await measure();
    // 동쪽으로 가는 선은 아래(오른쪽), 돌아오는 선은 위
    check(whole.count === 2 && Math.abs(whole.gap - 10) < 1.5, "오가는 길이 10px 떨어진 두 줄, 각자 가는 방향의 오른쪽", `${whole.gap.toFixed(1)}px`);
    check(Math.abs(wide.gap - 10) < 1.5, "축소해도 화면에서 같은 간격", `${wide.gap.toFixed(1)}px`);
    check(whole.joint < 1.5, "되돌아 나오는 필지에서 두 선이 이어짐", `${whole.joint.toFixed(1)}px`);
    check(whole.shadows === 0, "나란한 길에는 그림자가 없음", `${whole.shadows}곳`);
  } finally {
    await line.context.close();
  }

  const days = await open({});
  try {
    const both = await drawn(days.page);
    check(both.shadows > 0 && both.over === both.shadows, "엇갈리는 곳에 그림자, 위로 가는 선이 그 위에", `그림자 ${both.shadows}곳 · 덧그린 선 ${both.over}`);
    await days.page.getByTestId("view-step").click();
    await settle(days.page);
    const step = await drawn(days.page);
    check(step.shadows === 0, "구간 하나씩 보기에는 그림자가 없음", `${step.shadows}곳`);
  } finally {
    await days.context.close();
  }
}

async function checkDrag(browser, view) {
  const check = (ok, label, detail) => run.check(ok, `[${view.name}] ${label}`, detail);
  // 카카오 지도는 접속 환경(UA)이 휴대폰이어야 손가락 입력으로 지도를 움직인다. 휴대폰 폭은 실제 휴대폰 환경을 흉내 낸다
  const touch = !!view.mapHeight;
  const size = { width: view.width, height: view.height };
  const context = await browser.newContext({ ...(touch ? devices["Pixel 7"] : {}), viewport: size, locale: "ko-KR" });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(WAIT_MS);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const legs = await makeDays(page);
    await dragSteps({ page, context, check, touch, legs });
    check(errors.length === 0, "끌기 검사 중 화면 오류 없음", errors.join(" / "));
  } finally {
    await context.close();
  }
}

async function dragSteps({ page, context, check, touch, legs }) {
  const id = (name) => page.getByTestId(name);
  const map = id("map-box");
  /** 흐리게 덮는 흰 면의 수와 그 구멍을 포함한 고리 수 */
  const dim = () => map.evaluate((el) => {
    const paths = [...el.querySelectorAll("svg path")].filter((p) => p.style.fill === "rgb(255, 255, 255)" && Math.abs(parseFloat(p.style.fillOpacity) - 0.58) < 0.01);
    return { polygons: paths.length, rings: paths.reduce((n, p) => n + (p.getAttribute("d")?.match(/M/g)?.length ?? 0), 0) };
  });
  {
    if (touch) await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(1200);
    const size = () => map.evaluate((el) => `${el.clientWidth}×${el.clientHeight}`);
    const before = await size();
    const on = await dim();
    check(on.polygons >= 1 && on.rings > on.polygons, "처음에 흐리게가 켜져 있고 경로 주변은 뚫려 있음", `면 ${on.polygons} · 고리 ${on.rings}`);
    await id("view-dim").click();
    await page.waitForTimeout(500);
    const off = await dim();
    await id("view-dim").click();
    await page.waitForTimeout(500);
    check(off.polygons === 0 && (await dim()).polygons === on.polygons && (await size()) === before, "흐리게를 끄고 켜도 지도 크기는 그대로", `끄면 면 ${off.polygons}`);
    await page.getByRole("button", { name: "스카이뷰" }).click();
    await page.waitForTimeout(500);
    const sky = await dim();
    await page.getByRole("button", { name: "지도", exact: true }).last().click();
    await page.waitForTimeout(500);
    check(sky.polygons === 0 && (await dim()).polygons > 0, "스카이뷰에서는 흐리게 하지 않음", `스카이뷰 면 ${sky.polygons}`);
  }
  const settle = async () => {
    await page.waitForLoadState("networkidle");
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 800)));
  };
  if (touch) await page.evaluate(() => window.scrollTo(0, 0));
  await settle();
  const cdp = touch ? await context.newCDPSession(page) : null;
  const finger = (type, p) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: p ? [p] : [] });
  /** 지도의 번호 라벨(글 → 주소와 가운데 자리)과 출발지 자리 */
  const read = () => map.evaluate((el) => {
    const labels = {};
    let origin = "";
    for (const img of el.querySelectorAll("img")) {
      if (!img.src.startsWith("data:image/svg+xml")) continue;
      const svg = decodeURIComponent(img.src);
      const r = img.getBoundingClientRect();
      if (svg.includes("fill='#111827'") && !svg.includes("</text>")) origin = `${Math.round(r.left)},${Math.round(r.top)}`;
      const text = svg.match(/>(\d-\d+)<\/text>/)?.[1];
      if (text && r.width) labels[text] = { address: img.title, x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
    return { labels, origin };
  });
  async function drag(from, to, { hold = 600 } = {}) {
    // 손가락은 집은 라벨을 44px 위에 띄우므로, 놓을 곳보다 그만큼 아래를 짚는다
    const end = { x: to.x, y: to.y + (touch ? 44 : 0) };
    const along = (i) => ({ x: from.x + ((end.x - from.x) * i) / 10, y: from.y + ((end.y - from.y) * i) / 10 });
    if (touch) {
      await finger("touchStart", from);
      await page.waitForTimeout(hold);
      for (let i = 1; i <= 10; i++) await finger("touchMove", along(i));
      await finger("touchEnd");
    } else {
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      for (let i = 1; i <= 10; i++) await page.mouse.move(along(i).x, along(i).y);
      await page.mouse.up();
    }
    await page.waitForTimeout(900);
  }
  const how = touch ? "꾹 눌러 끌어" : "끌어";
  const swapped = (a, b, x, y) => a.labels[x]?.address === b.labels[y]?.address && a.labels[y]?.address === b.labels[x]?.address;
  const same = (a, b) => Object.keys(a.labels).every((k) => a.labels[k].address === b.labels[k]?.address);

  const start = await read();
  await drag(start.labels["1-2"], start.labels["1-7"]);
  const one = await read();
  check(swapped(start, one, "1-2", "1-7") && Object.keys(start.labels).filter((k) => start.labels[k].address !== one.labels[k]?.address).length === 2, `번호를 ${how} 놓으면 두 필지만 맞바뀜`, "1-2 ↔ 1-7");
  check(one.origin === start.origin, "끌어 교환해도 지도는 움직이지 않음", `출발지 ${start.origin} → ${one.origin}`);
  await id("tab-table").click();
  const rows = await id("route-row").locator("td:nth-child(3)").allInnerTexts();
  check(rows[2].includes(one.labels["1-2"].address) && rows[7].includes(one.labels["1-7"].address), "순서표도 함께 바뀜", `2번 ${rows[2]} · 7번 ${rows[7]}`);
  await id("tab-map").click();
  await settle();

  // 빈 곳: 모든 라벨에서 먼 자리를 고른다
  const area = await map.boundingBox();
  const now = await read();
  const spots = [[0.08, 0.3], [0.9, 0.85], [0.9, 0.35], [0.08, 0.65], [0.5, 0.08]].map(([fx, fy]) => ({ x: area.x + area.width * fx, y: area.y + area.height * fy }));
  const far = (p) => Math.min(...Object.values(now.labels).map((l) => Math.hypot(l.x - p.x, l.y - p.y)));
  const empty = spots.reduce((best, p) => (far(p) > far(best) ? p : best));
  await drag(now.labels["1-3"], empty);
  const missed = await read();
  check(far(empty) > 60 && same(now, missed) && missed.origin === now.origin, "빈 곳에 놓으면 아무것도 바뀌지 않음", `가장 가까운 라벨까지 ${Math.round(far(empty))}px`);

  await drag(missed.labels["1-3"], missed.labels["2-1"]);
  const across = await read();
  const count = (r, day) => Object.keys(r.labels).filter((k) => k.startsWith(day)).length;
  check(swapped(missed, across, "1-3", "2-1") && count(across, "1-") === 18 && count(across, "2-") === 2, "다른 날의 번호와도 교환하고 날마다 필지 수는 그대로", `1일차 ${count(across, "1-")} · 2일차 ${count(across, "2-")}`);

  if (!touch) {
    // 숫자가 뒤집히는 동안(0.36초) 다른 번호를 바로 집어도, 앞 교환의 뒷정리가 새 끌기를 풀지 않는다
    const held = await read();
    const [from, to, next] = [held.labels["1-8"], held.labels["1-9"], held.labels["1-11"]];
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await page.mouse.up();
    await page.mouse.move(next.x, next.y);
    await page.mouse.down();
    await page.mouse.move(next.x + 30, next.y + 30, { steps: 3 });
    await page.waitForTimeout(700);
    const during = await read();
    await page.mouse.move(next.x + 120, next.y + 90, { steps: 5 });
    await page.waitForTimeout(300);
    const dragged = await read();
    await page.mouse.move(next.x, next.y, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(900);
    check(!during.labels["1-11"] && dragged.origin === held.origin, "뒤집히는 동안 바로 다시 끌어도 끌기가 풀리지 않음", `집은 번호 ${during.labels["1-11"] ? "다시 나타남" : "숨은 채"} · 출발지 ${held.origin} → ${dragged.origin}`);
  }

  // 짧게 누르면 작은 창이 열리고, 누르기만으로는 바뀌지 않는다
  const press = async (p) => {
    await id("undo-toast").waitFor({ state: "detached" }); // 되돌리기 알림(5초)이 지도 아래쪽 번호를 가릴 수 있다
    if (touch) await page.touchscreen.tap(p.x, p.y);
    else await page.mouse.click(p.x, p.y);
    await page.waitForTimeout(500);
  };
  const still = await read();
  await press(still.labels["1-5"]);
  const menu = id("label-menu");
  check((await menu.count()) === 1 && (await menu.innerText()).includes(still.labels["1-5"].address) && same(still, await read()), "번호를 짧게 누르면 작은 창이 열리고 순서는 그대로");
  const inside = async () => {
    const [m, b] = [await menu.boundingBox(), await map.boundingBox()];
    return m.x >= b.x - 1 && m.y >= b.y - 1 && m.x + m.width <= b.x + b.width + 1 && m.y + m.height <= b.y + b.height + 1;
  };
  check(await inside(), "작은 창이 지도 안에 있음");
  await id("menu-close").click();
  check((await menu.count()) === 0, "닫기를 누르면 닫힘");

  if (touch) {
    // 꾹 누르기 전에 움직이면 지도가 움직인다
    const before = await read();
    await drag(before.labels["1-5"], { x: before.labels["1-5"].x - 40, y: before.labels["1-5"].y - 44 }, { hold: 0 });
    await settle();
    const after = await read();
    const kept = Object.keys(after.labels).every((k) => !before.labels[k] || before.labels[k].address === after.labels[k].address);
    check(after.origin !== before.origin && kept, "번호 위에서 바로 움직이면 지도가 움직이고 순서는 그대로", `출발지 ${before.origin} → ${after.origin}`);
  }
  check((await id("drag-layer").evaluate((el) => el.childElementCount)) === 0, "끌고 난 뒤 겹친 그림이 남지 않음");

  // 되돌리기: 끌어 교환한 것을 되돌리면 처음 자리로, 새 길찾기 없이
  await id("undo-toast").waitFor({ state: "detached" });
  await page.evaluate(() => window.scrollTo(0, 0));
  await settle();
  const mine = await read();
  await drag(mine.labels["1-12"], mine.labels["1-13"]);
  const message = await id("undo-toast").locator("span").innerText();
  check(message === "1-12 ↔ 1-13 바꿨어요" && swapped(mine, await read(), "1-12", "1-13"), "끌어 교환하면 되돌리기 알림", message);
  await page.waitForTimeout(800); // 새 구간을 물은 뒤
  const asked = legs.calls;
  await id("undo").click();
  await page.waitForTimeout(1200);
  const restored = await read();
  check(same(mine, restored) && legs.calls === asked && (await id("undo-toast").count()) === 0, "되돌리면 처음 순서로, 새 길찾기 없이", `새 조회 ${legs.calls - asked}번`);
  await id("tab-table").click();
  await id("route-row").nth(3).getByRole("button", { name: /한 칸 아래로/ }).click();
  const moved = await id("undo-toast").locator("span").innerText();
  const shownAt = Date.now();
  check(moved === "3번을 4번 자리로 옮겼어요", "순서표에서 옮겨도 되돌리기 알림", moved);
  await id("undo-toast").waitFor({ state: "detached" });
  const seconds5 = (Date.now() - shownAt) / 1000;
  check(seconds5 > 4 && seconds5 < 7, "알림은 5초쯤 뒤 사라짐", `${seconds5.toFixed(1)}초`);

  // 작은 창: 뒤 순서로
  await id("tab-map").click();
  await page.evaluate(() => window.scrollTo(0, 0));
  await settle();
  const a = await read();
  await press(a.labels["1-5"]);
  await id("menu-next").click();
  await page.waitForTimeout(900);
  check(swapped(a, await read(), "1-5", "1-6") && (await menu.count()) === 0, "작은 창의 뒤 순서로가 지도에 반영되고 창이 닫힘", await id("undo-toast").locator("span").innerText());
  // 다른 날로 옮기기: 17곳 · 3곳, 순서표와 합계도 함께
  const b = await read();
  await press(b.labels["1-2"]);
  await id("menu-day-2").click();
  await page.waitForTimeout(1500);
  const c = await read();
  const dayMoved = await id("undo-toast").locator("span").innerText();
  check(count(c, "1-") === 17 && count(c, "2-") === 3 && /^1일차 2번을 2일차 \d번 자리로 옮겼어요$/.test(dayMoved), "작은 창에서 다른 날로 옮김", `1일차 ${count(c, "1-")} · 2일차 ${count(c, "2-")} · ${dayMoved}`);
  await id("tab-table").click();
  const tableRows = await id("route-row").count();
  await id("tab-map").click();
  const dayList = await page.getByRole("tab", { name: /일차/ }).allInnerTexts();
  check(tableRows === 18 && dayList[0].includes("17곳") && dayList[1].includes("3곳"), "순서표와 날짜별 요약도 함께 바뀜", `1일차 표 ${tableRows}줄(출발지 + 17곳)`);
  // 받는 날이 18곳 이상이면 알리고, 한 날이 비면 하루로 합친다
  for (let left = 3; left > 0; left--) {
    await settle();
    const now2 = await read();
    await press(now2.labels["2-1"]);
    if (left === 3) check((await id("menu-day-1").innerText()).includes("18곳이 돼요"), "18곳 이상이 되면 알림", (await id("menu-day-1").innerText()).replace(/\s+/g, " "));
    const covered = await menu.evaluate((el) => [...el.querySelectorAll("button:enabled")].filter((b) => {
      const r = b.getBoundingClientRect();
      return !b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }).length);
    check(covered === 0, "작은 창의 단추가 알림에 가리지 않음", `가린 단추 ${covered}개`);
    await id("menu-day-1").click({ timeout: 5000 });
    await page.waitForTimeout(1500);
  }
  await settle();
  const merged = await map.evaluate((el) => [...el.querySelectorAll("img")].filter((i) => />\d-\d+<\/text>/.test(decodeURIComponent(i.src)) && i.getBoundingClientRect().width).length);
  const last = await id("undo-toast").locator("span").innerText();
  check(merged === 0 && (await id("day-visible-2").count()) === 0 && last.endsWith("하루로 합쳤어요"), "한 날이 비면 하루로 합침", last);
  await id("undo").click();
  await settle();
  check((await id("day-visible-2").count()) === 1, "합친 것도 되돌리면 다시 두 날", "");

  // 작은 창을 연 채 합쳤다가 다시 나눠도 옛 창이 다시 뜨지 않고, 합치면 바꾼 순서가 이어진다
  await page.evaluate(() => window.scrollTo(0, 0));
  await settle();
  const split = await read();
  await drag(split.labels["1-2"], split.labels["1-3"]);
  await settle();
  const swappedDays = await read();
  await press(swappedDays.labels["1-7"]);
  const opened = await menu.count();
  await page.getByRole("button", { name: "하나로 합치기" }).click();
  await page.waitForTimeout(1500);
  await id("tab-table").click();
  const rowsText = await id("route-row").locator("td:nth-child(3)").allInnerTexts();
  check(rowsText[2].includes(swappedDays.labels["1-2"].address) && rowsText[3].includes(swappedDays.labels["1-3"].address), "합치면 바꾼 순서를 이어 붙임", `2번 ${rowsText[2]} · 3번 ${rowsText[3]}`);
  await id("tab-map").click();
  await page.getByRole("button", { name: "여러 날로 나누기" }).click();
  await page.waitForTimeout(1500);
  check(opened === 1 && (await menu.count()) === 0, "합쳤다가 다시 나눠도 옛 작은 창이 뜨지 않음", `창 ${await menu.count()}개`);

  // 작은 창을 연 채 순서표에서 다른 필지를 옮기면, 옛 자리에 남지 않게 닫는다
  await id("tab-map").click();
  await page.evaluate(() => window.scrollTo(0, 0));
  await settle();
  const open1 = await read();
  await press(open1.labels["1-3"]);
  const shown = await menu.count();
  await id("tab-table").click();
  await id("route-row").nth(10).getByRole("button", { name: /한 칸 아래로/ }).click();
  await id("tab-map").click();
  await page.waitForTimeout(900);
  check(shown === 1 && (await menu.count()) === 0, "순서가 바뀌면 열어 둔 작은 창은 닫힘", `창 ${await menu.count()}개`);

  // 작은 휴대폰(지도 높이 320px)에서 지도 가운데쯤의 번호를 눌러도 창이 지도 안에 있다
  if (touch) {
    await page.setViewportSize({ width: 360, height: 640 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await settle();
    const area2 = await map.boundingBox();
    const middle = area2.y + area2.height / 2;
    const near = Object.values((await read()).labels).filter((l) => l.x > area2.x + 20 && l.x < area2.x + area2.width - 20).sort((a, b) => Math.abs(a.y - middle) - Math.abs(b.y - middle))[0];
    await press(near);
    const [m, b] = [await menu.boundingBox(), await map.boundingBox()];
    const out = m ? Math.max(b.y - m.y, m.y + m.height - (b.y + b.height), b.x - m.x, m.x + m.width - (b.x + b.width)) : null;
    check(out !== null && out <= 1, "작은 화면에서도 작은 창이 지도 안에 있음", out === null ? "창이 열리지 않음" : `벗어난 길이 ${Math.max(0, Math.round(out))}px (지도 높이 ${Math.round(b.height)}px)`);
  }
}

/** 지도 보기: 날짜 구역 · 차 세우는 곳 · 구간 하나씩 보기 (가짜 응답, 두 날) */
async function checkViews(browser, view, folder) {
  const check = (ok, label, detail) => run.check(ok, `[${view.name}] ${label}`, detail);
  const context = await browser.newContext({ viewport: { width: view.width, height: view.height }, locale: "ko-KR" });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(WAIT_MS);
    const id = (name) => page.getByTestId(name);
    const map = id("map-box");
    await makeDays(page, { roadEndAt: 3 });
    const settle = async () => {
      await page.waitForLoadState("networkidle");
      await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 900)));
    };
    const look = () => map.evaluate((el) => {
      const zones = [...el.querySelectorAll("svg path")].filter((p) => Math.abs(parseFloat(p.style.fillOpacity) - 0.07) < 0.005).length;
      const box = el.getBoundingClientRect();
      const labels = {};
      for (const img of el.querySelectorAll("img")) {
        if (!img.src.startsWith("data:image/svg+xml")) continue;
        const text = decodeURIComponent(img.src).match(/>(\d-\d+)<\/text>/)?.[1];
        const r = img.getBoundingClientRect();
        if (text && r.width) labels[text] = { x: r.left + r.width / 2, y: r.top + r.height / 2, inside: r.left >= box.left && r.right <= box.right && r.top >= box.top && r.bottom <= box.bottom };
      }
      return { zones, labels, size: `${el.clientWidth}×${el.clientHeight}` };
    });
    if (view.mapHeight) await page.evaluate(() => window.scrollTo(0, 0));
    await settle();
    const start = await look();
    const parking = id("parking");
    check(start.zones === 2, "나누면 날짜 구역을 연한 면으로", `면 ${start.zones}`);
    check((await parking.count()) === 1 && (await parking.innerText()).includes("걸어서 약 300m"), "차 세우는 곳과 걷는 거리", (await parking.allInnerTexts()).join().replace(/\s+/g, " "));
    // 경로보다 눈에 띄지 않게: 점만 한 P, 바탕 없는 작은 글. 글은 번호 라벨이 비켜 갈 자리(오르막이 있으면 94px) 안에 든다
    const mark = await parking.evaluate((el) => {
      const [box, tag] = [...el.children].map((c) => c.getBoundingClientRect());
      return { box: box.width, tag: tag.height, width: tag.width, filled: getComputedStyle(el.lastElementChild).backgroundColor !== "rgba(0, 0, 0, 0)" };
    });
    check(mark.box === 12 && mark.tag === 10 && mark.width <= 94 && !mark.filled, "차 세우는 곳 표시는 작게 (P 12px, 글 높이 10px, 바탕 없음)", `P ${mark.box}px · 글 ${mark.width.toFixed(0)}×${mark.tag}px`);
    check((await id("legend").innerText()).includes("차 세우는 곳") && (await id("legend").innerText()).includes("연한 면"), "범례에 구역과 차 세우는 곳");
    // 보기 단추는 지도를 조금만 가리고, 번호 라벨이 걷는 거리 글을 덮지 않는다
    const toggles = await id("view-toggles").boundingBox();
    check(toggles.height <= (view.mapHeight ? 90 : 180), "지도 보기 단추가 차지하는 높이", `${Math.round(toggles.height)}px`);
    const tagCovered = await parking.evaluate((el) => {
      const t = el.lastElementChild.getBoundingClientRect();
      return [...document.querySelectorAll('[data-testid="map-box"] img')].filter((i) => {
        if (!/>\d-\d+<\/text>/.test(decodeURIComponent(i.src))) return false;
        const r = i.getBoundingClientRect();
        return Math.min(r.right, t.right) - Math.max(r.left, t.left) > 2 && Math.min(r.bottom, t.bottom) - Math.max(r.top, t.top) > 2;
      }).length;
    });
    check(tagCovered === 0, "번호 라벨이 걷는 거리 글을 덮지 않음", `덮은 라벨 ${tagCovered}개`);
    await page.screenshot({ path: join(folder, `views-${view.id}.png`) });
    await id("view-zones").click();
    await id("view-parking").click();
    await page.waitForTimeout(500);
    check((await look()).zones === 0 && (await parking.count()) === 0, "구역 · 차 세우는 곳 끄기");
    await id("view-zones").click();
    await id("view-parking").click();

    await id("view-step").click();
    await settle();
    const band = id("step-band");
    const title = () => id("step-title").innerText();
    const first = await look();
    const clear = async (labels, names) => {
      const b = await band.boundingBox();
      return names.every((n) => labels[n]?.inside && labels[n].y < b.y);
    };
    check((await title()) === "출발지 → 1-1" && (await id("step-prev").isDisabled()) && !Object.keys(first.labels).some((l) => l.startsWith("2-")), "구간 보기: 첫 구간, 그날만", await title());
    await id("step-next").click();
    await settle();
    const second = await look();
    check((await title()) === "1-1 → 1-2" && second.size === start.size && (await clear(second.labels, ["1-1", "1-2"])), "다음을 누르면 그 구간에 지도를 맞춤(띠에 가리지 않음, 지도 크기 그대로)", `${await title()} · ${second.size}`);
    const href = await id("step-directions").getAttribute("href");
    check(href.startsWith("https://map.kakao.com/link/by/car/"), "지금 구간의 카카오맵 길찾기 링크");
    await page.screenshot({ path: join(folder, `step-${view.id}.png`) });
    for (let i = 0; i < 17; i++) await id("step-next").click();
    await settle();
    check((await title()) === "1-18 → 출발지" && (await id("step-next").isDisabled()), "날의 마지막 구간에서 다음은 멈춤", await title());
    await id("step-close").click();
    await settle();
    const done = await look();
    check((await band.count()) === 0 && Object.keys(done.labels).some((l) => l.startsWith("2-")) && done.labels["1-1"]?.inside, "전체 보기로 돌아옴");
  } finally {
    await context.close();
  }
}

/** 꽉 차게 확대 (플랜 24): 줄이는 비율은 1~2, 마커가 지도 칸 안에 있고, 축척 막대가 두 필지의 실제 거리와 3% 안에서 맞는다 */
function checkZoom(zoom, coordOf, label) {
  run.check(zoom.ratio >= 1 && zoom.ratio < 2 && zoom.inside, `${label}: 지도를 칸의 1~2배로 그려 줄임, 마커는 모두 칸 안`, `비율 ${zoom.ratio.toFixed(2)} · 마커가 채운 정도 ${(zoom.fill * 100).toFixed(0)}%${zoom.inside ? "" : " · 칸 밖 마커 있음"}`);
  const spots = zoom.dots.map((d) => ({ ...d, c: coordOf(Number(d.address.match(/\d+$/)[0])) }));
  let far = null;
  for (const a of spots) for (const b of spots) if (!far || Math.hypot(a.x - b.x, a.y - b.y) > far.px) far = { a, b, px: Math.hypot(a.x - b.x, a.y - b.y) };
  if (spots.length < 2 || !zoom.bar) return;
  const meters = Math.hypot((far.a.c.lat - far.b.c.lat) * 111_320, (far.a.c.lng - far.b.c.lng) * 111_320 * Math.cos((far.a.c.lat * Math.PI) / 180));
  const [, value, unit] = /([\d.]+)(k?m)/.exec(zoom.bar.label);
  const barMpp = (Number(value) * (unit === "km" ? 1000 : 1)) / zoom.bar.px;
  const off = Math.abs(barMpp / (meters / far.px) - 1);
  run.check(off < 0.03, `${label}: 축척 막대가 줄인 뒤의 실제 거리와 맞음`, `막대 ${zoom.bar.label} = ${zoom.bar.px}px · 두 필지 ${Math.round(meters)}m = ${far.px.toFixed(0)}px · 어긋남 ${(off * 100).toFixed(1)}%`);
}

/** 인쇄 준비의 기다림 (PR #72 리뷰): 지도 칸이 늦게 바뀌면 축척이 따라 바뀌고, 사진 타일을 다 받기 전에는 [인쇄]가 눌리지 않는다 */
async function checkPrintWaiting(browser) {
  const spread = (n) => ({ lat: 35.15 + (n % 6) * 0.012, lng: 129.04 + Math.floor((n - 1) / 6) * 0.016 + (n % 2) * 0.003 });
  const open = async (options) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: "ko-KR" });
    const page = await context.newPage();
    page.setDefaultTimeout(WAIT_MS);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await makeDays(page, { split: false, spread, ...options });
    return { context, page, errors, id: (name) => page.getByTestId(name) };
  };

  // 해발이 미리보기가 준비된 뒤에 오면 아래에 고도 띠가 생겨 지도 칸이 줄어든다
  for (const [count, orientation] of [[18, "landscape"], [30, "portrait"]]) {
    const label = `[인쇄] 늦은 해발 ${count}곳 ${orientation === "landscape" ? "가로" : "세로"}`;
    let openGate;
    const heightGate = new Promise((resolve) => (openGate = resolve));
    const { context, page, errors, id } = await open({ count, heightGate });
    try {
      await id("print").click();
      await id(`print-${orientation}`).click();
      await id("print-run").and(page.locator(":enabled")).waitFor();
      await page.waitForTimeout(1500);
      openGate();
      await id("print-elevation").waitFor();
      await page.waitForTimeout(100);
      await id("print-run").and(page.locator(":enabled")).waitFor(); // [인쇄]가 눌리는 순간의 축척을 본다
      const seen = await page.evaluate(() => {
        const root = document.querySelector('[data-testid="print-sheet"]');
        const map = root.querySelector('[data-testid="print-map"]');
        const holder = root.querySelector('[data-testid="print-map-box"]');
        const preview = holder.getBoundingClientRect().width / holder.offsetWidth;
        const images = [...map.querySelectorAll("img")];
        const dots = images.filter((i) => i.title && decodeURIComponent(i.src).includes("r='4.5'")).map((i) => {
          const r = i.getBoundingClientRect();
          return { address: i.title, x: (r.left + r.width / 2) / preview, y: (r.top + r.height / 2) / preview };
        });
        const scaleEl = root.querySelector('[data-testid="print-scale"]');
        const box = holder.getBoundingClientRect();
        const inside = images.filter((i) => i.src.startsWith("data:image/svg+xml")).map((i) => i.getBoundingClientRect()).filter((r) => r.width > 0).every((r) => r.left >= box.left - 1 && r.right <= box.right + 1 && r.top >= box.top - 1 && r.bottom <= box.bottom + 1);
        const shrink = /scale\(([\d.]+)\)/.exec(map.style.transform)?.[1];
        return { ratio: shrink ? 1 / Number(shrink) : 1, fill: 1, inside, dots, bar: scaleEl ? { px: scaleEl.firstElementChild.offsetWidth, label: scaleEl.textContent } : null };
      });
      checkZoom(seen, spread, label);
      run.check(errors.length === 0, `${label}: 화면 오류 없음`, errors.join(" / "));
    } finally {
      openGate();
      await context.close();
    }
  }

  // 사진 타일이 늦게 오면 다 받을 때까지 기다리고, 30초가 지나도 안 오면 알리고 [인쇄]를 켠다
  for (const [label, delayMs] of [["8초 늦은 사진", 8000], ["오지 않는 사진", null]]) {
    const { context, page, errors, id } = await open({ count: 6 });
    try {
      await id("print").click();
      await id("print-run").and(page.locator(":enabled")).waitFor();
      let held = 0;
      await page.route(/skyview/, async (r) => {
        held += 1;
        if (delayMs === null) return; // 끝내 답하지 않는다
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        return r.continue().catch(() => {});
      });
      const started = Date.now();
      await id("print-sky").click();
      await page.waitForTimeout(7000);
      const early = await id("print-run").isEnabled();
      run.check(held > 0 && !early, `[인쇄] ${label}: 7초에는 [인쇄]가 눌리지 않음`, `붙잡은 타일 ${held} · 7초에 ${early ? "켜짐" : "꺼짐"}`);
      await id("print-run").and(page.locator(":enabled")).waitFor();
      const seconds = Math.round((Date.now() - started) / 1000);
      const missing = (await id("print-missing").count()) === 1 ? await id("print-missing").innerText() : "";
      if (delayMs === null) {
        run.check(seconds >= 29 && seconds <= 40 && missing.includes("지도 일부를 못 받았어요"), `[인쇄] ${label}: 30초 뒤에 알리고 [인쇄]를 켬`, `${seconds}초 · ${missing || "알림 없음"}`);
        // 확인하라는 지도를 알림이 가리지 않는다 (PR #74 리뷰): 넓은 창과 휴대폰 폭
        for (const size of [{ width: 1366, height: 768 }, { width: 360, height: 740 }]) {
          await page.setViewportSize(size);
          await page.waitForTimeout(300);
          const seen = await page.evaluate(() => {
            const note = document.querySelector('[data-testid="print-missing"]').getBoundingClientRect();
            const scroll = document.querySelector(".print-preview .print-scroll").getBoundingClientRect();
            return { overlap: Math.round(Math.max(0, Math.min(note.bottom, scroll.bottom) - Math.max(note.top, scroll.top))), inside: note.left >= -0.5 && note.right <= innerWidth + 0.5 };
          });
          run.check(seen.overlap === 0 && seen.inside, `[인쇄] ${label} ${size.width}px: 알림이 미리보기의 종이를 덮지 않음`, `겹친 높이 ${seen.overlap}px${seen.inside ? "" : " · 화면 밖"}`);
        }
      }
      else {
        const loaded = await page.evaluate(() => [...document.querySelectorAll('[data-testid="print-map"] img')].filter((i) => /skyview/.test(i.src)).every((i) => i.complete && i.naturalWidth > 0));
        run.check(loaded && missing === "", `[인쇄] ${label}: 다 받은 뒤에 눌리고 빠졌다는 알림 없음`, `${seconds}초 · ${loaded ? "다 받음" : "덜 받음"}${missing ? ` · ${missing}` : ""}`);
      }
      run.check(errors.length === 0, `[인쇄] ${label}: 화면 오류 없음`, errors.join(" / "));
    } finally {
      await context.close();
    }
  }
}

/**
 * PDF 첫 쪽의 내용이 종이 너비의 어디까지 가는지(0~1). Chrome이 넘치는 것 때문에 종이 전체를 줄여 찍으면 작아진다.
 * 그림으로 바꾸는 pdftoppm(poppler)이 없으면 null (그때는 이 항목을 건너뛴다)
 */
function inkRight(pdfPath) {
  let pgm;
  try {
    pgm = execFileSync("pdftoppm", ["-r", "20", "-f", "1", "-l", "1", "-gray", pdfPath], { maxBuffer: 1 << 24 });
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
  const header = /^P5\s+(\d+)\s+(\d+)\s+255\s/.exec(pgm.subarray(0, 40).toString("latin1"));
  const [width, height] = [Number(header[1]), Number(header[2])];
  const pixels = pgm.subarray(header[0].length);
  for (let x = width - 1; x >= 0; x--) for (let y = 0; y < height; y++) if (pixels[y * width + x] < 200) return (x + 1) / width;
  return 0;
}

/** 업무용 폰 QR 둘째 장 (플랜 25): 자차에서만 체크 칸, 켜면 두 장, 칸마다 번호 · 주소 · QR, 첫 장의 지도는 그대로 (가짜 응답) */
async function checkPrintPhoneQr(browser, folder) {
  const spread = (n) => ({ lat: 35.15 + (n % 6) * 0.012, lng: 129.04 + Math.floor((n - 1) / 6) * 0.016 + (n % 2) * 0.003 });
  const address = (n) => `부산광역시 기장군 ${["일광읍 횡계리", "장안읍 좌천리", "정관읍 두명리"][n % 3]} 산 ${1000 + n}-${n}`;
  const open = async ({ viewport = { width: 1440, height: 1000 }, ...options }) => {
    const context = await browser.newContext({ viewport, locale: "ko-KR" });
    const page = await context.newPage();
    page.setDefaultTimeout(WAIT_MS);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await makeDays(page, { spread, address, split: false, ...options });
    return { context, page, errors, id: (name) => page.getByTestId(name) };
  };
  const ready = (page, id) => id("print-run").and(page.locator(":enabled")).waitFor();
  const pdfPages = async (page, name) => {
    const path = join(folder, `${name}.pdf`);
    const pdf = await page.pdf({ path, preferCSSPageSize: true, printBackground: true });
    return { pages: (pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length, right: inkRight(path) };
  };
  const read = (page) => page.evaluate(() => {
    const sheet = document.querySelector('[data-testid="print-qr-sheet"]');
    if (!sheet) return null;
    const px = sheet.getBoundingClientRect().width / sheet.offsetWidth; // 미리보기가 줄여 보이는 비율
    const MM = (96 / 25.4) * px;
    const box = sheet.getBoundingClientRect();
    const cells = [...sheet.querySelectorAll('[data-testid="qr-cell"]')].map((c) => {
      const svg = c.querySelector("svg");
      const r = svg.getBoundingClientRect();
      const inside = [...c.querySelectorAll("*")].every((e) => e.getBoundingClientRect().right <= box.right + 1 && e.getBoundingClientRect().bottom <= box.bottom + 1);
      return { order: c.querySelector('[data-testid="qr-order"]').textContent, address: c.querySelector('[data-testid="qr-address"]').textContent, walk: c.querySelector('[data-testid="qr-walk"]')?.textContent ?? "", label: svg.getAttribute("aria-label"), link: c.getAttribute("data-link"), left: r.left / MM, top: r.top / MM, size: r.width / MM, inside };
    });
    let gap = Infinity;
    for (const [i, a] of cells.entries()) for (const b of cells.slice(i + 1)) gap = Math.min(gap, Math.max(Math.abs(a.left - b.left), Math.abs(a.top - b.top)) - a.size);
    // 'P' 표시가 자기 번호에 붙어 있어 옆 칸 번호의 것으로 읽히지 않는지 (PR #74 리뷰)
    const nodes = [...sheet.querySelectorAll('[data-testid="qr-cell"]')];
    const badges = nodes.flatMap((c, i) => {
      const badge = c.querySelector('[data-testid="qr-walk"]')?.getBoundingClientRect();
      if (!badge) return [];
      const own = c.querySelector('[data-testid="qr-order"]').getBoundingClientRect();
      const next = nodes[i + 1]?.querySelector('[data-testid="qr-order"]').getBoundingClientRect();
      const sameRow = next && Math.abs(next.top - own.top) < 2;
      return [{ own: (badge.left - own.right) / MM, next: sameRow ? (next.left - badge.right) / MM : null }];
    });
    return { cells, gap, badges, header: sheet.querySelector("header").textContent, footer: sheet.querySelector("footer").textContent };
  });

  for (const [count, size] of [[1, 32], [12, 32], [18, 32], [30, 22]]) {
    const walkAt = count === 30 ? 3 : 1;
    const { context, page, errors, id } = await open({ count, roadEndAt: walkAt });
    try {
      await id("print").click();
      await ready(page, id);
      const box = id("print-qr-phone");
      const off = !(await box.isChecked()) && (await read(page)) === null;
      for (const orientation of ["landscape", "portrait"]) {
        const label = `[업무용 폰 QR] ${count}곳 ${orientation === "landscape" ? "가로" : "세로"}`;
        await id(`print-${orientation}`).click();
        await ready(page, id);
        if (await box.isChecked()) await box.uncheck();
        const one = await pdfPages(page, `qr-off-${count}-${orientation}`);
        await page.evaluate(() => (document.querySelector('[data-testid="print-map"]').dataset.same = "1"));
        await box.check();
        const stays = await id("print-run").isEnabled();
        const sameMap = await page.evaluate(() => document.querySelector('[data-testid="print-map"]').dataset.same === "1");
        const two = await pdfPages(page, `qr-on-${count}-${orientation}`);
        run.check(off && one.pages === 1 && two.pages === 2 && stays && sameMap, `${label}: 처음엔 꺼짐 · 끄면 한 장, 켜면 두 장, 첫 장 지도는 그대로`, `끔 ${one.pages}쪽 · 켬 ${two.pages}쪽 · 인쇄 ${stays ? "켜짐" : "꺼짐"} · 지도 ${sameMap ? "그대로" : "다시 만듦"}`);
        if (one.right === null) run.note(`${label}: pdftoppm이 없어 '줄지 않음'은 보지 못함`);
        else run.check(one.right > 0.93 && Math.abs(two.right - one.right) < 0.02, `${label}: 두 장으로 찍어도 종이에 줄지 않음 (QR 크기 · 글자 그대로)`, `내용의 오른쪽 끝: 끔 ${(one.right * 100).toFixed(0)}% · 켬 ${(two.right * 100).toFixed(0)}%`);
        const seen = await read(page);
        const numbers = seen.cells.map((c) => c.order).join();
        const wanted = Array.from({ length: count }, (_, i) => String(i + 1)).join();
        run.check(numbers === wanted && seen.cells.every((c) => c.label === `${c.order}번 네이버 지도 QR` && c.inside && /산 \d+-\d+$/.test(c.address)), `${label}: 순서표와 같은 번호 · 주소(동 · 번지) · QR, 종이 안`, `번호 ${numbers.slice(0, 40)} · ${seen.cells[0].address}`);
        run.check(seen.cells.every((c) => Math.abs(c.size - size) < 0.6) && (count === 1 || seen.gap >= 11.9), `${label}: QR ${size}mm, 옆 QR과 12mm 이상`, `QR ${seen.cells[0].size.toFixed(1)}mm · 가장 좁은 간격 ${count === 1 ? "-" : `${seen.gap.toFixed(1)}mm`}`);
        const bad = seen.cells.filter((c) => {
          const q = new URL(c.link.replace("nmap://", "https://x/")).searchParams;
          return !c.link.startsWith("nmap://navigation?") || !q.get("dname").startsWith(`${c.order}번 `) || [...q.keys()].sort().join() !== "appname,dlat,dlng,dname";
        });
        // 걸어 들어가는 필지는 입력 번호(번지 끝)로 찾는다: 방문 순번과는 다를 수 있다
        const walks = seen.cells.filter((c) => c.walk);
        const walk = walks[0] ?? { walk: "", address: "", link: "nmap://x" };
        run.check(bad.length === 0 && walks.length === 1 && walk.walk === "P 도보 300m" && walk.address.endsWith(`-${walkAt}`) && new URL(walk.link.replace("nmap://", "https://x/")).searchParams.get("dname")?.endsWith("차 세우는 곳"), `${label}: QR은 네이버 지도 앱 주소, 걸어 들어가는 필지는 'P 도보'와 차 세우는 곳`, `어긋난 칸 ${bad.length} · ${walk.walk}`);
        run.check(seen.badges.length === 1 && seen.badges.every((b) => b.own >= 0 && b.own <= 3 && (b.next === null || b.next > b.own * 2)), `${label}: 'P' 표시가 자기 번호에 붙고 옆 칸 번호와는 떨어짐`, seen.badges.map((b) => `자기 번호와 ${b.own.toFixed(1)}mm · 다음 번호와 ${b.next === null ? "-(줄 끝)" : `${b.next.toFixed(1)}mm`}`).join() || "표시 없음");
        run.check(seen.header.includes("업무용 폰 QR (네이버 지도 앱)") && seen.header.includes(`${count}필지`) && seen.header.includes("옆 QR이 잡히면 손으로 가려요") && (count === 1 || seen.header.includes("주소의 앞부분: 부산광역시 기장군")) && seen.footer.includes("번호는 순서표와 같아요"), `${label}: 머리 · 꼬리 글`, seen.header);
        await page.locator('[data-testid="print-qr-sheet"]').screenshot({ path: join(folder, `qr-sheet-${count}-${orientation}.png`) });
      }
      await id("print-close").click();
      await id("print").click();
      await ready(page, id);
      run.check(!(await id("print-qr-phone").isChecked()) && (await read(page)) === null, `[업무용 폰 QR] ${count}곳: 닫았다 열면 다시 꺼짐`);
      run.check(errors.length === 0, `[업무용 폰 QR] ${count}곳: 화면 오류 없음`, errors.join(" / "));
    } finally {
      await context.close();
    }
  }

  // 대중교통에는 없고, 나눈 동선은 고른 일차만, 휴대폰 폭 360px에서도 체크 칸의 글이 잘리지 않는다
  {
    const { context, page, id } = await open({ count: 6, transit: true });
    await id("print").click();
    await ready(page, id);
    run.check((await id("print-qr-phone").count()) === 0, "[업무용 폰 QR] 대중교통: 체크 칸 없음");
    await context.close();
  }
  {
    const { context, page, id } = await open({ count: 20, split: true, viewport: { width: 360, height: 800 } });
    await page.getByRole("tab", { name: /2일차/ }).click();
    await id("print").click();
    await ready(page, id);
    await id("print-qr-phone").check();
    const seen = await read(page);
    run.check(seen.cells.map((c) => c.order).join() === "1,2" && seen.header.includes("2일차"), "[업무용 폰 QR] 2일차: 그날의 필지만", `${seen.cells.length}칸 · ${seen.header.slice(0, 40)}`);
    const row = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="print-qr-option"]');
      return { cut: [el, ...el.querySelectorAll("*")].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== "visible").length, inside: el.getBoundingClientRect().right <= innerWidth + 0.5, sideways: el.scrollWidth - el.clientWidth };
    });
    run.check(row.inside && row.cut === 0 && row.sideways <= 1, "[업무용 폰 QR] 360px: 체크 칸의 글이 잘리지 않음", JSON.stringify(row));
    await page.screenshot({ path: join(folder, "qr-option-mobile.png") });
    await context.close();
  }
}

/** 왼쪽 아래에 필지가 몰려도 번호 · 점이 카카오 로고 · 사진 출처를 가리지 않는다 (PR #72 리뷰) */
async function checkPrintLogo(browser, folder) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: "ko-KR" });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(WAIT_MS);
    const id = (name) => page.getByTestId(name);
    // 맨 아래 가장자리의 왼쪽에 열한 곳이 촘촘히 늘어서고(번호가 아래로도 밀린다), 한 곳만 오른쪽 위에 있다
    await makeDays(page, { split: false, count: 12, spread: (n) => (n === 0 || n === 12 ? { lat: 35.16, lng: 129.052 } : { lat: 35.15, lng: 129.04 + (n - 1) * 0.00022 }) });
    await id("print").click();
    for (const [which, name] of [["print-road", "지도"], ["print-sky", "스카이뷰"]]) {
      for (const orientation of ["landscape", "portrait"]) {
        await id(`print-${orientation}`).click();
        await id(which).click();
        await id("print-run").and(page.locator(":enabled")).waitFor();
        await page.waitForTimeout(1200);
        const seen = await page.evaluate(() => {
          const map = document.querySelector('[data-testid="print-map"]');
          const logo = map.querySelector('a[href*="kakao"]').parentElement.getBoundingClientRect(); // 로고 + 사진 출처
          const marks = [...map.querySelectorAll('img[src^="data:image/svg+xml"]')].map((i) => i.getBoundingClientRect()).filter((r) => r.width > 0);
          return { marks: marks.length, width: Math.round(logo.width), covered: marks.filter((r) => Math.min(r.right, logo.right) - Math.max(r.left, logo.left) > 0.5 && Math.min(r.bottom, logo.bottom) - Math.max(r.top, logo.top) > 0.5).length };
        });
        const label = `[인쇄] 왼쪽 아래에 몰린 필지 ${name} ${orientation === "landscape" ? "가로" : "세로"}`;
        run.check(seen.marks > 0 && seen.covered === 0, `${label}: 번호 · 점이 카카오 로고 · 사진 출처를 가리지 않음`, `가린 것 ${seen.covered} (마커 ${seen.marks})`);
        await page.locator('[data-testid="print-map-box"]').screenshot({ path: join(folder, `logo-${which}-${orientation}.png`) });
      }
    }
  } finally {
    await context.close();
  }
}

/** A4 인쇄: 미리보기에서 PDF로 뽑아 늘 한 장인지, 고른 날만 들어가는지 본다 (가짜 응답) */
async function checkPrint(browser, folder) {
  // 시 · 구 · 읍 · 리 · 산 번지를 모두 쓴 긴 지번 (끝의 숫자로 가짜 좌표를 정한다)
  const long = (n) => `부산광역시 기장군 ${["일광읍 횡계리", "장안읍 좌천리", "정관읍 두명리"][n % 3]} 산 ${1000 + n}-${n}`;
  const grid = (n) => ({ lat: 35.15 + (n % 6) * 0.012, lng: 129.04 + Math.floor((n - 1) / 6) * 0.016 + (n % 2) * 0.003 });
  async function open({ viewport = { width: 1440, height: 1000 }, ...options }) {
    const context = await browser.newContext({ viewport, locale: "ko-KR" });
    const page = await context.newPage();
    page.setDefaultTimeout(WAIT_MS);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await makeDays(page, { spread: grid, address: long, split: false, ...options });
    return { context, page, errors, id: (name) => page.getByTestId(name) };
  }
  /** 방향을 고르고 지도가 준비되면 PDF를 뽑아 쪽 수와 종이에 든 것을 읽는다 */
  async function print({ page, id }, orientation, name) {
    await id(`print-${orientation}`).click();
    await id("print-run").and(page.locator(":enabled")).waitFor();
    await page.waitForTimeout(800);
    // 정상이면 타일을 다 받아 '못 받았어요' 알림이 없다 (있으면 30초를 기다린 것이다)
    if ((await id("print-missing").count()) > 0) run.check(false, `[인쇄] ${name} ${orientation}: 타일을 다 받지 못했다는 알림이 뜸`);
    await page.emulateMedia({ media: "print" });
    const paper = await page.evaluate(() => {
      const preview = document.querySelector(".print-preview");
      return getComputedStyle(preview).backgroundColor === "rgb(255, 255, 255)" && getComputedStyle(document.querySelector(".print-root")).display === "none";
    });
    await page.emulateMedia({ media: null }); // 화면 모드를 켜 두면 PDF도 화면 모양으로 뽑힌다
    const pdf = await page.pdf({ path: join(folder, `${name}-${orientation}.pdf`), preferCSSPageSize: true, printBackground: true });
    const sheet = await page.evaluate(() => {
      const root = document.querySelector('[data-testid="print-sheet"]');
      const map = root.querySelector('[data-testid="print-map"]');
      const images = [...map.querySelectorAll("img")];
      const rows = [...root.querySelectorAll('[data-testid="print-row"]')];
      const table = root.querySelector("table").getBoundingClientRect();
      const box = root.getBoundingClientRect();
      // 아래의 고도 띠: 순서표와 같은 번호, 꼬리를 밀어내지 않음
      const strip = root.querySelector('[data-testid="print-elevation"]');
      const footer = root.querySelector("footer").getBoundingClientRect();
      // 머리의 내비 목록 QR(자차만): 종이 위 크기(mm)와 칸 수로 한 칸의 크기를 잰다
      const qr = root.querySelector('[data-testid="print-qr"]');
      const qrMm = qr ? parseFloat(qr.style.width) : 0;
      const qrCells = qr ? Number(qr.getAttribute("viewBox").split(" ")[2]) : 0;
      // 출발지가 멀 때의 작은 지도 (플랜 20): 큰 지도 칸의 왼쪽 위에 있고, 번호 라벨 · 필지 점을 덮지 않는다
      const keymap = root.querySelector('[data-testid="print-keymap"]');
      const sign = map.querySelector('[data-testid="print-origin-sign"]');
      const over = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
      const mapBox = map.getBoundingClientRect();
      const inMap = (r) => r.left >= mapBox.left - 1 && r.right <= mapBox.right + 1 && r.top >= mapBox.top - 1 && r.bottom <= mapBox.bottom + 1;
      const marks = images.filter((i) => i.src.startsWith("data:image/svg+xml")).map((i) => i.getBoundingClientRect()).filter((r) => r.width > 0);
      let small = null;
      if (keymap) {
        const kb = keymap.getBoundingClientRect();
        const inner = [...keymap.querySelectorAll("img")];
        small = {
          signText: sign?.textContent ?? "",
          corner: kb.left - mapBox.left < 20 && kb.top - mapBox.top < 20 && inMap(kb),
          covered: marks.filter((r) => over(r, kb)).length,
          tiles: inner.filter((i) => /daumcdn|kakaocdn/.test(i.src) && i.complete && i.naturalWidth > 0).length,
          paths: keymap.querySelectorAll("svg path").length,
          ratio: kb.width / kb.height,
          sign: sign ? inMap(sign.getBoundingClientRect()) && !over(sign.getBoundingClientRect(), kb) && marks.every((r) => !over(r, sign.getBoundingClientRect())) : null,
          footer: root.querySelector("footer").textContent.includes("작은 지도: 전체 동선"),
          scale: root.querySelector('[data-testid="print-scale"]')?.textContent ?? "",
        };
        // 이름표 (플랜 24): 서로 · 네모 · 출발지 · 카카오 로고와 겹치지 않고 그림 안에
        const holderMap = keymap.querySelector('[data-testid="print-keymap-map"]').getBoundingClientRect();
        const rectOf = (el) => el?.getBoundingClientRect() ?? null;
        const tags = [...keymap.querySelectorAll('[data-testid="keymap-tag"]')].map((t) => ({ text: t.textContent, rect: t.getBoundingClientRect() }));
        const frame = rectOf([...keymap.querySelectorAll("svg path")].find((p) => p.style.stroke === "rgb(194, 65, 12)" || (p.getAttribute("stroke") ?? "").toLowerCase() === "#c2410c"));
        const originMark = rectOf(inner.find((i) => decodeURIComponent(i.src).includes("rx='6' fill='#111827'")));
        const logo = rectOf(keymap.querySelector('a[href*="kakao"]'));
        const others = [frame, originMark, logo];
        small.title = keymap.querySelector("p").textContent;
        small.tags = tags.map((t) => t.text).join();
        small.found = others.map((r) => r !== null && r.width > 0);
        small.clear = tags.every((t, i) => others.every((r) => !r || !over(t.rect, r)) && tags.slice(i + 1).every((u) => !over(t.rect, u.rect)) && t.rect.left >= holderMap.left - 1 && t.rect.right <= holderMap.right + 1 && t.rect.top >= holderMap.top - 1 && t.rect.bottom <= holderMap.bottom + 1);
      }
      // 꽉 차게 확대 (플랜 24): 지도를 칸의 1~2배로 그려 줄인다. 축척 막대는 줄인 뒤의 실제 거리와 맞아야 한다
      const holder = root.querySelector('[data-testid="print-map-box"]');
      const shrink = /scale\(([\d.]+)\)/.exec(map.style.transform)?.[1];
      const holderBox = holder.getBoundingClientRect();
      const preview = holderBox.width / holder.offsetWidth; // 미리보기가 종이를 줄여 보이는 비율
      const union = marks.reduce((u, r) => ({ left: Math.min(u.left, r.left), right: Math.max(u.right, r.right), top: Math.min(u.top, r.top), bottom: Math.max(u.bottom, r.bottom) }), { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity });
      // 필지 위치의 점(제목에 주소): 두 점의 종이 위 거리
      const dots = images.filter((i) => i.title && decodeURIComponent(i.src).includes("r='4.5'")).map((i) => {
        const r = i.getBoundingClientRect();
        return { address: i.title, x: (r.left + r.width / 2) / preview, y: (r.top + r.height / 2) / preview };
      });
      const scaleEl = root.querySelector('[data-testid="print-scale"]');
      const bar = scaleEl ? { px: scaleEl.firstElementChild.offsetWidth, label: scaleEl.textContent } : null;
      return {
        zoom: { ratio: shrink ? 1 / Number(shrink) : 1, fill: Math.max((union.right - union.left) / holderBox.width, (union.bottom - union.top) / holderBox.height), inside: marks.every(inMap), dots, bar },
        keymap: small,
        qr: qr ? { mm: qrMm, cells: qrCells, module: qrMm / qrCells, inHeader: !!qr.closest("header") } : null,
        rows: rows.length,
        addresses: rows.slice(1).map((r) => r.children[1].textContent),
        numbers: images.filter((i) => i.src.startsWith("data:image/svg+xml")).map((i) => decodeURIComponent(i.src).match(/>(\d+)<\/text>/)?.[1]).filter(Boolean).length,
        tiles: images.filter((i) => /daumcdn|kakaocdn/.test(i.src) && i.complete && i.naturalWidth > 0).length,
        lines: [...map.querySelectorAll("svg path")].filter((p) => parseFloat(p.style.strokeWidth) >= 3).length,
        fits: table.bottom <= box.bottom + 1 && table.right <= box.right + 1 && footer.bottom <= box.bottom + 1,
        strip: strip
          ? {
              orders: [...strip.querySelectorAll("[data-order]")].map((t) => t.textContent),
              heights: strip.querySelectorAll("[data-height]").length,
              inside: strip.getBoundingClientRect().bottom <= footer.top + 1 && strip.getBoundingClientRect().top >= table.bottom - 1,
            }
          : null,
        rowHeights: Math.max(...rows.map((r) => r.getBoundingClientRect().height)) - Math.min(...rows.map((r) => r.getBoundingClientRect().height)),
      };
    });
    const pages = (pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;
    return { pages, paper, ...sheet };
  }
  for (const count of [1, 18, 30]) {
    const session = await open({ count });
    if (count === 1) await checkModal(session);
    const pageTitle = await session.page.title();
    await session.id("print").click();
    if (count === 18) await checkPaper(session);
    for (const orientation of ["landscape", "portrait"]) {
      const r = await print(session, orientation, `print-${count}`);
      const label = `[인쇄] ${count}곳 ${orientation === "landscape" ? "가로" : "세로"}`;
      run.check(r.pages === 1 && r.fits, `${label}: 한 장`, `PDF ${r.pages}쪽 · 표 ${r.rows}줄${r.fits ? "" : " · 표가 종이를 넘음"}`);
      run.check(r.rows === count + 1 && r.numbers === count && r.tiles > 0 && r.lines > 0, `${label}: 지도(바탕 · 선 · 번호)와 표`, `번호 ${r.numbers} · 타일 ${r.tiles} · 선 ${r.lines}`);
      // 주소가 하나뿐이면 머리로 올릴 공통 앞부분이 없다
      if (count > 1) run.check(r.addresses.every((a, i) => !a.startsWith("부산광역시") && new RegExp(`산 ${1001 + i}-${i + 1}(도보.*)?$`).test(a)), `${label}: 공통 앞부분은 머리에, 동 · 번지가 남음`, r.addresses[0]);
      run.check(r.paper, `${label}: 종이에 미리보기 배경이 남지 않음`);
      checkZoom(r.zoom, grid, label);
      // 1곳은 출발지가 2km만 떨어져도 필지에 맞춘 것이 4배 넘게 확대되어 작은 지도가 맞게 나온다
      if (count > 1) run.check(r.keymap === null, `${label}: 출발지가 가까우면 작은 지도 없음`);
      // 왕복이라 출발 · 필지 · 복귀
      const orders = ["출발", ...Array.from({ length: count }, (_, i) => String(i + 1)), "복귀"].join();
      run.check(r.strip && r.strip.inside && r.strip.orders.join() === orders && r.strip.heights === count + 2, `${label}: 아래의 고도 띠(표와 같은 번호, 점마다 해발)`, r.strip ? `번호 ${r.strip.orders.length} · 해발 ${r.strip.heights}${r.strip.inside ? "" : " · 띠가 표나 꼬리와 겹침"}` : "띠 없음");
      run.check(r.qr && r.qr.inHeader && r.qr.mm === 22 && r.qr.module >= 0.3, `${label}: 머리에 내비 목록 QR(22mm, 한 칸 0.3mm 이상)`, r.qr ? `${r.qr.mm}mm · ${r.qr.cells}칸 · 한 칸 ${r.qr.module.toFixed(2)}mm` : "QR 없음");
    }
    const named = await session.page.title(); // 브라우저는 PDF 파일 이름을 화면 제목에서 가져온다
    await session.id("print-close").click();
    await session.page.waitForTimeout(300);
    const restored = await session.page.title();
    run.check(/^실태조사_동선_\d{4}-\d{2}-\d{2}_자차$/.test(named) && restored === pageTitle, `[인쇄] ${count}곳: PDF 이름에 날짜 · 이동 수단, 닫으면 제목 복귀`, `열 때 "${named}" · 닫은 뒤 "${restored}"`);
    run.check(session.errors.length === 0 && (await session.id("print-sheet").count()) === 0, `[인쇄] ${count}곳: 닫기, 화면 오류 없음`, session.errors.join(" / "));
    await session.context.close();
  }
  // 걷는 거리는 지도가 아니라 순서표에 (플랜 24). 걸어 들어가는 필지 · 추정값 · 뺀 필지 설명이 함께 있어도 한 장이고 꼬리가 잘리지 않는다
  {
    const session = await open({ count: 30, roadEndAt: 3, estimate: true });
    const { page, id } = session;
    await page.getByRole("tab", { name: "순서표" }).click();
    await page.getByRole("checkbox", { name: `${long(30)} 조사 완료` }).check();
    await id("step-2").click();
    await id("route-submit").click();
    await id("route-total").waitFor();
    await id("print").click();
    for (const orientation of ["landscape", "portrait"]) {
      const r = await print(session, orientation, "print-walk");
      const label = `[인쇄] 걷는 거리 · 추정값 · 뺀 필지 ${orientation === "landscape" ? "가로" : "세로"}`;
      const seen = await page.evaluate(() => {
        const root = document.querySelector('[data-testid="print-sheet"]');
        const map = root.querySelector('[data-testid="print-map"]');
        const holder = root.querySelector('[data-testid="print-map-box"]');
        const preview = holder.getBoundingClientRect().width / holder.offsetWidth;
        const p = map.querySelector('[data-testid="parking"]');
        const [first] = root.querySelectorAll("footer p");
        return {
          walkText: /걸어서/.test(map.textContent),
          parking: p ? { text: p.textContent, width: p.getBoundingClientRect().width / preview } : null,
          tags: [...root.querySelectorAll('[data-testid="print-walk"]')].map((t) => t.textContent),
          heads: [...root.querySelectorAll("th")].map((t) => t.textContent),
          footer: first.textContent,
          cut: first.scrollWidth - first.clientWidth,
        };
      });
      run.check(r.pages === 1 && r.fits && r.rows === 30, `${label}: 한 장 (29곳)`, `PDF ${r.pages}쪽 · 표 ${r.rows}줄`);
      run.check(!seen.walkText && seen.parking?.text === "P" && Math.abs(seen.parking.width - 14) < 1.5, `${label}: 지도에는 "걸어서" 글 없이 14px P만`, `글 ${seen.walkText ? "있음" : "없음"} · P ${seen.parking ? `${seen.parking.width.toFixed(1)}px` : "없음"}`);
      run.check(seen.tags.join() === "도보 300m ▲12m", `${label}: 순서표의 그 필지에 도보 거리 · 오르막`, seen.tags.join() || "표시 없음");
      run.check(seen.heads.join() === "순번,지번 주소,도착,km,분,완료,메모", `${label}: 순서표의 열은 그대로`, seen.heads.join());
      run.check(seen.cut <= 1 && ["'도보': 차로 못 감(○m는 직선거리), 걷는 시간은 빠짐", "*: 추정값", "조사 완료로 뺀 필지 1곳"].every((t) => seen.footer.includes(t)), `${label}: 꼬리 첫 줄이 잘리지 않음`, `넘침 ${seen.cut}px · ${seen.footer}`);
      await page.locator('[data-testid="print-sheet"]').screenshot({ path: join(folder, `sheet-walk-${orientation}.png`) });
    }
    run.check(session.errors.length === 0, "[인쇄] 걷는 거리: 화면 오류 없음", session.errors.join(" / "));
    await session.context.close();
  }

  // 긴 대중교통 노선이 섞인 30곳, 휴대폰에서 연 미리보기도 한 장
  for (const [label, options] of [["30곳 대중교통", { count: 30, transit: true }], ["18곳 휴대폰", { count: 18, viewport: { width: 390, height: 844 } }]]) {
    const other = await open(options);
    await other.id("print").click();
    for (const orientation of ["landscape", "portrait"]) {
      const r = await print(other, orientation, `print-${options.transit ? "transit" : "mobile"}`);
      const name = `[인쇄] ${label} ${orientation === "landscape" ? "가로" : "세로"}`;
      run.check(r.pages === 1 && r.fits && r.rowHeights < 3 && r.numbers === options.count && r.tiles > 0, `${name}: 한 장, 줄 높이가 고르고 지도와 표`, `PDF ${r.pages}쪽 · 표 ${r.rows}줄 · 번호 ${r.numbers} · 줄 높이 차 ${r.rowHeights.toFixed(1)}px`);
      run.check(options.transit ? r.qr === null : r.qr !== null, `${name}: 내비 목록 QR은 자차만`, r.qr ? "QR 있음" : "QR 없음");
    }
    await other.page.screenshot({ path: join(folder, `preview-${options.transit ? "transit" : "mobile"}.png`) });
    if (options.viewport) await checkToolbar(other, folder);
    await other.context.close();
  }

  // 스카이뷰 인쇄 (플랜 24): 열면 지도, 고르면 사진 + 흰 막 50%, 작은 지도는 일반 지도, 다시 열면 지도
  {
    const session = await open({ count: 6, spread: (n) => (n === 0 ? { lat: 35.151, lng: 128.9 } : { lat: 35.15 + (n % 3) * 0.0015, lng: 129.04 + n * 0.0012 }) });
    const { page, id } = session;
    const seen = () => page.evaluate(() => {
      const root = document.querySelector('[data-testid="print-sheet"]');
      const tiles = (el) => [...(el?.querySelectorAll("img") ?? [])].filter((i) => /daumcdn|kakaocdn/.test(i.src) && i.complete && i.naturalWidth > 0).map((i) => i.src);
      const map = root.querySelector('[data-testid="print-map"]');
      const wash = [...map.querySelectorAll("svg path")].filter((p) => p.style.fill === "rgb(255, 255, 255)" && p.style.fillOpacity === "0.5");
      const keymap = root.querySelector('[data-testid="print-keymap"]');
      return {
        pressed: ["print-road", "print-sky"].map((n) => document.querySelector(`[data-testid="${n}"]`).getAttribute("aria-pressed")).join(),
        sky: tiles(map).filter((u) => /skyview/i.test(u)).length,
        wash: wash.length,
        lines: [...map.querySelectorAll("svg path")].filter((p) => parseFloat(p.style.strokeWidth) >= 2).length,
        keymapSky: keymap ? tiles(keymap).filter((u) => /skyview|hybrid/i.test(u)).length : -1,
        keymapTiles: tiles(keymap).length,
      };
    });
    const ready = async () => {
      await id("print-run").and(page.locator(":enabled")).waitFor();
      await page.waitForTimeout(1200);
    };
    await id("print").click();
    await ready();
    const first = await seen();
    run.check(first.pressed === "true,false" && first.sky === 0 && first.wash === 0, "[인쇄] 스카이뷰: 열면 [지도]", `눌림 ${first.pressed} · 사진 타일 ${first.sky} · 흰 막 ${first.wash}`);
    await id("print-sky").click();
    const busy = await id("print-run").isDisabled();
    await ready();
    const sky = await seen();
    run.check(busy && sky.pressed === "false,true" && sky.sky > 0 && sky.wash === 1 && sky.lines > 0, "[인쇄] 스카이뷰: 고르면 사진을 다 받은 뒤 인쇄, 흰 막 50% 위에 경로", `누른 직후 인쇄 ${busy ? "꺼짐" : "켜짐"} · 사진 타일 ${sky.sky} · 흰 막 ${sky.wash} · 선 ${sky.lines}`);
    run.check(sky.keymapSky === 0 && sky.keymapTiles > 0, "[인쇄] 스카이뷰: 작은 지도는 일반 지도", `작은 지도 타일 ${sky.keymapTiles} · 사진 ${sky.keymapSky}`);
    for (const orientation of ["landscape", "portrait"]) {
      await id(`print-${orientation}`).click();
      await ready();
      const now = await seen();
      const pdf = await page.pdf({ path: join(folder, `print-sky-${orientation}.pdf`), preferCSSPageSize: true, printBackground: true });
      const pages = (pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;
      run.check(now.pressed === "false,true" && now.sky > 0 && now.wash === 1 && pages === 1, `[인쇄] 스카이뷰 ${orientation === "landscape" ? "가로" : "세로"}: 방향을 바꿔도 남고 한 장`, `눌림 ${now.pressed} · 사진 ${now.sky} · PDF ${pages}쪽`);
      await page.locator('[data-testid="print-sheet"]').screenshot({ path: join(folder, `sheet-sky-${orientation}.png`) });
    }
    await id("print-close").click();
    await id("print").click();
    await ready();
    const again = await seen();
    run.check(again.pressed === "true,false" && again.sky === 0 && again.wash === 0, "[인쇄] 스카이뷰: 닫았다 열면 [지도]", `눌림 ${again.pressed} · 사진 ${again.sky}`);
    run.check(session.errors.length === 0, "[인쇄] 스카이뷰: 화면 오류 없음", session.errors.join(" / "));
    await session.context.close();
  }

  // 출발지가 먼 동선 (플랜 20): 서쪽 20km의 출발지, 필지는 700m 안에 몰려 있다. 큰 지도는 필지에 맞추고 작은 지도를 넣는다
  const farFrom = (origin) => (n) => (n === 0 ? origin : { lat: 35.15 + (n % 6) * 0.0012, lng: 129.04 + Math.floor((n - 1) / 6) * 0.0016 });
  for (const [name, count, origin, wide] of [["동서", 30, { lat: 35.151, lng: 128.82 }, true], ["남북", 18, { lat: 34.95, lng: 129.043 }, false], ["1곳", 1, { lat: 35.02, lng: 128.9 }, null]]) {
    const session = await open({ count, spread: farFrom(origin) });
    await session.id("print").click();
    for (const orientation of ["landscape", "portrait"]) {
      const r = await print(session, orientation, `print-far-${count}`);
      const label = `[인쇄] 먼 출발지(${name} ${count}곳) ${orientation === "landscape" ? "가로" : "세로"}`;
      run.check(r.pages === 1 && r.fits && r.numbers === count && r.tiles > 0, `${label}: 한 장, 지도(바탕 · 번호)와 표`, `PDF ${r.pages}쪽 · 번호 ${r.numbers}`);
      checkZoom(r.zoom, farFrom(origin), label);
      const k = r.keymap;
      run.check(k && k.corner && k.tiles > 0 && k.paths >= 3 && k.footer && (wide === null || (wide ? k.ratio > 1.3 : k.ratio < 0.8)), `${label}: 왼쪽 위의 작은 지도(바탕 · 경로 · 네모, 경로를 따른 모양), 꼬리의 안내`, k ? `가로:세로 ${k.ratio.toFixed(2)} · 타일 ${k.tiles} · 선 ${k.paths} · 축척 ${k.scale}` : "작은 지도 없음");
      run.check(k && k.covered === 0, `${label}: 번호 · 점이 작은 지도에 가리지 않음`, k ? `가린 것 ${k.covered}` : "");
      run.check(k && k.sign === true, `${label}: '출발지' 표시가 지도 안에, 작은 지도 · 번호와 겹치지 않음`, k ? String(k.sign) : "");
      run.check(k && k.signText === "출발지", `${label}: 표시의 글자는 "출발지"`, k ? k.signText : "");
      run.check(k && k.title === "전체 동선" && k.tags === "큰 지도,출발지" && k.found.every(Boolean) && k.clear, `${label}: 작은 지도의 이름표 "큰 지도" · "출발지"가 네모 · 출발지 · 로고와 겹치지 않음`, k ? `제목 ${k.title} · 이름표 ${k.tags} · 네모/출발지/로고 ${k.found.join("/")} · ${k.clear ? "겹침 없음" : "겹침"}` : "작은 지도 없음");
      await session.page.locator('[data-testid="print-sheet"]').screenshot({ path: join(folder, `sheet-far-${count}-${orientation}.png`) });
    }
    run.check(session.errors.length === 0, `[인쇄] 먼 출발지(${name}): 화면 오류 없음`, session.errors.join(" / "));
    await session.context.close();
  }

  // 두 날로 나눈 동선: 고른 날만
  const session = await open({ count: 20, split: true });
  for (const [day, rows] of [[1, 18], [2, 2]]) {
    await session.page.getByRole("tab", { name: new RegExp(`${day}일차`) }).click();
    await session.id("print").click();
    for (const orientation of ["landscape", "portrait"]) {
      const r = await print(session, orientation, `print-day${day}`);
      run.check(r.pages === 1 && r.rows === rows + 1 && r.numbers === rows, `[인쇄] ${day}일차 ${orientation === "landscape" ? "가로" : "세로"}: 그날의 표와 지도 번호만, 한 장`, `PDF ${r.pages}쪽 · 표 ${r.rows}줄 · 번호 ${r.numbers}`);
    }
    await session.id("print-close").click();
  }
  await session.context.close();
}

/** 인쇄 지도의 겹친 경로(플랜 26): 화면과 같은 규칙을 70% 크기로. 지도를 확대해 줄이므로 종이의 px로 잰다. 작은 지도에는 쓰지 않는다 (가짜 응답) */
async function checkPrintLanes(browser, folder) {
  async function each(options, look) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: "ko-KR" });
    const page = await context.newPage();
    page.setDefaultTimeout(WAIT_MS);
    const id = (name) => page.getByTestId(name);
    try {
      await makeDays(page, { split: false, ...options });
      await id("print").click();
      for (const [which, name] of [["print-road", "지도"], ["print-sky", "스카이뷰"]]) {
        for (const orientation of ["landscape", "portrait"]) {
          await id(`print-${orientation}`).click();
          await id(which).click();
          await id("print-run").and(page.locator(":enabled")).waitFor();
          await page.waitForTimeout(800);
          const shrink = await id("print-map").evaluate((el) => Number(/scale\(([\d.]+)\)/.exec(el.style.transform)?.[1] ?? 1));
          await look({ id, shrink, label: `[인쇄] ${name} ${orientation === "landscape" ? "가로" : "세로"}`, file: `${which}-${orientation}`, ...(await drawnLanes(id("print-map"))) });
        }
      }
    } finally {
      await context.close();
    }
  }
  await Promise.all([
    // 한 곳에 갔다가 같은 길로 되돌아온다
    each({ count: 1, spread: (n) => ({ lat: 35.15, lng: 129.04 + n * 0.04 }) }, async ({ id, shrink, label, file, legs, shadows }) => {
      const { gap, joint } = laneGap(legs);
      run.check(legs.length === 2 && Math.abs(gap * shrink - 7) < 1, `${label}: 오가는 길이 종이에서 7px 떨어진 두 줄`, `${(gap * shrink).toFixed(1)}px`);
      run.check(joint * shrink < 1 && shadows === 0, `${label}: 필지에서 이어지고, 나란한 길에는 그림자가 없음`, `${(joint * shrink).toFixed(1)}px · 그림자 ${shadows}곳`);
      await id("print-map-box").screenshot({ path: join(folder, `lanes-${file}.png`) });
    }),
    // 엇갈리는 동선. 출발지가 멀어 작은 지도도 나온다
    each({ count: 18, spread: (n) => (n === 0 ? { lat: 35.151, lng: 128.82 } : { lat: 35.15 + (n % 6) * 0.0012, lng: 129.04 + Math.floor((n - 1) / 6) * 0.0016 }) }, async ({ id, label, file, shadows, over }) => {
      run.check(shadows > 0 && over === shadows, `${label}: 엇갈리는 곳에 그림자, 위로 가는 선이 그 위에`, `그림자 ${shadows}곳 · 덧그린 선 ${over}`);
      const small = await id("print-keymap").evaluate((el) => {
        const strokes = [...el.querySelectorAll("svg path")].map((p) => p.style.stroke);
        return { lines: strokes.filter((c) => c === "rgb(37, 99, 235)").length, shadows: strokes.filter((c) => c === "rgb(11, 27, 58)").length };
      });
      run.check(small.lines > 0 && small.shadows === 0, `${label}: 작은 지도에는 그림자가 없음`, `선 ${small.lines} · 그림자 ${small.shadows}`);
      await id("print-map-box").screenshot({ path: join(folder, `lanes-cross-${file}.png`) });
    }),
  ]);
}

/** 미리보기는 실제 인쇄물처럼 A4 종이와 8mm 여백을 보여 주고, 인쇄할 때는 여백을 두 번 넣지 않는다 */
async function checkPaper({ page, id }) {
  const read = () => page.evaluate(() => {
    const frame = document.querySelector(".print-frame").getBoundingClientRect();
    const sheet = document.querySelector('[data-testid="print-sheet"]').getBoundingClientRect();
    return {
      ratio: frame.width / frame.height,
      left: (sheet.left - frame.left) / frame.width,
      right: (frame.right - sheet.right) / frame.width,
      top: (sheet.top - frame.top) / frame.height,
      bottom: (frame.bottom - sheet.bottom) / frame.height,
      x: sheet.left,
      y: sheet.top,
    };
  });
  for (const [orientation, w, h] of [["landscape", 297, 210], ["portrait", 210, 297]]) {
    await id(`print-${orientation}`).click();
    await page.waitForTimeout(300);
    const m = await read();
    const near = (value, mm) => Math.abs(value - mm) < 0.004;
    // 아래는 둘째 장이 생기지 않게 1mm를 덜 쓴다
    const margins = near(m.left, 8 / w) && near(m.right, 8 / w) && near(m.top, 8 / h) && m.bottom * h > 7.5 && m.bottom * h < 9.5;
    const name = `[인쇄] 미리보기 ${orientation === "landscape" ? "가로" : "세로"}`;
    run.check(Math.abs(m.ratio - w / h) < 0.01 && margins, `${name}: A4 종이와 8mm 여백`, `종이 비율 ${m.ratio.toFixed(3)} (A4 ${(w / h).toFixed(3)}) · 여백 좌 ${(m.left * w).toFixed(1)} 우 ${(m.right * w).toFixed(1)} 위 ${(m.top * h).toFixed(1)} 아래 ${(m.bottom * h).toFixed(1)}mm`);
    await page.emulateMedia({ media: "print" });
    const printed = await read();
    await page.emulateMedia({ media: null });
    run.check(Math.abs(printed.x) < 1 && Math.abs(printed.y) < 1, `${name}: 인쇄할 때는 여백을 두 번 넣지 않음`, `종이 시작 ${printed.x.toFixed(1)}, ${printed.y.toFixed(1)}px`);
  }
  await id("print-landscape").click();
}

/** 휴대폰 폭의 미리보기: 지도를 준비하는 동안에도 위의 단추 줄은 한 줄이고 크기 · 자리가 같다 */
async function checkToolbar({ page, id }, folder) {
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 800 });
    const read = () => page.evaluate(() => {
      const buttons = ["print-landscape", "print-portrait", "print-run", "print-close", "print-road", "print-sky"].map((name) => document.querySelector(`[data-testid="${name}"]`));
      const boxes = buttons.map((b) => b.getBoundingClientRect());
      return {
        busy: buttons[2].disabled,
        height: buttons[0].parentElement.getBoundingClientRect().height,
        // 줄 수는 단추의 세로 가운데로 센다 (지도 종류 묶음은 테두리 안에 있어 윗변이 1px 낮다)
        rows: boxes.reduce((mids, b) => (mids.some((m) => Math.abs(m - (b.top + b.bottom) / 2) <= 3) ? mids : [...mids, (b.top + b.bottom) / 2]), []).length,
        inside: boxes.every((b) => b.right <= innerWidth + 0.5 && b.left >= -0.5) && buttons.every((b) => b.scrollWidth <= b.clientWidth + 1 && b.getBoundingClientRect().height < 60),
        boxes: boxes.map((b) => [b.left, b.top, b.width, b.height].map(Math.round).join()).join(" / "),
      };
    });
    await id("print-portrait").click();
    await id("print-run").and(page.locator(":enabled")).waitFor();
    await id("print-landscape").click(); // 방향을 바꾸면 지도를 다시 준비한다
    const busy = await read();
    if (width === 390) await page.screenshot({ path: join(folder, "preview-busy.png") });
    await id("print-run").and(page.locator(":enabled")).waitFor();
    const done = await read();
    run.check(busy.busy && !done.busy && busy.rows === 1 && done.rows === 1 && busy.inside && done.inside && busy.boxes === done.boxes && busy.height === done.height, `[인쇄] ${width}px: 준비 중에도 단추 줄이 그대로`, `준비 중 ${busy.rows}줄 ${busy.height}px · 준비 뒤 ${done.rows}줄 ${done.height}px${busy.boxes === done.boxes ? "" : ` · 단추 ${busy.boxes} → ${done.boxes}`}${done.inside ? "" : " · 화면 밖"}`);
  }
}

/** 휴대폰의 순서표 탭: 안쪽 스크롤 없이 목록이 끝까지 펼쳐지고 페이지가 스크롤한다. 지도 크기는 그대로다 */
async function checkTable(browser, folder) {
  const context = await browser.newContext({ ...devices["Pixel 7"], locale: "ko-KR" });
  const page = await context.newPage();
  page.setDefaultTimeout(WAIT_MS);
  await makeDays(page, { count: 20, split: false });
  const id = (name) => page.getByTestId(name);
  const mapHeight = () => id("map-box").evaluate((el) => el.clientHeight);
  const before = await mapHeight();
  await id("tab-table").click();
  const read = () => page.evaluate(() => {
    const section = document.querySelector('[data-testid="result"]');
    const rows = section.querySelectorAll('[data-testid="route-row"]');
    return {
      hidden: section.scrollHeight - section.clientHeight,
      lastRow: rows[rows.length - 1].getBoundingClientRect().bottom,
      end: section.getBoundingClientRect().bottom,
      panel: document.querySelector('[data-testid="panel"]').getBoundingClientRect().top,
      rows: rows.length,
      sideways: document.documentElement.scrollWidth - innerWidth,
    };
  });
  const table = await read();
  run.check(table.sideways <= 1, "[휴대폰] 순서표: 화면이 옆으로 밀리지 않음 (넓은 표는 칸 안에서)", `${table.sideways}px`);
  run.check(table.hidden <= 1 && table.lastRow <= table.end + 1 && table.panel >= table.end - 1, "[휴대폰] 순서표: 안쪽 스크롤 없이 끝까지, 패널은 그 아래", `가려진 높이 ${table.hidden}px · ${table.rows}줄 · 표 끝 ${Math.round(table.end)} · 패널 ${Math.round(table.panel)}`);
  const during = await mapHeight();
  await page.screenshot({ path: join(folder, "table-long-mobile.png"), fullPage: true });
  // 긴 목록의 가운데에서 순서를 바꿔도 되돌리기 알림이 화면에 보인다
  const row = id("route-row").nth(6);
  await row.scrollIntoViewIfNeeded();
  await row.locator("button:enabled").first().click();
  await id("undo-toast").waitFor();
  const toast = await id("undo-toast").boundingBox();
  const screen = page.viewportSize();
  run.check(toast.y >= 0 && toast.y + toast.height <= screen.height, "[휴대폰] 순서표: 되돌리기 알림이 화면 안", `알림 ${Math.round(toast.y)}~${Math.round(toast.y + toast.height)} · 화면 ${screen.height}`);
  // 아래로 내려가도 탭 줄은 화면 위에 남고, 거기서 [지도]를 누르면 지도가 보이게 맨 위로 간다
  const tabAt = () => page.evaluate(() => {
    const tab = document.querySelector('[data-testid="tab-map"]');
    const r = tab.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), onTop: tab.contains(hit), scrolled: Math.round(scrollY) };
  });
  const places = [];
  for (const at of [0.4, 1]) {
    await page.evaluate((k) => scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * k), at);
    await page.waitForTimeout(200);
    places.push(await tabAt());
  }
  run.check(places.every((p) => p.scrolled > 0 && p.top >= 0 && p.bottom <= 60 && p.onTop), "[휴대폰] 순서표: 내려가도 탭 줄은 화면 위에 남음 (표 아래 설정 요약까지)", places.map((p) => `내린 ${p.scrolled}px → 탭 ${p.top}~${p.bottom}${p.onTop ? "" : " 가림"}`).join(" · "));
  await id("tab-map").click({ timeout: 5000 });
  await page.waitForTimeout(300);
  const box = await id("map-box").boundingBox();
  const scrolled = await page.evaluate(() => Math.round(scrollY));
  run.check(scrolled === 0 && box.y >= 0 && box.y + box.height <= screen.height, "[휴대폰] 순서표: 아래에서 [지도]를 누르면 지도가 보임", `내린 ${scrolled}px · 지도 ${Math.round(box.y)}~${Math.round(box.y + box.height)}`);
  const after = await mapHeight();
  run.check(during === before && after === before, "[휴대폰] 순서표: 지도 크기는 그대로", `${before} → ${during} → ${after}px`);
  await context.close();
}

/** 인쇄 미리보기는 모달이다: 열면 포커스가 안으로 오고, Tab으로 뒤 화면에 가지 않으며, 닫으면 [인쇄용 화면] 단추로 돌아온다 */
async function checkModal({ page, id }) {
  const where = () => page.evaluate(() => {
    const a = document.activeElement;
    return a?.closest(".print-preview") ? "미리보기" : a?.closest(".print-root") ? `뒤 화면(${a.textContent.trim().slice(0, 12) || a.tagName})` : "그 밖";
  });
  const focused = () => page.evaluate(() => document.activeElement?.dataset?.testid ?? document.activeElement?.tagName);
  await id("print").click();
  await id("print-run").and(page.locator(":enabled")).waitFor();
  const modal = await page.locator(".print-preview").getAttribute("aria-modal");
  const first = await where();
  run.check(modal === "true" && first === "미리보기", "[인쇄] 미리보기는 모달이고 열면 포커스가 안으로 옴", `aria-modal ${modal} · 포커스 ${first}`);
  const places = [];
  for (const key of ["Tab", "Shift+Tab"]) {
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press(key);
      places.push(await where());
    }
  }
  const behind = places.filter((p) => p.startsWith("뒤 화면"));
  run.check(behind.length === 0 && places.includes("미리보기"), "[인쇄] Tab으로 뒤 화면에 가지 않음", behind.length ? `${behind.length}번 · ${behind[0]}` : "0번");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  const escaped = (await id("print-sheet").count()) === 0;
  run.check(escaped && (await focused()) === "print", "[인쇄] Esc로 닫으면 [인쇄용 화면] 단추로 돌아옴", `닫힘 ${escaped} · 포커스 ${await focused()}`);
  if (!escaped) await id("print-close").click();
  await id("print").click();
  await id("print-close").click();
  await page.waitForTimeout(300);
  await page.keyboard.press("Tab");
  const after = await where();
  run.check(after.startsWith("뒤 화면"), "[인쇄] 닫은 뒤에는 화면을 다시 키보드로 쓸 수 있음", after);
}

// 휴대폰 내비 목록(/go)의 확인용 링크. lib/core/navLink.ts의 encodeNavDay로 만든 v1 링크다(주소는 가짜 '확인용 지점')
// 2일차/3일 · 2099-01-05 · 4곳: 1 차로, 2 걸어서(차 세우는 곳 300m), 3 걸어서(차 세우는 곳 모름), 4 차로
const GO_NAMED = "v1.20990105.2.3.67aA7IKwIO2ZleyduOq1rCDtmZXsnbjrj5k.7ZmV7J247JqpIOyngOygkCAx.23c6w.7oksg..7ZmV7J247JqpIOyngOygkCAy.jg.m8.-5k_-5k_8c.7ZmV7J247JqpIOyngOygkCAz.jg.m8.w.7ZmV7J247JqpIOyngOygkCA0.jg.m8.";
// 같은 4곳을 종이 QR처럼 주소 없이, 지난 날짜(2026-12-01) 하루 동선으로
const GO_PAPER = "v1.20261201.1.1...23c6w.7oksg...jg.m8.-5k_-5k_8c..jg.m8.w..jg.m8.";

/** 결과 화면의 [내비로 보내기]: PC는 QR · 링크 복사 창, 휴대폰은 새 탭으로 목록. 자차만. 길찾기 응답은 가짜(makeDays) */
async function checkNavSend(browser, folder) {
  // PC: 나눈 동선의 1일차를 보낸다. 창 · QR · 링크 복사 · Esc · 링크로 연 목록이 창과 같은지
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: "ko-KR", timezoneId: "Asia/Seoul" });
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: base });
    const page = await context.newPage();
    page.setDefaultTimeout(WAIT_MS);
    const id = (name) => page.getByTestId(name);
    await makeDays(page, { count: 20, split: true, roadEndAt: 3 });
    await id("nav-send").click();
    await id("nav-send-dialog").waitFor();
    const subtitle = await id("nav-send-dialog").locator("p").first().textContent();
    const link = await id("nav-send-link").inputValue();
    const focusIn = await page.evaluate(() => !!document.activeElement?.closest('[data-testid="nav-send-dialog"]'));
    run.check(subtitle.includes("1일차") && subtitle.includes("지금 고른 날") && link.startsWith(`${base}/go#v1.`) && (await id("nav-send-qr").count()) === 1 && focusIn, "[내비로 보내기] PC: 창에 고른 날 · QR · 링크, 포커스는 창 안", `${subtitle} · ${link.length}자`);
    await page.screenshot({ path: join(folder, "nav-send-pc.png") });
    await id("nav-send-copy").click();
    await page.getByText("복사했어요").waitFor({ timeout: 5000 }).catch(() => {});
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    run.check(copied === link, "[내비로 보내기] PC: [링크 복사]로 링크가 복사됨", copied === link ? "같음" : `다름(${copied.slice(0, 30)})`);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
    const back = await page.evaluate(() => document.activeElement?.dataset?.testid);
    run.check((await id("nav-send-dialog").count()) === 0 && back === "nav-send", "[내비로 보내기] PC: Esc로 닫으면 단추로 돌아옴", `포커스 ${back}`);
    // 같은 브라우저에서 링크를 열면(입장해 있음) 창에 적힌 곳 수 · 걸어 들어가는 곳 수와 같은 목록
    const count = Number(subtitle.match(/자차 (\d+)곳/)?.[1]);
    const go = await context.newPage();
    await go.goto(link);
    await go.getByTestId("go-title").waitFor();
    const rows = await go.getByTestId("go-row").allTextContents();
    const walkRows = rows.filter((r) => r.includes("차 세우는 곳")).length;
    // 창은 닫혔으니 다시 열어 걸어 들어가는 곳 수를 읽는다
    await id("nav-send").click();
    const steps = await id("nav-send-dialog").locator("ol").textContent();
    const walkInDialog = Number(steps.match(/걸어 들어가는 필지 (\d+)곳/)?.[1] ?? 0);
    run.check(rows.length === count && walkRows === walkInDialog, "[내비로 보내기] PC: 링크로 연 목록이 창과 같음 (곳 수 · 걸어 들어가는 곳)", `목록 ${rows.length}곳 · 걷는 곳 ${walkRows} / 창 ${count}곳 · 걷는 곳 ${walkInDialog}`);
    await id("nav-send-close").click();
    await context.close();
  }

  // 휴대폰: 창 없이 새 탭으로 목록이 열린다. 탭 줄은 한 줄에 화면 안
  {
    const context = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 390, height: 844 }, locale: "ko-KR", timezoneId: "Asia/Seoul" });
    const page = await context.newPage();
    page.setDefaultTimeout(WAIT_MS);
    const id = (name) => page.getByTestId(name);
    await makeDays(page, { count: 6, split: false, roadEndAt: 3 });
    for (const width of [390, 360]) {
      await page.setViewportSize({ width, height: 844 });
      const bar = await page.evaluate(() => {
        const names = ["tab-map", "tab-table", "nav-send", "print"];
        const boxes = names.map((n) => document.querySelector(`[data-testid="${n}"]`)?.getBoundingClientRect());
        const excel = document.querySelector('[data-testid="export-excel"]')?.getBoundingClientRect();
        const all = [...boxes, excel].filter(Boolean);
        // 탭(56px)과 단추(44px)는 높이가 달라 가운데 높이로 한 줄인지 본다
        return { found: all.length, rows: new Set(all.map((b) => Math.round(b.top + b.height / 2))).size, inside: all.every((b) => b.left >= -0.5 && b.right <= innerWidth + 0.5), sideways: document.documentElement.scrollWidth - innerWidth };
      });
      run.check(bar.found === 5 && bar.rows === 1 && bar.inside && bar.sideways <= 1, `[내비로 보내기] 휴대폰 ${width}px: 탭 줄이 한 줄에 화면 안`, `${bar.found}개 · ${bar.rows}줄${bar.inside ? "" : " · 화면 밖"} · 옆으로 ${bar.sideways}px`);
      if (width === 390) await page.screenshot({ path: join(folder, "nav-send-mobile.png") });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    const [tab] = await Promise.all([context.waitForEvent("page"), id("nav-send").click()]);
    await tab.getByTestId("go-title").waitFor();
    const rows = await tab.getByTestId("go-row").count();
    run.check(new URL(tab.url()).pathname === "/go" && rows === 6 && (await id("nav-send-dialog").count()) === 0, "[내비로 보내기] 휴대폰: 창 없이 새 탭으로 목록 (6곳)", `${new URL(tab.url()).pathname} · ${rows}곳`);
    await tab.screenshot({ path: join(folder, "nav-send-mobile-go.png") });
    await context.close();
  }

  // 대중교통 결과에는 [내비로 보내기]가 없다
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: "ko-KR", timezoneId: "Asia/Seoul" });
    const page = await context.newPage();
    page.setDefaultTimeout(WAIT_MS);
    await makeDays(page, { count: 4, split: false, transit: true });
    run.check((await page.getByTestId("nav-send").count()) === 0, "[내비로 보내기] 대중교통 결과에는 없음");
    await context.close();
  }
}

/** 휴대폰 내비 목록 /go: 입장 뒤 돌아오기 · 앱 고르기와 기억 · 네이버 지도 주소 · 보낸 표시 · PC 안내 · 깨진 링크 · 종이 링크 */
async function checkGo(browser, folder) {
  const open = async (device, hash, { login = true } = {}) => {
    const context = await browser.newContext({ ...device, locale: "ko-KR", timezoneId: "Asia/Seoul" });
    const page = await context.newPage();
    page.setDefaultTimeout(WAIT_MS);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${base}/go#${hash}`);
    if (login && new URL(page.url()).pathname === "/login") {
      await page.getByTestId("access-code").fill(run.accessCode);
      await page.getByTestId("login-submit").click();
      await page.waitForURL((u) => u.pathname === "/go");
    }
    return { context, page, id: (name) => page.getByTestId(name), errors };
  };
  const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

  // 1. 쿠키 없이 링크를 열면 입장 화면을 거쳐 같은 목록으로 돌아온다 (# 뒤가 남는다)
  {
    const { context, page, id } = await open(devices["Pixel 7"], GO_NAMED, { login: false });
    const at = new URL(page.url());
    run.check(at.pathname === "/login" && at.searchParams.get("next") === "/go", "[내비 목록] 쿠키 없이 열면 입장 화면 (돌아올 곳 /go)", at.pathname + at.search);
    await id("access-code").fill(run.accessCode);
    await id("login-submit").click();
    await id("go-title").waitFor();
    const back = new URL(page.url());
    run.check(back.pathname === "/go" && back.hash === `#${GO_NAMED}`, "[내비 목록] 입장하면 같은 링크의 목록으로 돌아옴", `${back.pathname} · # 뒤 ${back.hash === `#${GO_NAMED}` ? "그대로" : "달라짐"}`);
    await context.close();
  }

  // 2. 안드로이드: 목록 · 앱 고르기 · 네이버 지도(intent 주소) · 보낸 표시 · 새로 고쳐도 앱 기억
  {
    const { context, page, id, errors } = await open(devices["Pixel 7"], GO_NAMED);
    await id("go-title").waitFor();
    const title = await id("go-title").textContent();
    const rows = await id("go-row").allTextContents();
    run.check(title.includes("2일차") && rows.length === 4, "[내비 목록] 안드로이드: 제목과 4곳", `${title} · ${rows.length}곳`);
    const where = await id("logo").evaluateAll((els) => els.map((el) => `${el.closest("main")?.querySelector("[data-testid=go-title]") ? "go" : "다른 화면"}`));
    const mine = page.locator("main", { has: id("go-title") }).getByTestId("logo");
    const logo = { count: await mine.count(), visible: await mine.first().isVisible(), sideways: await sideways(page), where: where.join(",") };
    run.check(logo.count === 1 && logo.visible && logo.sideways <= 1, "[내비 목록] 머리 제목 옆에 로고 (옆으로 넘치지 않음)", JSON.stringify(logo));
    run.check(rows[1].includes("P") && rows[1].includes("300m") && rows[2].includes("못 찾았어요") && !rows[0].includes("P"), "[내비 목록] 걸어가는 필지는 P · 차 세우는 곳", rows.map((r, i) => `${i + 1}: ${r.replace(/\s+/g, " ").slice(0, 40)}`).join(" | "));
    run.check((await id("go-app-kakao").getAttribute("aria-pressed")) === "true", "[내비 목록] 처음 앱은 카카오내비");
    run.check((await id("go-naver-note").count()) === 0, "[내비 목록] 카카오내비를 골랐을 때는 네이버 [안내 시작] 안내가 없음");
    run.check((await id("go-past").count()) === 0, "[내비 목록] 앞날 동선에는 지난 날짜 알림이 없음");
    await page.screenshot({ path: join(folder, "go-android-kakao.png"), fullPage: true });
    await id("go-app-naver").click();
    const naverNote = await id("go-naver-note").textContent().catch(() => "");
    run.check(naverNote?.includes("[안내 시작]") && naverNote.includes("경로를 보여 준 뒤"), "[내비 목록] 네이버 지도를 고르면 [안내 시작] 안내가 보임", naverNote);
    await id("go-app-kakao").click();
    run.check((await id("go-naver-note").count()) === 0, "[내비 목록] 다시 카카오내비를 고르면 안내가 사라짐");
    await id("go-app-naver").click();
    const href = await id("go-navi").nth(1).getAttribute("href");
    run.check(href?.startsWith("intent://navigation?") && href.includes("package=com.nhn.android.nmap") && href.includes("dlat=35.155"), "[내비 목록] 안드로이드 네이버 지도: intent 주소 · 차 세우는 곳 좌표", href?.slice(0, 60));
    // 앱이 없는 확인용 브라우저라 열리지는 않는다. 누른 뒤 보낸 표시와 다음 단추만 본다
    await id("go-next").click();
    await page.waitForTimeout(300);
    const next = await id("go-next").textContent();
    const first = await id("go-row").first().textContent();
    run.check(next.includes("2번") && first.includes("보냄"), "[내비 목록] 누르면 보냄 표시 · 다음 단추가 2번으로", `${next.replace(/\s+/g, " ")} · 1번 ${first.includes("보냄") ? "보냄" : "그대로"}`);
    await page.screenshot({ path: join(folder, "go-android-naver.png"), fullPage: true });
    await page.reload();
    await id("go-title").waitFor();
    run.check((await id("go-app-naver").getAttribute("aria-pressed")) === "true", "[내비 목록] 새로 고쳐도 고른 앱(네이버 지도)을 기억");
    run.check((await sideways(page)) <= 1, "[내비 목록] 휴대폰: 화면이 옆으로 밀리지 않음", `${await sideways(page)}px`);
    run.check(errors.length === 0, "[내비 목록] 화면 오류 없음", errors.join(" · "));
    await context.close();
  }

  // 2-1. 순서를 건너뛰어 보내면 실제로 보낸 필지만 '보냄', 다음은 마지막으로 보낸 필지의 다음 (PR #28 리뷰)
  {
    const { context, page, id } = await open(devices["Pixel 7"], GO_NAMED);
    await id("go-title").waitFor();
    await id("go-app-naver").click(); // 확인용 브라우저에는 앱이 없어 눌러도 그 자리에 남는다
    await id("go-navi").nth(2).click();
    await page.waitForTimeout(300);
    const sent = (await id("go-row").allTextContents()).map((r) => r.includes("보냄"));
    const next = (await id("go-next").textContent()).replace(/\s+/g, " ");
    run.check(sent.join() === "false,false,true,false" && next.includes("4번"), "[내비 목록] 3번을 먼저 보내면 3번만 '보냄', 다음은 4번", `보냄 ${sent.map((s, i) => (s ? i + 1 : "")).filter(Boolean).join(",") || "없음"} · ${next}`);
    await context.close();
  }

  // 3. 아이폰: 네이버 지도는 nmap 주소, 누른 뒤에 '앱 설치하기' 안내
  {
    const { context, id } = await open(devices["iPhone 13"], GO_NAMED);
    await id("go-title").waitFor();
    await id("go-app-naver").click();
    const href = await id("go-navi").first().getAttribute("href");
    run.check(href?.startsWith("nmap://navigation?") && href.includes("appname="), "[내비 목록] 아이폰 네이버 지도: nmap 주소", href?.slice(0, 50));
    run.check((await id("go-guide").getAttribute("href")) === "/guide#field-navi" && (await id("go-guide").getAttribute("target")) === "_blank", "[내비 목록] 사용법의 내비 장으로 가는 한 줄(새 탭)");
    run.check((await id("go-store").count()) === 0, "[내비 목록] 아이폰: 누르기 전에는 설치 안내가 없음");
    await id("go-navi").first().click();
    await id("go-store").waitFor({ timeout: 5000 });
    run.check((await id("go-store").locator("a").getAttribute("href"))?.includes("apps.apple.com"), "[내비 목록] 아이폰: 누른 뒤 '앱 설치하기' 안내");
    await context.close();
  }

  // 4. PC: 길안내 단추 대신 '휴대폰에서 열어 주세요'와 QR
  {
    const { context, page, id } = await open({ viewport: { width: 1440, height: 1000 } }, GO_NAMED);
    await id("go-title").waitFor();
    run.check((await id("go-pc").count()) === 1 && (await id("go-pc").locator("svg").count()) === 1 && (await id("go-navi").count()) === 0, "[내비 목록] PC: 휴대폰에서 열라는 안내와 QR, 길안내 단추 없음");
    await page.screenshot({ path: join(folder, "go-pc.png"), fullPage: true });
    // 깨진 링크 · 모르는 판
    for (const [hash, label] of [[GO_NAMED.slice(0, 40), "잘린 링크"], [GO_NAMED.replace("v1.", "v9."), "모르는 판"]]) {
      await page.goto(`${base}/go#${hash}`);
      await page.reload();
      await id("go-error").waitFor({ timeout: 5000 }).catch(() => {});
      run.check((await id("go-error").count()) === 1, `[내비 목록] ${label}: '동선을 읽지 못했어요'`);
    }
    await context.close();
  }

  // 5. 종이 링크(주소 없음, 지난 날짜): '○번'으로 보이고 종이 순서표를 보라고 안내, 지난 날짜 알림
  {
    const { context, page, id } = await open(devices["Pixel 7"], GO_PAPER);
    await id("go-title").waitFor();
    const rows = await id("go-row").allTextContents();
    const past = await id("go-past").count();
    // cacheComponents가 켜져 있어 지나온 입장 화면도 숨긴 채 남는다(<Activity>). 목록이 든 main만 본다
    const body = await page.locator("main").filter({ has: id("go-title") }).textContent();
    run.check(rows.length === 4 && rows[0].includes("1번") && !body.includes("확인용"), "[내비 목록] 종이 링크: 주소 없이 '○번'", rows.map((r) => r.replace(/\s+/g, " ").slice(0, 20)).join(" | "));
    run.check(past === 1 && body.includes("종이 순서표"), "[내비 목록] 종이 링크: 지난 날짜 알림 · 종이 순서표 안내", `알림 ${past}개`);
    await page.screenshot({ path: join(folder, "go-paper.png"), fullPage: true });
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
      await checkDays(browser, view, folder).catch((e) => run.check(false, `[${view.name}] 두 날 보기`, e instanceof Error ? e.message : String(e)));
      await checkCompare(browser, view, folder).catch((e) => run.check(false, `[${view.name}] 비교 탭`, e instanceof Error ? e.message : String(e)));
      await checkTerrain(browser, view, folder).catch((e) => run.check(false, `[${view.name}] 지형`, e instanceof Error ? e.message : String(e)));
      await checkHighFirst(browser, view, folder).catch((e) => run.check(false, `[${view.name}] 높은 곳 먼저`, e instanceof Error ? e.message : String(e)));
      await checkSamples(browser, view, folder).catch((e) => run.check(false, `[${view.name}] 예시 파일`, e instanceof Error ? e.message : String(e)));
      await checkGroups(browser, view, folder).catch((e) => run.check(false, `[${view.name}] 필지 묶음`, e instanceof Error ? e.message : String(e)));
      await checkBack(browser, view).catch((e) => run.check(false, `[${view.name}] 뒤로 가기`, e instanceof Error ? e.message : String(e)));
      await checkLongLists(browser, view, folder).catch((e) => run.check(false, `[${view.name}] 긴 목록`, e instanceof Error ? e.message : String(e)));
      await checkSettingsCard(browser, view, folder).catch((e) => run.check(false, `[${view.name}] 동선 설정`, e instanceof Error ? e.message : String(e)));
      await checkRouteLoading(browser, view, folder).catch((e) => run.check(false, `[${view.name}] 만드는 중 표시`, e instanceof Error ? e.message : String(e)));
      await checkLogo(browser, view, folder).catch((e) => run.check(false, `[${view.name}] 로고`, e instanceof Error ? e.message : String(e)));
      await checkIntro(browser, view, folder).catch((e) => run.check(false, `[${view.name}] 첫 화면 안내`, e instanceof Error ? e.message : String(e)));
      await checkGuide(browser, view).catch((e) => run.check(false, `[${view.name}] 사용법`, e instanceof Error ? e.message : String(e)));
      await checkDrag(browser, view).catch((e) => run.check(false, `[${view.name}] 끌어 교환`, e instanceof Error ? e.message : String(e)));
      await checkLanes(browser, view, folder).catch((e) => run.check(false, `[${view.name}] 겹친 경로`, e instanceof Error ? e.message : String(e)));
      await checkViews(browser, view, folder).catch((e) => run.check(false, `[${view.name}] 지도 보기`, e instanceof Error ? e.message : String(e)));
    }
    await checkTable(browser, folder).catch((e) => run.check(false, "[휴대폰] 순서표", e instanceof Error ? e.message : String(e)));
    await checkPrint(browser, folder).catch((e) => run.check(false, "[인쇄]", e instanceof Error ? e.message : String(e)));
    await checkPrintLanes(browser, folder).catch((e) => run.check(false, "[인쇄]", e instanceof Error ? e.message : String(e)));
    await checkPrintWaiting(browser).catch((e) => run.check(false, "[인쇄 기다림]", e instanceof Error ? e.message : String(e)));
    await checkPrintLogo(browser, folder).catch((e) => run.check(false, "[인쇄 로고]", e instanceof Error ? e.message : String(e)));
    await checkPrintPhoneQr(browser, folder).catch((e) => run.check(false, "[업무용 폰 QR]", e instanceof Error ? e.message : String(e)));
    await checkNavSend(browser, folder).catch((e) => run.check(false, "[내비로 보내기]", e instanceof Error ? e.message : String(e)));
    await checkOg(browser).catch((e) => run.check(false, "[링크 미리보기]", e instanceof Error ? e.message : String(e)));
    await checkGo(browser, folder).catch((e) => run.check(false, "[내비 목록]", e instanceof Error ? e.message : String(e)));
  } finally {
    await browser.close();
    if (keep) run.note(`캡처 · 엑셀: ${folder} (확인한 뒤 지울 것)`);
    else await rm(folder, { recursive: true, force: true });
  }
});
