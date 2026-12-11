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
