// Design Ref: §7.3 — 머리줄의 버전 꼬리표. 값은 package.json의 version에서 오고(next.config.ts가 빌드 때 넣는다), 앞 두 자리만 보인다.
// 1.0 전에는 '베타'를 붙인다. 문제를 알릴 때 이 꼬리표를 같이 보내 달라고 안내한다(사용법 '잘 안 될 때').

export function versionLabel(version: string | undefined): string {
  const match = /^(\d+)\.(\d+)/.exec(version ?? "");
  if (!match) return "";
  const [, major, minor] = match;
  return `${major === "0" ? "베타 " : ""}v${major}.${minor}`;
}
