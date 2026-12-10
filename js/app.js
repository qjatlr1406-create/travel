// 화면 그리기와 이벤트. 데이터 계산은 store.js, 저장은 storage.js가 맡는다.
import { todayStr, formatRange, formatDayLabel, formatRangeDot, formatDayDot } from "./dates.js";
import {
  getTrip, validateTrip, createTrip, updateTrip, daysLostByPeriodChange, deleteTrip,
  setLastTrip, sortTrips, isOngoing, defaultDay, STATUS_LABELS,
  addItem, updateItem, deleteItem, moveItem, toggleDone, setNotice, mapUrl, mapLabel,
  exportJson, importJson, backupFileName,
} from "./store.js";
import { load, save, openStorage } from "./storage.js";
import {
  numberPins, distanceMeters, formatDistance, googlePlaceUrl, googleDirectionsUrl, GROUP_COLORS,
} from "./route.js";
import { h, icon, openSheet } from "./ui.js";

const app = document.getElementById("app");

const opened = openStorage(window);
const storage = opened.storage;
let { state, warning } = load(storage);
warning = opened.warning ?? warning;
let saveFailed = false;

function commit(next) {
  state = next;
  saveFailed = !save(storage, state);
  render();
}

const regionBadge = (region) =>
  h("span", { class: `badge badge-${region}` }, region === "domestic" ? "국내" : "해외");

// ---- 라우팅 ----
function parseRoute() {
  const [path, query = ""] = location.hash.replace(/^#/, "").split("?");
  const params = new URLSearchParams(query);
  const parts = path.split("/").filter(Boolean);
  if (parts[0] === "new") return { name: "new" };
  if (parts[0] === "backup") return { name: "backup" };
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

function render({ resetScroll = false } = {}) {
  const route = parseRoute();
  let view;
  if (route.name === "new") view = tripForm(null);
  else if (route.name === "edit") view = getTrip(state, route.tripId) ? tripForm(getTrip(state, route.tripId)) : listView();
  else if (route.name === "trip") view = getTrip(state, route.tripId) ? tripView(getTrip(state, route.tripId), route) : listView();
  else if (route.name === "backup") view = backupView();
  else view = listView();
  app.replaceChildren(...banners().filter(Boolean), view);
  if (resetScroll) window.scrollTo(0, 0);
  const active = app.querySelector(".day-pill[aria-current=page]");
  if (active) {
    const nav = active.parentElement;
    nav.scrollLeft = active.offsetLeft - nav.clientWidth / 2 + active.clientWidth / 2;
  }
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
    h("header", { class: "topbar" },
      h("h1", {}, "내 여행"),
      h("a", { class: "text-btn", href: "#/backup" }, "백업")),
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
      saveFailed = !save(storage, state);
      location.hash = `#/trip/${created.id}`;
      return;
    }
    const lost = daysLostByPeriodChange(trip, values.start, values.end);
    if (lost.length && !confirm(`${lost.map(formatDayLabel).join(", ")} 일정이 지워져요. 계속할까요?`)) return;
    state = updateTrip(state, trip.id, values);
    saveFailed = !save(storage, state);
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
        saveFailed = !save(storage, state);
        location.hash = "#/";
      },
    }, "여행 삭제"),
  );
}

// ---- 일정 화면 ----
let editMode = false; // ⇅편집. 다른 날이나 다른 화면으로 가면 끈다

/** [지도] 버튼: 고정한 장소는 구글 지도에서 그 장소로, 글자로만 적은 장소는 1차처럼 이름 검색으로 */
function placeLink(trip, item) {
  if (item.pin) return { href: googlePlaceUrl(item.pin), label: "구글 지도" };
  const href = mapUrl(trip.region, item.place);
  return href ? { href, label: mapLabel(trip.region) } : null;
}

