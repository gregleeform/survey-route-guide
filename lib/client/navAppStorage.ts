// 휴대폰 목록에서 고른 내비 앱은 이 휴대폰의 브라우저에만 저장한다 — 앱 이름만 (DESIGN 3.4 · 5장)

export type NavApp = "kakao" | "naver";

const KEY = "survey-nav-app-v1";
const listeners = new Set<() => void>();

/** 고른 앱. 저장한 적이 없거나 저장소를 쓸 수 없으면 카카오내비 */
export function readNavApp(): NavApp {
  try {
    return window.localStorage.getItem(KEY) === "naver" ? "naver" : "kakao";
  } catch {
    return "kakao";
  }
}

/** 저장하고 지켜보는 화면에 알린다. 저장하지 못해도 이번 화면에서는 바뀐다 */
export function saveNavApp(app: NavApp): void {
  try {
    window.localStorage.setItem(KEY, app);
  } catch {
    // 브라우저가 저장을 막았다
  }
  listeners.forEach((l) => l());
}

/** useSyncExternalStore용: 이 화면의 저장과 다른 탭의 저장을 지켜본다 */
export function subscribeNavApp(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}
