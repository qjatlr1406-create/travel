// 지도와 동선 계산(순수 함수). 구글 객체는 모르고, 숫자와 글자만 다룬다.
import { WISH, itemsOn, allItems } from "./items.js";

const EARTH_R = 6371000;
const rad = (deg) => (deg * Math.PI) / 180;

/** 두 좌표 사이 직선거리(m), haversine */
export function distanceMeters(a, b) {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** "153m", 1km부터 "1.5km" */
export function formatDistance(m) {
  const rounded = Math.round(m);
  return rounded < 1000 ? `${rounded}m` : `${(m / 1000).toFixed(1)}km`;
}

/** 장소를 고정한 일정에만 1부터 번호를 붙인다. 없는 일정은 null */
export function numberPins(items) {
  let n = 0;
  return items.map((item) => (item.pin ? ++n : null));
}

// 일정 카테고리 8개이자 구글 장소 묶음(같은 키). 순서는 일정 시트의 칸 순서(4×2)다.
export const GROUPS = ["sight", "food", "cafe", "bar", "shop", "stay", "transit", "etc"];
export const GROUP_LABELS = {
  sight: "관광", food: "식사", cafe: "카페", bar: "술", shop: "쇼핑", stay: "숙소", transit: "이동", etc: "기타",
};
/** 진한 색: 아이콘·이름표 글자·지도 번호 바탕(흰 바탕·연한 색 위 4.5:1, 흰 글자와 4.5:1 이상) */
export const GROUP_COLORS = {
  sight: "#6D3FD6", food: "#C0390B", cafe: "#8B5A2B", bar: "#C2255C", shop: "#0B7285", stay: "#1C5FD4", transit: "#495057", etc: "#5F6B7A",
};
/** 연한 색: 아이콘 동그라미·이름표 바탕 */
export const GROUP_SOFT = {
  sight: "#EFE9FF", food: "#FFEDE3", cafe: "#F6ECE2", bar: "#FFE6EE", shop: "#E0F4F7", stay: "#E5EEFF", transit: "#EDEFF2", etc: "#F1F3F5",
};

// 순서가 중요하다: coffee_shop은 쇼핑(_shop)보다 카페를, 이자카야(_restaurant)는 식사보다 술을 먼저 본다.
const GROUP_RULES = [
  ["cafe", ["cafe", "coffee_shop", "bakery", "tea_house", "dessert_shop", "ice_cream_shop", "donut_shop", "juice_shop"], []],
  ["bar", ["bar", "pub", "wine_bar", "cocktail_bar", "sports_bar", "night_club", "beer_hall", "beer_garden", "brewpub",
    "japanese_izakaya_restaurant", "izakaya_restaurant"], []],
  ["food", ["restaurant", "food", "meal_takeaway", "meal_delivery"], ["_restaurant"]],
  ["stay", ["lodging", "hotel", "hostel", "japanese_inn", "guest_house", "resort_hotel", "motel", "bed_and_breakfast", "inn"], []],
  ["transit", ["airport", "ferry_terminal", "bus_stop", "taxi_stand"], ["_station"]],
  ["shop", ["shopping_mall", "department_store", "supermarket", "convenience_store", "market", "store"], ["_store", "_shop"]],
  ["sight", ["tourist_attraction", "museum", "park", "place_of_worship", "church", "buddhist_temple", "hindu_temple",
    "shinto_shrine", "mosque", "synagogue", "zoo", "aquarium", "amusement_park", "art_gallery", "historical_landmark",
    "historical_place", "monument", "observation_deck", "beach", "garden", "castle", "plaza"], ["_park"]],
];

function groupOf(type) {
  for (const [group, names, suffixes] of GROUP_RULES) {
    if (names.includes(type) || suffixes.some((s) => type.endsWith(s))) return group;
  }
  return null;
}

/** 구글 장소 종류를 8개 묶음 중 하나로. 대표 종류를 먼저 보고, 없으면 종류 목록을 앞에서부터 본다. */
export function categoryGroup(primaryType, types) {
  for (const type of [primaryType, ...(types ?? [])]) {
    const group = typeof type === "string" ? groupOf(type) : null;
    if (group) return group;
  }
  return "etc";
}

/** 주소 구성요소에서 '동네'(구 → 시 → 군)를 고른다 */
export function pickArea(components) {
  for (const kind of ["sublocality_level_1", "locality", "administrative_area_level_2"]) {
    const found = components.find((c) => c.types?.includes(kind));
    if (found?.text) return found.text;
  }
  return "";
}

/** 주소 구성요소에서 나라 이름(없으면 빈 글자) */
export function pickCountry(components) {
  return components.find((c) => c.types?.includes("country"))?.text ?? "";
}

export function googlePlaceUrl(pin) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(pin.name)}&query_place_id=${encodeURIComponent(pin.placeId)}`;
}

/** 앞 장소에서 다음 장소로 가는 대중교통 길찾기 */
export function googleDirectionsUrl(a, b) {
  return "https://www.google.com/maps/dir/?api=1" +
    `&origin=${encodeURIComponent(a.name)}&origin_place_id=${encodeURIComponent(a.placeId)}` +
    `&destination=${encodeURIComponent(b.name)}&destination_place_id=${encodeURIComponent(b.placeId)}` +
    "&travelmode=transit";
}

const MIN_RADIUS = 5000;
const MAX_RADIUS = 50000; // 구글 검색 기준 원의 최대 반경
const DEST_RADIUS = 20000;
const clampRadius = (m) => Math.min(MAX_RADIUS, Math.max(MIN_RADIUS, m));

function pinsAround(pins) {
  const center = {
    lat: pins.reduce((s, p) => s + p.lat, 0) / pins.length,
    lng: pins.reduce((s, p) => s + p.lng, 0) / pins.length,
  };
  const far = Math.max(...pins.map((p) => distanceMeters(center, p)));
  return { center, radiusM: clampRadius(far + MIN_RADIUS) };
}

const pinsOf = (items) => items.filter((i) => i.pin).map((i) => i.pin);
/** 여행 전체에서 고정한 장소(날짜순, 일정 순서대로, 가고 싶은 곳은 끝) */
export const tripPins = (trip) => pinsOf(allItems(trip));

/** 장소 검색을 어디 근처부터 할지: 지도 범위 → 여행지 → 그날 핀 → 여행 전체 핀 → 없음 */
export function searchBias(trip, dayItems, viewport) {
  if (viewport) {
    const center = { lat: (viewport.north + viewport.south) / 2, lng: (viewport.east + viewport.west) / 2 };
    return { center, radiusM: clampRadius(distanceMeters(center, { lat: viewport.north, lng: viewport.east })) };
  }
  if (trip.dest) return { center: { lat: trip.dest.lat, lng: trip.dest.lng }, radiusM: DEST_RADIUS };
  for (const pins of [pinsOf(dayItems), tripPins(trip)]) if (pins.length) return pinsAround(pins);
  return null;
}

const KEEP_MS = 30 * 24 * 60 * 60 * 1000;

/** 구글 좌표는 30일까지만 보관할 수 있다. 30일을 넘었거나 날짜가 틀리면 true */
export function isStale(fetchedAt, now) {
  const at = Date.parse(fetchedAt);
  return Number.isNaN(at) || now - at > KEEP_MS;
}

export function pinFromPlace(place, now) {
  const { placeId, name, address, lat, lng, category, group, area } = place;
  return { provider: "google", placeId, name, address, lat, lng, category, group, area, fetchedAt: new Date(now).toISOString() };
}

export function destFromPlace(place, now) {
  const { placeId, name, lat, lng, country, box } = place;
  return { provider: "google", placeId, name, lat, lng, ...(country && { country }), ...(box && { box }), fetchedAt: new Date(now).toISOString() };
}

/** "도쿄 · 일본". 괌처럼 이름이 곧 나라면 한 번만 */
export const destLabel = ({ name, country }) => (country && country !== name ? `${name} · ${country}` : name);

/**
 * 그날 큰 지도에 보여 줄 것: 그날 고정한 장소(번호와 점선. 가고 싶은 곳은 순서가 없으니 번호만) → 없으면 여행지 가운데(넓은 곳은 전체) →
 * 여행지도 없으면 여행 전체의 고정 장소가 모두 보이게(그리지는 않는다) → 아무것도 없으면 null
 */
export function dayMapView(trip, date) {
  const items = itemsOn(trip, date) ?? [];
  const nums = numberPins(items);
  const route = items.flatMap((item, i) => (item.pin
    ? [{ id: item.id, n: nums[i], lat: item.pin.lat, lng: item.pin.lng, group: item.category }] // 번호 색은 일정의 카테고리 색
    : []));
  if (route.length) return { route, ...(date === WISH && { line: false }) };
  if (trip.dest?.box) return { box: trip.dest.box };
  if (trip.dest) return { center: { lat: trip.dest.lat, lng: trip.dest.lng } };
  const fit = tripPins(trip).map(({ lat, lng }) => ({ lat, lng }));
  return fit.length ? { fit } : null;
}
