// 화면 그리기와 이벤트. 데이터 계산은 store.js, 저장은 storage.js가 맡는다.
import {
  todayStr, formatDayLabel, formatDayDot, formatPeriod, nightsLabel, tripCountdown, formatLongDay, formatPillDay, dayTo,
} from "./dates.js";
import {
  getTrip, validateTrip, createTrip, updateTrip, daysLostByPeriodChange,
  setLastTrip, sortTrips, defaultDay,
  addItem, updateItem, deleteItem, moveItem, moveItemToDay, reorderItem, toggleDone, setNotice, mapUrl, mapLabel,
  exportJson, importJson, backupFileName, stalePins, setPin, setDest,
  addCheck, toggleCheck, updateCheck, deleteCheck, CHECK_GROUPS, CHECK_GROUP_LABELS, receiveTrip,
} from "./store.js";
import { load, save, reload, openStorage } from "./storage.js";
import {
  numberPins, distanceMeters, formatDistance, googlePlaceUrl, googleDirectionsUrl, GROUPS, GROUP_LABELS, GROUP_COLORS, GROUP_SOFT,
  pinFromPlace, destFromPlace, searchBias, dayMapView,
} from "./route.js";
import { h, icon, linkParts, objectParticle, openSheet, toast } from "./ui.js";
import { mapsStatus, ensureMaps, retryMaps, onMapsChange, mainMap } from "./mapPanel.js";
import { placeDetails } from "./maps/google.js";
import { placeSearch, miniMapBox, metaOf } from "./placeSearch.js";
import { pickTime } from "./timeWheel.js";
import { pickRange } from "./rangeCalendar.js";
import { enableDragSort } from "./dragSort.js";
import { dayShareText, tripShareText } from "./share.js";
import { encodeTrip, decodeCode, findCode, transferLink, transferMessage, TransferError } from "./transfer.js";
import { SYNC_URL } from "./config.js";
import {
  connect, disconnect, isShared, sharedTrips, share, unshare, endTrip, hideTrip, overlay, keepShared,
} from "./sync/state.js";
import { newSecret, newPhone, openRoom, joinLink, joinMessage, findJoin } from "./sync/seal.js";
import { createClient, phonesIn } from "./sync/client.js";
import {
  newsText, syncRow, syncLine, showStatusIn, sharedBadge, introParts, connectedParts, joinCard, shareField, deleteChoice,
} from "./sync/view.js";

const app = document.getElementById("app");

const opened = openStorage(window);
const storage = opened.storage;
let { state, warning } = load(storage);
warning = opened.warning ?? warning;
let saveFailed = false;

/** 이 폰에 저장한다 */
function saveState(next) {
  state = next;
  saveFailed = !save(storage, state);
}

/** 사용자가 고친 것: 저장하고, 같이 보는 여행이면 다른 폰에도 가게 알린다 */
function keep(next) {
  saveState(next);
  client?.changed();
}

function commit(next) {
  keep(next);
  render();
}

/**
 * 화면이나 시트에 보이던 여행(shown)에서 고친 것을 지금 여행에 얹는다.
 * 보고 있는 사이 다른 폰이 고쳤으면 그것도 남고, 여행이 없어졌으면 이 폰에만 있는 여행으로 되살린다.
 */
const edited = (shown, change) => overlay(state, shown, getTrip(change({ trips: [shown] }), shown.id));

/** 일정이나 체크리스트 줄(id)을 지운다. 보고 있는 사이 다른 폰이 고친 것이면 지우지 않고 까닭을 알린다 */
function removeLine(shown, id, change) {
  if (!getTrip(state, shown.id)) return; // 그 사이 여행이 없어졌다. 고친 것으로 넣으면 여행이 되살아난다
  commit(edited(shown, change));
  const { days, checklist } = getTrip(state, shown.id);
  const left = [...Object.values(days).flatMap((d) => d.items), ...checklist].some((line) => line.id === id);
  if (left) toast("다른 폰에서 방금 고쳐서 지우지 않았어요");
}

// 같이 보기를 쓸 수 있는지: 저장소 주소가 있고(비우면 이 기능만 꺼진다), 브라우저가 암호와 실시간 받기를 할 줄 안다
const syncOn = Boolean(SYNC_URL && globalThis.crypto?.subtle && globalThis.EventSource);
const sharedNow = (tripId) => syncOn && isShared(state, tripId);

// ---- 카테고리 표시: 연한 색 동그라미 안 진한 색 아이콘, 연한 바탕에 진한 글자 이름표 ----
const catKey = (key) => (GROUPS.includes(key) ? key : "etc");
/** 카테고리 색을 CSS 변수(--cat 진한 색, --cat-soft 연한 색)로 넘긴다 */
const catVars = (key) => `--cat: ${GROUP_COLORS[catKey(key)]}; --cat-soft: ${GROUP_SOFT[catKey(key)]}`;

function catCircle(key, iconSize = 22, extraClass = "") {
  return h("span", { class: `cat-circle${extraClass ? ` ${extraClass}` : ""}`, style: catVars(key) }, icon(`cat-${catKey(key)}`, iconSize));
}

function catChip(key) {
  return h("span", { class: "cat-chip", style: catVars(key) }, GROUP_LABELS[catKey(key)]);
}

