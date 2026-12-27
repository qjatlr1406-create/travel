import { test } from "node:test";
import assert from "node:assert/strict";
import {
  emptyState, validateTrip, createTrip, updateTrip, daysLostByPeriodChange,
  deleteTrip, setLastTrip, getTrip, sortTrips, isOngoing,
} from "../js/store.js";

const osaka = { name: "오사카", start: "2026-12-20", end: "2026-12-23" };

test("emptyState has version 2, no trips and no last trip", () => {
  assert.deepEqual(emptyState(), { version: 2, lastTripId: null, trips: [] });
});

test("validateTrip rejects a blank name", () => {
  assert.equal(validateTrip({ ...osaka, name: "   " }), "여행 이름을 입력해 주세요");
});

test("validateTrip rejects an end date before the start date", () => {
  assert.equal(validateTrip({ ...osaka, end: "2026-12-19" }), "종료일이 시작일보다 빠릅니다");
});

test("validateTrip accepts a valid trip", () => {
  assert.equal(validateTrip(osaka), null);
});

test("createTrip adds a trip with an empty day per date and leaves the old state alone", () => {
  const before = emptyState();
  const { state, trip } = createTrip(before, osaka);
  assert.equal(state.trips.length, 1);
  assert.equal(before.trips.length, 0);
  assert.equal(typeof trip.id, "string");
  assert.deepEqual(Object.keys(trip.days), ["2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23"]);
  assert.deepEqual(trip.days["2026-12-20"], { notice: "", items: [] });
  assert.equal(getTrip(state, trip.id).name, "오사카");
});

test("a new trip still says overseas, or phones on v8 could not open it", () => {
  // v8까지는 국내·해외를 골랐다. 그 칸(region)이 없는 여행은 v8 폰이 틀린 것으로 보고 열지 않는다
  const { state, trip } = createTrip(emptyState(), osaka);
  assert.equal(trip.region, "overseas");
  assert.equal(getTrip(updateTrip(state, trip.id, { ...osaka, name: "교토" }), trip.id).region, "overseas");
});

test("updateTrip drops days outside the new period, adds new ones and keeps existing content", () => {
  let { state, trip } = createTrip(emptyState(), osaka);
  state.trips[0].days["2026-12-21"].items.push({ id: "x", title: "keep" });
  const next = updateTrip(state, trip.id, { ...osaka, start: "2026-12-21", end: "2026-12-24" });
  const days = getTrip(next, trip.id).days;
  assert.equal(days["2026-12-20"], undefined);
  assert.deepEqual(days["2026-12-24"], { notice: "", items: [] });
  assert.equal(days["2026-12-21"].items[0].title, "keep");
  assert.deepEqual(Object.keys(days), ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"]);
});

test("daysLostByPeriodChange lists only cut-off days that have content", () => {
  const { trip } = createTrip(emptyState(), osaka);
  trip.days["2026-12-20"].items.push({ id: "x", title: "a" });
  assert.deepEqual(daysLostByPeriodChange(trip, "2026-12-21", "2026-12-22"), ["2026-12-20"]);
  trip.days["2026-12-23"].notice = "안내";
  assert.deepEqual(daysLostByPeriodChange(trip, "2026-12-21", "2026-12-22"), ["2026-12-20", "2026-12-23"]);
});

test("deleteTrip removes the trip and clears lastTripId when it pointed to it", () => {
  let { state, trip } = createTrip(emptyState(), osaka);
  state = setLastTrip(state, trip.id);
  assert.equal(state.lastTripId, trip.id);
  state = deleteTrip(state, trip.id);
  assert.equal(state.trips.length, 0);
  assert.equal(state.lastTripId, null);
});

test("sortTrips puts ongoing/upcoming first by start date and past trips newest first", () => {
  const mk = (name, start, end) => ({ id: name, name, start, end, days: {} });
  const trips = [
    mk("past-oct", "2026-10-01", "2026-10-03"),
    mk("feb", "2027-02-14", "2027-02-15"),
    mk("past-nov", "2026-11-01", "2026-11-02"),
    mk("now", "2026-12-20", "2026-12-23"),
  ];
  const { upcoming, past } = sortTrips(trips, "2026-12-21");
  assert.deepEqual(upcoming.map((t) => t.id), ["now", "feb"]);
  assert.deepEqual(past.map((t) => t.id), ["past-nov", "past-oct"]);
});

test("isOngoing is true on the first and last day", () => {
  const trip = { start: "2026-12-20", end: "2026-12-23" };
  assert.equal(isOngoing(trip, "2026-12-20"), true);
  assert.equal(isOngoing(trip, "2026-12-23"), true);
  assert.equal(isOngoing(trip, "2026-12-24"), false);
});