/** 카드 둘째 줄 "분류 · 동네 · 시간". 고정하지 않은 장소는 분류·동네 대신 장소 글자, 빈 칸은 뺀다 */
function metaLine(item) {
  const parts = item.pin ? [item.pin.category, item.pin.area, item.time] : [item.place, item.time];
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

function timelineItem(trip, date, item, n, index, count) {
  const marker = n
    ? h("button", { class: "tl-num", type: "button", "aria-label": `지도에서 ${n}번 보기` },
      h("span", { class: "tl-num-dot", style: `background: ${GROUP_COLORS[item.pin.group]}` }, String(n)))
    : h("span", { class: "tl-dot" });
  const meta = metaLine(item);
  const link = placeLink(trip, item);
  // 편집 중에는 [지도]와 완료를 숨겨 실수로 누르지 않게 한다
  const actions = editMode
    ? h("div", { class: "tl-edit" },
      h("button", {
        class: "icon-btn small", type: "button", "aria-label": "위로", disabled: index === 0,
        onClick: () => commit(moveItem(state, trip.id, date, item.id, -1)),
      }, icon("up", 18)),
      h("button", {
        class: "icon-btn small", type: "button", "aria-label": "아래로", disabled: index === count - 1,
        onClick: () => commit(moveItem(state, trip.id, date, item.id, 1)),
      }, icon("down", 18)),
      h("button", {
        class: "icon-btn small danger", type: "button", "aria-label": "삭제",
        onClick: () => {
          if (confirm(`'${item.title}' 일정을 지울까요?`)) commit(deleteItem(state, trip.id, date, item.id));
        },
      }, icon("trash", 18)))
    : [
      link && h("a", {
        class: "map-btn", href: link.href, target: "_blank", rel: "noopener", "aria-label": `${link.label}에서 열기`,
      }, h("span", { class: "map-pill" }, "지도")),
      h("label", { class: "check-hit" }, h("input", {
        type: "checkbox", class: "item-check", checked: item.done, "aria-label": "완료",
        onChange: () => commit(toggleDone(state, trip.id, date, item.id)),
      })),
    ];
  return h("li", { class: `tl-item${item.done ? " done" : ""}`, id: `item-${item.id}` },
    marker,
    h("div", { class: "tl-body", onClick: () => itemSheet(trip, date, item) },
      h("div", { class: "tl-line1" },
        h("span", { class: "tl-title" }, item.title),
        h("span", { class: `tag tag-${item.status}` }, STATUS_LABELS[item.status] ?? item.status)),
      meta && h("div", { class: "tl-meta" }, meta),
      item.memo && h("div", { class: "tl-memo" }, item.memo)),
    actions,
  );
}

/** 세로 타임라인: 고정한 장소에만 번호(지도 핀 번호와 같다), 연달아 고정한 장소 사이에 거리 배지 */
function timeline(trip, date, items) {
  const nums = numberPins(items);
  const rows = [];
  let prev = null;
  items.forEach((item, i) => {
    const n = nums[i];
    if (n && prev) rows.push(distanceGap(prev, { n, pin: item.pin }));
    rows.push(timelineItem(trip, date, item, n, i, items.length));
    if (n) prev = { n, pin: item.pin };
  });
  return h("ol", { class: "timeline" }, rows);
}

function tripView(trip, route) {
  if (state.lastTripId !== trip.id) {
    state = setLastTrip(state, trip.id);
    saveFailed = !save(storage, state);
  }
  const dates = Object.keys(trip.days).sort();
  const date = trip.days[route.day] ? route.day : defaultDay(trip, todayStr());
  const day = trip.days[date];
  const items = day.items;

  const dayBar = h("div", { class: "day-bar" },
    h("nav", { class: "day-pills", "aria-label": "날짜" },
      dates.map((d, i) => h("a", {
        class: "day-pill", href: `#/trip/${trip.id}?day=${d}`, "aria-current": d === date ? "page" : null,
      }, `Day ${i + 1}`))),
    (items.length > 0 || editMode) && h("button", {
      class: "edit-toggle", type: "button",
      onClick: () => {
        editMode = !editMode;
        render();
      },
    }, editMode ? "완료" : [icon("sort", 16), "편집"]),
  );

  const notice = day.notice
    ? h("div", { class: "notice" },
      h("p", { class: "notice-text" }, day.notice),
      h("button", { class: "text-btn", type: "button", "aria-label": "안내 수정", onClick: () => noticeSheet(trip, date) }, "수정"))
    : h("button", { class: "link-btn", type: "button", onClick: () => noticeSheet(trip, date) }, "+ 안내 추가");

  return h("section", { class: "view trip-view" },
    h("header", { class: "topbar trip-top" },
      h("a", { class: "icon-btn", href: "#/", "aria-label": "여행 목록" }, icon("back", 22)),
      h("div", { class: "trip-title" },
        h("h1", {}, trip.name),
        h("div", { class: "trip-dates" }, formatRangeDot(trip.start, trip.end))),
      h("a", { class: "icon-btn", href: `#/trip/${trip.id}/edit`, "aria-label": "여행 설정" }, icon("pencil"))),
    dayBar,
    h("h2", { class: "day-heading" },
      `Day ${dates.indexOf(date) + 1}`, " ", h("span", { class: "day-heading-date" }, formatDayDot(date))),
    notice,
    items.length ? timeline(trip, date, items) : h("p", { class: "empty" }, "이 날 일정이 아직 없어요."),
    h("button", {
      class: "fab", type: "button", "aria-label": "일정 추가", onClick: () => itemSheet(trip, date, null),
    }, icon("plus", 26)),
  );
}

// ---- 일정 추가·수정 시트 ----
function itemSheet(trip, date, item) {
  const error = h("p", { class: "form-error", role: "alert" });
  const statusRadio = (value) => h("label", { class: "seg" },
    h("input", { type: "radio", name: "status", value, checked: (item?.status ?? "planned") === value }),
    h("span", {}, STATUS_LABELS[value]));

  const body = [
    h("label", { class: "field" }, "제목", h("input", { id: "item-title", type: "text", value: item?.title ?? "", autocomplete: "off" })),
    h("label", { class: "field" }, "시간 (선택)", h("input", { id: "item-time", type: "time", value: item?.time ?? "" })),
    h("fieldset", { class: "field" }, h("legend", {}, "상태"),
      h("div", { class: "segmented four" }, Object.keys(STATUS_LABELS).map(statusRadio))),
    h("label", { class: "field" }, "장소 (선택)",
      h("input", { id: "item-place", type: "text", value: item?.place ?? "", autocomplete: "off", placeholder: "가게 이름이나 주소" }),
      h("span", { class: "hint" }, `${mapLabel(trip.region)}에서 이 이름으로 찾아요.`)),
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
      status: form.querySelector("input[name=status]:checked")?.value ?? "planned",
      place: form.querySelector("#item-place").value.trim(),
      memo: form.querySelector("#item-memo").value,
    };
    if (!fields.title) {
      error.textContent = "제목을 입력해 주세요";
      return;
    }
    dialog.close();
    commit(item ? updateItem(state, trip.id, date, item.id, fields) : addItem(state, trip.id, date, fields).state);
  };
  const remove = () => {
    if (!confirm(`'${item.title}' 일정을 지울까요?`)) return;
    dialog.close();
    commit(deleteItem(state, trip.id, date, item.id));
  };

  dialog = openSheet(item ? "일정 수정" : "일정 추가", body, [
    item && h("button", { class: "btn btn-danger-fill", type: "button", onClick: remove }, "삭제"),
    h("button", { class: "btn btn-secondary", type: "button", onClick: () => dialog.close() }, "취소"),
    h("button", { class: "btn btn-primary", type: "submit", onClick: onSave }, "저장"),
  ]);
}