// ---- 라우팅 ----
function parseRoute() {
  const [path, query = ""] = location.hash.replace(/^#/, "").split("?");
  const params = new URLSearchParams(query);
  const parts = path.split("/").filter(Boolean);
  if (parts[0] === "new") return { name: "new" };
  if (parts[0] === "backup") return { name: "backup" };
  if (parts[0] === "r") return { name: "receive" }; // 다른 폰이 보낸 링크: 코드는 receiveView가 주소에서 찾는다
  if (parts[0] === "j") return { name: "join" }; // 다른 폰이 보낸 연결 링크
  if (parts[0] === "sync" && syncOn) return { name: "sync" };
  if (parts[0] === "trip" && parts[1]) {
    const name = parts[2] === "edit" ? "edit" : parts[2] === "list" ? "checklist" : "trip";
    return { name, tripId: parts[1], day: params.get("day") };
  }
  return { name: "list" };
}

function banners() {
  return [
    warning && h("div", { class: "banner banner-warn" }, warning),
    saveFailed && h("div", { class: "banner banner-error" }, "저장하지 못했어요. 브라우저 저장 공간을 확인해 주세요."),
  ];
}

let afterRender = []; // 화면을 바꾼 뒤에 할 일(지도처럼 화면에 붙은 뒤라야 되는 것)

/** 뒤에서 바뀐 것(지도 상태, 30일 갱신)은 일정 화면에만 보인다. 여행 설정을 다시 그리면 적던 내용이 지워지므로 그때는 그리지 않는다 */
function renderIfTripView() {
  if (parseRoute().name === "trip") render();
}

// 다른 폰이나 이 폰의 다른 창이 고친 것을 저절로 보여 주는 화면. 여행 설정 등은 다시 그리면 적던 내용이 지워진다
const LIVE_SCREENS = ["list", "trip", "checklist", "sync"];
const SETTLE_MS = 300; // 손을 떼면 누르기(click)가 지나갈 때까지, 칸을 떠나면 다음 칸으로 갈 때까지 기다린다
let stale = false; // 화면보다 새로운 내용이 있다
let pressing = false; // 누르고 있다(카드를 끄는 중일 수도 있다)
let keyboardUp = false; // 화면 자판이 떠 있다
let putAway = false; // 자판만 내렸다: 안드로이드는 뒤로 가기로 자판을 내려도 적던 칸에 커서가 남는다
let lastTouch = 0;
let drawTimer = null;

/** 뒤에서 내용이 바뀌었다: 하던 일이 끝나는 대로 다시 그린다 */
function refresh() {
  stale = true;
  clearTimeout(drawTimer);
  drawTimer = setTimeout(drawWhenIdle, 0);
}

function drawWhenIdle() {
  clearTimeout(drawTimer);
  const typing = !putAway && app.contains(document.activeElement) && document.activeElement.matches("input[type=text], textarea");
  if (!stale || pressing || typing || !LIVE_SCREENS.includes(parseRoute().name)) return; // 하던 일이 끝나면 다시 불린다
  const wait = lastTouch + SETTLE_MS - performance.now();
  if (wait > 0) drawTimer = setTimeout(drawWhenIdle, wait);
  else render();
}

/** 손을 뗐거나, 칸을 떠났거나, 자판을 내렸거나, 화면을 밀었다 */
function touched() {
  lastTouch = performance.now();
  if (stale) drawWhenIdle();
}

function render({ resetScroll = false } = {}) {
  stale = false;
  let route = parseRoute();
  const trip = route.tripId ? getTrip(state, route.tripId) : null;
  if (route.tripId && !trip) {
    // 없는 여행(지웠거나 다른 폰이 없앴다). 주소도 목록으로 바꿔서, 그 여행이 다시 생겨도 보던 목록이 갑자기 바뀌지 않게 한다
    history.replaceState(null, "", "#/");
    route = { name: "list" };
    resetScroll = true;
  }
  // 지도 판의 목록과 Day 줄은 저마다 따로 스크롤되므로, 다시 그려도 보던 자리를 지킨다
  const keepSheetScroll = resetScroll ? 0 : app.querySelector(".sheet-scroll")?.scrollTop ?? 0;
  const keepPillScroll = resetScroll ? null : app.querySelector(".day-pills")?.scrollLeft;
  afterRender = [];
  let view;
  if (route.name === "new") view = tripForm(null);
  else if (route.name === "edit") view = tripForm(trip);
  else if (route.name === "trip") view = tripView(trip, route);
  else if (route.name === "checklist") view = checklistView(trip, route);
  else if (route.name === "backup") view = backupView();
  else if (route.name === "receive") view = receiveView();
  else if (route.name === "join") view = joinView();
  else if (route.name === "sync") view = syncView();
  else view = listView();
  app.replaceChildren(...banners().filter(Boolean), view);
  app.classList.toggle("map-layout", view.classList.contains("has-map"));
  if (resetScroll) window.scrollTo(0, 0);
  const sheetScroll = app.querySelector(".sheet-scroll");
  if (sheetScroll) sheetScroll.scrollTop = keepSheetScroll;
  const active = app.querySelector(".day-pill[aria-current=page]");
  if (active) {
    const nav = active.parentElement;
    nav.scrollLeft = keepPillScroll ?? active.offsetLeft - nav.clientWidth / 2 + active.clientWidth / 2;
  }
  for (const fn of afterRender) fn();
}

// ---- 여행 목록 ----
const tripIcon = (region) => (region === "domestic" ? "car" : "plane");

/** "12.14(월) – 12.16(수) · 2박 3일" */
const periodText = (trip, today) => `${formatPeriod(trip.start, trip.end, today)} · ${nightsLabel(trip.start, trip.end)}`;

/** 큰 카드 모래색 띠의 장식(시안 A): 아래 물결선, 점선 길, 양 끝 점. 띠 가운데 흰 동그라미 안에 탈것을 얹는다 */
function heroArt() {
  const ns = "http://www.w3.org/2000/svg";
  const el = (tag, attrs) => {
    const node = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    return node;
  };
  const art = el("svg", { class: "hero-art", viewBox: "0 0 358 120", preserveAspectRatio: "xMidYMid meet", "aria-hidden": "true", focusable: "false" });
  art.append(
    el("path", { d: "M28 112c22-8 40-8 62 0s40 8 62 0 40-8 62 0 40 8 62 0 40-8 62 0", fill: "none", stroke: "#E2D3BA", "stroke-width": 2 }),
    el("path", {
      d: "M44 92Q179 4 314 92", fill: "none", stroke: "#B9A486", "stroke-width": 3, "stroke-linecap": "round", "stroke-dasharray": "0.5 9",
    }),
    el("circle", { cx: 44, cy: 92, r: 6, fill: "#fff", stroke: "#B9A486", "stroke-width": 2 }),
    el("circle", { cx: 314, cy: 92, r: 6, fill: "#2B2A28" }));
  return art;
}

/** 다가오는 여행(진행 중 포함) 중 첫째: 모래색 띠, 아래에 이름·기간·여행지, 오른쪽에 남은 날 */
function heroCard(trip, today) {
  const left = tripCountdown(trip, today);
  const [count, sub] = left.kind === "during" ? ["여행 중", `${left.dayNo}일째`] : [`D-${left.days}`, `떠나기까지 ${left.days}일`];
  const dest = trip.region === "overseas" && trip.dest ? [trip.dest.name, trip.dest.country].filter(Boolean).join(" · ") : "";
  const domestic = trip.region === "domestic";
  return h("a", { class: "trip-card hero", href: `#/trip/${trip.id}` },
    h("div", { class: `hero-band hero-${trip.region}` },
      heroArt(),
      h("span", { class: "hero-vehicle", "data-vehicle": tripIcon(trip.region) }, icon(tripIcon(trip.region), 20)),
      h("span", { class: "hero-badge" }, icon(domestic ? "pin" : "globe", 14), domestic ? "국내" : "해외"),
      sharedNow(trip.id) && sharedBadge()),
    h("div", { class: "hero-body" },
      h("div", { class: "hero-info" },
        h("div", { class: "trip-name" }, trip.name),
        h("div", { class: "trip-period" }, periodText(trip, today)),
        dest && h("div", { class: "trip-dest" }, icon("pin", 14), h("span", {}, dest))),
      h("div", { class: "hero-when" },
        h("div", { class: "hero-count" }, count),
        h("div", { class: "hero-sub" }, sub))));
}

/** 나머지 여행: 표 모양(시안 C). 왼쪽 떼는 칸에 시작 월·일, 홈 두 개와 점선, 오른쪽에 D-29 / 여행 중 / 다녀옴 */
function tripRow(trip, today) {
  const left = tripCountdown(trip, today);
  const when = left.kind === "before" ? `D-${left.days}` : left.kind === "during" ? "여행 중" : "다녀옴";
  const past = left.kind === "after";
  const [, month, day] = trip.start.split("-").map(Number);
  return h("a", { class: `trip-card ticket${past ? " past" : ""}`, href: `#/trip/${trip.id}` },
    h("span", { class: `ticket-stub ticket-region-${trip.region}` },
      h("span", { class: "ticket-month" }, `${month}월`),
      h("span", { class: "ticket-day" }, String(day))),
    h("span", { class: "ticket-notch top", "aria-hidden": "true" }),
    h("span", { class: "ticket-notch bottom", "aria-hidden": "true" }),
    h("span", { class: "ticket-main" },
      h("span", { class: "ticket-text" },
        h("span", { class: "trip-name" }, trip.name),
        h("span", { class: "ticket-sub" },
          `${formatPeriod(trip.start, trip.end, today)} · ${trip.region === "domestic" ? "국내" : "해외"}${sharedNow(trip.id) ? " · 같이 보기" : ""}`)),
      h("span", { class: "ticket-when" }, when)));
}

function listView() {
  const today = todayStr();
  const { upcoming, past } = sortTrips(state.trips, today);
  const [first, ...rest] = upcoming;
  return h("section", { class: "view list-view" },
    h("header", { class: "list-top" },
      h("div", {},
        h("div", { class: "today-line" }, formatLongDay(today)),
        h("h1", {}, "내 여행")),
      h("div", { class: "list-actions" },
        h("button", { class: "pill-btn", type: "button", onClick: openReceiveSheet }, icon("inbox", 18), "받기"),
        h("a", { class: "pill-btn", href: "#/backup" }, icon("download", 18), "백업"))),
    syncOn && state.sync && syncLine(syncStatus),
    state.trips.length === 0 && h("p", { class: "empty" }, "아직 여행이 없어요. 새 여행을 만들어 보세요."),
    upcoming.length > 0 && h("h2", { class: "group" }, "다가오는 여행"),
    first && heroCard(first, today),
    rest.map((t) => tripRow(t, today)),
    past.length > 0 && h("h2", { class: "group" }, "지난 여행"),
    past.map((t) => tripRow(t, today)),
    syncOn && !state.sync && syncRow(),
    h("div", { class: "bottom-actions" },
      h("button", { class: "btn btn-primary new-trip", type: "button", onClick: () => (location.hash = "#/new") },
        icon("plus", 20), "새 여행"),
    ),
  );
}

// ---- 여행 설정 (새 여행 / 수정) ----
/** 장소 검색을 쓸 수 없을 때: 인터넷이 없거나, 지도를 불러오지 못했거나, 키에 문제가 있을 때 */
function searchBlocked() {
  return navigator.onLine === false || ["offline", "error", "auth"].includes(mapsStatus());
}

/** 여행지(해외만): 지도를 처음 열 위치이자 장소 검색의 기준. changed()는 이 칸을 고쳤는지 */
function destEditor(dest) {
  let current = dest ? { ...dest } : null;
  let changed = false;
  const body = h("div", { class: "place-editor" });
  const set = (next) => {
    current = next;
    changed = true;
    show();
  };

  function show(searching = false) {
    const canSearch = !searchBlocked();
    if (current && !searching) {
      body.replaceChildren(h("div", { class: "pinned-place" },
        h("div", { class: "pinned-top" },
          h("span", { class: "pinned-icon" }, icon("pin", 20)),
          h("div", { class: "pinned-text" },
            h("div", { class: "pinned-name" }, [current.name, current.country].filter(Boolean).join(" · ")))),
        h("div", { class: "pinned-actions" },
          canSearch && h("button", { class: "pinned-btn primary", type: "button", onClick: () => show(true) }, "바꾸기"),
          h("button", { class: "pinned-btn", type: "button", onClick: () => set(null) }, "지우기"))));
    } else if (!canSearch) {
      body.replaceChildren(h("p", { class: "hint" }, "인터넷이 연결되면 여행지를 고를 수 있어요."));
    } else {
      body.replaceChildren(placeSearch({
        // 칸 제목 "여행지 (선택)"이 바로 위에 있으니 검색 칸 이름은 화면 읽기 프로그램에만
        label: "여행지 검색", labelClass: "visually-hidden", placeholder: "도시 이름 (예: 후쿠오카)",
        onPick: (place) => set(destFromPlace(place, new Date())),
      }));
    }
  }
  show();

  return {
    el: h("fieldset", { class: "field dest-field" },
      h("legend", {}, "여행지 (선택)"),
      body,
      h("p", { class: "hint" }, "지도를 처음 열 위치예요. 장소를 검색할 때도 이 근처부터 찾아요.")),
    value: () => current,
    changed: () => changed,
  };
}

function tripForm(trip) {
  const error = h("p", { class: "form-error", role: "alert" });
  const radio = (value, label) => h("label", { class: "seg" },
    h("input", { type: "radio", name: "region", value, checked: trip?.region === value }), h("span", {}, label));
  const destPart = destEditor(trip?.dest ?? null);
  destPart.el.hidden = trip?.region !== "overseas";
  const shared = Boolean(trip) && sharedNow(trip.id);
  const sharePart = syncOn && state.sync && shareField(shared);

  // 여행 기간: 줄을 누르면 달력이 올라온다. 고른 값은 숨은 칸(#trip-start, #trip-end)에 두고 [저장]할 때 읽는다
  const startInput = h("input", { id: "trip-start", type: "hidden", value: trip?.start ?? "" });
  const endInput = h("input", { id: "trip-end", type: "hidden", value: trip?.end ?? "" });
  const periodValue = h("span", { class: "period-value" });
  const showPeriod = () => {
    const picked = Boolean(startInput.value && endInput.value);
    periodValue.textContent = picked ? periodText({ start: startInput.value, end: endInput.value }, todayStr()) : "날짜를 골라 주세요";
    periodValue.classList.toggle("placeholder", !picked);
  };
  showPeriod();
  const periodRow = h("button", {
    id: "trip-period", class: "period-row", type: "button",
    onClick: async () => {
      const picked = await pickRange({ start: startInput.value, end: endInput.value }, todayStr());
      if (!picked) return;
      startInput.value = picked.start;
      endInput.value = picked.end;
      showPeriod();
    },
  }, periodValue, icon("calendar", 20));

  const form = h("form", { class: "form", novalidate: true },
    h("label", { class: "field" }, "여행 이름",
      h("input", { id: "trip-name", type: "text", value: trip?.name ?? "", placeholder: "예: 오사카 가족여행", autocomplete: "off" })),
    h("label", { class: "field" }, "여행 기간", periodRow, startInput, endInput),
    h("fieldset", { class: "field" }, h("legend", {}, "국내 / 해외"),
      h("div", { class: "segmented" }, radio("domestic", "국내"), radio("overseas", "해외")),
      h("p", { class: "hint" }, "국내 여행은 네이버 지도, 해외 여행은 구글 지도로 장소를 열어요.")),
    destPart.el,
    sharePart,
    error,
    h("button", { class: "btn btn-primary", type: "submit" }, "저장"),
  );

  // 국내·해외를 바꾸면 여행지 칸을 바로 보이거나 숨긴다(국내로 저장하면 여행지는 지워진다)
  form.addEventListener("change", (e) => {
    if (e.target.name === "region") destPart.el.hidden = e.target.value !== "overseas";
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const values = {
      name: form.querySelector("#trip-name").value,
      start: form.querySelector("#trip-start").value,
      end: form.querySelector("#trip-end").value,
      region: form.querySelector("input[name=region]:checked")?.value ?? "",
      // 여행지를 고치지 않았으면 넘기지 않는다: 지금 값을 그대로 두고, 뒤에서 30일 갱신한 값을 덮어쓰지 않는다
      ...(destPart.changed() && { dest: destPart.value() }),
    };
    const problem = validateTrip(values);
    if (problem) {
      error.textContent = problem;
      return;
    }
    // 같이 보기는 여기서 바꿨을 때만 켜거나 끈다: 설정을 열어 둔 사이 다른 폰이 끈 것을 다시 켜지 않는다
    const wantShared = sharePart ? form.querySelector("input[name=share]:checked").value === "on" : shared;
    if (!trip) {
      const { state: next, trip: created } = createTrip(state, values);
      keep(wantShared ? share(next, created.id) : next);
      location.hash = `#/trip/${created.id}`;
      return;
    }
    const lost = daysLostByPeriodChange(trip, values.start, values.end);
    if (lost.length && !confirm(`${lost.map(formatDayLabel).join(", ")} 일정이 지워져요. 계속할까요?`)) return;
    if (shared && !wantShared && !confirm(`'${trip.name}' 여행을 이 폰에서만 볼까요? 다른 폰에서는 이 여행이 없어져요.`)) return;
    const next = edited(trip, (s) => updateTrip(s, trip.id, values));
    keep(wantShared === shared ? next : (wantShared ? share : unshare)(next, trip.id));
    location.hash = `#/trip/${trip.id}`;
  });

  const remove = (next) => {
    keep(next);
    location.hash = "#/";
  };
  return h("section", { class: "view" },
    h("header", { class: "topbar" },
      h("a", { class: "icon-btn", href: trip ? `#/trip/${trip.id}` : "#/", "aria-label": "뒤로" }, icon("back", 22)),
      h("h1", {}, trip ? "여행 수정" : "새 여행")),
    form,
    trip && h("button", {
      class: "btn btn-danger", type: "button",
      onClick: () => {
        const here = () => remove(hideTrip(state, trip.id));
        if (sharedNow(trip.id)) deleteChoice(trip.name, { onHide: here, onEnd: () => remove(endTrip(state, trip.id)) });
        else if (confirm(`'${trip.name}' 여행을 지울까요? 일정도 모두 지워져요.`)) here();
      },
    }, "여행 삭제"),
  );
}

// ---- 일정 화면 ----
let editMode = false; // ⇅편집. 다른 날이나 다른 화면으로 가면 끈다
let pendingFlash = null; // 다른 날로 옮긴 일정의 id: 그날 화면을 그린 뒤 잠깐 강조한다

/** 다른 날로 옮긴(또는 다른 날에 새로 넣은) 일정: 저장하고 그날 화면으로 가서 그 일정을 강조한다 */
function showOnDay(next, tripId, toDate, itemId) {
  keep(next);
  pendingFlash = itemId;
  const hash = `#/trip/${tripId}?day=${toDate}`;
  if (location.hash === hash) render(); // 주소가 이미 같으면 hashchange가 오지 않는다
  else location.hash = hash;
}

/** [지도] 버튼: 고정한 장소는 구글 지도에서 그 장소로, 글자로만 적은 장소는 1차처럼 이름 검색으로 */
function placeLink(trip, item) {
  if (item.pin) return { href: googlePlaceUrl(item.pin), label: "구글 지도" };
  const href = mapUrl(trip.region, item.place);
  return href ? { href, label: mapLabel(trip.region) } : null;
}

/** 카드 둘째 줄 "분류 · 동네". 고정하지 않은 장소는 장소 글자, 빈 칸은 뺀다(시간은 아래 작은 표시로) */
function metaLine(item) {
  const parts = item.pin ? [item.pin.category, item.pin.area] : [item.place];
  return parts.filter(Boolean).join(" · ");
}

/** 앞 번호 장소에서 이 장소까지의 직선거리. 누르면 구글 지도 대중교통 길찾기 */
function distanceGap(from, to) {
  const dist = formatDistance(distanceMeters(from.pin, to.pin));
  return h("li", { class: "tl-gap" },
    h("a", {
      class: "dist-badge", href: googleDirectionsUrl(from.pin, to.pin), target: "_blank", rel: "noopener",
      "aria-label": `${from.n}번에서 ${to.n}번까지 ${dist}, 길찾기 열기`,
    }, h("span", { class: "dist-pill" }, icon("route", 14), `${dist} · 길찾기`)));
}

function timelineItem(trip, date, item, { n, index, count, mapReady }) {
  // 왼쪽 줄에는 카테고리 아이콘 동그라미. 고정한 장소는 번호를 달고, 누르면 지도가 그 핀으로 간다(지도가 없으면 누를 수 없다)
  const marker = n
    ? h("button", {
      class: "tl-num", type: "button", "aria-label": `지도에서 ${n}번 보기`, disabled: !mapReady,
      onClick: () => focusOnMap(item.id),
    }, catCircle(item.category), h("span", { class: "tl-num-badge" }, String(n)))
    : h("span", { class: "tl-dot" }, catCircle(item.category));
  const meta = metaLine(item);
  const link = placeLink(trip, item);
  // 편집 중에는 [지도]와 완료를 숨겨 실수로 누르지 않게 한다
  const actions = editMode
    ? h("div", { class: "tl-edit" },
      h("button", {
        class: "icon-btn small", type: "button", "aria-label": "위로", disabled: index === 0,
        onClick: () => commit(edited(trip, (s) => moveItem(s, trip.id, date, item.id, -1))),
      }, icon("up", 18)),
      h("button", {
        class: "icon-btn small", type: "button", "aria-label": "아래로", disabled: index === count - 1,
        onClick: () => commit(edited(trip, (s) => moveItem(s, trip.id, date, item.id, 1))),
      }, icon("down", 18)),
      h("button", {
        class: "icon-btn small danger", type: "button", "aria-label": "삭제",
        onClick: () => {
          if (confirm(`'${item.title}' 일정을 지울까요?`)) removeLine(trip, item.id, (s) => deleteItem(s, trip.id, date, item.id));
        },
      }, icon("trash", 18)))
    : [
      link && h("a", {
        class: "map-btn", href: link.href, target: "_blank", rel: "noopener", "aria-label": `${link.label}에서 열기`,
      }, h("span", { class: "map-pill" }, "지도")),
      h("label", { class: "check-hit" }, h("input", {
        type: "checkbox", class: "item-check", checked: item.done, "aria-label": "완료",
        onChange: () => commit(edited(trip, (s) => toggleDone(s, trip.id, date, item.id))),
      })),
    ];
  return h("li", { class: `tl-item${item.done ? " done" : ""}`, id: `item-${item.id}`, "data-item": item.id },
    marker,
    h("div", { class: "tl-card" },
      h("div", { class: "tl-body", onClick: () => itemSheet(trip, date, item) },
        h("div", { class: "tl-top" }, item.time && h("span", { class: "tl-time" }, item.time), catChip(item.category)),
        h("div", { class: "tl-title" }, item.title),
        meta && h("div", { class: "tl-meta" }, meta),
        item.memo && memoText(item.memo)),
      actions),
  );
}

/**
 * 카드의 메모. http(s) 주소는 눌러 여는 링크(새 창)이고, 링크를 눌러도 일정 시트는 열리지 않는다.
 * 링크가 든 메모는 두 줄에서 자르지 않는다(셋째 줄 뒤의 링크도 누를 수 있게)
 */
function memoText(memo) {
  const parts = linkParts(memo);
  const hasLink = parts.some((p) => p.url);
  return h("div", { class: hasLink ? "tl-memo has-link" : "tl-memo" },
    parts.map((p) => p.url
      ? h("a", { class: "memo-link", href: p.url, target: "_blank", rel: "noopener", onClick: (e) => e.stopPropagation() }, p.url)
      : p.text));
}

/** 세로 타임라인: 고정한 장소에만 번호(지도 핀 번호와 같다), 연달아 고정한 장소 사이에 거리 배지 */
function timeline(trip, date, items, mapReady) {
  const nums = numberPins(items);
  const rows = [];
  let prev = null;
  items.forEach((item, i) => {
    const n = nums[i];
    if (n && prev) rows.push(distanceGap(prev, { n, pin: item.pin }));
    rows.push(timelineItem(trip, date, item, { n, index: i, count: items.length, mapReady }));
    if (n) prev = { n, pin: item.pin };
  });
  return h("ol", { class: "timeline" }, rows);
}

// ---- 지도 판 (해외 여행) ----
let sheetSize = "mid"; // low: 지도 크게, mid: 보통(처음), high: 목록 크게
const NEXT_SIZE = { mid: "high", high: "low", low: "mid" };
const SHEET_SHARE = { low: 0.4, mid: 0.65, high: 1 }; // 머리줄 아래 높이에서 판이 차지하는 몫(style.css와 같다)
let mapShown = null; // 지도에 지금 놓인 것. 같으면 다시 놓지 않는다(사용자가 옮긴 지도를 지키고 구글 호출도 아낀다)
let mapUpdate = null;
const refreshedTrips = new Set(); // 이번에 30일 갱신을 해 본 여행

const MAP_MESSAGES = {
  offline: "인터넷이 연결되면 지도가 보여요",
  error: "지도를 불러오지 못했어요",
  auth: "지도 키에 문제가 있어요",
  empty: "여행지를 정하거나 장소를 추가하면 지도가 보여요",
};

/** 여행 전체에서 고정한 장소(날짜순, 일정 순서대로) */
function tripPins(trip) {
  return Object.keys(trip.days).sort().flatMap((d) => trip.days[d].items.filter((i) => i.pin).map((i) => i.pin));
}

/** "none"(국내: 지도 없음), "map"(지도 판), 아니면 안내 종류(offline·error·auth·empty) */
function mapMode(trip) {
  if (trip.region !== "overseas") return "none";
  if (!trip.dest && tripPins(trip).length === 0) return "empty";
  const status = mapsStatus();
  if (status === "idle") return navigator.onLine === false ? "offline" : "map";
  return status === "loading" || status === "ready" ? "map" : status;
}

function mapMessage(trip, mode) {
  return h("p", { class: "map-message" },
    h("span", {}, MAP_MESSAGES[mode]),
    mode === "error" && h("button", { class: "text-btn", type: "button", onClick: () => retryMaps() }, "다시 시도"),
    mode === "empty" && h("a", { class: "text-btn", href: `#/trip/${trip.id}/edit` }, "여행지 정하기"));
}

/** 그날 핀과 점선을, 핀이 없으면 여행지를, 그것도 없으면 여행 전체 핀이 모두 보이게 보여 준다(dayMapView) */
function updateMap(trip, date) {
  const view = dayMapView(trip, date);
  if (!view) return;
  // 판 높이가 '지도 크게'로 바뀌면 지도 칸 크기도 바뀌므로 다시 맞춘다
  const key = JSON.stringify([sheetSize === "low", view]);
  if (key === mapShown) return;
  mapShown = key;
  const { handle } = mainMap();
  if (view.route) {
    handle.showRoute(view.route);
    return;
  }
  handle.showRoute([]);
  if (view.center) handle.showArea(view.center, 12);
  else handle.fitPoints(view.fit);
}

/** 지도 칸이 화면에 붙고 크기가 정해진 뒤(두 프레임 뒤)에 지도를 맞춘다 */
function scheduleMapUpdate(tripId, date) {
  const waiting = mapUpdate !== null;
  mapUpdate = { tripId, date };
  if (waiting) return;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const { tripId: id, date: day } = mapUpdate;
    mapUpdate = null;
    const trip = getTrip(state, id);
    if (trip?.days[day] && mapsStatus() === "ready" && document.contains(mainMap().el)) updateMap(trip, day);
  }));
}

