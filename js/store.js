// 앱 상태를 다루는 순수 함수들. 인자로 받은 상태는 바꾸지 않고 새 상태를 돌려준다.
import { tripDates } from "./dates.js";
import { GROUPS, isStale } from "./route.js";

const REGIONS = ["domestic", "overseas"];

const newId = () => crypto.randomUUID();
const clone = (state) => structuredClone(state);
const emptyDay = () => ({ notice: "", items: [] });

export function emptyState() {
  return { version: 2, lastTripId: null, trips: [] };
}

export function getTrip(state, tripId) {
  return state.trips.find((t) => t.id === tripId);
}

export function validateTrip({ name, start, end, region }) {
  if (!name || !name.trim()) return "여행 이름을 입력해 주세요";
  if (!start || !end) return "시작일과 종료일을 입력해 주세요";
  if (end < start) return "종료일이 시작일보다 빠릅니다";
  if (!REGIONS.includes(region)) return "국내 또는 해외를 골라 주세요";
  return null;
}

/** 새 기간에 맞춰 날짜별 칸을 다시 만든다. 기존 날의 내용은 그대로 둔다. */
function daysFor(start, end, oldDays = {}) {
  const days = {};
  for (const date of tripDates(start, end)) days[date] = oldDays[date] ?? emptyDay();
  return days;
}

/** 여행지는 해외 여행에만 둔다. dest를 주지 않으면(undefined) 지금 값을 유지한다. */
const destFor = (region, dest, current = null) => (region !== "overseas" ? null : dest === undefined ? current : dest ? { ...dest } : null);

export function createTrip(state, { name, start, end, region, dest }) {
  const next = clone(state);
  const trip = {
    id: newId(), name: name.trim(), start, end, region, dest: destFor(region, dest), checklist: [], days: daysFor(start, end),
  };
  next.trips.push(trip);
  return { state: next, trip: structuredClone(trip) };
}

export function updateTrip(state, tripId, { name, start, end, region, dest }) {
  const next = clone(state);
  const trip = getTrip(next, tripId);
  if (!trip) return next;
  Object.assign(trip, {
    name: name.trim(), start, end, region, dest: destFor(region, dest, trip.dest ?? null), days: daysFor(start, end, trip.days),
  });
  return next;
}

/** 기간을 바꾸면 지워질 날 중 카드나 안내 문구가 있는 날짜 */
export function daysLostByPeriodChange(trip, start, end) {
  const kept = new Set(tripDates(start, end));
  return Object.keys(trip.days)
    .filter((date) => !kept.has(date))
    .filter((date) => trip.days[date].items.length > 0 || trip.days[date].notice)
    .sort();
}

export function deleteTrip(state, tripId) {
  const next = clone(state);
  next.trips = next.trips.filter((t) => t.id !== tripId);
  if (next.lastTripId === tripId) next.lastTripId = null;
  return next;
}

export function setLastTrip(state, tripId) {
  const next = clone(state);
  next.lastTripId = tripId;
  return next;
}

export function isOngoing(trip, today) {
  return trip.start <= today && today <= trip.end;
}

/** 진행 중·다가오는 여행은 시작일 순, 지난 여행은 최근 것부터 */
export function sortTrips(trips, today) {
  const upcoming = trips.filter((t) => t.end >= today).sort((a, b) => a.start.localeCompare(b.start));
  const past = trips.filter((t) => t.end < today).sort((a, b) => b.start.localeCompare(a.start));
  return { upcoming, past };
}

/** 바꿀 날의 카드 목록을 새 상태에서 찾아 fn에 넘긴다 */
function withItems(state, tripId, date, fn) {
  const next = clone(state);
  const day = getTrip(next, tripId)?.days[date];
  if (day) fn(day.items, day);
  return next;
}

/** 일정 카테고리(GROUPS 키 하나). 새 일정은 '기타'로 시작한다 */
export function addItem(state, tripId, date, { time = "", title = "", category = "etc", memo = "", place = "", pin = null }) {
  const item = {
    id: newId(), time, title: title.trim(), category: GROUPS.includes(category) ? category : "etc", memo,
    place: pin ? pin.name : place.trim(), done: false, pin: pin ? { ...pin } : null,
  };
  const next = withItems(state, tripId, date, (items) => items.push(item));
  return { state: next, item: { ...item } };
}

