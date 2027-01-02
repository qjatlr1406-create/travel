import { test } from "node:test";
import assert from "node:assert/strict";
import { toResult, toResults, loadMaps, onLateArrival } from "../js/maps/google.js";

// 구글 Maps JavaScript API의 Place 객체와 같은 모양(이름은 글자, 위치는 lat()/lng() 함수)
const place = {
  id: "ChIJ1",
  displayName: "하카타역",
  formattedAddress: "일본 후쿠오카현 후쿠오카시 하카타구 하카타에키추오가이 1-1",
  location: { lat: () => 33.5897, lng: () => 130.4207 },
  primaryType: "train_station",
  primaryTypeDisplayName: "기차역",
  types: ["train_station", "transit_station", "point_of_interest"],
  addressComponents: [
    { longText: "후쿠오카시", shortText: "후쿠오카시", types: ["locality", "political"] },
    { longText: "하카타구", shortText: "하카타구", types: ["sublocality_level_1", "sublocality", "political"] },
    { longText: "일본", shortText: "JP", types: ["country", "political"] },
  ],
};

test("toResult turns a Google place into the app's plain place", () => {
  assert.deepEqual(toResult(place), {
    placeId: "ChIJ1", name: "하카타역", address: "일본 후쿠오카현 후쿠오카시 하카타구 하카타에키추오가이 1-1",
    lat: 33.5897, lng: 130.4207, category: "기차역", group: "transit", area: "하카타구", country: "일본",
  });
});

test("toResult falls back when Google leaves fields out", () => {
  const sparse = { ...place, primaryTypeDisplayName: null, addressComponents: undefined, formattedAddress: undefined, primaryType: undefined };
  assert.deepEqual(toResult(sparse), { ...toResult(place), category: "이동", area: "", address: "", country: "" });
  assert.equal(toResult({ ...place, displayName: null }).name, "");
});

// 구글 LatLngBounds와 같은 모양
const viewport = (south, west, north, east) => ({ toJSON: () => ({ south, west, north, east }) });

test("toResult keeps the box of a place wider than a city, so the map can open on all of it", () => {
  const bali = { ...place, types: ["administrative_area_level_1", "political"], viewport: viewport(-8.87, 114.43, -8.04, 115.72) };
  assert.deepEqual(toResult(bali).box, { south: -8.87, west: 114.43, north: -8.04, east: 115.72 });
  const guam = { ...place, types: ["country", "political"], viewport: viewport(13.14, 144.56, 13.84, 145.21) };
  assert.deepEqual(Object.keys(toResult(guam).box), ["south", "west", "north", "east"]);
  const kansai = { ...place, types: ["colloquial_area", "political"], viewport: viewport(33.43, 134.25, 35.78, 136.99) };
  assert.ok(toResult(kansai).box, "간사이는 도시가 아니라 지방이다");
});

test("toResult leaves the box out for cities, small islands and shops", () => {
  const boxOf = (types, box) => toResult({ ...place, types, viewport: box && viewport(...box) }).box;
  assert.equal(boxOf(["locality", "political"], [33.42, 130.03, 33.87, 130.49]), undefined, "후쿠오카시는 50km지만 시내를 크게 보여 준다");
  assert.equal(boxOf(["colloquial_area", "locality", "political"], [35.52, 139.59, 35.82, 139.94]), undefined, "도쿄");
  assert.equal(boxOf(["island", "natural_feature"], [11.93, 121.89, 12.01, 121.95]), undefined, "보라카이");
  assert.equal(boxOf(["colloquial_area", "political"], [33.24, 131.33, 33.28, 131.38]), undefined, "유후인");
  assert.equal(boxOf(["restaurant"], [33.588, 130.419, 33.591, 130.422]), undefined);
  assert.equal(boxOf(["administrative_area_level_1"], null), undefined);
});

test("toResult names no country for a country itself, so '호주' does not read '호주 · 오스트레일리아'", () => {
  const australia = { ...place, displayName: "오스트레일리아", types: ["country", "political"], addressComponents: [{ longText: "오스트레일리아", types: ["country", "political"] }] };
  assert.equal(toResult(australia).country, "");
});

test("toResult leaves the box out for cities Google calls a country or a province", () => {
  const boxIn = (country, types) => toResult({
    ...place, types, addressComponents: [{ longText: country, types: ["country", "political"] }], viewport: viewport(20.5, 116.7, 23.47, 121.05),
  }).box;
  assert.equal(boxIn("홍콩", ["country", "political"]), undefined);
  assert.equal(boxIn("대만", ["administrative_area_level_1", "political"]), undefined, "가오슝의 네모에는 남중국해의 섬까지 들어 있다");
  assert.ok(boxIn("대만", ["country", "political"]), "대만 전체");
});

