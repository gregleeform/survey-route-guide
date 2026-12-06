// Design Ref: §8.3 대중교통 — 카카오맵 도보 경로 API로 두 지점 사이의 걷는 시간·거리를 가져온다 (서버 전용)
// 대중교통 경로가 없는 구간을 걷는 시간으로 대신할 때만 쓴다("도보 구간"). 도보는 이동 수단이 아니다(2026-12-07, 플랜 12).
// 개인정보: 좌표만 보내고, 서버에 저장하거나 로그에 남기지 않는다.
//
// 이 API는 한 번에 한 구간만 조회한다 (묶음 조회 없음, 하루 무료 1,000건).

import type { Coord } from "@/lib/core/types";
import { KakaoAuthError } from "./kakao";

const WALK_URL = "https://dapi.kakao.com/v2/routing/walk";
const CALL_TIMEOUT_MS = 4000;
/** 한 번에 조회할 수 있는 최대 구간 수: 출발지 → 필지 30개 → 출발지 */
export const MAX_WALK_LEGS = 31;

export type WalkLegResult =
  /** 길찾기로 구한 값 */
  | { ok: true; minutes: number; km: number }
  /** 못 구한 이유: 카카오 상태값(TOO_FAR_AWAY 등), 호출 실패나 미조회는 null */
  | { ok: false; status: string | null };

const round2 = (v: number) => Math.round(v * 100) / 100;

type WalkResponse = { status?: string; route?: { properties?: { totalDistance?: number; totalTime?: number } } };

/** 두 지점 사이의 걷는 시간·거리 한 구간 */
export async function fetchWalkLeg(
  from: Coord,
  to: Coord,
  restKey: string,
  fetchImpl: typeof fetch = fetch,
): Promise<WalkLegResult> {
  const url = `${WALK_URL}?${new URLSearchParams({
    start_x: String(from.lng),
    start_y: String(from.lat),
    end_x: String(to.lng),
    end_y: String(to.lat),
  })}`;

  let res: Response;
  try {
    res = await fetchImpl(url, {
      headers: { Authorization: `KakaoAK ${restKey}` },
      signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    return { ok: false, status: null };
  }

  if (res.status === 401 || res.status === 403) throw new KakaoAuthError();
  if (!res.ok) return { ok: false, status: null };

  let body: WalkResponse;
  try {
    body = (await res.json()) as WalkResponse;
  } catch {
    return { ok: false, status: null };
  }

  if (body.status === "SAME_POINT") return { ok: true, minutes: 0, km: 0 };
  const seconds = body.route?.properties?.totalTime;
  const meters = body.route?.properties?.totalDistance;
  if (body.status === "OK" && Number.isFinite(seconds) && Number.isFinite(meters)) {
    return { ok: true, minutes: round2((seconds as number) / 60), km: round2((meters as number) / 1000) };
  }
  return { ok: false, status: typeof body.status === "string" ? body.status : null };
}