/** 핀을 누르면: 판에서 그 일정이 보이게 스크롤하고 잠깐 강조한다 */
function flashItem(id) {
  const row = document.getElementById(`item-${id}`);
  if (!row) return;
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  row.scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" });
  row.classList.add("flash");
  setTimeout(() => row.classList.remove("flash"), 2000);
}

/** 일정 번호를 누르면: 지도가 그 핀으로 간다. 판이 목록 크게면 보통으로 내린다 */
function focusOnMap(itemId) {
  if (sheetSize === "high") setSheet("mid");
  mainMap().handle.focusPin(itemId);
}

function setSheet(size) {
  const from = app.querySelector(".sheet")?.getBoundingClientRect().height;
  sheetSize = size;
  render();
  const sheet = app.querySelector(".sheet");
  if (!sheet || !from) return;
  // 다시 그리면 판이 새로 생기므로, 원래 높이에서 새 높이로 움직이게 시작 높이를 넣어 준다
  sheet.style.height = `${from}px`;
  sheet.getBoundingClientRect();
  sheet.style.height = "";
}

/** 판 손잡이: 누르면 보통 → 목록 크게 → 지도 크게 → 보통, 끌면 가까운 높이에 멈춘다 */
function sheetHandle(sheet) {
  let drag = null;
  let snapping = false; // 끌기를 막 마쳤다: 브라우저가 이어서 보내는 누르기(click)는 무시한다
  const heights = () => {
    const view = sheet.parentElement;
    const avail = view.getBoundingClientRect().bottom - view.querySelector(".trip-top").getBoundingClientRect().bottom;
    return Object.fromEntries(Object.entries(SHEET_SHARE).map(([size, share]) => [size, avail * share]));
  };
  const handle = h("button", {
    class: "sheet-handle", type: "button", "aria-label": "일정 판 높이 바꾸기",
    onClick: () => {
      if (snapping || !handle.isConnected) return;
      setSheet(NEXT_SIZE[sheetSize]);
    },
  }, h("span", { class: "sheet-grip" }));
  handle.addEventListener("pointerdown", (e) => {
    drag = { y: e.clientY, from: sheet.getBoundingClientRect().height, moved: false };
    handle.setPointerCapture?.(e.pointerId);
  });
  handle.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const dy = e.clientY - drag.y;
    if (!drag.moved && Math.abs(dy) < 8) return;
    drag.moved = true;
    const { low, high } = heights();
    sheet.classList.add("dragging");
    sheet.style.height = `${Math.min(high, Math.max(low * 0.75, drag.from - dy))}px`;
  });
  const end = () => {
    if (!drag) return;
    const { moved } = drag;
    drag = null;
    if (!moved) return;
    const now = sheet.getBoundingClientRect().height;
    const sizes = heights();
    const nearest = Object.keys(sizes).reduce((a, b) => (Math.abs(sizes[a] - now) <= Math.abs(sizes[b] - now) ? a : b));
    // 끌기 끝에 따라오는 click이 먼저 지나가게 한 박자 뒤에 붙인다
    snapping = true;
    setTimeout(() => {
      snapping = false;
      setSheet(nearest);
    }, 0);
  };
  handle.addEventListener("pointerup", end);
  handle.addEventListener("pointercancel", end);
  return handle;
}

