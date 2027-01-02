// 앱 상태를 다루는 순수 함수들. 인자로 받은 상태는 바꾸지 않고 새 상태를 돌려준다.
import { tripDates } from "./dates.js";
import { GROUPS, isStale } from "./route.js";
import { itemsOn, itemLists } from "./items.js";

// v8까지는 여행마다 국내·해외를 골랐다. 이제 고르지 않지만, 이 칸이 없으면 v8 폰이 여행을 열지 못해서 늘 같은 값을 넣는다
const REGION = "overseas";

const newId = () => crypto.randomUUID();
const clone = (state) => structuredClone(state);
const emptyDay = () => ({ notice: "", items: [] });

export function emptyState() {
  return { version: 2, lastTripId: null, trips: [] };
}

export function getTrip(state, tripId) {
  return state.trips.find((t) => t.id === tripId);
}

export function validateTrip({ name, start, end }) {
  if (!name || !name.trim()) return "여행 이름을 입력해 주세요";
  if (!start || !end) return "시작일과 종료일을 입력해 주세요";
  if (end < start) return "종료일이 시작일보다 빠릅니다";
  return null;
}

/** 새 기간에 맞춰 날짜별 칸을 다시 만든다. 기존 날의 내용은 그대로 둔다. */
function daysFor(start, end, oldDays = {}) {
  const days = {};
  for (const date of tripDates(start, end)) days[date] = oldDays[date] ?? emptyDay();
  return days;
}

export function createTrip(state, { name, start, end, dest }) {
  const next = clone(state);
  const trip = {
    id: newId(), name: name.trim(), start, end, region: REGION, dest: dest ? { ...dest } : null,
    checklist: [], wishes: [], days: daysFor(start, end),
  };
  next.trips.push(trip);
  return { state: next, trip: structuredClone(trip) };
}