/** 구글의 장소 기능만 흉내 낸 새 지도 모듈. asked에 구글에 보낸 것이 쌓인다 */
async function withFakePlaces(t, tag, { suggestions = [], places = [] }) {
  const asked = [];
  globalThis.window = globalThis;
  const libs = {
    places: {
      Place: { searchByText: async (request) => (asked.push(request), { places }) },
      AutocompleteSuggestion: { fetchAutocompleteSuggestions: async (request) => (asked.push(request), { suggestions }) },
    },
  };
  globalThis.google = { maps: { importLibrary: async (name) => libs[name] ?? {} } };
  t.after(() => {
    for (const name of ["window", "google", "gm_authFailure"]) delete globalThis[name];
  });
  const maps = await import(`../js/maps/google.js?${tag}`);
  await maps.loadMaps("key");
  return { maps, asked };
}

test("townNames asks for areas only, in Korean, around the box, and gives back plain answers", async (t) => {
  const { maps, asked } = await withFakePlaces(t, "towns", {
    suggestions: [
      { placePrediction: { placeId: "ChIJa", mainText: { text: "도쿄도" }, secondaryText: { text: "일본" }, types: ["administrative_area_level_1", "political"] } },
      { placePrediction: { placeId: "ChIJb", mainText: { text: "괌" }, secondaryText: null, types: ["country", "political"] } },
      { placePrediction: null },
    ],
  });
  const box = { south: -10, west: 95, north: 46, east: 150 };
  assert.deepEqual(await maps.townNames("도쿄", box), [
    { placeId: "ChIJa", name: "도쿄도", where: "일본", types: ["administrative_area_level_1", "political"] },
    { placeId: "ChIJb", name: "괌", where: "", types: ["country", "political"] },
  ]);
  assert.deepEqual(asked, [{ input: "도쿄", language: "ko", includedPrimaryTypes: ["(regions)"], locationBias: box }]);
});

test("searchPlaces looks around a circle or a box, or anywhere", async (t) => {
  const { maps, asked } = await withFakePlaces(t, "search", { places: [place] });
  const box = { south: -10, west: 95, north: 46, east: 150 };
  assert.deepEqual((await maps.searchPlaces("하카타역", { center: { lat: 33.59, lng: 130.4 }, radiusM: 20000 })).map((p) => p.placeId), ["ChIJ1"]);
  await maps.searchPlaces("호이안", { box });
  await maps.searchPlaces("하카타역", null);
  assert.deepEqual(asked.map((r) => r.locationBias), [{ center: { lat: 33.59, lng: 130.4 }, radius: 20000 }, box, undefined]);
  assert.ok(asked.every((r) => r.fields.includes("viewport") && r.language === "ko"));
});

test("toResults skips places Google sent without a location instead of failing the whole search", () => {
  const nowhere = { ...place, id: "ChIJ2", location: null };
  const missing = { ...place, id: "ChIJ3", location: undefined };
  assert.deepEqual(toResults([nowhere, place, missing]).map((r) => r.placeId), ["ChIJ1"]);
  assert.deepEqual(toResults(undefined), []);
});

test("loadMaps refuses to start without a key", async () => {
  await assert.rejects(loadMaps(""), (e) => e.reason === "nokey");
});

test("a map script that arrives after the 10 s wait is not wasted: onLateArrival is told and the next load uses it", async (t) => {
  // 느린 로밍 인터넷: 10초 안에 오지 않아 '불러오지 못했어요'가 된 뒤에 스크립트가 도착한다
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const appended = [];
  globalThis.window = globalThis;
  globalThis.document = { createElement: () => ({ remove() {} }), head: { append: (el) => appended.push(el) } };
  t.after(() => {
    for (const name of ["window", "document", "google", "__travelMapsReady", "gm_authFailure"]) delete globalThis[name];
  });
  let told = 0;
  onLateArrival(() => { told += 1; });

  const waiting = loadMaps("key");
  assert.equal(appended.length, 1);
  t.mock.timers.tick(10000);
  await assert.rejects(waiting, (e) => e.reason === "timeout");
  assert.equal(told, 0);

  globalThis.google = { maps: { importLibrary: async () => ({}) } };
  globalThis.__travelMapsReady(); // 구글 스크립트가 늦게 도착해 부르는 콜백
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(told, 1);
  await loadMaps("key"); // 다시 받지 않고 도착한 것을 쓴다
  assert.equal(appended.length, 1);
});
