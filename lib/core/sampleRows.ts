// Design Ref: §3.1 예시 파일 · §7.3 첫 화면 안내 — 예시 파일의 주소 5곳(공개 장소)과 ① 패널의 엑셀 칸 그림이 같은 주소를 쓰게 한 곳에 둔다.
// public/sample/ 의 두 파일은 이 목록과 같아야 하고, tests/sampleFiles.test.ts가 확인한다. 실제 조사 대상 주소는 쓰지 않는다.

export const SAMPLE_PARCEL_ADDRESSES = [
  "부산 연제구 연산동 1000", // 부산광역시청
  "부산 동구 초량동 1187-1", // 부산역 앞
  "부산 해운대구 우동 1500", // 벡스코
  "부산 서구 부민동2가 1", // 동아대학교 부민캠퍼스
  "부산 영도구 동삼동 1", // 한국해양대학교
] as const;

/** ① 패널의 엑셀 칸 그림에 보이는 줄: 예시 파일의 첫 3줄 */
export const FORMAT_EXAMPLE_ADDRESSES = SAMPLE_PARCEL_ADDRESSES.slice(0, 3);
