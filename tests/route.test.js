import { test } from "node:test";
import assert from "node:assert/strict";
import {
  distanceMeters, formatDistance, numberPins, GROUPS, GROUP_LABELS, GROUP_COLORS, GROUP_SOFT, categoryGroup, pickArea, pickCountry,
  googlePlaceUrl, googleDirectionsUrl, searchBias, isStale, pinFromPlace, destFromPlace, destLabel, dayMapView,
} from "../js/route.js";
import { WISH } from "../js/items.js";

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ≉ ${b}`);

const HAKATA = { lat: 33.5897, lng: 130.4207 };
const CANAL = { lat: 33.5898, lng: 130.4108 };
const pin = (name, at, placeId = `id-${name}`) => ({
  provider: "google", placeId, name, address: "", lat: at.lat, lng: at.lng,
  category: "", group: "etc", area: "", fetchedAt: "2026-12-10T00:00:00.000Z",
});
const item = (title, p = null, category = "etc") => ({ id: title, title, time: "", category, memo: "", place: p?.name ?? "", done: false, pin: p });
const trip = (days, dest = null) => ({ id: "t", name: "후쿠오카", start: "2026-12-14", end: "2026-12-16", region: "overseas", dest, days });

test("distanceMeters: one degree of longitude on the equator is about 111 km, same point is 0", () => {
  assert.equal(Math.round(distanceMeters({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })), 111195);
  assert.equal(distanceMeters(HAKATA, HAKATA), 0);
});

test("formatDistance: rounded meters under 1000 as m, otherwise km with one decimal", () => {
  for (const [m, s] of [[0, "0m"], [152.6, "153m"], [999.4, "999m"], [999.6, "1.0km"], [1500, "1.5km"], [1549, "1.5km"], [12345, "12.3km"]]) {
    assert.equal(formatDistance(m), s, `${m}`);
  }
});

test("numberPins numbers only items with a pin, skipping the others", () => {
  assert.deepEqual(numberPins([item("a", pin("a", HAKATA)), item("b"), item("c", pin("c", CANAL))]), [1, null, 2]);
  assert.deepEqual(numberPins([]), []);
});

test("GROUPS are the 8 categories in sheet order with labels and colours", () => {
  assert.deepEqual(GROUPS, ["sight", "food", "cafe", "bar", "shop", "stay", "transit", "etc"]);
  assert.deepEqual(GROUPS.map((g) => GROUP_LABELS[g]), ["관광", "식사", "카페", "술", "쇼핑", "숙소", "이동", "기타"]);
  assert.deepEqual(GROUPS.map((g) => GROUP_COLORS[g]), ["#6D3FD6", "#C0390B", "#8B5A2B", "#C2255C", "#0B7285", "#1C5FD4", "#495057", "#5F6B7A"]);
  assert.deepEqual(GROUPS.map((g) => GROUP_SOFT[g]), ["#EFE9FF", "#FFEDE3", "#F6ECE2", "#FFE6EE", "#E0F4F7", "#E5EEFF", "#EDEFF2", "#F1F3F5"]);
});

test("categoryGroup puts bars, pubs and izakaya into bar, before food", () => {
  for (const t of ["bar", "pub", "wine_bar", "cocktail_bar", "sports_bar", "night_club", "beer_hall", "beer_garden",
    "brewpub", "japanese_izakaya_restaurant", "izakaya_restaurant"]) assert.equal(categoryGroup(t, []), "bar", t);
  assert.equal(categoryGroup(undefined, ["point_of_interest", "bar", "restaurant"]), "bar");
  assert.equal(categoryGroup("ramen_restaurant", []), "food");
  assert.equal(categoryGroup("coffee_shop", []), "cafe");
});

test("categoryGroup looks at the primary type first, then the type list", () => {
  assert.equal(categoryGroup("train_station", []), "transit");
  assert.equal(categoryGroup("coffee_shop", []), "cafe");
  assert.equal(categoryGroup("ramen_restaurant", []), "food");
  assert.equal(categoryGroup("gift_shop", []), "shop");
  assert.equal(categoryGroup("clothing_store", []), "shop");
  assert.equal(categoryGroup(undefined, ["point_of_interest", "museum"]), "sight");
  assert.equal(categoryGroup("hotel", []), "stay");
  assert.equal(categoryGroup("airport", []), "transit");
  assert.equal(categoryGroup("amusement_park", []), "sight");
  assert.equal(categoryGroup("doctor", ["health", "cafe"]), "cafe");
  assert.equal(categoryGroup(undefined, []), "etc");
  assert.equal(categoryGroup(undefined, undefined), "etc");
});

test("pickArea prefers the ward, then the city, then the county", () => {
  assert.equal(pickArea([
    { text: "후쿠오카시", types: ["locality", "political"] },
    { text: "하카타구", types: ["sublocality_level_1", "sublocality", "political"] },
  ]), "하카타구");
  assert.equal(pickArea([{ text: "다자이후시", types: ["locality", "political"] }]), "다자이후시");
  assert.equal(pickArea([{ text: "가스야군", types: ["administrative_area_level_2"] }, { text: "일본", types: ["country"] }]), "가스야군");
  assert.equal(pickArea([]), "");
});

test("pickCountry finds the country name, or nothing", () => {
  assert.equal(pickCountry([
    { text: "후쿠오카시", types: ["locality", "political"] },
    { text: "일본", types: ["country", "political"] },
  ]), "일본");
  assert.equal(pickCountry([{ text: "후쿠오카시", types: ["locality"] }]), "");
  assert.equal(pickCountry([]), "");
});

test("dayMapView: the day's pins in order, else the destination, else every pin of the trip in view", () => {
  const day = [item("a", pin("a", HAKATA)), item("b"), item("c", pin("c", CANAL))];
  const t = trip({ "2026-12-14": { notice: "", items: day }, "2026-12-15": { notice: "", items: [] } });
  assert.deepEqual(dayMapView(t, "2026-12-14"), { route: [
    { id: "a", n: 1, lat: HAKATA.lat, lng: HAKATA.lng, group: "etc" },
    { id: "c", n: 2, lat: CANAL.lat, lng: CANAL.lng, group: "etc" },
  ] });
  const dest = { provider: "google", placeId: "d", name: "후쿠오카시", lat: 33.5902, lng: 130.4017, fetchedAt: "2026-12-10T00:00:00.000Z" };
  assert.deepEqual(dayMapView({ ...t, dest }, "2026-12-15"), { center: { lat: 33.5902, lng: 130.4017 } });
  // 여행지가 없는 빈 날: 다른 날의 핀이 모두 보이게(핀은 그리지 않는다)
  assert.deepEqual(dayMapView(t, "2026-12-15"), { fit: [{ lat: HAKATA.lat, lng: HAKATA.lng }, { lat: CANAL.lat, lng: CANAL.lng }] });
  assert.equal(dayMapView(trip({ "2026-12-14": { notice: "", items: [item("b")] } }), "2026-12-14"), null);
});

test("dayMapView opens on the whole of a wide destination like 발리", () => {
  const box = { south: -8.87, west: 114.43, north: -8.04, east: 115.72 };
  const dest = { provider: "google", placeId: "d", name: "발리", lat: -8.41, lng: 115.19, box, fetchedAt: "2026-12-10T00:00:00.000Z" };
  const t = trip({ "2026-12-14": { notice: "", items: [item("a", pin("a", HAKATA))] }, "2026-12-15": { notice: "", items: [] } }, dest);
  assert.deepEqual(dayMapView(t, "2026-12-15"), { box });
  assert.ok(dayMapView(t, "2026-12-14").route, "고정한 장소가 있는 날은 그 장소를 보여 준다");
});

test("dayMapView shows the wish list as numbered pins without a line", () => {
  const t = { ...trip({ "2026-12-14": { notice: "", items: [item("a", pin("a", HAKATA))] } }), wishes: [item("w", pin("w", CANAL), "shop"), item("x")] };
  assert.deepEqual(dayMapView(t, WISH), { route: [{ id: "w", n: 1, lat: CANAL.lat, lng: CANAL.lng, group: "shop" }], line: false });
  // 장소가 하나도 없으면 빈 날과 같다: 여행 전체의 핀이 보이게
  assert.deepEqual(dayMapView({ ...t, wishes: [item("x")] }, WISH), { fit: [{ lat: HAKATA.lat, lng: HAKATA.lng }] });
});

test("an empty day of a trip with only wishes still has a map", () => {
  const t = { ...trip({ "2026-12-14": { notice: "", items: [] } }), wishes: [item("w", pin("w", CANAL))] };
  assert.deepEqual(dayMapView(t, "2026-12-14"), { fit: [{ lat: CANAL.lat, lng: CANAL.lng }] });
  const bias = searchBias(t, [], null);
  near(bias.center.lat, CANAL.lat);
  assert.equal(bias.radiusM, 5000);
});

test("dayMapView colours each route point by the item's category, not the place group", () => {
  const food = { ...pin("a", HAKATA), group: "food" };
  const t = trip({ "2026-12-14": { notice: "", items: [item("a", food, "bar"), item("c", pin("c", CANAL), "shop")] } });
  assert.deepEqual(dayMapView(t, "2026-12-14").route.map((p) => p.group), ["bar", "shop"]);
});

test("google links encode the name and keep the place id", () => {
  const a = { name: "이치란 본점 & 라멘 #1", placeId: "ChIJa" };
  const b = { name: "캐널시티", placeId: "ChIJb" };
  assert.equal(googlePlaceUrl(a), `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(a.name)}&query_place_id=ChIJa`);
  assert.equal(googleDirectionsUrl(a, b),
    `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(a.name)}&origin_place_id=ChIJa` +
    `&destination=${encodeURIComponent(b.name)}&destination_place_id=ChIJb&travelmode=transit`);
});

test("searchBias uses the visible map area first, clamped to 5–50 km", () => {
  const small = searchBias(trip({}), [], { north: 33.61, south: 33.57, east: 130.44, west: 130.38 });
  near(small.center.lat, 33.59);
  near(small.center.lng, 130.41);
  assert.equal(small.radiusM, 5000);
  assert.equal(searchBias(trip({}), [], { north: 35, south: 31, east: 133, west: 128 }).radiusM, 50000);
});

test("searchBias falls back to the destination with 20 km", () => {
  const dest = { provider: "google", placeId: "d", name: "후쿠오카시", lat: 33.5902, lng: 130.4017, fetchedAt: "2026-12-10T00:00:00.000Z" };
  assert.deepEqual(searchBias(trip({}, dest), [], null), { center: { lat: 33.5902, lng: 130.4017 }, radiusM: 20000 });
});

test("searchBias then uses the day's pins, then every pin of the trip", () => {
  const day = [item("a", pin("a", HAKATA)), item("b"), item("c", pin("c", CANAL))];
  const fromDay = searchBias(trip({ "2026-12-14": { notice: "", items: day } }), day, null);
  near(fromDay.center.lat, (HAKATA.lat + CANAL.lat) / 2);
  near(fromDay.center.lng, (HAKATA.lng + CANAL.lng) / 2);
  assert.ok(fromDay.radiusM > 5400 && fromDay.radiusM < 5500, `${fromDay.radiusM}`);

  const other = trip({ "2026-12-14": { notice: "", items: [] }, "2026-12-15": { notice: "", items: [item("x", pin("x", CANAL))] } });
  const fromTrip = searchBias(other, [], null);
  near(fromTrip.center.lat, CANAL.lat);
  near(fromTrip.center.lng, CANAL.lng);
  assert.equal(fromTrip.radiusM, 5000);

  assert.equal(searchBias(trip({ "2026-12-14": { notice: "", items: [item("b")] } }), [item("b")], null), null);
});

test("isStale is true only after more than 30 days, or for a broken date", () => {
  const now = Date.parse("2026-12-10T00:00:00Z");
  assert.equal(isStale("2026-11-09T00:00:00.000Z", now), true);
  assert.equal(isStale("2026-11-10T00:00:00.000Z", now), false);
  assert.equal(isStale("아무거나", now), true);
});

test("pinFromPlace and destFromPlace stamp the time they were fetched", () => {
  const place = { placeId: "p", name: "하카타역", address: "주소", lat: 33.5897, lng: 130.4207, category: "기차역", group: "transit", area: "하카타구" };
  const now = new Date("2026-12-10T00:00:00Z");
  assert.deepEqual(pinFromPlace(place, now), { provider: "google", ...place, fetchedAt: "2026-12-10T00:00:00.000Z" });
  assert.deepEqual(destFromPlace(place, now),
    { provider: "google", placeId: "p", name: "하카타역", lat: 33.5897, lng: 130.4207, fetchedAt: "2026-12-10T00:00:00.000Z" });
});

test("destFromPlace keeps the country so the destination reads '후쿠오카시 · 일본'", () => {
  const city = { placeId: "c", name: "후쿠오카시", lat: 33.5902, lng: 130.4017, country: "일본" };
  const now = new Date("2026-12-10T00:00:00Z");
  assert.equal(destFromPlace(city, now).country, "일본");
  assert.equal("country" in destFromPlace({ ...city, country: "" }, now), false);
  assert.equal("country" in pinFromPlace({ ...city, country: "일본" }, now), false);
});

test("destFromPlace keeps the box of a wide place, pinFromPlace does not", () => {
  const box = { south: -8.87, west: 114.43, north: -8.04, east: 115.72 };
  const bali = { placeId: "b", name: "발리", lat: -8.41, lng: 115.19, country: "인도네시아", box };
  const now = new Date("2026-12-10T00:00:00Z");
  assert.deepEqual(destFromPlace(bali, now).box, box);
  assert.equal("box" in destFromPlace({ ...bali, box: undefined }, now), false);
  assert.equal("box" in pinFromPlace(bali, now), false);
});

test("destLabel reads '도쿄 · 일본', and a place that is its own country only once", () => {
  assert.equal(destLabel({ name: "도쿄", country: "일본" }), "도쿄 · 일본");
  assert.equal(destLabel({ name: "괌", country: "괌" }), "괌");
  assert.equal(destLabel({ name: "후쿠오카시" }), "후쿠오카시");
});