/** 구글 약관: 장소 좌표는 30일까지만 둘 수 있다. 지난 것은 place_id로 다시 받는다(여행마다 한 번, 저장도 한 번). */
async function refreshStale(tripId) {
  if (refreshedTrips.has(tripId)) return;
  refreshedTrips.add(tripId);
  const trip = getTrip(state, tripId);
  if (!trip) return;
  const fetched = [];
  for (const entry of stalePins(trip, new Date())) {
    try {
      const place = await placeDetails(entry.placeId);
      if (Number.isFinite(place?.lat) && Number.isFinite(place?.lng)) fetched.push({ entry, place });
    } catch {
      // 못 받은 것은 건너뛰고 다음에 앱을 열 때 다시 해 본다
    }
  }
  const now = new Date();
  let next = state;
  for (const { entry, place } of fetched) {
    const current = getTrip(next, tripId);
    if (!current) break;
    // 받는 동안 사용자가 장소를 바꾸거나 지웠으면 건드리지 않는다
    if (entry.kind === "dest") {
      if (current.dest?.placeId === entry.placeId) next = setDest(next, tripId, destFromPlace(place, now));
    } else if (current.days[entry.date]?.items.find((i) => i.id === entry.itemId)?.pin?.placeId === entry.placeId) {
      next = setPin(next, tripId, entry.date, entry.itemId, pinFromPlace(place, now));
    }
  }
  if (next === state) return;
  keep(next);
  renderIfTripView();
}

function tripView(trip, route) {
  const dates = Object.keys(trip.days).sort();
  const date = trip.days[route.day] ? route.day : defaultDay(trip, todayStr());
  const day = trip.days[date];
  const items = day.items;
  if (pendingFlash) {
    const id = pendingFlash;
    pendingFlash = null;
    afterRender.push(() => flashItem(id));
  }

  const dayBar = h("div", { class: "day-bar" },
    h("nav", { class: "day-pills", "aria-label": "날짜" },
      // 알약마다 'Day 1'과 작은 날짜 '12.14 월'
      dates.map((d, i) => h("a", {
        class: "day-pill", href: `#/trip/${trip.id}?day=${d}`, "aria-current": d === date ? "page" : null, "data-date": d,
      }, h("span", { class: "day-pill-n" }, `Day ${i + 1}`), h("span", { class: "day-pill-date" }, formatPillDay(d))))),
    (items.length > 0 || editMode) && h("button", {
      class: `edit-toggle${editMode ? " on" : ""}`, type: "button",
      onClick: () => {
        editMode = !editMode;
        render();
      },
    }, editMode ? "완료" : [icon("sort", 16), "편집"]),
  );

  const notice = day.notice
    ? h("div", { class: "notice" },
      h("span", { class: "notice-icon" }, icon("info", 18)),
      h("p", { class: "notice-text" }, day.notice),
      h("button", { class: "text-btn", type: "button", "aria-label": "안내 수정", onClick: () => noticeSheet(trip, date) }, "수정"))
    : h("button", { class: "link-btn", type: "button", onClick: () => noticeSheet(trip, date) }, "+ 안내 추가");

  const mode = mapMode(trip);
  const mapReady = mode === "map" && mapsStatus() === "ready";
  const today = todayStr();
  const left = tripCountdown(trip, today);
  // 기간 뒤 '· D-3'(떠나기 전) 또는 '· 여행 중'은 강조 색 굵은 글자
  const leftText = left.kind === "before" ? `D-${left.days}` : left.kind === "during" ? "여행 중" : null;
  const remaining = (trip.checklist ?? []).filter((c) => !c.done).length;
  const header = h("header", { class: "topbar trip-top" },
    h("a", { class: "icon-btn back-btn", href: "#/", "aria-label": "여행 목록" }, icon("back", 24)),
    h("div", { class: "trip-title" },
      h("h1", {}, trip.name),
      h("div", { class: "trip-dates" }, formatPeriod(trip.start, trip.end, today),
        leftText && [" · ", h("b", { class: "trip-dday" }, leftText)])),
    // 오른쪽: 모래색 아이콘 칸 아래 작은 글자. 체크리스트 칸에는 남은 수
    h("a", {
      class: "head-btn", href: `#/trip/${trip.id}/list?day=${date}`,
      "aria-label": remaining > 0 ? `체크리스트, 남은 것 ${remaining}개` : "체크리스트",
    },
    h("span", { class: "head-tile" }, icon("checklist", 20),
      remaining > 0 && h("span", { class: "head-badge", "aria-hidden": "true" }, String(remaining))),
    h("span", { class: "head-label" }, "체크리스트")),
    h("a", { class: "head-btn", href: `#/trip/${trip.id}/edit`, "aria-label": "여행 설정" },
      h("span", { class: "head-tile" }, icon("pencil", 20)), h("span", { class: "head-label" }, "설정")));
  // 날 제목 줄: 'Day 1'과 흐린 '12월 14일 (월)'. 오른쪽 [보내기]는 여행 어느 날에든 일정이 있고 편집 중이 아닐 때만
  const tripHasItems = dates.some((d) => trip.days[d].items.length > 0);
  const heading = h("div", { class: "day-head" },
    h("h2", { class: "day-heading" },
      `Day ${dates.indexOf(date) + 1}`, " ", h("span", { class: "day-heading-date" }, formatLongDay(date))),
    tripHasItems && !editMode && h("button", {
      class: "share-btn", type: "button", onClick: () => shareChoice(trip, date, dates),
    }, icon("share", 18), "보내기"));
  const list = items.length
    ? timeline(trip, date, items, mapReady)
    : h("p", { class: "empty" }, "이 날 일정이 아직 없어요.");
  // 꾹 눌러 끌어 옮기기(편집 모드에서는 ↑↓만 쓴다)
  const draggable = (scroller) => items.length > 0 && !editMode && enableDragSort(list, {
    scroller,
    currentDate: date,
    onReorder: (itemId, toIndex) => commit(edited(trip, (s) => reorderItem(s, trip.id, date, itemId, toIndex))),
    onMoveDay: (itemId, toDate) => {
      commit(edited(trip, (s) => moveItemToDay(s, trip.id, date, itemId, toDate)));
      toast(`${dayTo(dates.indexOf(toDate) + 1)} 옮겼어요`);
    },
    onCancel: () => render(),
  });
  const fab = h("button", {
    class: "fab", type: "button", "aria-label": "일정 추가", onClick: () => itemSheet(trip, date, null),
  }, icon("plus", 26));

  if (mode !== "map") {
    // 지도를 띄울 수 없으면 한 줄 안내로 접고, 목록은 보통 페이지처럼 쓴다
    if (mode === "offline") afterRender.push(() => ensureMaps()); // 인터넷이 돌아오면 다시 불러 보도록
    draggable(null);
    return h("section", { class: "view trip-view" },
      header, mode !== "none" && mapMessage(trip, mode), dayBar, heading, notice, list, fab);
  }

  const sheetScroll = h("div", { class: "sheet-scroll" }, heading, notice, list);
  draggable(sheetScroll);
  const sheet = h("div", { class: `sheet sheet-${sheetSize}` }, dayBar, sheetScroll);
  sheet.prepend(sheetHandle(sheet));
  afterRender.push(() => {
    if (!mapReady) {
      ensureMaps(); // 다 불러오면 다시 그려진다
      return;
    }
    scheduleMapUpdate(trip.id, date);
    refreshStale(trip.id);
  });
  return h("section", { class: "view trip-view has-map", "data-sheet": sheetSize },
    header,
    h("div", { class: "map-area" }, mapReady && mainMap({ onPinTap: flashItem }).el),
    sheet,
    fab);
}

