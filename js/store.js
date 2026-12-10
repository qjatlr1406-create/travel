// 앱 상태를 다루는 순수 함수들. 인자로 받은 상태는 바꾸지 않고 새 상태를 돌려준다.
import { tripDates } from "./dates.js";

const REGIONS = ["domestic", "overseas"];

const newId = () => crypto.randomUUID();
const clone = (state) => structuredClone(state);
const emptyDay = () => ({ notice: "", items: [] });

export function emptyState() {
  return { version: 1, lastTripId: null, trips: [] };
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

export function createTrip(state, { name, start, end, region }) {
  const next = clone(state);
  const trip = { id: newId(), name: name.trim(), start, end, region, days: daysFor(start, end) };
  next.trips.push(trip);
  return { state: next, trip: structuredClone(trip) };
}

export function updateTrip(state, tripId, { name, start, end, region }) {
  const next = clone(state);
  const trip = getTrip(next, tripId);
  if (!trip) return next;
  Object.assign(trip, { name: name.trim(), start, end, region, days: daysFor(start, end, trip.days) });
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

export const STATUS_LABELS = { confirmed: "확정", planned: "예정", candidate: "후보", check: "확인 필요" };

/** 바꿀 날의 카드 목록을 새 상태에서 찾아 fn에 넘긴다 */
function withItems(state, tripId, date, fn) {
  const next = clone(state);
  const day = getTrip(next, tripId)?.days[date];
  if (day) fn(day.items, day);
  return next;
}

export function addItem(state, tripId, date, { time = "", title = "", status = "planned", memo = "", place = "" }) {
  const item = { id: newId(), time, title: title.trim(), status, memo, place: place.trim(), done: false };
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

export function toggleDone(state, tripId, date, itemId) {
  return withItems(state, tripId, date, (items) => {
    const item = items.find((i) => i.id === itemId);
    if (item) item.done = !item.done;
  });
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

export function exportJson(state) {
  return JSON.stringify(state, null, 2);
}

export function backupFileName(today) {
  return `travel-backup-${today}.json`;
}

const isStr = (v) => typeof v === "string";
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

function isValidDay(day) {
  return isObj(day) && isStr(day.notice) && Array.isArray(day.items)
    && day.items.every((i) => isObj(i) && isStr(i.id) && isStr(i.title));
}

function isValidTrip(t) {
  return isObj(t) && ["id", "name", "start", "end"].every((k) => isStr(t[k]))
    && REGIONS.includes(t.region) && isObj(t.days) && Object.values(t.days).every(isValidDay);
}

/** 백업 파일 내용을 상태로 바꾼다. 형식이 틀리면 Error를 던진다. */
export function importJson(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = null;
  }
  const ok = isObj(data) && data.version === 1 && Array.isArray(data.trips)
    && (data.lastTripId === null || data.lastTripId === undefined || isStr(data.lastTripId))
    && data.trips.every(isValidTrip);
  if (!ok) throw new Error("여행 앱 백업 파일이 아니에요");
  return { ...data, lastTripId: data.lastTripId ?? null };
}