function noticeSheet(trip, date) {
  let dialog;
  const onSave = (e) => {
    e.preventDefault();
    const text = dialog.querySelector("#notice-text").value;
    dialog.close();
    commit(setNotice(state, trip.id, date, text));
  };
  dialog = openSheet(`${formatDayLabel(date)} 안내`, [
    h("label", { class: "field" }, "노란 안내 박스에 보일 내용 (비우면 숨겨져요)",
      h("textarea", { id: "notice-text", value: trip.days[date].notice })),
  ], [
    h("button", { class: "btn btn-secondary", type: "button", onClick: () => dialog.close() }, "취소"),
    h("button", { class: "btn btn-primary", type: "submit", onClick: onSave }, "저장"),
  ]);
}

// ---- 백업 ----
function backupView() {
  const error = h("p", { class: "form-error", role: "alert" });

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
      if (!confirm("지금 있는 여행이 모두 백업 내용으로 바뀌어요. 계속할까요?")) return;
      state = next;
      saveFailed = !save(storage, state);
      location.hash = "#/";
    },
  });

  return h("section", { class: "view" },
    h("header", { class: "topbar" },
      h("a", { class: "icon-btn", href: "#/", "aria-label": "여행 목록" }, "←"),
      h("h1", {}, "백업")),
    h("div", { class: "notice" }, h("p", { class: "notice-text" },
      "아이폰은 오래 열지 않으면 저장된 내용이 지워질 수 있어요. 홈 화면에 추가해서 쓰고, 여행 전에 한 번 내보내 두세요.")),
    h("div", { class: "form" },
      h("p", { class: "hint" }, `여행 ${state.trips.length}개를 파일 하나로 저장해요.`),
      h("button", { class: "btn btn-primary", type: "button", onClick: exportBackup }, "내보내기"),
      h("p", { class: "hint" }, "백업 파일을 가져오면 지금 있는 여행이 모두 파일 내용으로 바뀌어요."),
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
window.addEventListener("hashchange", () => {
  editMode = false;
  render({ resetScroll: true });
});
render({ resetScroll: true });