// ---- 일정 추가·수정 시트 ----
/** 1차의 '장소 (선택)' 글자 칸: 국내 여행, 그리고 해외에서 검색을 쓸 수 없을 때 */
function placeTextField(trip, value) {
  return h("label", { class: "field" }, "장소 (선택)",
    h("input", { id: "item-place", type: "text", value, autocomplete: "off", placeholder: "가게 이름이나 주소" }),
    h("span", { class: "hint" }, `${mapLabel(trip.region)}에서 이 이름으로 찾아요.`));
}

/** 큰 지도에 지금 보이는 범위(큰 지도가 이 화면에 떠 있을 때만). 장소 검색이 이 근처부터 찾는다. */
function mainViewport() {
  const made = mainMap.peek();
  return made && mapsStatus() === "ready" && document.contains(made.el) ? made.handle.getViewport() : null;
}

/**
 * 해외 일정의 장소: 검색해서 고정하고, [바꾸기]·[지우기]한다. 저장을 누르기 전에는 시트 안에서만 바뀐다.
 * 검색을 쓸 수 없으면(인터넷 없음·불러오기 실패·키 문제) 1차 글자 칸을 쓰고, 이미 고정한 장소는 그대로 둔다.
 */
function placeEditor(trip, date, item, titleInput, onPickGroup) {
  const canSearch = !searchBlocked();
  let pin = item?.pin ? { ...item.pin } : null;
  let typed = pin ? "" : item?.place ?? ""; // 1차처럼 글자로만 적은 장소
  let autoTitle = pin && item.title === pin.name ? pin.name : null; // 장소 이름으로 채운 제목
  let mode = null;
  const el = h("div", { class: "place-editor" });

  const onPick = (place) => {
    pin = pinFromPlace(place, new Date());
    typed = "";
    onPickGroup?.(place.group); // 장소의 묶음으로 카테고리를 저절로 고른다
    // 제목이 비어 있거나 앞서 장소 이름으로 채운 그대로면 새 이름으로 바꾼다
    const title = titleInput.value.trim();
    if (!title || title === autoTitle) {
      titleInput.value = place.name;
      autoTitle = place.name;
    }
    show();
  };
  const clear = () => {
    pin = null;
    typed = "";
    show();
  };

  function show(next = pin ? "pinned" : !canSearch ? "field" : typed ? "typed" : "search", query = "") {
    mode = next;
    if (next === "pinned") {
      el.replaceChildren(
        h("div", { class: "pinned-place" },
          h("div", { class: "pinned-top" },
            catCircle(pin.group, 20, "pinned-cat"), // 그 장소의 묶음(아래에서 고른 카테고리와 다를 수 있다)
            h("div", { class: "pinned-text" },
              h("div", { class: "pinned-name" }, pin.name),
              metaOf(pin) && h("div", { class: "pinned-meta" }, metaOf(pin)))),
          // 일정 [삭제]와 헷갈리지 않게 '장소 빼기'
          h("div", { class: "pinned-actions" },
            canSearch && h("button", { class: "pinned-btn primary", type: "button", onClick: () => show("search") }, "바꾸기"),
            h("button", { class: "pinned-btn", type: "button", onClick: clear }, "장소 빼기"))),
        canSearch && miniMapBox([{ id: pin.placeId, n: 1, lat: pin.lat, lng: pin.lng, group: pin.group }]));
    } else if (next === "typed") {
      el.replaceChildren(h("div", { class: "typed-place" },
        h("div", { class: "pinned-text" }, `장소: ${typed}`),
        h("button", { class: "text-btn", type: "button", onClick: () => show("search", typed) }, "위치 고정"),
        h("button", { class: "text-btn", type: "button", onClick: clear }, "장소 빼기")));
    } else if (next === "field") {
      el.replaceChildren(placeTextField(trip, typed));
    } else {
      el.replaceChildren(
        placeSearch({
          initialQuery: query, onPick,
          getBias: () => searchBias(trip, trip.days[date]?.items ?? [], mainViewport()),
        }),
        // 후보를 고르지 않고 저장하면 어떻게 되는지 미리 알려 준다
        h("p", { class: "hint" }, pin
          ? `고르지 않으면 지금 장소(${pin.name})를 그대로 둬요.`
          : "목록에서 고르면 지도에 번호로 나와요. 고르지 않으면 적은 이름만 저장돼요."));
    }
  }
  show();

  return {
    el,
    /**
     * 저장할 장소. 고정한 장소가 있으면 그 이름이 장소 글자다.
     * 고정하지 않았으면 검색 칸에 적은 글자를 1차처럼 글자 장소로 남긴다(검색이 안 되거나 후보를 고르지 않아도 잃지 않게).
     */
    value: () => {
      if (pin) return { place: pin.name, pin: { ...pin } };
      if (mode === "field") return { place: el.querySelector("#item-place").value.trim(), pin: null };
      if (mode === "search") return { place: el.querySelector("#place-q")?.value.trim() || typed, pin: null };
      return { place: typed, pin: null };
    },
  };
}

/** 일정 시트의 카테고리 4×2 칸(관광·식사·카페·술 / 쇼핑·숙소·이동·기타). 고른 칸은 연한 바탕·진한 테두리·체크 */
function categoryField(current, autoHint) {
  const picked = catKey(current);
  return h("div", { class: "field cat-field", role: "radiogroup", "aria-labelledby": "cat-label" },
    h("div", { class: "cat-head" },
      h("span", { id: "cat-label" }, "카테고리"),
      autoHint && h("span", { class: "cat-hint" }, "장소를 고르면 저절로 골라져요")),
    h("div", { class: "cat-grid" }, GROUPS.map((key) => h("label", { class: "cat-tile", style: catVars(key) },
      h("input", { type: "radio", name: "category", value: key, checked: key === picked }),
      h("span", { class: "cat-face" },
        catCircle(key, 18),
        h("span", { class: "cat-name" }, GROUP_LABELS[key]),
        h("span", { class: "cat-tick", "aria-hidden": "true" }, icon("check", 12)))))));
}

function itemSheet(trip, date, item) {
  const error = h("p", { class: "form-error", role: "alert" });
  const titleInput = h("input", { id: "item-title", type: "text", value: item?.title ?? "", autocomplete: "off" });
  // 해외 여행은 장소 검색이 맨 위, 국내 여행은 1차 시트 그대로.
  // 검색에서 장소를 고르면 그 장소의 묶음으로 카테고리를 바꾼다(묶음이 '기타'면 지금 고른 것을 둔다)
  const pickCategory = (group) => {
    if (!GROUPS.includes(group) || group === "etc") return;
    const radio = catField.querySelector(`input[name=category][value="${group}"]`);
    if (radio) radio.checked = true;
  };
  const placePart = trip.region === "overseas" ? placeEditor(trip, date, item, titleInput, pickCategory) : null;
  const catField = categoryField(item?.category, Boolean(placePart) && !searchBlocked());

  // 날짜: Day 칩 중 하나를 고른다(처음에는 시트를 연 날). 날이 많으면 칩 줄을 옆으로 민다
  const dayText = h("span", { class: "when-date" }, formatDayDot(date));
  const chips = h("div", { class: "day-chips", role: "radiogroup", "aria-label": "날짜" },
    Object.keys(trip.days).sort().map((d, i) => h("label", { class: "day-chip" },
      h("input", {
        type: "radio", name: "item-day", value: d, checked: d === date, "aria-label": `Day ${i + 1}, ${formatDayDot(d)}`,
        onChange: () => {
          dayText.textContent = formatDayDot(d);
        },
      }),
      h("span", {}, `Day ${i + 1}`))));
  const dayRow = h("div", { class: "when-row when-day" },
    h("span", { class: "when-label-col" }, h("span", { class: "when-label" }, "날짜"), dayText),
    chips);

  // 시간: 줄을 누르면 시간 바퀴가 올라온다. 고른 값은 숨은 칸(#item-time)에 두고 [저장]할 때 읽는다
  const timeInput = h("input", { id: "item-time", type: "hidden", value: item?.time ?? "" });
  const timeValue = h("span", { class: item?.time ? "when-value" : "when-value is-none" }, item?.time || "없음");
  const timeRow = h("button", {
    id: "item-time-btn", class: "when-row", type: "button",
    onClick: async () => {
      const picked = await pickTime(timeInput.value);
      if (picked === null) return;
      timeInput.value = picked;
      timeValue.textContent = picked || "없음";
      timeValue.classList.toggle("is-none", !picked);
    },
  },
  h("span", { class: "when-label" }, "시간"),
  h("span", { class: "when-right" }, timeValue, icon("chevronRight", 18)));

  // 순서: 장소 → 제목 → 날짜·시간 → 카테고리 → 메모
  const body = [
    placePart ? placePart.el : placeTextField(trip, item?.place ?? ""),
    h("label", { class: "field" }, "제목", titleInput),
    h("div", { class: "when-box" }, dayRow, timeRow, timeInput),
    catField,
    h("label", { class: "field" }, "메모 (선택)", h("textarea", { id: "item-memo", value: item?.memo ?? "" })),
    error,
  ];

  let dialog;
  const onSave = (e) => {
    e.preventDefault();
    const form = dialog.querySelector("form");
    const fields = {
      title: form.querySelector("#item-title").value.trim(),
      time: form.querySelector("#item-time").value,
      category: form.querySelector("input[name=category]:checked")?.value ?? "etc",
      ...(placePart ? placePart.value() : { place: form.querySelector("#item-place").value.trim() }),
      memo: form.querySelector("#item-memo").value,
    };
    if (!fields.title) {
      error.textContent = "제목을 입력해 주세요";
      return;
    }
    const toDate = form.querySelector("input[name=item-day]:checked")?.value ?? date;
    dialog.close();
    let itemId = item?.id;
    const next = edited(trip, (s) => {
      // 다른 날을 골랐으면 고친 내용을 저장하고 그날 맨 끝으로 보낸다(장소·메모·완료 표시는 그대로). 같은 날이면 자리도 그대로다
      if (item) return moveItemToDay(updateItem(s, trip.id, date, item.id, fields), trip.id, date, item.id, toDate);
      const added = addItem(s, trip.id, toDate, fields);
      itemId = added.item.id;
      return added.state;
    });
    if (toDate === date) commit(next);
    else showOnDay(next, trip.id, toDate, itemId);
  };
  const remove = () => {
    if (!confirm(`'${item.title}' 일정을 지울까요?`)) return;
    dialog.close();
    removeLine(trip, item.id, (s) => deleteItem(s, trip.id, date, item.id));
  };

  dialog = openSheet(item ? "일정 수정" : "일정 추가", body, [
    h("button", { class: "btn btn-secondary", type: "button", onClick: () => dialog.close() }, "취소"),
    h("button", { class: "btn btn-primary", type: "submit", onClick: onSave }, "저장"),
  ], { action: item && h("button", { class: "sheet-action", type: "button", onClick: remove }, "삭제") });

  // 고른 날 칩이 칩 줄 가운데쯤 보이게 민다(열흘짜리 여행의 Day 9처럼 오른쪽 끝에 있을 때)
  const pickedChip = chips.querySelector("input:checked")?.parentElement;
  if (pickedChip && chips.scrollWidth > chips.clientWidth) {
    chips.scrollLeft = pickedChip.offsetLeft - (chips.clientWidth - pickedChip.offsetWidth) / 2;
  }
}

