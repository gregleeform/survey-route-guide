"use client";

import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import KakaoMap from "@/components/map/KakaoMap";
import LabelMenu from "@/components/map/LabelMenu";
import MapIntro from "@/components/map/MapIntro";
import RouteLoading from "@/components/map/RouteLoading";
import StepBand from "@/components/map/StepBand";
import PrintPreview from "@/components/print/PrintPreview";
import ViewToggles from "@/components/map/ViewToggles";
import { stepInfo } from "@/lib/core/stepView";
import LogoutButton from "@/components/LogoutButton";
import Logo from "@/components/Logo";
import { versionLabel } from "@/lib/core/version";
import UploadPanel from "@/components/upload/UploadPanel";
import SavedGroups from "@/components/groups/SavedGroups";
import SaveGroupRow from "@/components/groups/SaveGroupRow";
import { loadGroups, saveGroups } from "@/lib/client/groupStorage";
import { loadPlaces, savePlaces } from "@/lib/client/placeStorage";
import { loadDepartTimes, saveDepartTimes } from "@/lib/client/departTimeStorage";
import { addDepartTime } from "@/lib/core/departTimes";
import { addFavorite, addRecent, EMPTY_PLACES, removeFavorite, removeRecent, type PlaceEntry, type StoredPlaces } from "@/lib/core/places";
import { addGroup, applyGroup, deleteGroup, renameGroup, type ParcelGroup } from "@/lib/core/groups";
import ParcelList from "@/components/parcels/ParcelList";
import NeedsCheckList from "@/components/parcels/NeedsCheckList";
import RouteSettingsForm, { type OriginState } from "@/components/settings/RouteSettingsForm";
import { geocodeAddresses, GeocodeRequestError } from "@/lib/client/geocode";
import { applyRetryResults, buildParcels, isInKorea, removeParcels, setManualLocation } from "@/lib/core/parcels";
import { BLOCKED_MESSAGES, selectFirst, toggleSelection } from "@/lib/core/selection";
import { planRoute, addDaysToDate, type LegActual, type RoutePlan } from "@/lib/core/route";
import { applyAnswers, initialMemory, mergeResult, moveDayResult, pendingLegCount, pendingRequests, reorderResult, stepResult, splitResult, swapResult, undoResult, type LegRequest } from "@/lib/core/legMemory";
import { assembleOtherResult, cardSummary, dayGroups, estimateCalls, sameGroups, switchResult, type CompareResult } from "@/lib/core/modeCompare";
import { MODE_LABELS } from "@/lib/core/settings";
import { DEFAULT_VIEWS, type MapViews } from "@/lib/core/mapFocus";
import { DAY_COLORS, daysDrawing, legendItems, MODE_COLORS } from "@/lib/core/mapDrawing";
import { calcPlan as calcPlanCore } from "@/lib/client/calcPlan";
import { MatrixRequestError } from "@/lib/client/matrix";
import { LEG_FETCHERS, RouteLegsError } from "@/lib/client/routeLegs";
import { routeStages, type Stage, type StageId } from "@/lib/core/routeStages";
import { requestHeights } from "@/lib/client/elevation";
import { heightKey, heightPoints } from "@/lib/core/terrain";
import ResultPanel from "@/components/result/ResultPanel";
import ResultOverview from "@/components/result/ResultOverview";
import ExportButton from "@/components/result/ExportButton";
import ModeCompare, { type CompareCard } from "@/components/result/ModeCompare";
import NavSendDialog from "@/components/result/NavSendDialog";
import { navDayFromPlan, navLinkUrl, phonePlatform, type NavDay } from "@/lib/core/navLink";
import StepNav from "@/components/StepNav";
import { resolveStep, STEPS, type Step } from "@/lib/core/steps";
import { useStepHistory } from "@/lib/client/useStepHistory";
import {
  hasUnsavedRecords,
  snapshotRecords,
  splitDone,
  UNSAVED_WARNING,
  updateRecord,
  type SurveyRecord,
  type SurveyRecords,
} from "@/lib/core/survey";
import type { MergedAddress } from "@/lib/core/address";
import type { Coord, Parcel, RouteSettings, TravelMode } from "@/lib/core/types";

type Lookup = { working: boolean; done: number; total: number; error: string };

/** 출발지 위치를 지도에서 찍는 중일 때 pickingId에 넣는 값 */
const ORIGIN_PICK = "__origin__";
/** 단계가 바뀐 뒤 이만큼은 두 번 누르기의 두 번째 누름을 무시한다(ms) */
const DOUBLE_CLICK_MS = 600;
/** 마지막으로 순서를 바꾼 뒤 이만큼 더 바꾸지 않으면 길찾기에 묻는다(ms) */
const ASK_DELAY_MS = 500;
/** 되돌리기 알림을 띄워 두는 시간(ms) */
const UNDO_MS = 5000;

const EMPTY_ORIGIN: OriginState = { address: "", coord: null, status: "idle", message: "" };