/** dest를 주지 않으면(undefined) 지금 여행지를 그대로 둔다 */
export function updateTrip(state, tripId, { name, start, end, dest }) {
  const next = clone(state);
  const trip = getTrip(next, tripId);
  if (!trip) return next;
  Object.assign(trip, { name: name.trim(), start, end, days: daysFor(start, end, trip.days) });
  if (dest !== undefined) trip.dest = dest ? { ...dest } : null;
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

// ---- 일정. date에 날짜 대신 WISH(items.js)를 넘기면 '가고 싶은 곳'의 일정을 고친다 ----
/** 바꿀 날의 카드 목록을 새 상태에서 찾아 fn에 넘긴다 */
function withItems(state, tripId, date, fn) {
  const next = clone(state);
  const trip = getTrip(next, tripId);
  const items = trip && itemsOn(trip, date);
  if (items) fn(items);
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
    if (item) Object.assign(item, fields, { id: item.id });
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
  const trip = getTrip(state, tripId);
  if (!trip || fromDate === toDate || !itemsOn(trip, toDate)) return state;
  if (!itemsOn(trip, fromDate)?.some((i) => i.id === itemId)) return state;
  const next = clone(state);
  const [from, to] = [fromDate, toDate].map((date) => itemsOn(getTrip(next, tripId), date));
  to.push(...from.splice(from.findIndex((i) => i.id === itemId), 1));
  return next;
}

/** 같은 날 안에서 일정을 toIndex 자리(옮긴 뒤의 자리)로 옮긴다. 범위 밖은 맨 앞·맨 끝. 그대로면 받은 상태 */
export function reorderItem(state, tripId, date, itemId, toIndex) {
  const trip = getTrip(state, tripId);
  const items = (trip && itemsOn(trip, date)) ?? [];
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

// ---- 지난 여행의 체크리스트 가져오기 ----
/** 같은 줄인지: 띄어쓰기와 대소문자만 다르면 같다("동전 파스"와 "동전파스") */
const lineKey = (text) => text.replace(/\s+/g, "").toLowerCase();

/** checks 가운데 이 여행에 아직 없는 줄(같은 줄은 하나만) */
export function missingChecks(trip, checks) {
  const seen = new Set((trip.checklist ?? []).map((c) => lineKey(c.text)));
  return checks.filter((c) => {
    const key = lineKey(c.text);
    return !seen.has(key) && seen.add(key);
  });
}

/** 가져올 줄이 있는 다른 여행들 [{ trip, checks }]. 이 여행보다 먼저 떠난 것부터 가까운 순, 그다음 나중에 떠나는 것 */
export function checkSources(state, tripId) {
  const here = getTrip(state, tripId);
  if (!here) return [];
  const before = (trip) => trip.start <= here.start;
  return state.trips
    .filter((trip) => trip.id !== tripId)
    .sort((a, b) => {
      if (before(a) !== before(b)) return before(a) ? -1 : 1;
      return before(a) ? b.start.localeCompare(a.start) : a.start.localeCompare(b.start);
    })
    .map((trip) => ({ trip, checks: missingChecks(here, trip.checklist ?? []) }))
    .filter(({ checks }) => checks.length > 0);
}

/** 다른 여행의 줄을 이 여행에 새 줄로 붙인다(체크는 풀린 채, 같은 칸의 맨 끝) */
export function addChecks(state, tripId, checks) {
  if (!checks.length) return state;
  return withChecklist(state, tripId, (list) =>
    list.push(...checks.map((c) => ({ id: newId(), text: c.text, done: false, group: checkGroup(c.group) }))));
}

export function setDest(state, tripId, dest) {
  const next = clone(state);
  const trip = getTrip(next, tripId);
  if (trip) trip.dest = dest ? { ...dest } : null;
  return next;
}

/** 30일이 지나 구글에서 다시 받아야 하는 여행지와 장소(여행지 먼저, 날짜순, 일정 순서대로, 가고 싶은 곳은 끝) */
export function stalePins(trip, now) {
  const out = [];
  if (trip.dest && isStale(trip.dest.fetchedAt, now)) out.push({ kind: "dest", placeId: trip.dest.placeId });
  for (const [date, items] of itemLists(trip)) {
    for (const item of items) {
      if (item.pin && isStale(item.pin.fetchedAt, now)) out.push({ kind: "pin", date, itemId: item.id, placeId: item.pin.placeId });
    }
  }
  return out;
}

export function setNotice(state, tripId, date, text) {
  const next = clone(state);
  const day = getTrip(next, tripId)?.days[date];
  if (day) day.notice = text.trim();
  return next;
}

/** 여행 중이면 오늘, 아니면 첫날 */
export function defaultDay(trip, today) {
  return isOngoing(trip, today) ? today : trip.start;
}

/** 글자로만 적은 장소를 구글 지도에서 찾는 링크. 장소가 없으면 null */
export function mapUrl(place) {
  const q = (place ?? "").trim();
  return q ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}` : null;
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

/** 넓은 곳의 네모. 날짜 변경선에 걸친 곳(피지)은 서쪽 숫자가 더 클 수 있다. 틀리면 null */
function normalizeBox(b) {
  if (!isObj(b)) return null;
  const { south, west, north, east } = b;
  const ok = inRange(south, -90, 90) && inRange(north, -90, 90) && south < north && inRange(west, -180, 180) && inRange(east, -180, 180);
  return ok ? { south, west, north, east } : null;
}

/** 여행지. 나라 이름("도쿄 · 일본")과 넓은 곳의 네모는 있을 때만 둔다. 틀리면 null */
function normalizeDest(p) {
  const base = normalizePlace(p);
  if (!base) return null;
  const box = normalizeBox(p.box);
  return { ...base, ...(isStr(p.country) && p.country && { country: p.country }), ...(box && { box }) };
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

/**
 * 가고 싶은 곳: 목록이 아니면 빈 목록, 틀린 줄은 그것만 버린다. 이 칸을 모르는 v8 폰과 엇갈리면
 * 같은 일정이 어느 날에도 있을 수 있다. 그러면 날짜가 있는 쪽을 남긴다.
 */
function normalizeWishes(list, days) {
  const dated = new Set(Object.values(days).flatMap((day) => day.items.map((item) => item.id)));
  return (Array.isArray(list) ? list : []).map(normalizeItem).filter((item) => item && !dated.has(item.id));
}

/** 여행 하나를 검사하고, 기간 안의 모든 날짜 칸이 있도록 채운다. v8까지의 국내 여행도 다른 여행과 똑같이 읽는다. 틀리면 null */
export function normalizeTrip(trip) {
  if (!isObj(trip) || !isStr(trip.id) || !isStr(trip.name)) return null;
  if (!isDate(trip.start) || !isDate(trip.end) || trip.end < trip.start || !isObj(trip.days)) return null;
  const days = {};
  for (const date of tripDates(trip.start, trip.end)) {
    const day = trip.days[date] ?? emptyDay();
    if (!isObj(day) || !isStr(day.notice) || !Array.isArray(day.items)) return null;
    const items = day.items.map(normalizeItem);
    if (items.includes(null)) return null;
    days[date] = { notice: day.notice, items };
  }
  return {
    ...trip, region: REGION, dest: normalizeDest(trip.dest), checklist: normalizeChecklist(trip.checklist),
    wishes: normalizeWishes(trip.wishes, days), days,
  };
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