function noticeSheet(trip, date) {
  let dialog;
  const onSave = (e) => {
    e.preventDefault();
    const text = dialog.querySelector("#notice-text").value;
    dialog.close();
    commit(edited(trip, (s) => setNotice(s, trip.id, date, text)));
  };
  dialog = openSheet(`${formatDayLabel(date)} 안내`, [
    h("label", { class: "field" }, "노란 안내 박스에 보일 내용 (비우면 숨겨져요)",
      h("textarea", { id: "notice-text", value: trip.days[date].notice })),
  ], [
    h("button", { class: "btn btn-secondary", type: "button", onClick: () => dialog.close() }, "취소"),
    h("button", { class: "btn btn-primary", type: "submit", onClick: onSave }, "저장"),
  ]);
}

// ---- 보내기(카톡 등): 그날만·여행 전체를 글로, 또는 여행을 통째로 다른 폰의 루트온으로 ----
/**
 * [보내기]: 시트 '보내기'에서 그날만(그날 일정이 있을 때)·여행 전체·루트온 앱으로를 고른다.
 * 고르면 시트를 닫고 바로 보낸다. 폰은 누른 바로 그 순간에만 공유 창을 열어 주므로 기다리지 않고 부른다.
 * 그래서 앱으로 보낼 링크는 시트를 열 때 미리 만들고, 다 될 때까지 그 버튼은 누를 수 없다.
 */
function shareChoice(trip, date, dates) {
  const choice = (label, makeText, props = {}) => h("button", {
    class: "btn btn-secondary share-choice", type: "button", ...props,
    onClick: () => {
      dialog.close();
      sendText(makeText());
    },
  }, label);
  let appText = "";
  const toApp = choice("루트온 앱으로 보내기", () => appText, { disabled: true });
  encodeTrip(trip).then((code) => {
    appText = transferMessage(trip, transferLink(appBase(), code));
    toApp.disabled = false;
  }, () => {}); // 만들지 못하면 그 버튼은 누를 수 없는 채로 둔다
  const dialog = openSheet("보내기", [
    h("div", { class: "share-choices" },
      h("p", { class: "share-group" }, "글로 보내기 · 카톡에서 바로 읽어요"),
      trip.days[date].items.length > 0
        && choice(`Day ${dates.indexOf(date) + 1}만 · ${formatLongDay(date)}`, () => dayShareText(trip, date)),
      choice(dates.length > 1 ? `여행 전체 · Day 1~${dates.length}` : "여행 전체", () => tripShareText(trip, todayStr())),
      h("p", { class: "share-group" }, "루트온 앱으로 · 받는 사람 앱에 여행이 통째로 들어가요"),
      toApp),
  ], [
    h("button", { class: "btn btn-secondary", type: "button", onClick: () => dialog.close() }, "취소"),
  ]);
}

/** 클립보드에 쓴다. 클립보드가 없는 브라우저(주소가 https가 아닐 때 등)도 실패한 약속으로 돌려준다 */
function copyText(text) {
  try {
    return navigator.clipboard.writeText(text);
  } catch {
    return Promise.reject();
  }
}

/**
 * 글을 폰 공유 창으로 보낸다. 사용자가 창을 닫으면(취소) 그만이다.
 * 공유 창이 없거나 열리지 않으면 글을 복사하고, 복사도 안 되면 글이 든 시트를 연다.
 */
function sendText(text) {
  const copy = () => copyText(text).then(() => toast("복사했어요. 카톡에 붙여 넣으세요"), () => shareSheet(text));
  if (typeof navigator.share !== "function") {
    copy();
    return;
  }
  navigator.share({ text }).catch((e) => {
    if (e?.name !== "AbortError") copy();
  });
}

/** 공유도 복사도 안 될 때: 글을 보여 주고 길게 눌러 복사하게 한다 */
function textSheet(title, label, text) {
  const dialog = openSheet(title, [
    h("label", { class: "field" }, label,
      h("textarea", { id: "share-text", class: "share-text", readOnly: true, value: text }),
      h("span", { class: "hint" }, "길게 눌러 복사하세요")),
  ], [
    h("button", { class: "btn btn-secondary", type: "button", onClick: () => dialog.close() }, "닫기"),
  ]);
}
const shareSheet = (text) => textSheet("보낼 글", "카톡에 붙여 넣을 글", text);

// ---- 받기: 다른 폰이 보낸 여행 넣기 ----
/** 앱 주소(예: https://…/travel/). 보내는 링크의 앞부분이다 */
const appBase = () => new URL(".", location.href).href;
/** 홈 화면 앱 안인지. 아이폰 홈 화면 앱은 Safari·카톡과 저장 공간이 따로라, 그런 곳에서 넣으면 앱에는 들어가지 않는다 */
const inAppWindow = () => window.matchMedia?.("(display-mode: standalone)").matches || navigator.standalone === true;

const RECEIVE_ERRORS = {
  missing: "루트온 링크를 찾지 못했어요. 받은 메시지를 길게 눌러 복사했는지 확인해 주세요.",
  cut: "링크가 잘렸어요. 카톡에서 링크를 눌러, 열린 화면의 [복사]를 눌러 주세요. 링크가 접혀 있으면 [전체보기]를 먼저 눌러요.",
  bad: "망가진 링크예요. 보낸 사람에게 다시 보내 달라고 해 주세요.",
  newer: "보낸 쪽 루트온이 더 새 버전이에요. 루트온을 완전히 닫았다가 다시 열어 새 버전을 받아 주세요.",
  old: "이 폰에서는 열 수 없어요. 폰 소프트웨어를 업데이트해 주세요.",
};

/** 글(붙여 넣은 메시지, 링크, 주소)에서 여행을 꺼낸다: { raw, code } 또는 { error } */
async function readReceived(text) {
  const code = findCode(text);
  if (!code) return { error: "missing" };
  try {
    return { raw: await decodeCode(code), code };
  } catch (e) {
    return { error: e instanceof TransferError ? e.kind : "bad" };
  }
}

/** 이 폰에 넣으면 어떻게 되는지: 미리보기 카드와 덧붙일 말(같은 여행을 바꿀 때, 이름만 같을 때). 여행이 아니면 null */
function receivePreview(raw) {
  const got = receiveTrip(state, raw);
  if (!got) return null;
  const mine = got.replaced ? getTrip(state, got.trip.id) : null;
  const note = mine
    ? `이 폰의 '${mine.name}'${objectParticle(mine.name)} 받은 내용으로 바꿔요. 이 폰에서 고친 내용은 사라져요.${
      sharedNow(mine.id) ? " 같이 보는 여행이라 다른 폰에서도 바뀌어요." : ""}`
    : state.trips.some((t) => t.name === got.trip.name) ? "이름이 같은 여행이 따로 있어요. 하나 더 생겨요." : null;
  const count = Object.values(got.trip.days).reduce((n, d) => n + d.items.length, 0);
  const card = h("div", { class: "receive-card" },
    h("span", { class: "trip-name" }, got.trip.name),
    h("span", { class: "receive-sub" }, `${formatPeriod(got.trip.start, got.trip.end, todayStr())} · 일정 ${count}개`));
  return { replaced: got.replaced, card, note: note && h("p", { class: "receive-note" }, note) };
}

/** 받은 여행을 넣고(같은 여행이면 바꾸고) 그 여행 화면으로 간다 */
function putReceived(raw) {
  const got = receiveTrip(state, raw);
  if (!got) return;
  commit(got.state);
  location.hash = `#/trip/${got.trip.id}`;
  toast(`'${got.trip.name}'${objectParticle(got.trip.name)} ${got.replaced ? "바꿨어요" : "넣었어요"}`);
}

/** 목록 [받기]: 받은 링크를 붙여 넣으면 미리 보여 주고, [넣기](같은 여행이면 [바꾸기], 연결 링크면 [연결하기])를 누를 수 있게 한다 */
function openReceiveSheet() {
  let act = null; // 붙여 넣은 글로 할 일
  let seq = 0; // 글이 빨리 바뀌면 마지막 글의 결과만 보여 준다
  const error = h("p", { class: "form-error receive-error", role: "alert" });
  const preview = h("div", { class: "receive-preview" });
  const button = h("button", { class: "btn btn-primary", type: "button", disabled: true, onClick: () => act?.() }, "넣기");
  const ready = (label, todo) => {
    act = todo;
    button.textContent = label;
    button.disabled = false;
  };
  const show = async (text) => {
    const mine = ++seq;
    act = null;
    button.disabled = true;
    button.textContent = "넣기";
    error.textContent = "";
    preview.replaceChildren();
    if (!text.trim()) return;
    const join = findJoin(text);
    if (join) {
      error.textContent = joinProblem(join) ?? "";
      if (error.textContent) return;
      preview.replaceChildren(joinCard());
      ready("연결하기", () => pressJoin(button, error, join.secret, {
        wanted: () => dialog.open && mine === seq, // 기다리는 사이 시트를 닫거나 다른 글을 붙여 넣으면 그만둔다
        onDone: () => {
          dialog.close();
          render();
        },
      }));
      return;
    }
    const result = await readReceived(text);
    if (mine !== seq) return;
    const p = result.raw && receivePreview(result.raw);
    if (!p) {
      error.textContent = RECEIVE_ERRORS[result.error ?? "bad"];
      return;
    }
    preview.replaceChildren(p.card, p.note ?? "");
    ready(p.replaced ? "바꾸기" : "넣기", () => {
      dialog.close();
      putReceived(result.raw);
    });
  };
  const input = h("textarea", {
    id: "receive-text", class: "receive-text", rows: 3, placeholder: "여기를 길게 눌러 붙여넣기", autocomplete: "off",
    onInput: () => show(input.value),
  });
  const paste = async () => {
    let text = null;
    try {
      text = await navigator.clipboard.readText();
    } catch {
      // 읽기가 막힌 폰이나 브라우저: 칸을 길게 눌러 붙여 넣게 한다
    }
    if (typeof text !== "string") {
      error.textContent = "위 칸을 길게 눌러 붙여넣기를 해 주세요.";
      return;
    }
    if (!text.trim()) {
      error.textContent = "복사한 글이 없어요. 받은 메시지를 길게 눌러 복사해 주세요.";
      return;
    }
    input.value = text;
    show(text);
  };
  const dialog = openSheet("받기", [
    h("label", { class: "field" }, "받은 루트온 링크를 붙여 넣으세요", input),
    h("button", { class: "btn btn-secondary", type: "button", onClick: paste }, "붙여넣기"),
    error,
    preview,
  ], [
    h("button", { class: "btn btn-secondary", type: "button", onClick: () => dialog.close() }, "취소"),
    button,
  ]);
}

