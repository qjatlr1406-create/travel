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
