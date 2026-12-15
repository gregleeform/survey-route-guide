// 최근 출발 시각은 이 컴퓨터의 브라우저에만 저장한다 (서버로 보내지 않음). 시:분만 저장한다.

import { parseStoredDepartTimes } from "@/lib/core/departTimes";

const KEY = "survey-depart-times-v1";

/** 저장된 최근 출발 시각을 읽는다. 저장소를 쓸 수 없거나 내용이 깨졌으면 빈 목록이다. */
export function loadDepartTimes(): string[] {
  try {
    return parseStoredDepartTimes(window.localStorage.getItem(KEY));
  } catch {
    return [];
  }
}

/** 저장한다. 저장하지 못하면 false (브라우저가 저장을 막은 경우 등). */
export function saveDepartTimes(times: readonly string[]): boolean {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(times));
    return true;
  } catch {
    return false;
  }
}