/**
 * 받은 링크를 눌러 열린 화면(#/r/코드).
 * 홈 화면 앱 안이면 미리보기와 [넣기]를 바로 보여 준다. 아니면(카톡 안 브라우저, Safari 등) 링크를 복사해
 * 앱의 [받기]로 가져가게 한다. [복사]는 앱이 링크 전체를 쓰므로 카톡이 긴 글을 잘라 복사하는 것을 피한다.
 */
let receivedLink = null; // { hash, result }: 다시 그려도 코드를 또 풀지 않는다

function receiveView() {
  const hash = location.hash;
  const body = h("div", { class: "receive-body" }, h("p", { class: "hint" }, "링크를 읽는 중…"));
  const show = (result) => body.replaceChildren(...receiveLinkParts(result).filter(Boolean));
  if (receivedLink?.hash === hash) show(receivedLink.result);
  else {
    readReceived(hash).then((result) => {
      receivedLink = { hash, result };
      if (location.hash === hash) show(result);
    });
  }
  return screen("receive-view", "받기", body);
}

/** 목록에서 들어가는 화면의 틀: 왼쪽 위 <와 제목 */
const screen = (className, title, ...parts) => h("section", { class: `view ${className}` },
  h("header", { class: "topbar" },
    h("a", { class: "icon-btn", href: "#/", "aria-label": "여행 목록" }, icon("back", 22)),
    h("h1", {}, title)),
  parts);

function receiveLinkParts(result) {
  const fail = (text) => [h("p", { class: "form-error", role: "alert" }, text)];
  if (result.error === "cut") {
    return fail("링크가 잘렸어요. 카톡으로 돌아가 메시지의 [전체보기]를 누른 뒤, 거기서 링크를 다시 눌러 주세요.");
  }
  const p = result.raw && receivePreview(result.raw);
  if (!p) return fail(RECEIVE_ERRORS[result.error ?? "bad"]);
  if (inAppWindow()) {
    return [p.card, p.note, h("button", {
      class: "btn btn-primary", type: "button", onClick: () => putReceived(result.raw),
    }, p.replaced ? "바꾸기" : "넣기")];
  }
  // 이 브라우저의 여행과 견준 말(p.note)은 앱과 상관없으니 보이지 않는다
  return [p.card, ...takeToApp("루트온 앱에 넣으려면", transferLink(appBase(), result.code),
    "[붙여넣기]를 누른 뒤 [넣기](이미 받은 여행이면 [바꾸기])를 누르세요.")];
}

/** 홈 화면 앱이 아닌 곳에서 열린 링크: 복사해서 앱의 [받기]로 가져가게 한다 */
function takeToApp(title, link, lastStep) {
  const host = appBase().replace(/^https?:\/\//, "").replace(/\/$/, "");
  return [
    h("h2", { class: "receive-title" }, title),
    h("ol", { class: "receive-steps" },
      h("li", {}, "아래 [복사]를 누르세요."),
      h("li", {}, "루트온 앱을 열고 '내 여행' 화면의 [받기]를 누르세요. 여행이 열려 있으면 왼쪽 위 <를 먼저 눌러요."),
      h("li", {}, lastStep)),
    h("button", {
      class: "btn btn-primary", type: "button",
      onClick: () => copyText(link).then(
        () => toast("복사했어요. 루트온 앱에서 [받기]를 누르세요"),
        () => textSheet("받을 링크", "루트온 [받기]에 붙여 넣을 링크", link)),
    }, "복사"),
    h("p", { class: "receive-install hint" },
      `루트온이 아직 없으면 먼저 Safari(아이폰)나 Chrome(안드로이드)에서 ${host} 을 열고 '홈 화면에 추가'를 해 주세요.`),
  ];
}

// ---- 같이 보기: 연결한 폰들이 [같이 보기]를 켠 여행을 함께 고친다(규칙은 js/sync/) ----
let client = null; // 저장소와 주고받는 것. 연결한 동안만 있다
let clientPhone; // client가 맡은 연결. 폰 번호(state.sync.phone)는 연결할 때마다 새로 만든다
let syncStatus = null; // 화면에 적힌 형편
let statusTimer = null;

/** 저장된 연결(state.sync)에 맞춰 주고받기를 시작하거나 그만둔다. fresh: 방금 연결했다 */
async function followSync({ fresh = false } = {}) {
  const { secret, phone } = (syncOn && state.sync) || {};
  if (phone === clientPhone) return;
  client?.stop();
  client = null;
  clientPhone = phone;
  clearTimeout(statusTimer);
  syncStatus = { kind: "busy", others: false };
  if (!phone) return;
  const keys = await openRoom(secret);
  if (clientPhone !== phone) return; // 여는 사이 끊거나 바꿨다
  client = createClient({
    url: SYNC_URL, keys, phone,
    getState: () => {
      pickUp();
      return state;
    },
    apply: (next, redraw) => {
      saveState(next);
      if (redraw) refresh();
    },
    onNews: (list) => toast(newsText(list), 4000),
    onStatus: showStatus,
  });
  if (fresh) client.enter();
  if (!document.hidden) client.wake();
}

/** 형편을 바꿔 적는다. 잘 되던 중에 잠깐 맞추는 것은 적지 않는다(고칠 때마다 글이 깜빡이지 않게) */
function showStatus(now) {
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => {
    syncStatus = now;
    showStatusIn(app, now);
  }, now.kind === "busy" && syncStatus.kind === "ok" ? 800 : 0);
}

/**
 * 이 폰의 다른 창이 고친 것을 이어받는다(크롬 탭과 홈 화면 앱은 저장한 것을 같이 쓴다). 옛 창이 새 내용을 덮지 않게 한다.
 * 저장하지 못한 것이 있으면 이 창의 것을 지킨다.
 */
function pickUp() {
  const newer = saveFailed ? null : reload(storage, state);
  if (!newer) return;
  state = newer;
  refresh();
  followSync();
}

function leaveRoom() {
  const old = client;
  saveState(disconnect(state));
  followSync();
  old?.leave().catch(() => {}); // 저장소에 닿지 못하면 방에 이 폰의 번호만 남는다
}

/** [연결 링크 보내기]: 처음이면 방을 만든다. 폰은 누른 그 순간에만 공유 창을 열어 주므로 기다리지 않고 부른다 */
function sendJoinLink() {
  if (!state.sync) {
    saveState(connect(state, newSecret(), newPhone()));
    followSync({ fresh: true });
  }
  sendText(joinMessage(joinLink(appBase(), state.sync.secret)));
  render();
}

function syncView() {
  if (!state.sync) return screen("sync-view", "같이 보기", h("div", { class: "receive-body" }, introParts(sendJoinLink)));
  const { upcoming, past } = sortTrips(sharedTrips(state), todayStr());
  return screen("sync-view", "같이 보기", h("div", { class: "receive-body" }, connectedParts({
    now: syncStatus, trips: [...upcoming, ...past], onSend: sendJoinLink,
    onLeave: () => {
      if (!confirm("연결을 끊을까요? 같이 보던 여행은 이 폰에 그대로 남지만, 더는 같이 바뀌지 않아요.")) return;
      leaveRoom();
      render();
    },
  })));
}

const JOIN_ERRORS = {
  off: "지금은 '같이 보기'를 쓸 수 없어요.",
  same: "이미 연결된 폰이에요.",
  other: "이미 다른 폰과 연결돼 있어요. 바꾸려면 '같이 보기' 화면에서 [연결 끊기]를 먼저 해 주세요.",
  unknown: "아직 쓸 수 없는 링크예요. 보낸 사람에게 루트온을 한 번 열어 달라고 해 주세요.",
  offline: "인터넷에 연결한 뒤 다시 눌러 주세요.",
  down: "지금은 연결할 수 없어요. 잠시 뒤 다시 눌러 주세요.",
};

/** 연결 링크(findJoin의 결과)로 연결할 수 없는 까닭. 해 볼 수 있으면 null */
const joinProblem = (join) => (!syncOn ? JOIN_ERRORS.off : join.error ? RECEIVE_ERRORS[join.error] : null);

/** 연결한다. 안 되면 까닭을 돌려준다. 저장소에 묻는 사이 wanted()가 false가 되면 연결하지 않는다 */
async function joinRoom(secret, wanted) {
  const now = state.sync;
  if (now?.secret === secret) return JOIN_ERRORS.same;
  try {
    const others = async () => (await phonesIn(SYNC_URL, (await openRoom(now.secret)).room)).some((p) => p !== now.phone);
    if (now && (sharedTrips(state).length > 0 || await others())) return JOIN_ERRORS.other;
    if ((await phonesIn(SYNC_URL, (await openRoom(secret)).room)).length === 0) return JOIN_ERRORS.unknown;
  } catch {
    return navigator.onLine === false ? JOIN_ERRORS.offline : JOIN_ERRORS.down;
  }
  if (!wanted()) return null;
  if (state.sync) leaveRoom(); // 혼자 링크만 만들어 본 방
  saveState(connect(state, secret, newPhone()));
  followSync({ fresh: true });
  toast("다른 폰과 연결했어요");
  return null;
}

/** [연결하기]를 눌렀다: 묻는 동안은 다시 누를 수 없고, 안 되면 까닭을 problem 칸에 적는다 */
async function pressJoin(button, problem, secret, { wanted, onDone }) {
  problem.textContent = "";
  button.disabled = true;
  button.textContent = "연결하는 중…";
  const why = await joinRoom(secret, wanted);
  if (!wanted()) return;
  button.textContent = "연결하기";
  button.disabled = false;
  if (why) problem.textContent = why;
  else onDone();
}

