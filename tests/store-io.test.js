import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyState, createTrip, addItem, mapUrl, exportJson, importJson, backupFileName } from "../js/store.js";

const SEARCH = "https://www.google.com/maps/search/?api=1&query=";

test("mapUrl opens Google Maps search with the place encoded", () => {
  assert.equal(mapUrl("오사카성"), `${SEARCH}%EC%98%A4%EC%82%AC%EC%B9%B4%EC%84%B1`);
});

test("mapUrl survives &, # and spaces", () => {
  const place = "스타벅스 강남R점 & 카페 #2";
  const url = mapUrl(place);
  assert.equal(url, SEARCH + encodeURIComponent(place));
  assert.doesNotMatch(url.slice(SEARCH.length), /[&# ]/);
});

test("mapUrl is null for an empty or blank place", () => {
  assert.equal(mapUrl("   "), null);
  assert.equal(mapUrl(""), null);
  assert.equal(mapUrl(undefined), null);
});

test("exportJson then importJson gives back the same state", () => {
  let { state, trip } = createTrip(emptyState(), { name: "강릉", start: "2027-02-14", end: "2027-02-15" });
  state = addItem(state, trip.id, "2027-02-14", { title: "카페", place: "안목해변" }).state;
  assert.deepEqual(importJson(exportJson(state)), state);
});

test("importJson accepts an empty state", () => {
  assert.deepEqual(importJson(exportJson(emptyState())), emptyState());
});

test("importJson rejects files that are not a travel-app backup", () => {
  for (const text of ["hello", '{"version":3,"trips":[]}', '{"version":1,"trips":[{"id":1}]}', "null", '{"version":1}']) {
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
  for (const bad of [{ place: 5 }, { memo: null }, { done: "yes" }]) {
    const days = { "2026-12-20": { notice: "", items: [{ id: "i", title: "t", ...bad }] } };
    assert.throws(() => importJson(backupWith({ ...baseTrip, days })), { message: "여행 앱 백업 파일이 아니에요" }, JSON.stringify(bad));
  }
});

test("importJson fills in a card's missing optional fields", () => {
  const days = { "2026-12-20": { notice: "", items: [{ id: "i", title: "t" }] } };
  const item = importJson(backupWith({ ...baseTrip, days })).trips[0].days["2026-12-20"].items[0];
  assert.deepEqual(item, { id: "i", title: "t", time: "", category: "etc", memo: "", place: "", done: false, pin: null });
});

const PIN = {
  provider: "google", placeId: "ChIJhakata", name: "하카타역", address: "주소", lat: 33.5897, lng: 130.4207,
  category: "기차역", group: "transit", area: "하카타구", fetchedAt: "2026-12-10T00:00:00.000Z",
};
const v2With = (itemExtra, tripExtra = {}) => JSON.stringify({
  version: 2, lastTripId: null,
  trips: [{ ...baseTrip, ...tripExtra, days: { "2026-12-20": { notice: "", items: [{ id: "i", title: "일정", ...itemExtra }] } } }],
});
const firstItem = (state) => state.trips[0].days["2026-12-20"].items[0];

test("importJson upgrades a version 1 backup to version 2 and keeps the ids", () => {
  const v1 = JSON.stringify({ version: 1, lastTripId: "a", trips: [{ ...baseTrip, days: { "2026-12-20": { notice: "", items: [{ id: "i", title: "일정", place: "오사카성" }] } } }] });
  const up = importJson(v1);
  assert.equal(up.version, 2);
  assert.equal(up.lastTripId, "a");
  assert.equal(up.trips[0].id, "a");
  assert.equal(up.trips[0].dest, null);
  assert.equal(firstItem(up).id, "i");
  assert.equal(firstItem(up).place, "오사카성");
  assert.equal(firstItem(up).pin, null);
});

test("importJson keeps a valid pin and destination", () => {
  const dest = { provider: "google", placeId: "d", name: "오사카시", lat: 34.69, lng: 135.5, fetchedAt: "2026-12-10T00:00:00.000Z" };
  const state = importJson(v2With({ pin: PIN, place: "하카타역" }, { dest }));
  assert.deepEqual(firstItem(state).pin, PIN);
  assert.deepEqual(state.trips[0].dest, dest);
});

test("importJson drops a broken pin but keeps the card", () => {
  for (const bad of [{ lat: "33" }, { lng: 200 }, { placeId: "" }, { provider: "naver" }, { fetchedAt: "언젠가" }, { name: 3 }]) {
    const state = importJson(v2With({ pin: { ...PIN, ...bad } }));
    assert.equal(firstItem(state).pin, null, JSON.stringify(bad));
    assert.equal(firstItem(state).title, "일정");
  }
  assert.equal(firstItem(importJson(v2With({ pin: "하카타역" }))).pin, null);
});

test("importJson fills a pin's missing optional fields", () => {
  const { address, category, area, ...rest } = PIN;
  const pin = firstItem(importJson(v2With({ pin: { ...rest, group: "?" } }))).pin;
  assert.deepEqual(pin, { ...rest, address: "", category: "", area: "", group: "etc" });
});

test("importJson keeps a destination's country and drops one that is not text", () => {
  const dest = { provider: "google", placeId: "d", name: "후쿠오카시", lat: 33.59, lng: 130.4, fetchedAt: "2026-12-10T00:00:00.000Z" };
  assert.deepEqual(importJson(v2With({}, { dest: { ...dest, country: "일본" } })).trips[0].dest, { ...dest, country: "일본" });
  assert.deepEqual(importJson(v2With({}, { dest: { ...dest, country: 3 } })).trips[0].dest, dest);
});

test("importJson keeps the box of a wide destination and drops a broken one", () => {
  const dest = { provider: "google", placeId: "d", name: "발리", lat: -8.41, lng: 115.19, fetchedAt: "2026-12-10T00:00:00.000Z" };
  const box = { south: -8.87, west: 114.43, north: -8.04, east: 115.72 };
  const read = (value) => importJson(v2With({}, { dest: { ...dest, box: value } })).trips[0].dest;
  assert.deepEqual(read(box), { ...dest, box });
  assert.deepEqual(read({ ...box, name: "덤" }), { ...dest, box }, "모르는 칸은 버린다");
  // 피지처럼 날짜 변경선에 걸친 곳은 서쪽 숫자가 더 크다
  const fiji = { south: -20.7, west: 176.8, north: -12.4, east: -178.2 };
  assert.deepEqual(read(fiji).box, fiji);
  for (const bad of ["발리", [1, 2, 3, 4], { ...box, north: undefined }, { ...box, south: -91 }, { ...box, north: 91 }, { ...box, east: 200 }, { ...box, south: -8, north: -9 }, { ...box, west: NaN }]) {
    assert.deepEqual(read(bad), dest, JSON.stringify(bad));
  }
});

test("importJson keeps a domestic trip saved by an older version and reads it like any other trip", () => {
  const place = { place: "안목해변 & 카페 #1", memo: "주차는 뒤쪽" };
  const [trip] = importJson(v2With(place, { name: "강릉", region: "domestic" })).trips;
  const [same] = importJson(v2With(place, { name: "강릉", region: "overseas" })).trips;
  assert.equal(trip.region, "overseas");
  assert.deepEqual(trip, same);
  assert.equal(trip.days["2026-12-20"].items[0].place, "안목해변 & 카페 #1");
});

test("importJson keeps every item whatever its status and fills the category", () => {
  const items = [
    { id: "a", title: "하카타역", status: "confirmed", pin: { ...PIN, group: "food" } },
    { id: "b", title: "모르는 상태", status: "maybe" },
    { id: "c", title: "술집", status: "planned", category: "bar" },
    { id: "d", title: "틀린 카테고리", category: "bogus", pin: { ...PIN, group: "shop" } },
    { id: "e", title: "숫자 카테고리", category: 5, status: 7 },
    { id: "f", title: "상태 없음" },
  ];
  const state = importJson(JSON.stringify({
    version: 2, lastTripId: null, trips: [{ ...baseTrip, days: { "2026-12-20": { notice: "", items } } }],
  }));
  const out = state.trips[0].days["2026-12-20"].items;
  assert.deepEqual(out.map((i) => [i.id, i.category]), [["a", "food"], ["b", "etc"], ["c", "bar"], ["d", "shop"], ["e", "etc"], ["f", "etc"]]);
  assert.ok(out.every((i) => !("status" in i)), "status 칸이 남음");
});

test("importJson drops a broken destination but keeps the trip", () => {
  const state = importJson(v2With({}, { dest: { name: 1 } }));
  assert.equal(state.trips[0].dest, null);
  assert.equal(state.trips[0].name, "오사카");
});

test("a backup file never carries the connection secret", () => {
  const { state } = createTrip(emptyState(), { name: "강릉", start: "2027-02-14", end: "2027-02-15" });
  const text = exportJson({ ...state, sync: { secret: "abcdefghijklmnopqrstuv", phone: "me", trips: {} } });
  assert.ok(!text.includes("abcdefghijklmnopqrstuv") && !text.includes("sync"));
  assert.deepEqual(importJson(text), state);
  assert.deepEqual(importJson(JSON.stringify({ ...state, sync: { secret: "abcdefghijklmnopqrstuv" } })), state, "손으로 넣은 연결도 읽지 않는다");
});

// ---- 가고 싶은 곳 ----
const WISH_ITEM = { id: "w", title: "다자이후", time: "", category: "sight", memo: "", place: "", done: false, pin: null };

test("importJson gives an empty wish list to trips saved before there was one", () => {
  assert.deepEqual(importJson(v2With({})).trips[0].wishes, []);
  assert.deepEqual(importJson(v2With({}, { wishes: "틀림" })).trips[0].wishes, []);
});

test("importJson keeps wishes like items: fills missing fields, keeps a good pin and drops a broken one", () => {
  const wishes = [{ id: "w", title: "다자이후", category: "sight" }, { id: "x", title: "역", pin: PIN }, { id: "y", title: "시장", pin: { ...PIN, lat: "33" } }];
  const out = importJson(v2With({}, { wishes })).trips[0].wishes;
  assert.deepEqual(out[0], WISH_ITEM);
  assert.deepEqual(out.map((i) => [i.id, i.category, i.pin?.placeId ?? null]), [["w", "sight", null], ["x", "transit", "ChIJhakata"], ["y", "etc", null]]);
});

test("importJson drops only the wishes it cannot read, not the trip", () => {
  const state = importJson(v2With({}, { wishes: [null, WISH_ITEM, { id: "a" }, { id: "b", title: "틀린 메모", memo: 3 }, "글자"] }));
  assert.deepEqual(state.trips[0].wishes, [WISH_ITEM]);
  assert.equal(firstItem(state).title, "일정");
});

test("importJson shows a place once when it is both on a day and in the wish list", () => {
  // v8 폰이 Day의 일정을 고치는 사이 v9 폰이 그것을 가고 싶은 곳으로 옮기면, 가고 싶은 곳을 모르는 v8이 둘 다 남긴다
  const state = importJson(v2With({ memo: "v8에서 고침" }, { wishes: [{ ...WISH_ITEM, id: "i" }, WISH_ITEM] }));
  assert.deepEqual(state.trips[0].wishes, [WISH_ITEM]);
  assert.equal(firstItem(state).memo, "v8에서 고침");
});