export function updateItem(state, tripId, date, itemId, fields) {
  return withItems(state, tripId, date, (items) => {
    const item = items.find((i) => i.id === itemId);
    if (!item) return;
    // 장소 글자만 왔고(국내 일정 시트) 고정한 장소 이름과 달라졌으면 고정을 푼다: 글자와 지도가 서로 다른 곳을 가리키지 않게
    const stalePin = !("pin" in fields) && "place" in fields && item.pin && fields.place !== item.pin.name;
    Object.assign(item, fields, { id: item.id }, stalePin && { pin: null });
  });
}

export function deleteItem(state, tripId, date, itemId) {
  return withItems(state, tripId, date, (items) => {
    const i = items.findIndex((it) => it.id === itemId);
    if (i >= 0) items.splice(i, 1);
  });
}

export function moveItem(state, tripId, date, itemId, dir) {
  return withItems(state, tripId, date, (items) => {
    const i = items.findIndex((it) => it.id === itemId);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= items.length) return;
    [items[i], items[j]] = [items[j], items[i]];
  });
}

/** 일정을 다른 날 목록의 맨 끝으로 옮긴다(내용과 id는 그대로). 바뀔 것이 없으면 받은 상태를 그대로 돌려준다 */
export function moveItemToDay(state, tripId, fromDate, itemId, toDate) {
  const days = getTrip(state, tripId)?.days;
  if (!days?.[fromDate] || !days[toDate] || fromDate === toDate) return state;
  if (!days[fromDate].items.some((i) => i.id === itemId)) return state;
  const next = clone(state);
  const nextDays = getTrip(next, tripId).days;
  const from = nextDays[fromDate].items;
  nextDays[toDate].items.push(...from.splice(from.findIndex((i) => i.id === itemId), 1));
  return next;
}

/** 같은 날 안에서 일정을 toIndex 자리(옮긴 뒤의 자리)로 옮긴다. 범위 밖은 맨 앞·맨 끝. 그대로면 받은 상태 */
export function reorderItem(state, tripId, date, itemId, toIndex) {
  const items = getTrip(state, tripId)?.days[date]?.items ?? [];
  const from = items.findIndex((i) => i.id === itemId);
  const to = Math.min(Math.max(toIndex, 0), items.length - 1);
  if (from < 0 || to === from) return state;
  return withItems(state, tripId, date, (list) => list.splice(to, 0, ...list.splice(from, 1)));
}

export function toggleDone(state, tripId, date, itemId) {
  return withItems(state, tripId, date, (items) => {
    const item = items.find((i) => i.id === itemId);
    if (item) item.done = !item.done;
  });
}

/** 일정에 장소를 고정한다. 장소 글자도 고정한 장소 이름으로 맞춘다. */
export function setPin(state, tripId, date, itemId, pin) {
  return withItems(state, tripId, date, (items) => {
    const item = items.find((i) => i.id === itemId);
    if (item) Object.assign(item, { pin: { ...pin }, place: pin.name });
  });
}

/** 고정한 장소와 장소 글자를 모두 지운다 */
export function clearPin(state, tripId, date, itemId) {
  return withItems(state, tripId, date, (items) => {
    const item = items.find((i) => i.id === itemId);
    if (item) Object.assign(item, { pin: null, place: "" });
  });
}

// ---- 체크리스트(여행마다 네 칸: 챙길 것·살 것·할 일·기타) ----
export const CHECK_GROUPS = ["pack", "buy", "todo", "etc"];
export const CHECK_GROUP_LABELS = { pack: "챙길 것", buy: "살 것", todo: "할 일", etc: "기타" };
const checkGroup = (group) => (CHECK_GROUPS.includes(group) ? group : "etc");

/** 바꿀 여행의 체크리스트를 새 상태에서 찾아 fn에 넘긴다 */
function withChecklist(state, tripId, fn) {
  const next = clone(state);
  const trip = getTrip(next, tripId);
  if (trip) fn((trip.checklist ??= []));
  return next;
}

/** 그 칸(모르는 칸이면 기타)의 맨 끝에 붙인다. 빈 글자면 받은 상태를 그대로 돌려준다 */
export function addCheck(state, tripId, text, group = "etc") {
  const t = text.trim();
  if (!t) return state;
  return withChecklist(state, tripId, (list) => list.push({ id: newId(), text: t, done: false, group: checkGroup(group) }));
}

export function toggleCheck(state, tripId, checkId) {
  return withChecklist(state, tripId, (list) => {
    const check = list.find((c) => c.id === checkId);
    if (check) check.done = !check.done;
  });
}

