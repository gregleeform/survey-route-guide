"use client";

import { useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import {
  DEFAULT_DEPART_TIME,
  DEFAULT_DRAFT_VALUES,
  END_MODE_LABELS,
  MAX_INSPECT_MINUTES,
  MIN_INSPECT_MINUTES,
  MODE_LABELS,
  todayString,
  validateSettings,
  type SettingsErrors,
} from "@/lib/core/settings";
import type { Coord, RouteSettings, TravelMode } from "@/lib/core/types";
import OriginPlaces from "@/components/settings/OriginPlaces";
import Chevron from "@/components/settings/Chevron";
import type { PlaceEntry, StoredPlaces } from "@/lib/core/places";

export type OriginStatus = "idle" | "searching" | "found" | "notFound" | "error";

export type OriginState = {
  address: string;
  coord: Coord | null;
  status: OriginStatus;
  message: string;
  /** 최근 출발지를 미리 넣은 그대로인지 */
  recent?: boolean;
};

const inputClass = "field mt-1 text-sm";
const smallButton = "btn";
/** 폼 밖(왼쪽 칸 맨 아래)에 그리는 [동선 만들기]를 이 폼에 잇는다 */
const FORM_ID = "route-settings";

const subscribeNothing = () => () => {};

// Design Ref: §7.3 ② 동선 설정 — 밖에 출발지 · 조사 날짜 · 출발 시각 · 이동 수단, "더 보기"에 끝내는 곳 · 조사 시간 · 높은 곳 먼저
export default function RouteSettingsForm({
  origin,
  onOriginAddressChange,
  onFindOrigin,
  onPickOrigin,
  pickingOrigin,
  places,
  placeNotice,
  onSelectPlace,
  recentTimes,
  onSaveFavorite,
  onRemoveFavorite,
  onRemoveRecent,
  onClearPlaces,
  selectedCount,
  busy,
  lookingUp,
  onSubmit,
  onChange,
  followMode,
  footer,
}: {
  origin: OriginState;
  onOriginAddressChange: (address: string) => void;
  onFindOrigin: () => void;
  onPickOrigin: () => void;
  pickingOrigin: boolean;
  /** 저장해 둔 즐겨찾기·최근 출발지 */
  places: StoredPlaces;
  placeNotice: string;
  onSelectPlace: (place: PlaceEntry) => void;
  /** 저장해 둔 최근 출발 시각 (마지막에 쓴 것이 앞) */
  recentTimes: string[];
  onSaveFavorite: (name: string) => boolean;
  onRemoveFavorite: (id: string) => void;
  onRemoveRecent: (place: PlaceEntry) => void;
  onClearPlaces: () => void;
  selectedCount: number;
  /** 동선을 계산하는 중이면 버튼을 막는다 */
  busy: boolean;
  /** 필지 위치를 찾는 중이면 버튼을 막는다 (목록이 바뀌기 전의 동선이 만들어지지 않게) */
  lookingUp: boolean;
  onSubmit: (settings: RouteSettings) => void;
  /** 날짜·시각·끝내는 곳·이동 수단·조사 시간 중 하나라도 바꾸면 알린다 (이전 결과가 오래됐음을 보여 주는 데 쓴다) */
  onChange?: () => void;
  /** 결과의 이동 수단이 (이동 수단 비교에서) 바뀌면 이 폼의 고른 수단도 따라간다. 결과가 없으면 비워 둔다 */
  followMode?: TravelMode;
  /** [동선 만들기]를 그릴 자리: 왼쪽 칸 맨 아래에 붙어 있다 */
  footer: HTMLElement | null;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  // 조사 날짜는 이 컴퓨터의 오늘 날짜를 기본으로 보여 준다. 사용자가 고르면 그 값을 쓴다.
  // (서버와 브라우저의 날짜가 달라 생기는 오류를 피하려고, 서버에서 그릴 때는 빈 값으로 둔다)
  const today = useSyncExternalStore(subscribeNothing, () => todayString(), () => "");
  const [pickedDate, setPickedDate] = useState<string | null>(null);
  const date = pickedDate ?? today;
  const setDate = setPickedDate;
  // 출발 시각은 마지막에 쓴 시각을 보여 준다 (저장한 것이 없으면 09:00). 사용자가 고치면 그 값을 쓴다
  const [pickedTime, setPickedTime] = useState<string | null>(null);
  const departTime = pickedTime ?? recentTimes[0] ?? DEFAULT_DEPART_TIME;
  /** 펼친 것: 저장하지 않는다 (화면을 새로 열면 접혀 있다) */
  const [originOpen, setOriginOpen] = useState(false);
  const [timeOpen, setTimeOpen] = useState(false);
  const [more, setMore] = useState(false);
  const [endMode, setEndMode] = useState<RouteSettings["endMode"]>(DEFAULT_DRAFT_VALUES.endMode);
  const [mode, setMode] = useState<TravelMode>(DEFAULT_DRAFT_VALUES.mode);
  const [followed, setFollowed] = useState(followMode);
  if (followMode !== followed) {
    // 결과의 수단이 바뀌었다: 폼도 그 수단을 가리킨다 (설정을 바꾼 것은 아니라서 onChange는 부르지 않는다)
    setFollowed(followMode);
    if (followMode) setMode(followMode);
  }
  const [inspectMinutes, setInspectMinutes] = useState<string>(DEFAULT_DRAFT_VALUES.inspectMinutes);
  const [highFirst, setHighFirst] = useState(false);
  const [errors, setErrors] = useState<SettingsErrors>({});

  const searching = origin.status === "searching";
  /** 접힌 "더 보기"에 보이는 지금 값 */
  const summary = [END_MODE_LABELS[endMode], `필지당 ${inspectMinutes}분`, ...(mode === "car" ? [] : [`높은 곳 먼저 ${highFirst ? "켬" : "끔"}`])].join(" · ");

  /** 값을 고치면 그 항목의 이전 오류 안내는 지운다 */
  function clearError(field: keyof SettingsErrors) {
    setErrors((e) => (e[field] ? { ...e, [field]: undefined } : e));
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const result = validateSettings(
      { originAddress: origin.address, originCoord: origin.coord, date, departTime, endMode, mode, inspectMinutes, highFirst },
      todayString(),
    );
    if (result.ok) {
      setErrors({});
      setOriginOpen(false);
      setTimeOpen(false);
      onSubmit(result.settings);
    } else {
      setErrors(result.errors);
      if (result.errors.inspectMinutes) setMore(true); // 접어 둔 칸의 오류는 펼쳐 보인다
      // 단추는 늘 보이지만 빠진 칸은 스크롤 밖일 수 있다: 그 칸을 보여 준다
      requestAnimationFrame(() => formRef.current?.querySelector('[role="alert"]')?.scrollIntoView({ block: "center" }));
    }
  }

  return (
    <form id={FORM_ID} ref={formRef} onSubmit={submit} className="space-y-4 text-sm" noValidate>
      {/* 출발지 */}
      <div>
        <label htmlFor="origin-address" className="font-medium">출발지</label>
        <div className="flex gap-1">
          <input
            id="origin-address"
            data-testid="origin-input"
            type="text"
            value={origin.address}
            onChange={(e) => onOriginAddressChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                onFindOrigin();
              }
            }}
            placeholder="예: 부산 연제구 중앙대로 1001"
            className={`${inputClass} min-w-0`}
          />
          <button type="button" data-testid="origin-find" onClick={onFindOrigin} disabled={searching || origin.address.trim() === ""} className={`${smallButton} mt-1 shrink-0`}>
            {searching ? "찾는 중…" : "찾기"}
          </button>
          <button
            type="button"
            data-testid="origin-more"
            aria-expanded={originOpen}
            aria-label="즐겨찾기 · 최근 출발지 · 지도에서 찍기"
            onClick={() => setOriginOpen((v) => !v)}
            className={`${smallButton} mt-1 shrink-0 ${originOpen ? "border-ink!" : ""}`}
          >
            <Chevron open={originOpen} />
          </button>
        </div>
        {origin.status === "found" && (
          <p data-testid="origin-found" className="mt-1 text-xs text-green-800">
            {origin.recent ? "✓ 최근 출발지를 넣었어요" : "출발지 위치를 정했어요."} (지도의 검은 네모)
          </p>
        )}
        {(origin.status === "notFound" || origin.status === "error") && (
          <p role="alert" className="mt-1 text-xs text-red-700">{origin.message}</p>
        )}
        {originOpen && (
          <OriginPlaces
            places={places}
            canSave={origin.coord !== null}
            notice={placeNotice}
            pickingOrigin={pickingOrigin}
            onPickOrigin={() => {
              setOriginOpen(false);
              onPickOrigin();
            }}
            onSelect={(place) => {
              setOriginOpen(false);
              onSelectPlace(place);
            }}
            onSaveFavorite={onSaveFavorite}
            onRemoveFavorite={onRemoveFavorite}
            onRemoveRecent={onRemoveRecent}
            onClearAll={onClearPlaces}
          />
        )}
        {errors.origin && !origin.coord && <p role="alert" className="mt-1 text-xs text-red-700">{errors.origin}</p>}
      </div>

      {/* 날짜·출발 시각 */}
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label htmlFor="survey-date" className="font-medium">조사 날짜</label>
          <input id="survey-date" type="date" value={date} onChange={(e) => {
            setDate(e.target.value);
            clearError("date");
            onChange?.();
          }} className={inputClass} />
          {errors.date && <p role="alert" className="mt-1 text-xs text-red-700">{errors.date}</p>}
        </div>
        <div>
          <label htmlFor="depart-time" className="font-medium">출발 시각</label>
          <div className="flex gap-1">
            <input id="depart-time" type="time" value={departTime} onChange={(e) => {
              setPickedTime(e.target.value);
              clearError("departTime");
              onChange?.();
            }} className={`${inputClass} min-w-0 ${recentTimes.length > 0 ? "[&::-webkit-calendar-picker-indicator]:hidden" : ""}`} />
            {/* ▾가 있으면 시계 아이콘은 감춘다: 같은 일을 하는 단추가 둘이 되고 글자가 잘린다 */}
            {recentTimes.length > 0 && (
              <button
                type="button"
                data-testid="time-more"
                aria-expanded={timeOpen}
                aria-label="최근 출발 시각"
                onClick={() => setTimeOpen((v) => !v)}
                className={`${smallButton} mt-1 shrink-0 ${timeOpen ? "border-ink!" : ""}`}
              >
                <Chevron open={timeOpen} />
              </button>
            )}
          </div>
          {errors.departTime && <p role="alert" className="mt-1 text-xs text-red-700">{errors.departTime}</p>}
        </div>
        {timeOpen && recentTimes.length > 0 && (
          <div data-testid="time-panel" className="col-span-2 space-y-1.5 rounded-lg border border-line-strong p-2.5 shadow-md">
            <p className="text-xs font-bold text-muted">최근 출발 시각</p>
            <div className="flex flex-wrap gap-1">
              {recentTimes.map((t) => (
                <button
                  key={t}
                  type="button"
                  data-testid="time-chip"
                  aria-pressed={t === departTime}
                  onClick={() => {
                    setTimeOpen(false);
                    if (t === departTime) return;
                    setPickedTime(t);
                    clearError("departTime");
                    onChange?.();
                  }}
                  className={`${smallButton} ${t === departTime ? "border-ink! font-bold" : ""}`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 이동 수단 */}
      <fieldset>
        <legend className="font-medium">이동 수단</legend>
        <div className="mt-1 flex gap-1" role="radiogroup">
          {(Object.keys(MODE_LABELS) as TravelMode[]).map((value) => (
            <label
              key={value}
              className={`flex min-h-(--tap) flex-1 cursor-pointer items-center justify-center rounded-lg border px-2 has-focus-visible:outline-2 ${
                mode === value ? "border-ink bg-ink font-bold text-white" : "border-line-strong bg-white"
              }`}
            >
              <input type="radio" name="travel-mode" className="sr-only" checked={mode === value} onChange={() => {
                setMode(value);
                onChange?.();
              }} />
              {MODE_LABELS[value]}
            </label>
          ))}
        </div>
      </fieldset>

      {/* 더 보기: 자주 바꾸지 않는 것. 접혀 있어도 지금 값을 한 줄로 보인다 */}
      <div className="rounded-lg border border-line-strong">
        <button type="button" data-testid="more-toggle" aria-expanded={more} aria-controls="settings-more" onClick={() => setMore((v) => !v)} className="flex min-h-(--tap) w-full cursor-pointer flex-wrap items-center gap-x-2 px-3 py-1.5 text-left">
          <Chevron open={more} side />
          <strong>더 보기</strong>
          {!more && <span data-testid="more-summary" className="text-xs text-muted">{summary}</span>}
        </button>
        <div id="settings-more" hidden={!more} className="space-y-4 px-3 pb-3">
          {/* 끝내는 곳 */}
          <fieldset>
            <legend className="font-medium">동선 끝내는 곳</legend>
            <div className="mt-1">
              {(Object.keys(END_MODE_LABELS) as RouteSettings["endMode"][]).map((value) => (
                <label key={value} className="flex min-h-(--tap) items-center gap-2">
                  <input type="radio" name="end-mode" checked={endMode === value} onChange={() => {
                    setEndMode(value);
                    onChange?.();
                  }} />
                  {END_MODE_LABELS[value]}
                </label>
              ))}
            </div>
          </fieldset>

          {/* 필지당 조사 시간 */}
          <div>
            <label htmlFor="inspect-minutes" className="font-medium">필지당 조사 시간 (분)</label>
            <input
              id="inspect-minutes"
              type="number"
              inputMode="numeric"
              min={MIN_INSPECT_MINUTES}
              max={MAX_INSPECT_MINUTES}
              step={1}
              value={inspectMinutes}
              onChange={(e) => {
                setInspectMinutes(e.target.value);
                clearError("inspectMinutes");
                onChange?.();
              }}
              className={inputClass}
            />
            <p className="mt-1 text-xs text-zinc-600">기본 10분이에요. 필요하면 바꿔 주세요. ({MIN_INSPECT_MINUTES}~{MAX_INSPECT_MINUTES}분)</p>
            {errors.inspectMinutes && <p role="alert" className="mt-1 text-xs text-red-700">{errors.inspectMinutes}</p>}
          </div>

          {/* 높은 곳 먼저: 걷는 구간이 있는 수단에만 보인다. 자차는 순서로 얻을 것이 없다 */}
          {mode !== "car" && (
            <div>
              <label className="flex min-h-(--tap) cursor-pointer items-center gap-2 font-medium">
                <input type="checkbox" data-testid="high-first" checked={highFirst} onChange={(e) => {
                  setHighFirst(e.target.checked);
                  onChange?.();
                }} />
                높은 곳 먼저 (걸어서 오르막 줄이기)
              </label>
              <p className="text-xs text-zinc-600">걸어서 오르는 일이 적은 순서를 골라요. 평지로 치면 이동이 더 길어질 수 있어요.</p>
            </div>
          )}
        </div>
      </div>

      {footer && createPortal(
        <>
          <p data-testid="route-summary" className="mb-1.5 flex whitespace-pre text-xs text-muted">
            {lookingUp ? (
              "위치를 찾는 중이에요. 끝나면 만들 수 있어요."
            ) : selectedCount === 0 ? (
              "동선에 넣을 필지를 먼저 골라 주세요."
            ) : origin.coord ? (
              <>
                {`${MODE_LABELS[mode]} · `}
                <span className="truncate">{origin.address || "지도에서 찍은 곳"}</span>
                {`에서 ${departTime} 출발`}
              </>
            ) : (
              `${MODE_LABELS[mode]} · 출발지를 아직 정하지 않았어요`
            )}
          </p>
          <button
            type="submit"
            form={FORM_ID}
            data-testid="route-submit"
            disabled={selectedCount === 0 || busy || lookingUp}
            onClick={(e) => {
              if (e.detail > 1) e.preventDefault(); // 빠르게 두 번 누르면 한 번으로 친다 (singleClick과 같은 까닭)
            }}
            className="btn btn-primary btn-main"
          >
            {busy ? "계산 중…" : selectedCount === 0 || lookingUp ? "동선 만들기" : `동선 만들기 · ${selectedCount}곳`}
          </button>
        </>,
        footer,
      )}
    </form>
  );
}
