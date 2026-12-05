// 실제 호출 확인 스크립트가 함께 쓰는 것.
// 실제 카카오 API를 불러 하루 호출 한도를 쓰므로 `npm test`에는 섞지 않고 따로 실행한다.

import { fileURLToPath } from "node:url";

const ENV_FILE = fileURLToPath(new URL("../../.env", import.meta.url));

// 확인용 주소는 공개 장소(부산 공공시설) 지번만 쓴다. 서로 10km 안에 있어 '추정값' 없이 나와야 정상이다.
export const SAMPLE_ORIGIN = "부산 연제구 연산동 1000"; // 부산광역시청
export const SAMPLE_PARCELS = [
  "부산 부산진구 부암동 666-16", // 부산진구청
  "부산 동래구 복천동 381", // 동래구청
  "부산 수영구 남천동 148-15", // 수영구청
  "부산 동래구 사직동 960", // 사직야구장
];

/** 확인 대상 주소: 첫 번째 인자(--로 시작하지 않는 것). 없으면 로컬 개발 서버. */
export function targetUrl() {
  const given = process.argv.slice(2).find((a) => !a.startsWith("--"));
  return new URL(given ?? "http://localhost:3000").origin;
}

function loadEnv() {
  try {
    process.loadEnvFile(ENV_FILE);
  } catch {
    // .env가 없으면 이미 설정된 환경 변수만 쓴다
  }
}

/** 결과를 한 줄씩 출력하고 실패를 모은다. 접속 코드와 키는 어떤 출력에도 나오지 않게 가린다. */
export function createRun(title) {
  loadEnv();
  const accessCode = process.env.ACCESS_CODE;
  const secrets = [accessCode, process.env.KAKAO_REST_API_KEY, process.env.NEXT_PUBLIC_KAKAO_JS_KEY, process.env.SESSION_SECRET].filter(Boolean);
  const hide = (text) => secrets.reduce((out, s) => out.replaceAll(s, "***"), String(text));
  const print = (line) => console.log(hide(line));
  const failures = [];

  const run = {
    accessCode,
    note: (line) => print(`  ${line}`),
    /** 확인 하나. 실패해도 계속한다. */
    check(ok, label, detail = "") {
      print(`${ok ? "✓" : "✗"} ${label}${detail ? ` — ${detail}` : ""}`);
      if (!ok) failures.push(label);
      return ok;
    },
    /** 이게 실패하면 뒤를 확인할 수 없는 확인 */
    require(ok, label, detail = "") {
      if (!run.check(ok, label, detail)) throw new Error(`'${label}'에서 멈춤`);
    },
    async main(body) {
      print(`${title}\n`);
      try {
        run.require(!!accessCode, "접속 코드", accessCode ? ".env에서 읽음" : ".env에 ACCESS_CODE가 없음");
        await body();
      } catch (e) {
        run.check(false, "실행", e instanceof Error ? e.message : String(e));
      }
      print(failures.length === 0 ? "\n통과" : `\n실패 ${failures.length}건: ${failures.join(", ")}`);
      process.exitCode = failures.length === 0 ? 0 : 1;
    },
  };
  return run;
}

export const seconds = (ms) => `${(ms / 1000).toFixed(1)}초`;
