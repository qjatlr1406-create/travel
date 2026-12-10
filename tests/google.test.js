import { test } from "node:test";
import assert from "node:assert/strict";
import { toResult, toResults, loadMaps } from "../js/maps/google.js";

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
  ],
};

test("toResult turns a Google place into the app's plain place", () => {
  assert.deepEqual(toResult(place), {
    placeId: "ChIJ1", name: "하카타역", address: "일본 후쿠오카현 후쿠오카시 하카타구 하카타에키추오가이 1-1",
    lat: 33.5897, lng: 130.4207, category: "기차역", group: "transit", area: "하카타구",
  });
});

test("toResult falls back when Google leaves fields out", () => {
  const sparse = { ...place, primaryTypeDisplayName: null, addressComponents: undefined, formattedAddress: undefined, primaryType: undefined };
  assert.deepEqual(toResult(sparse), { ...toResult(place), category: "교통", area: "", address: "" });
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
