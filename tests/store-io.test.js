import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyState, createTrip, addItem, mapUrl, mapLabel, exportJson, importJson, backupFileName } from "../js/store.js";

test("mapUrl for overseas uses Google Maps search with the place encoded", () => {
  assert.equal(
    mapUrl("overseas", "오사카성"),
    "https://www.google.com/maps/search/?api=1&query=%EC%98%A4%EC%82%AC%EC%B9%B4%EC%84%B1",
  );
});

test("mapUrl for domestic uses Naver Map and survives &, # and spaces", () => {
  const place = "스타벅스 강남R점 & 카페 #2";
  const url = mapUrl("domestic", place);
  assert.equal(url, "https://map.naver.com/p/search/" + encodeURIComponent(place));
  const tail = url.slice("https://map.naver.com/p/search/".length);
  assert.doesNotMatch(tail, /[&# ]/);
});

test("mapUrl is null for an empty or blank place", () => {
  assert.equal(mapUrl("domestic", "   "), null);
  assert.equal(mapUrl("overseas", ""), null);
});

test("mapLabel names the map app for the region", () => {
  assert.equal(mapLabel("domestic"), "네이버 지도");
  assert.equal(mapLabel("overseas"), "구글 지도");
});

test("exportJson then importJson gives back the same state", () => {
  let { state, trip } = createTrip(emptyState(), { name: "강릉", start: "2027-02-14", end: "2027-02-15", region: "domestic" });
  state = addItem(state, trip.id, "2027-02-14", { title: "카페", place: "안목해변" }).state;
  assert.deepEqual(importJson(exportJson(state)), state);
});

test("importJson accepts an empty state", () => {
  assert.deepEqual(importJson(exportJson(emptyState())), emptyState());
});

test("importJson rejects files that are not a travel-app backup", () => {
  for (const text of ["hello", '{"version":2,"trips":[]}', '{"version":1,"trips":[{"id":1}]}', "null", '{"version":1}']) {
    assert.throws(() => importJson(text), { message: "여행 앱 백업 파일이 아니에요" }, text);
  }
});

test("backupFileName includes the date", () => {
  assert.equal(backupFileName("2026-12-10"), "travel-backup-2026-12-10.json");
});

const backupWith = (trip) => JSON.stringify({ version: 1, lastTripId: null, trips: [trip] });
const baseTrip = { id: "a", name: "오사카", start: "2026-12-20", end: "2026-12-23", region: "overseas" };

test("importJson fills in missing days so every date in the trip exists", () => {
  const state = importJson(backupWith({ ...baseTrip, days: {} }));
  assert.deepEqual(Object.keys(state.trips[0].days), ["2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23"]);
  assert.deepEqual(state.trips[0].days["2026-12-21"], { notice: "", items: [] });
});

test("importJson rejects dates that are not real YYYY-MM-DD dates or run backwards", () => {
  for (const dates of [{ start: "hello" }, { start: "2026-13-01" }, { end: "2026-02-30" }, { start: "2026-12-24" }]) {
    assert.throws(() => importJson(backupWith({ ...baseTrip, ...dates, days: {} })), { message: "여행 앱 백업 파일이 아니에요" }, JSON.stringify(dates));
  }
});

test("importJson rejects cards whose fields have the wrong type", () => {
  for (const bad of [{ place: 5 }, { memo: null }, { done: "yes" }, { status: "maybe" }]) {
    const days = { "2026-12-20": { notice: "", items: [{ id: "i", title: "t", ...bad }] } };
    assert.throws(() => importJson(backupWith({ ...baseTrip, days })), { message: "여행 앱 백업 파일이 아니에요" }, JSON.stringify(bad));
  }
});

test("importJson fills in a card's missing optional fields", () => {
  const days = { "2026-12-20": { notice: "", items: [{ id: "i", title: "t" }] } };
  const item = importJson(backupWith({ ...baseTrip, days })).trips[0].days["2026-12-20"].items[0];
  assert.deepEqual(item, { id: "i", title: "t", time: "", status: "planned", memo: "", place: "", done: false });
});
