// 서버가 카카오를 부를 때마다 한 줄씩 적는 미리 읽기 (측정 전용, measure.mjs가 서버에 얹는다).
// 종류 · 걸린 시간 · HTTP 상태 · 결과 코드만 KAKAO_COUNT_LOG 파일에 적는다. 주소 · 좌표 · 키는 적지 않는다.

import { appendFileSync } from "node:fs";

const log = process.env.KAKAO_COUNT_LOG;

/** multi: 여러 목적지, supplement: 반경 밖 단건 보완(요약만), route: 경로 전체(도로 끝 찾기 · 구간 값), geocode: 위치 찾기 */
function kindOf(url) {
  if (url.hostname === "apis-navi.kakaomobility.com") {
    if (url.pathname === "/v1/destinations/directions") return "multi";
    if (url.pathname === "/v1/directions") return url.searchParams.get("summary") === "true" ? "supplement" : "route";
  }
  if (url.hostname === "dapi.kakao.com") return "geocode";
  return null;
}

/** 길찾기 응답의 결과 코드별 개수 (0 성공, 103 도착점 근처에 도로 없음, 304 반경 밖) */
function codesOf(body) {
  const codes = {};
  for (const route of body?.routes ?? []) codes[route.result_code] = (codes[route.result_code] ?? 0) + 1;
  return codes;
}

if (log) {
  const original = globalThis.fetch;
  globalThis.fetch = async function (input, init) {
    const kind = kindOf(new URL(input instanceof Request ? input.url : input, "http://localhost"));
    if (!kind) return original.call(this, input, init);
    const t = Date.now();
    const write = (extra) => appendFileSync(log, `${JSON.stringify({ t, kind, ms: Date.now() - t, ...extra })}\n`);
    try {
      const res = await original.call(this, input, init);
      res
        .clone()
        .text()
        .then(
          (text) => {
            let codes;
            try {
              codes = codesOf(JSON.parse(text));
            } catch {
              // 길찾기 응답이 아니다
            }
            // 실패 응답의 안내 글(카카오 오류 문구)만 남긴다
            write({ status: res.status, ...(codes ? { codes } : {}), ...(res.status === 200 ? {} : { msg: text.slice(0, 120) }) });
          },
          () => write({ status: res.status }),
        );
      return res;
    } catch (e) {
      write({ status: 0, error: e?.name });
      throw e;
    }
  };
}