/** 받은 연결 링크를 눌러 열린 화면(#/j/코드). 홈 화면 앱 안이면 바로 연결하고, 아니면 링크를 앱으로 가져가게 한다 */
function joinView() {
  const join = findJoin(location.hash) ?? { error: "cut" };
  const problem = h("p", { class: "form-error", role: "alert" }, joinProblem(join));
  const parts = () => {
    if (joinProblem(join)) return [problem];
    if (!inAppWindow()) {
      // 받는 사람의 앱이 아직 v7이면 연결 링크를 몰라서 [받기]가 '링크를 찾지 못했어요'라고 한다
      return [joinCard(), ...takeToApp("루트온 앱에서 연결하려면", joinLink(appBase(), join.secret),
        "[붙여넣기]를 누른 뒤 [연결하기]를 누르세요. 링크를 찾지 못했다고 나오면 루트온을 완전히 닫았다가 다시 열어 주세요.")];
    }
    const button = h("button", {
      class: "btn btn-primary", type: "button",
      onClick: () => pressJoin(button, problem, join.secret, {
        wanted: () => button.isConnected,
        onDone: () => (location.hash = "#/"),
      }),
    }, "연결하기");
    return [joinCard(), button, problem];
  };
  return screen("receive-view", "같이 보기", h("div", { class: "receive-body" }, parts()));
}

// ---- 체크리스트(여행마다 네 칸: 챙길 것·살 것·할 일·기타) ----
// 칸마다 적다 만 글자. 다른 줄을 체크하거나 고쳐서 화면을 다시 그려도 그 칸에 남긴다(여행마다 따로)
const emptyDrafts = () => Object.fromEntries(CHECK_GROUPS.map((g) => [g, ""]));
let checkDrafts = { tripId: null, texts: emptyDrafts() };
const draftsFor = (tripId) => {
  if (checkDrafts.tripId !== tripId) checkDrafts = { tripId, texts: emptyDrafts() };
  return checkDrafts.texts;
};

/** 한 칸: 제목과 체크한 수, 흰 카드 안의 줄들, 맨 아래 적는 칸 */
function checkGroupSection(trip, group, checks) {
  const label = CHECK_GROUP_LABELS[group];
  const drafts = draftsFor(trip.id);
  const done = checks.filter((c) => c.done).length;
  const input = h("input", {
    id: `check-text-${group}`, type: "text", placeholder: `＋ ${label} 추가`, "aria-label": `${label} 추가`, autocomplete: "off",
    value: drafts[group],
    onInput: () => {
      draftsFor(trip.id)[group] = input.value;
    },
  });
  const add = (e) => {
    e.preventDefault();
    if (!input.value.trim()) return; // 빈 글자는 붙이지 않는다
    draftsFor(trip.id)[group] = "";
    commit(edited(trip, (s) => addCheck(s, trip.id, input.value, group)));
    // 다시 그린 같은 칸에 커서를 둔다. 같은 처리 안이라 폰 자판이 닫히지 않고 바로 다음 것을 적는다
    app.querySelector(`#check-text-${group}`)?.focus();
  };
  // 체크해도 줄을 긋거나 자리를 옮기지 않는다: 네모가 채워지고 글자만 흐려진다
  const row = (check) => h("li", { class: `check-row${check.done ? " done" : ""}` },
    h("label", { class: "check-hit" },
      h("input", {
        class: "check-box", type: "checkbox", checked: check.done, "aria-label": check.text,
        onChange: () => commit(edited(trip, (s) => toggleCheck(s, trip.id, check.id))),
      })),
    h("button", { class: "check-text", type: "button", onClick: () => checkSheet(trip, check) }, check.text));
  return h("section", { class: "check-group", "data-group": group, "aria-labelledby": `check-h-${group}` },
    h("h2", { class: "check-group-title", id: `check-h-${group}` },
      h("span", { class: "check-group-name" }, label),
      checks.length > 0 && h("span", { class: "check-count" }, `${done}/${checks.length}`)),
    h("div", { class: "check-card" },
      checks.length > 0 && h("ul", { class: "check-list" }, checks.map(row)),
      h("form", { class: "check-add", onSubmit: add },
        input,
        h("button", { class: "check-add-btn", type: "submit" }, "추가"))));
}

function checklistView(trip, route) {
  const checks = trip.checklist ?? [];
  const day = trip.days[route.day] ? `?day=${route.day}` : "";
  return h("section", { class: "view checklist-view" },
    h("header", { class: "topbar" },
      h("a", { class: "icon-btn back-btn", href: `#/trip/${trip.id}${day}`, "aria-label": "일정으로" }, icon("back", 24)),
      h("div", { class: "trip-title" },
        h("h1", {}, "체크리스트"),
        h("div", { class: "trip-dates" }, trip.name))),
    CHECK_GROUPS.map((group) => checkGroupSection(trip, group, checks.filter((c) => c.group === group))));
}

function checkSheet(trip, check) {
  const error = h("p", { class: "form-error", role: "alert" });
  const groupRadio = (group) => h("label", { class: "seg" },
    h("input", { type: "radio", name: "check-group", value: group, checked: group === check.group }),
    h("span", {}, CHECK_GROUP_LABELS[group]));
  let dialog;
  const onSave = (e) => {
    e.preventDefault();
    const text = dialog.querySelector("#check-edit").value;
    if (!text.trim()) {
      error.textContent = "내용을 입력해 주세요";
      return;
    }
    const group = dialog.querySelector("input[name=check-group]:checked")?.value ?? check.group;
    dialog.close();
    commit(edited(trip, (s) => updateCheck(s, trip.id, check.id, { text, group })));
  };
  const remove = () => {
    if (!confirm(`'${check.text}'을(를) 지울까요?`)) return;
    dialog.close();
    removeLine(trip, check.id, (s) => deleteCheck(s, trip.id, check.id));
  };
  dialog = openSheet("체크리스트 고치기", [
    h("label", { class: "field" }, "내용", h("input", { id: "check-edit", type: "text", value: check.text, autocomplete: "off" })),
    h("fieldset", { class: "field" }, h("legend", {}, "칸"),
      h("div", { class: "segmented four" }, CHECK_GROUPS.map(groupRadio))),
    error,
  ], [
    h("button", { class: "btn btn-secondary", type: "button", onClick: () => dialog.close() }, "취소"),
    h("button", { class: "btn btn-primary", type: "submit", onClick: onSave }, "저장"),
  ], { action: h("button", { class: "sheet-action", type: "button", onClick: remove }, "삭제") });
}

// ---- 백업 ----
function backupView() {
  const error = h("p", { class: "form-error", role: "alert" });
  const someShared = () => sharedTrips(state).length > 0; // 같이 보는 여행은 가져오기로 바꾸지 않는다: 다른 폰의 것까지 바뀌므로

  const exportBackup = () => {
    const blob = new Blob([exportJson(state)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = h("a", { href: url, download: backupFileName(todayStr()) });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const fileInput = h("input", {
    id: "import-file", type: "file", accept: ".json,application/json", class: "visually-hidden",
    onChange: async () => {
      const file = fileInput.files[0];
      fileInput.value = "";
      if (!file) return;
      error.textContent = "";
      let next;
      try {
        next = importJson(await file.text());
      } catch (e) {
        error.textContent = e.message;
        return;
      }
      if (!confirm(someShared()
        ? "같이 보는 여행은 그대로 두고, 나머지는 모두 백업 내용으로 바뀌어요. 계속할까요?"
        : "지금 있는 여행이 모두 백업 내용으로 바뀌어요. 계속할까요?")) return;
      keep(keepShared(state, next));
      location.hash = "#/";
    },
  });

  return h("section", { class: "view" },
    h("header", { class: "topbar" },
      h("a", { class: "icon-btn", href: "#/", "aria-label": "여행 목록" }, icon("back", 22)),
      h("h1", {}, "백업")),
    h("div", { class: "notice" }, h("p", { class: "notice-text" },
      "아이폰은 오래 열지 않으면 저장된 내용이 지워질 수 있어요. 홈 화면에 추가해서 쓰고, 여행 전에 한 번 내보내 두세요.")),
    h("div", { class: "form" },
      h("p", { class: "hint" }, `여행 ${state.trips.length}개를 파일 하나로 저장해요.`),
      h("button", { class: "btn btn-primary", type: "button", onClick: exportBackup }, "내보내기"),
      h("p", { class: "hint" },
        `백업 파일을 가져오면 지금 있는 여행이 모두 파일 내용으로 바뀌어요.${someShared() ? " 같이 보는 여행은 그대로 둬요." : ""}`),
      h("label", { class: "btn btn-secondary file-btn" }, "가져오기", fileInput),
      error),
  );
}

// ---- 시작 ----
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(() => {
    // 오프라인 보관을 못 해도 앱은 그대로 쓸 수 있다
  });
}
if (!location.hash || location.hash === "#") {
  const last = state.lastTripId && getTrip(state, state.lastTripId);
  location.replace(last ? `#/trip/${last.id}` : "#/");
}
/**
 * 화면을 옮겨 왔다. 여행을 열었으면 적어 둔다: 앱을 다시 열 때 그 여행부터 보인다.
 * 그릴 때마다 적으면 안 된다. 서로 다른 여행을 보는 두 창이 상대의 저장을 받아 그리며 끝없이 고쳐 쓴다.
 */
function enterScreen() {
  pickUp();
  const { name, tripId } = parseRoute();
  if (name === "trip" && tripId !== state.lastTripId && getTrip(state, tripId)) saveState(setLastTrip(state, tripId));
  render({ resetScroll: true });
}
window.addEventListener("hashchange", () => {
  editMode = false;
  enterScreen();
});
onMapsChange(renderIfTripView);

// 하던 일(누르기, 끌기, 글자 치기, 밀기)이 끝나면 미뤄 둔 그리기를 한다
document.addEventListener("pointerdown", () => {
  pressing = true;
}, true);
for (const type of ["pointerup", "pointercancel"]) {
  document.addEventListener(type, () => {
    pressing = false;
    touched();
  }, true);
}
document.addEventListener("focusout", touched, true);
document.addEventListener("focusin", () => {
  putAway = false;
});
window.visualViewport?.addEventListener("resize", () => {
  const up = visualViewport.height * visualViewport.scale < document.documentElement.clientHeight - 100;
  if (up === keyboardUp) return;
  keyboardUp = up;
  putAway = !up;
  touched();
});
document.addEventListener("scroll", touched, { capture: true, passive: true });

// 화면이 보이는 동안만 다른 폰의 소식을 듣는다
const onShow = () => {
  pressing = false;
  pickUp();
  client?.wake();
};
const onHide = () => client?.sleep();
document.addEventListener("visibilitychange", () => (document.hidden ? onHide() : onShow()));
window.addEventListener("pageshow", onShow);
window.addEventListener("pagehide", onHide);
window.addEventListener("storage", pickUp);
for (const type of ["online", "offline"]) {
  window.addEventListener(type, () => {
    if (!document.hidden) client?.wake({ again: true });
  });
}
followSync();
enterScreen();