/**
 * 글자와 칸을 바꾼다. 칸이 바뀌면 새 칸의 맨 아래로 옮긴다(체크 여부는 그대로).
 * 빈 글자면 받은 상태를 그대로 돌려준다
 */
export function updateCheck(state, tripId, checkId, { text, group }) {
  const t = text.trim();
  if (!t) return state;
  return withChecklist(state, tripId, (list) => {
    const i = list.findIndex((c) => c.id === checkId);
    if (i < 0) return;
    const check = list[i];
    const to = checkGroup(group);
    const moved = to !== check.group;
    Object.assign(check, { text: t, group: to });
    if (moved) list.push(...list.splice(i, 1));
  });
}

export function deleteCheck(state, tripId, checkId) {
  return withChecklist(state, tripId, (list) => {
    const i = list.findIndex((c) => c.id === checkId);
    if (i >= 0) list.splice(i, 1);
  });
}

export function setDest(state, tripId, dest) {
  const next = clone(state);
  const trip = getTrip(next, tripId);
  if (trip) trip.dest = dest ? { ...dest } : null;
  return next;
}

/** 30일이 지나 구글에서 다시 받아야 하는 여행지와 장소(여행지 먼저, 날짜순, 일정 순서대로) */
export function stalePins(trip, now) {
  const out = [];
  if (trip.dest && isStale(trip.dest.fetchedAt, now)) out.push({ kind: "dest", placeId: trip.dest.placeId });
  for (const date of Object.keys(trip.days).sort()) {
    for (const item of trip.days[date].items) {
      if (item.pin && isStale(item.pin.fetchedAt, now)) out.push({ kind: "pin", date, itemId: item.id, placeId: item.pin.placeId });
    }
  }
  return out;
}

export function setNotice(state, tripId, date, text) {
  return withItems(state, tripId, date, (_items, day) => {
    day.notice = text.trim();
  });
}

/** 여행 중이면 오늘, 아니면 첫날 */
export function defaultDay(trip, today) {
  return isOngoing(trip, today) ? today : trip.start;
}

const MAP_URLS = {
  overseas: "https://www.google.com/maps/search/?api=1&query=",
  domestic: "https://map.naver.com/p/search/",
};

/** 장소를 지도 앱으로 여는 링크. 국내는 네이버 지도, 해외는 구글 지도. 장소가 없으면 null */
export function mapUrl(region, place) {
  const q = (place ?? "").trim();
  if (!q) return null;
  return MAP_URLS[region] + encodeURIComponent(q);
}

export function mapLabel(region) {
  return region === "domestic" ? "네이버 지도" : "구글 지도";
}

/** 백업 파일 내용. 다른 폰과 연결하는 비밀값(sync)은 넣지 않는다 */
export function exportJson(state) {
  const { sync: _sync, ...rest } = state;
  return JSON.stringify(rest, null, 2);
}

export function backupFileName(today) {
  return `travel-backup-${today}.json`;
}

