// 화면 그리기와 이벤트. 데이터 계산은 store.js, 저장은 storage.js가 맡는다.
import { todayStr, formatRange } from "./dates.js";
import {
  getTrip, validateTrip, createTrip, updateTrip, daysLostByPeriodChange, deleteTrip,
  setLastTrip, sortTrips, isOngoing,
} from "./store.js";
import { load, save } from "./storage.js";
import { formatDayLabel } from "./dates.js";

const app = document.getElementById("app");

let { state, warning } = load(localStorage);
let saveFailed = false;

function commit(next) {
  state = next;
  saveFailed = !save(localStorage, state);
  render();
}

// ---- 작은 DOM 도우미: 문자열 자식은 항상 텍스트로 넣는다(사용자 입력을 HTML로 해석하지 않음) ----
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === "class") el.className = v;
    else if (k in el && k !== "list") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const regionBadge = (region) =>
  h("span", { class: `badge badge-${region}` }, region === "domestic" ? "국내" : "해외");

// ---- 라우팅 ----
function parseRoute() {
  const [path, query = ""] = location.hash.replace(/^#/, "").split("?");
  const params = new URLSearchParams(query);
  const parts = path.split("/").filter(Boolean);
  if (parts[0] === "new") return { name: "new" };
  if (parts[0] === "trip" && parts[1]) {
    return { name: parts[2] === "edit" ? "edit" : "trip", tripId: parts[1], day: params.get("day") };
  }
  return { name: "list" };
}

function banners() {
  return [
    warning && h("div", { class: "banner banner-warn" }, warning),
    saveFailed && h("div", { class: "banner banner-error" }, "저장하지 못했어요. 브라우저 저장 공간을 확인해 주세요."),
  ];
}

function render() {
  const route = parseRoute();
  let view;
  if (route.name === "new") view = tripForm(null);
  else if (route.name === "edit") view = getTrip(state, route.tripId) ? tripForm(getTrip(state, route.tripId)) : listView();
  else if (route.name === "trip") view = getTrip(state, route.tripId) ? tripView(getTrip(state, route.tripId), route) : listView();
  else view = listView();
  app.replaceChildren(...banners().filter(Boolean), view);
  window.scrollTo(0, 0);
}

// ---- 여행 목록 ----
function tripCard(trip, today) {
  return h("a", { class: "trip-card", href: `#/trip/${trip.id}` },
    h("div", { class: "trip-card-title" }, h("span", {}, trip.name), regionBadge(trip.region)),
    h("div", { class: "trip-card-sub" },
      formatRange(trip.start, trip.end, today),
      isOngoing(trip, today) && h("span", { class: "ongoing" }, " · 여행 중")),
  );
}

function listView() {
  const today = todayStr();
  const { upcoming, past } = sortTrips(state.trips, today);
  return h("section", { class: "view" },
    h("header", { class: "topbar" }, h("h1", {}, "내 여행")),
    state.trips.length === 0 && h("p", { class: "empty" }, "아직 여행이 없어요. 새 여행을 만들어 보세요."),
    upcoming.length > 0 && h("h2", { class: "group" }, "다가오는 여행"),
    upcoming.map((t) => tripCard(t, today)),
    past.length > 0 && h("h2", { class: "group" }, "지난 여행"),
    past.map((t) => tripCard(t, today)),
    h("div", { class: "bottom-actions" },
      h("button", { class: "btn btn-primary", type: "button", onClick: () => (location.hash = "#/new") }, "+ 새 여행"),
    ),
  );
}

// ---- 여행 설정 (새 여행 / 수정) ----
function tripForm(trip) {
  const error = h("p", { class: "form-error", role: "alert" });
  const radio = (value, label) => h("label", { class: "seg" },
    h("input", { type: "radio", name: "region", value, checked: trip?.region === value }), h("span", {}, label));

  const form = h("form", { class: "form", novalidate: true },
    h("label", { class: "field" }, "여행 이름",
      h("input", { id: "trip-name", type: "text", value: trip?.name ?? "", placeholder: "예: 오사카 가족여행", autocomplete: "off" })),
    h("div", { class: "row" },
      h("label", { class: "field" }, "시작일", h("input", { id: "trip-start", type: "date", value: trip?.start ?? "" })),
      h("label", { class: "field" }, "종료일", h("input", { id: "trip-end", type: "date", value: trip?.end ?? "" })),
    ),
    h("fieldset", { class: "field" }, h("legend", {}, "국내 / 해외"),
      h("div", { class: "segmented" }, radio("domestic", "국내"), radio("overseas", "해외")),
      h("p", { class: "hint" }, "국내 여행은 네이버 지도, 해외 여행은 구글 지도로 장소를 열어요.")),
    error,
    h("button", { class: "btn btn-primary", type: "submit" }, "저장"),
  );

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const values = {
      name: form.querySelector("#trip-name").value,
      start: form.querySelector("#trip-start").value,
      end: form.querySelector("#trip-end").value,
      region: form.querySelector("input[name=region]:checked")?.value ?? "",
    };
    const problem = validateTrip(values);
    if (problem) {
      error.textContent = problem;
      return;
    }
    if (!trip) {
      const { state: next, trip: created } = createTrip(state, values);
      state = next;
      saveFailed = !save(localStorage, state);
      location.hash = `#/trip/${created.id}`;
      return;
    }
    const lost = daysLostByPeriodChange(trip, values.start, values.end);
    if (lost.length && !confirm(`${lost.map(formatDayLabel).join(", ")} 일정이 지워져요. 계속할까요?`)) return;
    state = updateTrip(state, trip.id, values);
    saveFailed = !save(localStorage, state);
    location.hash = `#/trip/${trip.id}`;
  });

  return h("section", { class: "view" },
    h("header", { class: "topbar" },
      h("a", { class: "icon-btn", href: trip ? `#/trip/${trip.id}` : "#/", "aria-label": "뒤로" }, "←"),
      h("h1", {}, trip ? "여행 수정" : "새 여행")),
    form,
    trip && h("button", {
      class: "btn btn-danger", type: "button",
      onClick: () => {
        if (!confirm(`'${trip.name}' 여행을 지울까요? 일정도 모두 지워져요.`)) return;
        state = deleteTrip(state, trip.id);
        saveFailed = !save(localStorage, state);
        location.hash = "#/";
      },
    }, "여행 삭제"),
  );
}

// ---- 일정 화면 ----
function tripView(trip, route) {
  if (state.lastTripId !== trip.id) {
    state = setLastTrip(state, trip.id);
    saveFailed = !save(localStorage, state);
  }
  return h("section", { class: "view" },
    h("header", { class: "topbar" },
      h("a", { class: "icon-btn", href: "#/", "aria-label": "여행 목록" }, "←"),
      h("h1", {}, trip.name),
      h("a", { class: "text-btn", href: `#/trip/${trip.id}/edit` }, "수정")),
  );
}

// ---- 시작 ----
if (!location.hash || location.hash === "#") {
  const last = state.lastTripId && getTrip(state, state.lastTripId);
  location.replace(last ? `#/trip/${last.id}` : "#/");
}
window.addEventListener("hashchange", render);
render();