// Design Ref: §7.3 메인 화면 — 머리(단계) + 왼쪽 패널 + 크기가 고정된 지도(탭: 지도·순서표). 필지·선택·설정 상태를 한곳에서 들고 있음
export default function Workspace() {
  const router = useRouter();
  const [parcels, setParcels] = useState<Parcel[]>([]);
  const [lookup, setLookup] = useState<Lookup>({ working: false, done: 0, total: 0, error: "" });
  /** 지도에서 위치를 찍는 중인 필지 (출발지면 ORIGIN_PICK) */
  const [pickingId, setPickingId] = useState<string | null>(null);
  const [pickNotice, setPickNotice] = useState("");
  /** 지도 위 소개 카드를 ×로 닫았는지. 저장하지 않는다: 새로 열면 빈 목록에서 다시 보인다 (DESIGN 7.3 첫 화면 안내) */
  const [introClosed, setIntroClosed] = useState(false);
  /** 동선에 넣으려고 고른 필지 id (최대 30개) */
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectNotice, setSelectNotice] = useState("");
  const [origin, setOrigin] = useState<OriginState>(EMPTY_ORIGIN);
  /** "동선 만들기"로 계산한 결과 (그때의 설정과 필지 목록, 직선거리로 대신 계산한 이유를 함께 들고 있음) */
  const [result, setResult] = useState<CompareResult | null>(null);
  /** 경로선 위의 가는 방향 화살표 (화면에서만 켜고 끈다) */
  const [showArrows, setShowArrows] = useState(true);
  /** 지도 보기(흐리게 등): 화면에서만 켜고 끈다 */
  const [views, setViews] = useState<MapViews>(DEFAULT_VIEWS);
  /** 지도와 고도 그래프에서 함께 진해진 지점 (필지 id 또는 "origin", 없으면 null) */
  const [focusId, setFocusId] = useState<string | null>(null);
  /** 구간 하나씩 보기: 보고 있는 날의 구간 번호 (꺼져 있으면 null) */
  const [stepAt, setStepAt] = useState<number | null>(null);
  /** 인쇄 미리보기를 열었는지 */
  const [printing, setPrinting] = useState(false);
  /** [내비로 보내기] 창에 띄운 하루 동선과 링크 (PC만. 휴대폰은 창 없이 새 탭으로 연다) */
  const [navSend, setNavSend] = useState<{ day: NavDay; link: string } | null>(null);
  /** 길찾기 시간표를 받아 계산하는 중인지 */
  const [routing, setRouting] = useState(false);
  /** [동선 만들기]의 단계 목록과 지금 단계 (지도 위 '만드는 중 표시'용, DESIGN 7.3). 시작 직후 첫 알림 전에는 current가 null */
  const [routeProgress, setRouteProgress] = useState<{ stages: Stage[]; current: StageId | null } | null>(null);
  /** 결과를 만든 뒤에 설정(날짜·시각·끝내는 곳·이동 수단·조사 시간)을 바꿨는지: 맞으면 결과 위에 "이전 설정 기준" 안내를 보인다 */
  const [settingsChanged, setSettingsChanged] = useState(false);
  /** 계산 요청 번호: 계산하는 동안 선택·위치·설정이 바뀌면 번호가 올라가서, 늦게 도착한 이전 결과를 버린다 */
  const routeJob = useRef(0);
  /** 이동 수단 비교 (플랜 08): 다른 수단으로 계산해 둔 결과. 화면 상태에만 두고, 다시 만들기 · 필지 · 출발지 · 설정이 바뀌면 버린다 */
  const [saved, setSaved] = useState<Partial<Record<TravelMode, CompareResult>>>({});
  /** 지금 계산하는 중인 수단 */
  const [computing, setComputing] = useState<TravelMode | null>(null);
  /** 바꾸기 전에 보던 결과가 카드로 남은 수단 */
  const [kept, setKept] = useState<TravelMode[]>([]);
  const [compareNote, setCompareNote] = useState("");
  const [compareError, setCompareError] = useState("");
  /** 비교를 버릴 때마다 올라가서, 계산하는 사이에 버려졌으면 늦게 온 결과를 버린다 */
  const compareJob = useRef(0);
  /** 계산이 끝났을 때 그 사이 결과가 바뀌었는지 보려고, 가장 최근 결과를 따로 쥐고 있는다 */
  const latestResult = useRef<CompareResult | null>(null);
  useEffect(() => {
    latestResult.current = result;
  }, [result]);
  /** 조사 기록 (필지 id → 기록). 화면 상태에만 두고, 동선을 다시 만들어도 유지한다. 새 파일을 올리면 비운다 */
  const [records, setRecords] = useState<SurveyRecords>({});

  /** 마지막으로 엑셀을 내려받은 때의 기록 (이것과 다르면 "저장하지 않은 기록"이 있는 것) */
  const [savedSnapshot, setSavedSnapshot] = useState(snapshotRecords({}));
  const unsaved = hasUnsavedRecords(records, savedSnapshot);

  // 저장하지 않은 기록이 있는 채로 창을 닫거나 새로고침하려 하면 브라우저가 경고를 띄운다
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = UNSAVED_WARNING;
      return UNSAVED_WARNING;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  /** 저장해 둔 필지 묶음 (브라우저 저장소에서 읽는다) */
  const [groups, setGroups] = useState<ParcelGroup[]>([]);
  /** 묶음 일의 결과 안내. 한 일이 있는 자리에 보인다: ① 목록(이름 바꾸기 · 삭제), ② 저장 줄, ② 위쪽(불러오기) */
  const [groupNotice, setGroupNotice] = useState<{ at: "list" | "save" | "loaded"; text: string } | null>(null);
  const noticeAt = (at: "list" | "save" | "loaded") => (groupNotice?.at === at ? groupNotice.text : "");
  useEffect(() => {
    // 저장소는 화면이 뜬 뒤에만 읽을 수 있다
    setGroups(loadGroups());
  }, []);

  /** 출발지 즐겨찾기·최근 출발지 (브라우저 저장소에서 읽는다) */
  const [places, setPlaces] = useState<StoredPlaces>(EMPTY_PLACES);
  const [placeNotice, setPlaceNotice] = useState("");
  const placesLoaded = useRef(false);
  /** 최근 출발 시각 (브라우저 저장소에서 읽는다) */
  const [departTimes, setDepartTimes] = useState<string[]>([]);
  useEffect(() => {
    const stored = loadPlaces();
    setPlaces(stored);
    setDepartTimes(loadDepartTimes());
    placesLoaded.current = true;
    // 가장 최근에 쓴 출발지를 저장된 좌표로 미리 넣는다. 다시 찾지 않는다 (DESIGN 3.3)
    const last = stored.recents[0];
    if (last) setOrigin((o) => (o.address === "" && !o.coord ? { address: last.address, coord: last.coord, status: "found", message: "", recent: true } : o));
  }, []);

  /** 목록을 바꾸고 저장한다 (저장소를 못 쓰면 안내) */
  function updatePlaces(next: StoredPlaces) {
    setPlaces(next);
    setPlaceNotice(savePlaces(next) ? "" : "브라우저가 저장을 막아서 이 화면에서만 기억해요.");
  }

  // 출발지 위치가 정해지면 최근 출발지에 자동으로 기록한다
  useEffect(() => {
    if (!placesLoaded.current || origin.status !== "found" || !origin.coord) return;
    const entry = { address: origin.address, coord: origin.coord };
    setPlaces((current) => {
      const next = { ...current, recents: addRecent(current.recents, entry) };
      savePlaces(next);
      return next;
    });
  }, [origin.status, origin.coord, origin.address]);

  function selectPlace(place: PlaceEntry) {
    setOrigin({ address: place.address, coord: place.coord, status: "found", message: "" });
    setPlaceNotice("");
    clearResult();
  }

  function saveFavorite(name: string): boolean {
    if (!origin.coord) return false;
    const r = addFavorite(places.favorites, name, { address: origin.address, coord: origin.coord }, crypto.randomUUID());
    if (!r.ok) {
      setPlaceNotice(r.message);
      return false;
    }
    updatePlaces({ ...places, favorites: r.favorites });
    return true;
  }

  function handleRecordChange(parcelId: string, change: Partial<Omit<SurveyRecord, "parcelId">>) {
    setRecords((current) => updateRecord(current, parcelId, change));
  }

  /** 비교하려고 계산해 둔 다른 수단의 결과와 진행 중인 계산을 버린다 */
  function resetCompare() {
    compareJob.current += 1;
    setSaved({});
    setComputing(null);
    setKept([]);
    setCompareNote("");
    setCompareError("");
  }

  /** 이전 결과와 진행 중인 계산을 모두 버린다 (필지·선택·위치가 바뀌어 더 이상 맞지 않을 때) */
  function clearResult() {
    routeJob.current += 1;
    resetCompare();
    setRouting(false);
    setSettingsChanged(false);
    setResult(null);
    setStepAt(null);
    setFocusId(null);
    setGroupNotice(null); // 필지 · 선택이 바뀌면 지난 묶음 안내는 맞지 않는다
  }

  const pickingParcel = parcels.find((p) => p.id === pickingId) ?? null;
  // 지도에 그릴 경로: 결과가 바뀔 때만 다시 만든다 (지도가 불필요하게 다시 그려지지 않게)
  // 여러 날로 나눈 경우 화면에는 고른 일차의 동선과 그날의 조사 날짜를 보여 준다
  const viewPlan = result ? (result.days ? result.days[result.dayIndex] : result.plan) : null;
  const viewSettings = result ? { ...result.settings, date: addDaysToDate(result.settings.date, result.days ? result.dayIndex : 0) } : null;
  // 순서를 바꿔 구간 수가 줄면 마지막 구간을 본다
  const stepIndex = viewPlan && stepAt !== null && viewPlan.legs.length > 0 ? Math.min(stepAt, viewPlan.legs.length - 1) : null;
  const legStep = result && viewPlan && stepIndex !== null ? stepInfo(result.settings, viewPlan, result.parcels, stepIndex) : null;
  // 지형 보기: 결과에 나오는 지점의 해발을 받아 둔다. 저장하지 않고 화면에만 들고 있다. 못 받은 지점은 지점이 달라질 때 다시 묻는다
  const [heights, setHeights] = useState<ReadonlyMap<string, number>>(new Map());
  const askingHeights = useRef(new Set<string>());
  const heightTargets = result ? heightPoints(result.settings, result.days ?? [result.plan], result.parcels) : [];
  const heightTargetKey = heightTargets.map(heightKey).sort().join(";");
  const askHeights = useEffectEvent(() => {
    const missing = heightTargets.filter((p) => !heights.has(heightKey(p)) && !askingHeights.current.has(heightKey(p)));
    if (missing.length === 0) return;
    missing.forEach((p) => askingHeights.current.add(heightKey(p)));
    requestHeights(missing).then((values) => {
      missing.forEach((p) => askingHeights.current.delete(heightKey(p)));
      const got = missing.flatMap((p, i) => (values[i] === null ? [] : [[heightKey(p), values[i]] as const]));
      if (got.length > 0) setHeights((current) => new Map([...current, ...got]));
    });
  });
  useEffect(() => {
    if (heightTargetKey) askHeights();
  }, [heightTargetKey]);
  const drawing = useMemo(
    // 지도에는 켠 날을 모두 그리고, 고른 날의 선을 맨 위에 둔다. 구간 보기에서는 보고 있는 날의 지금 구간을 보여 준다
    () =>
      result
        ? daysDrawing(result.settings, result.days ?? [result.plan], result.parcels, {
            color: MODE_COLORS[result.settings.mode],
            topDay: result.dayIndex,
            hiddenDays: result.hiddenDays,
            step: stepIndex === null ? null : { day: result.days ? result.dayIndex : 0, index: stepIndex },
            heights,
          })
        : null,
    [result, stepIndex, heights],
  );
  const pickingOrigin = pickingId === ORIGIN_PICK;

  /** 사용자가 고른 단계. 갈 수 없게 되면(결과를 버림 · 목록을 비움) 앞 단계를 보여 준다 */
  const [wantedStep, setWantedStep] = useState<Step>(1);
  const [wantedTab, setWantedTab] = useState<"map" | "table" | "compare">("map");
  /** ①에서 보고 있는 것: 새 목록 올리기 | 저장한 묶음. 저장한 묶음이 없으면 탭 없이 올리기만 있다 */
  const [source, setSource] = useState<"upload" | "groups">("upload");
  const showGroups = source === "groups" && groups.length > 0;
  /** 왼쪽 칸 맨 아래에 붙은 자리: ②에서는 동선 설정 폼이 [동선 만들기]를 여기에 그린다 */
  const [footer, setFooter] = useState<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const facts = { parcelCount: parcels.length, hasResult: result !== null, routing };
  const step = resolveStep(wantedStep, facts);
  const tab = result ? wantedTab : "map";

  /** 탭을 누르면 휴대폰 폭에서는 그 화면의 처음(지도 · 표의 맨 위)이 보이게 맨 위로 간다. PC는 페이지가 스크롤하지 않는다 */
  function showTab(next: "map" | "table" | "compare") {
    setWantedTab(next);
    window.scrollTo(0, 0);
  }

  function goToStep(next: Step) {
    movedAt.current = performance.now();
    setWantedStep(next);
    panelRef.current?.scrollTo(0, 0);
  }

  /** 두 번 누르면 첫 누름에 단계가 바뀌고, 두 번째 누름은 같은 자리에 나온 다음 단계의 단추나 필지 체크 칸에 닿는다. 그 누름은 없던 일로 한다 */
  const movedAt = useRef(0);
  function ignoreSecondClick(e: React.MouseEvent) {
    if (e.detail < 2 || performance.now() - movedAt.current > DOUBLE_CLICK_MS) return;
    e.preventDefault();
    e.stopPropagation();
  }

  // 브라우저의 뒤로 가기도 '← 뒤로'와 같다. 창이 열려 있으면 그 창만 닫는다
  useStepHistory({
    step,
    onStep: goToStep,
    closeDialog: () => {
      if (!printing && !navSend) return false;
      setPrinting(false);
      setNavSend(null);
      return true;
    },
  });

  /** 동선 계산(lib/client/calcPlan.ts). 높은 곳 먼저로 받은 해발은 지도 · 고도 그래프가 함께 쓰게 화면 상태에 더한다 */
  const calcPlan = (settings: RouteSettings, chosen: Parcel[], onStage?: (stage: StageId) => void) =>
    calcPlanCore(settings, chosen, { onStage, onHeights: (got) => setHeights((current) => new Map([...current, ...got])) });

  // 검사를 통과한 설정과 고른 필지로 동선을 계산한다 (계산 방법은 calcPlan).
  async function makeRoute(settings: RouteSettings) {
    const times = addDepartTime(departTimes, settings.departTime); // [동선 만들기]를 누를 때 그 시각을 기억한다
    setDepartTimes(times);
    saveDepartTimes(times);
    // "조사 완료"로 표시한 필지는 이번 계산에서 뺀다 (기록은 그대로 둔다)
    const { active: chosen, excluded } = splitDone(
      parcels.filter((p) => selectedIds.includes(p.id) && p.coord),
      records,
    );
    const job = ++routeJob.current;
    resetCompare();
    setSettingsChanged(false);
    setResult(null);
    setStepAt(null);
    setFocusId(null);
    goToStep(3);
    setWantedTab("map");
    window.scrollTo(0, 0); // 휴대폰 폭에서는 위의 지도가 보이게
    if (chosen.length === 0) {
      // 남은 필지가 없으면 길찾기 없이 바로 알린다
      const empty = planRoute(settings, []);
      setResult({ calc: job, settings, plan: empty, memory: initialMemory(empty), parcels: [], excluded, notice: "", days: null, dayIndex: 0, hiddenDays: [] });
    // (이 경우 결과 화면에는 "모두 조사 완료" 안내와 제외 필지 목록만 보인다)
      setRouting(false);
      return;
    }
    setRouteProgress({ stages: routeStages(settings.mode, !!settings.highFirst), current: null });
    setRouting(true);
    await new Promise((resolve) => setTimeout(resolve, 0)); // "계산 중" 표시가 먼저 그려지게 한다

    let plan: RoutePlan;
    let notice = "";
    let roadEnds = new Map<string, Coord>(); // 시간표 단계에서 알아낸 도로 끝 (자차)
    try {
      ({ plan, notice, roadEnds } = await calcPlan(settings, chosen, (current) => setRouteProgress((p) => p && { ...p, current })));
    } catch (e) {
      if ((e instanceof MatrixRequestError || e instanceof RouteLegsError) && e.unauthorized) {
        router.replace("/login"); // 접속 시간이 지났다
        return;
      }
      setRouting(false); // 예상하지 못한 오류: 계산 중 표시를 풀고 오류는 그대로 드러낸다
      throw e;
    }

    if (job !== routeJob.current) return; // 계산하는 사이에 선택·위치·설정이 바뀌었으면 이 결과는 버린다
    setResult({ calc: job, settings, plan, memory: initialMemory(plan, roadEnds), parcels: chosen, excluded, notice, days: null, dayIndex: 0, hiddenDays: [] });
    setRouting(false);
  }

  /** 순서를 바꾸거나 나눈 뒤 길찾기로 확인 중인 구간 수. 0이 아니면 엑셀 · 나누기 · 합치기를 막는다 (순서 바꾸기는 막지 않는다) */
  const pendingLegs = result ? pendingLegCount(result) : 0;
  const refreshing = pendingLegs > 0;

  /** [계산해 보기]: 지금 결과와 같은 조건(필지 · 출발지 · 끝내는 곳 · 조사 시간 · 날짜 · 출발 시각, 나눈 동선은 날마다 같은 필지)으로 다른 수단의 순서를 새로 정한다 */
  async function handleCompute(mode: TravelMode) {
    if (!result || routing || refreshing || computing || mode === result.settings.mode) return;
    const base = result;
    const job = compareJob.current;
    setComputing(mode);
    setCompareError("");
    setCompareNote("");
    try {
      const settings = { ...base.settings, mode };
      const planned: { plan: RoutePlan; roadEnds: Map<string, Coord> }[] = [];
      let notice = "";
      for (const group of dayGroups(base)) {
        const r = await calcPlan(settings, group);
        if (job !== compareJob.current) return; // 계산하는 사이에 비교가 버려졌다
        planned.push({ plan: r.plan, roadEnds: r.roadEnds });
        if (r.notice) notice = r.notice;
      }
      // 계산하는 사이에 날 나누기 · 합치기 · 다른 날로 옮기기로 필지 묶음이 바뀌었으면 맞지 않는 결과이므로 쓰지 않는다
      if (latestResult.current && !sameGroups(latestResult.current, base)) {
        setCompareNote("계산하는 동안 날마다의 필지가 바뀌어서 이 결과는 쓰지 않았어요. 다시 눌러 주세요.");
        return;
      }
      setSaved((current) => ({ ...current, [mode]: assembleOtherResult(base, mode, planned, notice, base.calc) }));
    } catch (e) {
      if (job !== compareJob.current) return;
      if ((e instanceof MatrixRequestError || e instanceof RouteLegsError) && e.unauthorized) {
        router.replace("/login"); // 접속 시간이 지났다
        return;
      }
      setCompareError("길찾기 중 문제가 생겼어요. 잠시 뒤 다시 눌러 주세요.");
    } finally {
      if (job === compareJob.current) setComputing(null);
    }
  }

  /** [이 수단으로 보기]: 계산해 둔 결과로 바꾼다. 조사 기록은 그대로이고, 바꾸기 전 결과는 카드로 남는다 */
  function handleUseMode(mode: TravelMode) {
    if (!result || refreshing || computing) return;
    const out = switchResult(result, saved, mode, ++routeJob.current);
    if (!out) return;
    const left = result.settings.mode;
    setStepAt(null);
    setResult(out.result);
    setSaved(out.saved);
    setKept((current) => [...current.filter((m) => m !== mode && m !== left), left]);
    setCompareError("");
    setCompareNote(`${MODE_LABELS[mode]} 결과로 바꿨어요. 조사 기록은 그대로예요. 지도 · 순서표 · 엑셀도 이 결과로 바뀌어요.`);
  }

  /** 비교 탭의 카드: 자차 · 대중교통 순서로 고정한다 */
  const compareCards: CompareCard[] = result
    ? (Object.keys(MODE_LABELS) as TravelMode[]).map((mode) => {
        const isCurrent = mode === result.settings.mode;
        // 계산해 둔 뒤 날마다의 필지가 바뀌었으면(나누기 · 합치기 · 다른 날로 옮기기) 맞지 않으니 보여 주지 않는다
        const stored = saved[mode];
        const source = isCurrent ? result : stored && sameGroups(stored, result) ? stored : undefined;
        const sizes = dayGroups(result).map((g) => g.length);
        return {
          mode,
          status: isCurrent ? "current" : source ? "saved" : computing === mode ? "loading" : "none",
          summary: source ? cardSummary(source.days ?? [source.plan], source.settings) : null,
          calls: estimateCalls(mode, sizes, result.settings.endMode),
          kept: kept.includes(mode) && !!source,
        };
      })
    : [];

  // 확인 중인 구간을 길찾기에 묻는다. 마지막으로 순서를 바꾼 뒤 0.5초 동안 더 바꾸지 않으면 묻고, 이미 묻고 있는 쌍은 다시 묻지 않는다.
  const asking = useRef<Set<string>>(new Set());
  const askPending = useEffectEvent(() => {
    if (!result) return;
    const { calc, settings } = result;
    const fetchLegs = LEG_FETCHERS[settings.mode];
    const receive = (request: LegRequest, actual: LegActual) => setResult((current) => (current ? applyAnswers(current, calc, [{ request, actual }]) : current));
    for (const request of pendingRequests(result)) {
      const id = `${calc}|${request.key}`;
      if (asking.current.has(id)) continue;
      asking.current.add(id);
      fetchLegs(request.points)
        .then(([actual]) => receive(request, actual ?? { ok: false }))
        .catch((e) => {
          if (e instanceof RouteLegsError && e.unauthorized) router.replace("/login"); // 접속 시간이 지났다
          else receive(request, { ok: false }); // 못 받은 구간은 추정값으로 남는다
        })
        .finally(() => asking.current.delete(id));
    }
  });
  /** 방문 순서가 바뀔 때마다 달라지는 값 */
  const orderKey = result ? `${result.calc}:${(result.days ?? [result.plan]).map((p) => p.orderIds.join()).join("/")}` : "";
  useEffect(() => {
    if (!orderKey) return;
    const timer = setTimeout(() => askPending(), ASK_DELAY_MS);
    return () => clearTimeout(timer);
  }, [orderKey]);

  // 결과표에서 필지 하나를 다른 자리로 옮긴다: 바로 새 순서로 다시 계산하고, 아는 구간은 그대로 쓰며 새 구간만 확인 중이 된다.
  // 여러 날로 나눈 상태에서는 지금 보고 있는 일차 안에서만 순서가 바뀐다.
  function handleMove(from: number, to: number) {
    if (routing) return;
    setResult((current) => (current ? reorderResult(current, from, to) : current));
  }

  // 지도에서 번호를 끌어 다른 번호에 놓으면 두 필지의 순서를 맞바꾼다 (다른 날 사이에서도)
  function handleSwap(a: string, b: string) {
    if (routing) return;
    setResult((current) => (current ? swapResult(current, a, b) : current));
  }

  /** 되돌리기 알림은 잠깐만 띄운다. 새로 바꾸면 그 바꾸기의 알림으로 다시 센다 */
  const undo = result?.undo ?? null;
  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setResult((current) => (current?.undo === undo ? { ...current, undo: null } : current)), UNDO_MS);
    return () => clearTimeout(timer);
  }, [undo]);

  /** 지도에서 번호를 짧게 눌렀을 때의 작은 창: 앞 · 뒤 순서로, 다른 날로 옮기기 */
  function renderLabelMenu(id: string, close: () => void) {
    if (!result) return null;
    const plans = result.days ?? [result.plan];
    const day = plans.findIndex((p) => p.orderIds.includes(id));
    if (day < 0) return null;
    const at = plans[day].orderIds.indexOf(id);
    return (
      <LabelMenu
        title={result.days ? `${day + 1}-${at + 1}` : `${at + 1}`}
        address={result.parcels.find((p) => p.id === id)?.address ?? ""}
        canPrev={at > 0}
        canNext={at < plans[day].orderIds.length - 1}
        moveTo={(result.days ?? []).flatMap((p, other) => (other === day ? [] : [{ day: other, size: p.orderIds.length + 1 }]))}
        onStep={(step) => {
          close();
          setResult((current) => (current ? stepResult(current, id, step) : current));
        }}
        onMoveDay={(to) => {
          close();
          // 받는 날이 꺼져 있으면 켠다. 하루로 합쳐지면 꺼 둔 날이 없다
          setResult((current) => {
            if (!current) return current;
            const moved = moveDayResult(current, id, to);
            return { ...moved, hiddenDays: moved.days ? moved.hiddenDays.filter((d) => d !== to) : [] };
          });
        }}
        onClose={close}
      />
    );
  }

  // 필지가 많을 때 하루 18곳씩 나눈다. 끊는 자리에서 새로 생긴 구간만 확인한다.
  function handleSplit() {
    if (routing || refreshing) return;
    setStepAt(null);
    setResult((current) => (current && !current.days ? { ...splitResult(current), hiddenDays: [] } : current));
  }

  /** 나눈 일정을 하나로 합친다 (바꾼 순서는 1일차부터 이어 붙인다) */
  function handleMerge() {
    if (refreshing) return;
    setStepAt(null);
    setResult((current) => (current ? { ...mergeResult(current), hiddenDays: [] } : current));
  }

  function handleSelectDay(index: number) {
    // 고른 날은 지도에서도 보이게 한다. 구간 보기는 날을 바꾸면 끝낸다
    setStepAt(null);
    setFocusId(null); // 그래프가 고른 날을 보게
    setResult((current) => (current && current.days && index >= 0 && index < current.days.length ? { ...current, dayIndex: index, hiddenDays: current.hiddenDays.filter((d) => d !== index) } : current));
  }

  /** 지도에서 한 날을 켜고 끈다 (순서표 · 엑셀 · 인쇄는 고른 일차 그대로) */
  function handleShowDay(index: number, shown: boolean) {
    setResult((current) => (current ? { ...current, hiddenDays: shown ? current.hiddenDays.filter((d) => d !== index) : [...current.hiddenDays, index] } : current));
  }

  function handleError(e: unknown) {
    if (e instanceof GeocodeRequestError && e.unauthorized) {
      router.replace("/login");
      return;
    }
    const message = e instanceof Error ? e.message : "위치를 찾는 중 문제가 생겼어요.";
    setLookup((l) => ({ ...l, working: false, error: message }));
  }

  // 새 파일: 합친 주소를 모두 좌표로 바꿔 필지를 만든다
  async function findLocations(merged: MergedAddress[]) {
    setParcels([]);
    setRecords({});
    setSavedSnapshot(snapshotRecords({}));
    setPickingId(null);
    setPickNotice("");
    setSelectedIds([]);
    setSelectNotice("");
    clearResult();
    setLookup({ working: true, done: 0, total: merged.length, error: "" });
    try {
      const results = await geocodeAddresses(
        merged.map((m) => m.address),
        (done, total) => setLookup((l) => ({ ...l, done, total })),
      );
      setParcels(buildParcels(merged, results));
      setLookup({ working: false, done: merged.length, total: merged.length, error: "" });
    } catch (e) {
      handleError(e);
    }
  }

  // 붙여넣은 주소: 지금 목록은 그대로 두고 새 주소만 위치를 찾아 이어서 추가한다 (선택·조사 기록 유지)
  async function addLocations(merged: MergedAddress[]) {
    clearResult(); // 필지가 늘면 이전 결과는 더 이상 맞지 않는다
    setLookup({ working: true, done: 0, total: merged.length, error: "" });
    try {
      const results = await geocodeAddresses(
        merged.map((m) => m.address),
        (done, total) => setLookup((l) => ({ ...l, done, total })),
      );
      setParcels((current) => [...current, ...buildParcels(merged, results)]);
      setLookup({ working: false, done: merged.length, total: merged.length, error: "" });
    } catch (e) {
      handleError(e);
    }
  }

  // 일시 오류로 못 찾은 필지만 다시 찾는다 (이미 위치가 있는 필지는 건드리지 않음)
  async function retryFailed() {
    const failed = parcels.filter((p) => p.lookupFailed);
    if (failed.length === 0) return;
    setLookup({ working: true, done: 0, total: failed.length, error: "" });
    try {
      const results = await geocodeAddresses(
        failed.map((p) => p.address),
        (done, total) => setLookup((l) => ({ ...l, done, total })),
      );
      setParcels((current) => applyRetryResults(current, results));
      setLookup({ working: false, done: failed.length, total: failed.length, error: "" });
    } catch (e) {
      handleError(e);
    }
  }

  // 목록 체크박스나 지도 마커로 필지를 선택·해제한다 (위치 찍는 중에는 마커 클릭을 무시)
  function handleToggle(id: string) {
    if (pickingId) return;
    const result = toggleSelection(selectedIds, id, parcels);
    setSelectedIds(result.selected);
    setSelectNotice(result.blocked ? BLOCKED_MESSAGES[result.blocked] : "");
    clearResult();
  }

  // 선택한 필지를 목록에서 지운다 (그 필지의 조사 기록도 함께 지움). 되돌릴 수 없어 먼저 확인한다.
  function handleDeleteSelected() {
    if (pickingId || selectedIds.length === 0) return;
    const ok = window.confirm(
      `선택한 필지 ${selectedIds.length}곳을 목록에서 삭제할까요?
입력한 조사 기록도 함께 지워지고, 되돌릴 수 없어요.`,
    );
    if (!ok) return;
    const gone = new Set(selectedIds);
    setParcels((current) => removeParcels(current, selectedIds));
    setRecords((current) => Object.fromEntries(Object.entries(current).filter(([id]) => !gone.has(id))));
    setSelectedIds([]);
    setSelectNotice(`선택한 ${gone.size}곳을 목록에서 삭제했어요.`);
    clearResult();
  }

  function handleSelectAll() {
    const { selected, truncated } = selectFirst(parcels);
    setSelectedIds(selected);
    setSelectNotice(truncated ? `${selected.length}개까지만 선택했어요. 한 동선에는 30필지까지 넣을 수 있어요.` : "");
    clearResult();
  }

  // ── 필지 묶음 (nice 2): 이 컴퓨터의 브라우저에만 저장, 주소와 좌표만 ──
  /** 새 목록으로 저장하고 화면에 반영한다. 저장소를 쓸 수 없으면 화면에서만 유지된다고 알린다. */
  function commitGroups(next: ParcelGroup[], at: "list" | "save", message: string) {
    setGroups(next);
    setGroupNotice({ at, text: saveGroups(next) ? message : `${message} (다만 이 브라우저가 저장을 막아서 창을 닫으면 사라져요.)` });
  }

  function handleSaveGroup(name: string): boolean {
    const chosen = parcels.filter((p) => selectedIds.includes(p.id));
    const r = addGroup(groups, name, chosen);
    if (!r.ok) {
      setGroupNotice({ at: "save", text: r.message });
      return false;
    }
    commitGroups(r.groups, "save", `'${r.groups[r.groups.length - 1].name}' 묶음을 저장했어요.`);
    return true;
  }

  function handleRenameGroup(id: string, name: string): boolean {
    const r = renameGroup(groups, id, name);
    if (!r.ok) {
      setGroupNotice({ at: "list", text: r.message });
      return false;
    }
    commitGroups(r.groups, "list", "이름을 바꿨어요.");
    return true;
  }

  function handleDeleteGroup(id: string) {
    commitGroups(deleteGroup(groups, id), "list", "묶음을 지웠어요.");
  }

  function handleLoadGroup(id: string) {
    const group = groups.find((g) => g.id === id);
    if (!group || pickingId) return;
    const r = applyGroup(parcels, group);
    setParcels(r.parcels);
    setSelectedIds(r.selectedIds);
    setSelectNotice("");
    clearResult();
    setGroupNotice({
      at: "loaded",
      text: `'${group.name}' 묶음의 ${r.selectedIds.length}곳을 골랐어요.` + (r.added > 0 ? ` (올린 목록에 없던 ${r.added}곳은 저장된 위치로 더했어요.)` : ""),
    });
    goToStep(2);
    window.scrollTo(0, 0); // 휴대폰 폭에서는 지도와 안내 · 필지 목록이 보이게
  }

  function handleClearSelection() {
    setSelectedIds([]);
    setSelectNotice("");
    clearResult();
  }

  function startPicking(id: string) {
    setPickNotice("");
    setPickingId(id);
    setWantedTab("map");
    window.scrollTo(0, 0);
  }

  // 지도를 클릭하면 찍는 중인 필지(또는 출발지)의 위치로 정한다
  function handleMapPick(coord: Coord) {
    if (!pickingId) return;
    if (!isInKorea(coord)) {
      setPickNotice("대한민국 안의 위치를 찍어 주세요.");
      return;
    }
    if (pickingId === ORIGIN_PICK) {
      // 미리 넣은 출발지의 주소 글은 새로 찍은 곳과 맞지 않으니 지운다
      setOrigin((o) => ({ ...o, address: o.recent ? "" : o.address, coord, status: "found", message: "", recent: false }));
    } else {
      setParcels((current) => setManualLocation(current, pickingId, coord));
    }
    clearResult(); // 위치가 바뀌었으니 이전 결과는 맞지 않는다
    setPickingId(null);
    setPickNotice("위치를 정했어요.");
  }

  // 출발지 주소를 바꾸면 이전에 정한 위치는 무효가 된다
  function handleOriginAddressChange(address: string) {
    setOrigin({ address, coord: null, status: "idle", message: "" });
    clearResult();
  }

  async function findOrigin() {
    const address = origin.address.trim();
    if (address === "") return;
    setOrigin((o) => ({ ...o, status: "searching", message: "", recent: false }));
    try {
      const [result] = await geocodeAddresses([address]);
      if (result?.status === "found" && result.coord) {
        setOrigin((o) => ({ ...o, coord: result.coord ?? null, status: "found", message: "" }));
      } else if (result?.status === "notFound") {
        setOrigin((o) => ({
          ...o,
          coord: null,
          status: "notFound",
          message: "출발지 위치를 찾지 못했어요. 주소를 확인하거나 ▾에서 지도에서 직접 찍어 주세요.",
        }));
      } else {
        setOrigin((o) => ({ ...o, coord: null, status: "error", message: "일시적인 오류예요. 잠시 뒤 다시 눌러 주세요." }));
      }
    } catch (e) {
      if (e instanceof GeocodeRequestError && e.unauthorized) {
        router.replace("/login");
        return;
      }
      setOrigin((o) => ({
        ...o,
        coord: null,
        status: "error",
        message: e instanceof Error ? e.message : "위치를 찾는 중 문제가 생겼어요.",
      }));
    }
  }

  const parcelCount = viewPlan?.orderIds.length ?? 0;
  // [내비로 보내기]는 자차 결과에서만 (DESIGN 3.4). 나눈 동선이면 지금 고른 날
  const canNavSend = result?.settings.mode === "car" && parcelCount > 0;
  function openNavSend() {
    if (!result || !viewPlan || !viewSettings) return;
    const day = navDayFromPlan(viewSettings, viewPlan, result.parcels, result.days ? { index: result.dayIndex, count: result.days.length } : null, heights);
    const link = navLinkUrl(window.location.origin, day);
    // 휴대폰에서 만든 동선이면 같은 목록을 새 탭으로 바로 연다 (결과 화면은 그대로 남는다)
    if (phonePlatform(navigator.userAgent, navigator.maxTouchPoints)) {
      window.open(link, "_blank", "noopener");
      return;
    }
    setNavSend({ day, link });
  }
  const tabClass = (on: boolean) =>
    `flex h-14 items-center border-b-[3px] px-3 text-sm whitespace-nowrap disabled:text-gray-500 md:px-4 ${on ? "border-ink font-bold" : "border-transparent text-muted"}`;

  return (
    <div className="print-root flex min-h-dvh flex-col md:h-dvh md:overflow-hidden">
      {printing && result && viewPlan && viewSettings && (
        <PrintPreview
          settings={viewSettings}
          plan={viewPlan}
          parcels={result.parcels}
          color={result.days ? DAY_COLORS[result.dayIndex % DAY_COLORS.length] : MODE_COLORS[result.settings.mode]}
          day={result.days ? { index: result.dayIndex, count: result.days.length } : null}
          records={records}
          excludedCount={result.excluded.length}
          heights={heights}
          onClose={() => setPrinting(false)}
        />
      )}
      {navSend && <NavSendDialog day={navSend.day} link={navSend.link} split={!!result?.days} onClose={() => setNavSend(null)} />}
      {/* 머리: 높이는 늘 같다 (지도 상자 크기가 창 크기로만 정해지게) */}
      <header className="no-print grid h-[97px] shrink-0 grid-cols-[1fr_auto] grid-rows-[48px_48px] items-center gap-x-3 border-b border-line bg-white px-3 md:h-[57px] md:grid-cols-[auto_1fr_auto] md:grid-rows-[56px] md:px-5">
        <div className="flex items-baseline gap-2 whitespace-nowrap">
          <Logo size={24} className="self-center" />
          <h1 className="text-base font-bold">실태조사 길잡이</h1>
          {/* 문제를 알릴 때 같이 보내 달라고 하는 버전 (플랜 13, DESIGN 7.3) */}
          <span data-testid="app-version" className="text-[11px] text-muted">
            {versionLabel(process.env.NEXT_PUBLIC_APP_VERSION)}
          </span>
        </div>
        <div className="order-3 col-span-2 flex justify-center overflow-x-auto md:order-2 md:col-span-1">
          <StepNav current={step} facts={facts} onSelect={goToStep} />
        </div>
        <div className="order-2 flex items-center gap-1 md:order-3">
          <a href="/guide" target="_blank" rel="noopener" data-testid="guide-link" className="btn btn-text whitespace-nowrap">
            사용법 ↗<span className="sr-only"> (새 탭)</span>
          </a>
          <LogoutButton />
        </div>
      </header>

      <div className="print-flow flex flex-col md:min-h-0 md:flex-1 md:flex-row">
        {/* 왼쪽 패널: 단계마다 내용이 바뀐다. 입력한 값과 안내가 남도록 숨기기만 한다 */}
        <aside data-testid="panel" onClickCapture={ignoreSecondClick} className="no-print relative order-2 flex w-full flex-col md:order-1 md:w-96 md:shrink-0 md:border-r md:border-line">
          {/* 첫 줄: 탭 줄과 높이가 같다. 패널을 스크롤해도 그 자리에 있다 */}
          {step > 1 && (
            <div className="flex h-14 shrink-0 items-center gap-2.5 border-b border-line bg-white px-3">
              <button type="button" data-testid="step-back" onClick={() => goToStep((step - 1) as Step)} className="btn">
                <span aria-hidden>←</span> 뒤로
              </button>
              <h2 className="text-[15px] font-bold">{STEPS[step - 1].label}</h2>
            </div>
          )}
          <div ref={panelRef} data-testid="panel-body" className="flex flex-col gap-4 p-3 md:min-h-0 md:flex-1 md:overflow-y-auto">
          {step < 3 && lookup.working && (
            <p className="card" aria-live="polite">
              위치 찾는 중… {lookup.done}/{lookup.total}
            </p>
          )}
          {step < 3 && lookup.error && (
            <p role="alert" className="card text-red-700">
              {lookup.error}
            </p>
          )}

          {step === 1 && groups.length > 0 && (
            <div role="group" aria-label="목록 가져오는 방법" className="grid shrink-0 grid-cols-2 overflow-hidden rounded-lg border border-line-strong bg-white text-[13px]">
              {(["upload", "groups"] as const).map((from) => (
                <button
                  key={from}
                  type="button"
                  data-testid={`source-${from}`}
                  aria-pressed={source === from}
                  onClick={() => setSource(from)}
                  className={`flex min-h-(--tap) cursor-pointer items-center justify-center gap-1.5 -outline-offset-2 ${source === from ? "bg-ink font-bold text-white" : ""}`}
                >
                  {from === "upload" ? "새 목록 올리기" : "저장한 묶음"}
                  {from === "groups" && <span className="rounded-full bg-line px-2 text-[11px] leading-[18px] text-ink">{groups.length}</span>}
                </button>
              ))}
            </div>
          )}

          <section aria-labelledby="sec-upload" hidden={step !== 1 || showGroups} className="card">
            <h2 id="sec-upload" className="section-title">목록 올리기</h2>
            <UploadPanel
              onLoaded={findLocations}
              onAdd={addLocations}
              existingAddresses={parcels.map((p) => p.address)}
              nextRow={parcels.reduce((max, p) => Math.max(max, ...p.rowNumbers), 0)}
              disabled={lookup.working}
            />
            {parcels.length > 0 && (
              <p className="mt-2 text-xs text-muted">
                지금 목록에 필지 {parcels.length}곳{parcels.some((p) => p.needsCheck) ? ` (확인 필요 ${parcels.filter((p) => p.needsCheck).length}곳)` : ""}
              </p>
            )}
          </section>

          <section aria-labelledby="sec-pick" hidden={step !== 2} className="card">
            {noticeAt("loaded") && (
              <p data-testid="group-loaded" role="status" aria-live="polite" className="mb-2 text-xs font-medium">
                {noticeAt("loaded")}
              </p>
            )}
            <ParcelList
              parcels={parcels}
              selectedIds={selectedIds}
              notice={selectNotice}
              onToggle={handleToggle}
              onSelectAll={handleSelectAll}
              onClearSelection={handleClearSelection}
              onDeleteSelected={handleDeleteSelected}
              onRepick={startPicking}
              pickingId={pickingId}
            />
            <NeedsCheckList parcels={parcels} onRetry={retryFailed} onPick={startPicking} pickingId={pickingId} busy={lookup.working} />
            {pickNotice && !pickingId && (
              <p className="mt-2 text-sm" aria-live="polite">{pickNotice}</p>
            )}
            <SaveGroupRow selectedCount={selectedIds.length} groupCount={groups.length} notice={noticeAt("save")} onSave={handleSaveGroup} />
          </section>

          {/* 묶음이 많아도 목록 안에서만 스크롤한다 (PC) */}
          <div hidden={step !== 1 || (groups.length > 0 && !showGroups)} className="md:flex md:min-h-60 md:flex-1 md:flex-col">
            <SavedGroups groups={groups} notice={noticeAt("list")} onLoad={handleLoadGroup} onRename={handleRenameGroup} onDelete={handleDeleteGroup} />
          </div>

          <section aria-labelledby="sec-settings" hidden={step !== 2} className="card">
            <h2 id="sec-settings" className="section-title">동선 설정</h2>
            <RouteSettingsForm
              origin={origin}
              onOriginAddressChange={handleOriginAddressChange}
              onFindOrigin={findOrigin}
              onPickOrigin={() => startPicking(ORIGIN_PICK)}
              pickingOrigin={pickingOrigin}
              places={places}
              placeNotice={placeNotice}
              onSelectPlace={selectPlace}
              recentTimes={departTimes}
              onSaveFavorite={saveFavorite}
              onRemoveFavorite={(id) => updatePlaces({ ...places, favorites: removeFavorite(places.favorites, id) })}
              onRemoveRecent={(p) => updatePlaces({ ...places, recents: removeRecent(places.recents, p.coord) })}
              onClearPlaces={() => updatePlaces(EMPTY_PLACES)}
              selectedCount={selectedIds.length}
              busy={routing}
              lookingUp={lookup.working}
              onSubmit={makeRoute}
              onChange={() => {
                setSettingsChanged(true);
                resetCompare(); // 설정을 바꾸면 비교하려고 계산해 둔 결과는 맞지 않는다
              }}
              followMode={result?.settings.mode}
              footer={footer}
            />
          </section>

          {step === 3 &&
            (routing ? (
              <p className="card" aria-live="polite">길을 찾아 짧게 다닐 순서를 계산하는 중이에요…</p>
            ) : (
              result && (
                <ResultOverview
                  settings={result.settings}
                  plan={result.plan}
                  days={result.days}
                  dayIndex={result.dayIndex}
                  parcels={result.parcels}
                  excludedCount={result.excluded.length}
                  stale={settingsChanged}
                  unsaved={unsaved}
                  refreshing={refreshing}
                  onSelectDay={handleSelectDay}
                  hiddenDays={result.hiddenDays}
                  onShowDay={handleShowDay}
                  legend={legendItems(result.settings.mode, drawing?.lines ?? [])}
                  zonesShown={views.zones && !!drawing?.zones.length}
                  parkingShown={views.parking && !!drawing?.parking.length}
                  heightsShown={Object.values(drawing?.labels ?? {}).some((l) => l.elevation !== undefined)}
                  heights={heights}
                  focusId={focusId}
                  onFocus={setFocusId}
                  showArrows={showArrows}
                  onShowArrows={setShowArrows}
                  onSplit={handleSplit}
                  onMerge={handleMerge}
                />
              )
            ))}
          </div>
          {/* 맨 아래에 붙은 단추: 패널을 스크롤하지 않아도 보인다. 휴대폰 폭에서는 패널이 보이는 동안 화면 맨 아래에 붙는다 */}
          <div data-testid="panel-foot" hidden={step === 3} className="sticky bottom-0 z-10 shrink-0 border-t border-line bg-white px-3 py-2.5">
            {step === 1 && (
              <button type="button" data-testid="step-next" disabled={parcels.length === 0 || lookup.working} onClick={() => goToStep(2)} className="btn btn-primary btn-main">
                다음: 고르기 · 설정
              </button>
            )}
            {/* ②의 [동선 만들기]는 동선 설정 폼이 여기에 그린다 */}
            <div ref={setFooter} hidden={step !== 2} />
          </div>
        </aside>

        {/* 휴대폰 폭의 순서표 탭에서는 이 칸을 풀어(contents), 탭 줄이 아래의 패널까지 화면 위에 남게 한다 */}
        <main className={`print-flow order-1 flex min-w-0 flex-col md:order-2 md:flex-1 ${tab !== "map" ? "max-md:contents" : ""}`}>
          {/* 탭 줄: 결과가 없어도 자리를 차지한다 (결과가 나올 때 지도가 줄지 않게) */}
          <div className={`no-print flex h-14 shrink-0 items-center justify-between gap-2 border-b border-line bg-white px-2 md:px-4 ${tab !== "map" ? "max-md:sticky max-md:top-0 max-md:z-30" : ""}`}>
            <div role="tablist" aria-label="결과 보기" className="flex">
              <button type="button" role="tab" data-testid="tab-map" aria-selected={tab === "map"} onClick={() => showTab("map")} className={tabClass(tab === "map")}>
                지도
              </button>
              <button type="button" role="tab" data-testid="tab-table" aria-selected={tab === "table"} disabled={!result} onClick={() => showTab("table")} className={tabClass(tab === "table")}>
                순서표
              </button>
              <button type="button" role="tab" data-testid="tab-compare" aria-selected={tab === "compare"} disabled={!result || result.parcels.length === 0} aria-label="이동 수단 비교" onClick={() => showTab("compare")} className={tabClass(tab === "compare")}>
                <span className="md:hidden">비교</span>
                <span className="max-md:hidden">이동 수단 비교</span>
              </button>
            </div>
            <div className="flex gap-2">
              {canNavSend && (
                <button type="button" data-testid="nav-send" aria-label="내비로 보내기" onClick={openNavSend} disabled={refreshing} className="btn whitespace-nowrap max-md:px-2.5">
                  <span className="md:hidden">내비</span>
                  <span className="max-md:hidden">내비로 보내기</span>
                </button>
              )}
              <button type="button" data-testid="print" onClick={() => (viewPlan && viewPlan.orderIds.length > 0 ? setPrinting(true) : window.print())} disabled={parcelCount === 0} aria-label="인쇄용 화면" className="btn whitespace-nowrap max-md:px-2.5">
                <span className="md:hidden">인쇄</span>
                <span className="max-md:hidden">인쇄용 화면</span>
              </button>
              {result && viewPlan && viewSettings ? (
                <ExportButton
                  checking={refreshing}
                  settings={viewSettings}
                  plan={viewPlan}
                  parcels={result.parcels}
                  excluded={result.excluded}
                  records={records}
                  onDownloaded={(saved) => setSavedSnapshot(snapshotRecords(saved))}
                />
              ) : (
                <button type="button" disabled aria-label="엑셀 내려받기" className="btn btn-primary whitespace-nowrap max-md:px-2.5">
                  <span className="md:hidden">엑셀</span>
                  <span className="max-md:hidden">엑셀 내려받기</span>
                </button>
              )}
            </div>
          </div>

          {/* 지도 상자: PC는 남은 자리 전부, 휴대폰 폭은 화면 높이의 절반. 크기는 창 크기로만 정해진다.
              휴대폰 폭의 순서표 탭에서는 상자만 순서표 길이만큼 늘어난다 (지도는 그 크기 그대로 뒤에 둔다) */}
          <div className={`group/map print-flow relative shrink-0 md:h-auto md:min-h-0 md:flex-1 ${tab !== "map" ? "min-h-[50svh]" : "h-[50svh]"}`}>
            <div className="no-print absolute inset-x-0 top-0 isolate h-[50svh] md:bottom-0 md:h-auto">
              <KakaoMap
                parcels={parcels}
                origin={origin.coord}
                route={drawing}
                showArrows={showArrows}
                selectedIds={selectedIds}
                onToggle={handleToggle}
                picking={!!pickingId}
                onPick={handleMapPick}
                onSwap={handleSwap}
                renderMenu={renderLabelMenu}
                focusId={focusId}
                onFocus={setFocusId}
                views={views}
                toggles={
                  result && (
                    <ViewToggles
                      views={views}
                      onViews={setViews}
                      split={!!result.days}
                      car={result.settings.mode === "car"}
                      stepping={stepIndex !== null}
                      onStepping={(on) => {
                        setStepAt(on ? 0 : null);
                        if (on) setViews((v) => ({ ...v, dim: true })); // 지금 구간이 잘 보이게 흐리게도 켠다
                      }}
                    />
                  )
                }
              />
            </div>
            {step === 1 && parcels.length === 0 && tab === "map" && !pickingId && !introClosed && (
              <div className="no-print">
                <MapIntro onClose={() => setIntroClosed(true)} />
              </div>
            )}
            {routing && routeProgress && tab === "map" && <RouteLoading stages={routeProgress.stages} current={routeProgress.current} />}
            {pickingId && (
              <div role="status" className="no-print absolute left-1/2 top-3 z-10 flex w-max max-w-[90%] -translate-x-1/2 items-center gap-3 rounded-lg bg-ink px-4 py-2 text-sm text-white shadow-lg">
                <span>
                  <strong>{pickingOrigin ? "출발지" : pickingParcel?.address}</strong>의 위치를 지도에서 눌러 주세요.
                  {pickNotice && <span className="ml-2 text-amber-300">{pickNotice}</span>}
                </span>
                <button type="button" onClick={() => setPickingId(null)} className="btn shrink-0">
                  취소
                </button>
              </div>
            )}
            {legStep && result && tab === "map" && (
              <div className="no-print absolute inset-x-2 bottom-7 z-20 mx-auto max-w-md group-has-[[data-testid=label-menu]]/map:hidden">
                <StepBand
                  info={legStep}
                  mode={result.settings.mode}
                  day={result.days ? result.dayIndex : null}
                  onMove={(by) => setStepAt((stepIndex ?? 0) + by)}
                  onClose={() => setStepAt(null)}
                />
              </div>
            )}
            {/* 지도와 순서표 어느 쪽에서 바꿔도 아래에 겹쳐 띄운다 (지도 크기는 그대로) */}
            {undo && (
              <div data-testid="undo-toast" role="status" className={`${tab === "map" ? "group-has-[[data-testid=label-menu]]/map:hidden " : "max-md:fixed "}no-print absolute bottom-4 left-1/2 z-30 flex group-has-[[data-testid=step-band]]/map:bottom-40 w-max max-w-[95%] -translate-x-1/2 items-center gap-3 rounded-lg bg-ink py-1.5 pl-4 pr-1.5 text-sm text-white shadow-lg`}>
                <span>{undo.message}</span>
                <button type="button" data-testid="undo" onClick={() => setResult((current) => (current ? undoResult(current) : current))} className="btn shrink-0">
                  되돌리기
                </button>
              </div>
            )}
            {/* 순서표는 지도 상자를 덮는다. PC는 안에서 스크롤하고, 휴대폰 폭은 끝까지 펼쳐 페이지가 스크롤한다. 다른 탭일 때도 인쇄할 수 있게 숨겨 둔다 */}
            {result && viewPlan && viewSettings && (
              <section data-testid="result" aria-label="순서표" className={`print-area relative z-20 min-h-[50svh] bg-bg p-3 md:absolute md:inset-0 md:min-h-0 md:overflow-auto md:p-4 ${tab === "table" ? "" : "hidden"}`}>
                <ResultPanel
                  settings={viewSettings}
                  plan={viewPlan}
                  parcels={result.parcels}
                  days={result.days ? { index: result.dayIndex, count: result.days.length } : null}
                  stale={settingsChanged}
                  excluded={result.excluded}
                  notice={result.notice}
                  records={records}
                  onRecordChange={handleRecordChange}
                  onMove={handleMove}
                />
              </section>
            )}
            {/* 이동 수단 비교도 지도 상자를 덮는다 (순서표와 같은 자리). 인쇄하지 않는다 */}
            {result && tab === "compare" && (
              <section data-testid="compare-panel" aria-label="이동 수단 비교" className="no-print relative z-20 min-h-[50svh] bg-bg p-3 md:absolute md:inset-0 md:min-h-0 md:overflow-auto md:p-4">
                <ModeCompare cards={compareCards} checking={refreshing} note={compareNote} error={compareError} onCompute={handleCompute} onUse={handleUseMode} />
              </section>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