const isStr = (v) => typeof v === "string";
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/** 실제로 있는 날짜인지 ("2026-02-30" 같은 날짜는 거절) */
function isDate(v) {
  if (!isStr(v) || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

const ITEM_DEFAULTS = { time: "", memo: "", place: "", done: false };
const inRange = (v, min, max) => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;

/** 구글에서 받은 장소의 필수 칸(여행지와 같은 모양). 틀리면 null */
function normalizePlace(p) {
  if (!isObj(p) || p.provider !== "google" || !isStr(p.placeId) || !p.placeId || !isStr(p.name)) return null;
  if (!inRange(p.lat, -90, 90) || !inRange(p.lng, -180, 180)) return null;
  if (!isStr(p.fetchedAt) || Number.isNaN(Date.parse(p.fetchedAt))) return null;
  return { provider: "google", placeId: p.placeId, name: p.name, lat: p.lat, lng: p.lng, fetchedAt: p.fetchedAt };
}

/** 고정한 장소. 틀리면 null(일정은 살린다), 빠진 글자 칸은 채운다 */
function normalizePin(p) {
  const base = normalizePlace(p);
  if (!base) return null;
  const text = (v) => (isStr(v) ? v : "");
  return { ...base, address: text(p.address), category: text(p.category), group: GROUPS.includes(p.group) ? p.group : "etc", area: text(p.area) };
}

/** 여행지. 나라 이름은 있을 때만 둔다("후쿠오카시 · 일본"). 틀리면 null */
function normalizeDest(p) {
  const base = normalizePlace(p);
  if (!base) return null;
  return isStr(p.country) && p.country ? { ...base, country: p.country } : base;
}

/**
 * 카드 하나를 검사하고 빠진 칸을 채운다. 틀리면 null.
 * 예전 상태(status)는 무엇이든 읽고 버린다(일정은 버리지 않는다). 카테고리가 없거나 모르는 값이면
 * 고정한 장소의 묶음, 그것도 없으면 '기타'로 채운다.
 */
function normalizeItem(item) {
  if (!isObj(item) || !isStr(item.id) || !isStr(item.title)) return null;
  if (["time", "memo", "place"].some((k) => item[k] !== undefined && !isStr(item[k]))) return null;
  if (item.done !== undefined && typeof item.done !== "boolean") return null;
  const { status: _old, ...rest } = item;
  const pin = normalizePin(item.pin);
  const category = GROUPS.includes(item.category) ? item.category : pin?.group ?? "etc";
  return { ...ITEM_DEFAULTS, ...rest, category, pin };
}

/** 체크리스트: 목록이 아니면 빈 목록, 글자가 없는 항목은 버리고, id가 없으면 만든다. 칸이 없거나 모르는 값이면 기타 */
function normalizeChecklist(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((c) => isObj(c) && isStr(c.text) && c.text.trim())
    .map((c) => ({ id: isStr(c.id) && c.id ? c.id : newId(), text: c.text, done: c.done === true, group: checkGroup(c.group) }));
}

/** 여행 하나를 검사하고, 기간 안의 모든 날짜 칸이 있도록 채운다. 틀리면 null */
export function normalizeTrip(trip) {
  if (!isObj(trip) || !isStr(trip.id) || !isStr(trip.name) || !REGIONS.includes(trip.region)) return null;
  if (!isDate(trip.start) || !isDate(trip.end) || trip.end < trip.start || !isObj(trip.days)) return null;
  const days = {};
  for (const date of tripDates(trip.start, trip.end)) {
    const day = trip.days[date] ?? emptyDay();
    if (!isObj(day) || !isStr(day.notice) || !Array.isArray(day.items)) return null;
    const items = day.items.map(normalizeItem);
    if (items.includes(null)) return null;
    days[date] = { notice: day.notice, items };
  }
  return { ...trip, dest: normalizeDest(trip.dest), checklist: normalizeChecklist(trip.checklist), days };
}

const MAX_RECEIVED_DAYS = 366;
const daySpan = (start, end) => (Date.parse(end) - Date.parse(start)) / 86_400_000 + 1;

/**
 * 다른 폰에서 받은 여행 하나를 넣는다. 같은 번호(id)의 여행이 있으면 그 자리에서 통째로 바꾸고, 없으면 끝에 더한다.
 * 받은 내용은 백업 가져오기와 같은 검사를 거친다. 번호 없이 온 일정(보낼 때 뺀다)에는 새 번호를 붙인다.
 * 1년이 넘는 여행은 망가졌거나 지어낸 링크로 보고 거절한다(날짜 칸을 끝없이 만들지 않게). 틀리면 null.
 */
export function receiveTrip(state, raw) {
  if (!isObj(raw) || !isObj(raw.days)) return null;
  if (isDate(raw.start) && isDate(raw.end) && daySpan(raw.start, raw.end) > MAX_RECEIVED_DAYS) return null;
  const days = Object.fromEntries(Object.entries(raw.days).map(([date, day]) => [date,
    isObj(day) && Array.isArray(day.items)
      ? { ...day, items: day.items.map((item) => (isObj(item) && item.id === undefined ? { ...item, id: newId() } : item)) }
      : day]));
  const trip = normalizeTrip({ ...raw, days });
  if (!trip) return null;
  const next = clone(state);
  const at = next.trips.findIndex((t) => t.id === trip.id);
  if (at >= 0) next.trips[at] = trip;
  else next.trips.push(trip);
  return { state: next, trip: structuredClone(trip), replaced: at >= 0 };
}

/** 백업 파일(또는 저장된 내용)을 상태로 바꾼다. 형식이 틀리면 Error를 던진다. */
export function importJson(text) {
  const fail = () => {
    throw new Error("여행 앱 백업 파일이 아니에요");
  };
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    fail();
  }
  if (!isObj(data) || ![1, 2].includes(data.version) || !Array.isArray(data.trips)) fail();
  if (!(data.lastTripId === null || data.lastTripId === undefined || isStr(data.lastTripId))) fail();
  const trips = data.trips.map(normalizeTrip);
  if (trips.includes(null)) fail();
  return { version: 2, lastTripId: data.lastTripId ?? null, trips };
}
