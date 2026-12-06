// Design Ref: §3.4 · 5.2 — 입장한 뒤 돌아갈 곳. 정해 둔 화면만 받는다(다른 사이트로 보내는 데 쓰이지 않게)

/** 입장 화면의 주소 질문(?next=…)에서 돌아갈 곳. 휴대폰 목록(/go)만 받고 그 밖은 메인 */
export function loginReturnPath(search: string): "/" | "/go" {
  return new URLSearchParams(search).get("next") === "/go" ? "/go" : "/";
}
