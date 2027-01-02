// 화면 테스트용 가짜 지도. js/maps/google.js와 같은 함수를 내보낸다(구글에 접속하지 않는다).
// 시험은 window.__fakeMaps.fail = null | "error" | "auth" | "timeout"으로 실패를 고르고,
// 기록(created: 만든 지도 수, searches: [{ query, bias }], towns: [글자], details: [placeId])을 읽는다.
// holdDetails·holdSearch에 약속을 넣으면 placeDetails·searchPlaces가 그 약속이 끝날 때까지 기다린다(받는 중인 때를 시험하려고).
// townsFail을 켜면 도시 이름 찾기(townNames)만 실패한다.
// arrive()는 기다리기를 그만둔 뒤에 구글 스크립트가 늦게 도착한 것처럼 알린다.
const log = (window.__fakeMaps ??= {});
log.fail ??= null;
log.created ??= 0;
log.searches ??= [];
log.towns ??= [];
log.details ??= [];

// 도시 이름 찾기의 답. 진짜 구글처럼 '도쿄'의 첫 답은 도쿄도다
const AREA = "administrative_area_level_1";
const TOWNS = {
  "도쿄": [["ChIJtokyoto", "도쿄도", "일본", AREA], ["ChIJtokyo", "도쿄", "일본 도쿄도", "colloquial_area"], ["ChIJtoda", "도다시", "일본 사이타마현", "locality"]],
  "후쿠오카": [["ChIJfukuoka", "후쿠오카시", "일본 후쿠오카현", "locality"], ["ChIJfukuokaken", "후쿠오카현", "일본", AREA]],
  "오사카": [["ChIJosaka", "오사카시", "일본 오사카부", "locality"], ["ChIJosakafu", "오사카부", "일본", AREA]],
  "발리": [["ChIJbali", "발리", "인도네시아", AREA], ["ChIJbaligaon", "발리 가언", "인도 Assam", "locality"]],
};
const town = (placeId, name, lat, lng, country, more) => ({ placeId, name, address: `${country} ${name}`, lat, lng, category: "기타", group: "etc", area: "", country, ...more });
const TOWN_PLACES = [
  town("ChIJtokyo", "도쿄", 35.6804, 139.769, "일본"),
  town("ChIJtokyoto", "도쿄도", 35.6764, 139.65, "일본", { box: { south: 34.58, west: 138.3, north: 36.44, east: 141.24 } }), // 먼 섬까지 들어 있다
  town("ChIJosaka", "오사카시", 34.6937, 135.5023, "일본"),
  town("ChIJbali", "발리", -8.4095, 115.1889, "인도네시아", { box: { south: -8.87, west: 114.43, north: -8.04, east: 115.72 } }),
];

const PLACES = {
  "하카타역": [
    { placeId: "ChIJhakata", name: "하카타역", address: "후쿠오카현 후쿠오카시 하카타구 하카타에키추오가이 1-1", lat: 33.5897, lng: 130.4207, category: "기차역", group: "transit", area: "하카타구", country: "일본" },
    { placeId: "ChIJbusterm", name: "하카타 버스터미널", address: "후쿠오카현 후쿠오카시 하카타구 하카타에키추오가이 2-1", lat: 33.5911, lng: 130.4196, category: "버스 터미널", group: "transit", area: "하카타구", country: "일본" },
    { placeId: "ChIJjrcity", name: "JR 하카타 시티", address: "후쿠오카현 후쿠오카시 하카타구 하카타에키추오가이 1-1", lat: 33.5903, lng: 130.4199, category: "쇼핑몰", group: "shop", area: "하카타구", country: "일본" },
  ],
  "캐널시티": [
    { placeId: "ChIJcanal", name: "캐널시티 하카타", address: "후쿠오카현 후쿠오카시 하카타구 스미요시 1-2", lat: 33.5898, lng: 130.4108, category: "쇼핑몰", group: "shop", area: "하카타구", country: "일본" },
  ],
  "이치란": [
    { placeId: "ChIJichiran", name: "이치란 본점", address: "후쿠오카현 후쿠오카시 하카타구 나카스 5-3-2", lat: 33.5932, lng: 130.4036, category: "라멘 전문점", group: "food", area: "하카타구", country: "일본" },
  ],
  "후쿠오카": [
    { placeId: "ChIJfukuoka", name: "후쿠오카시", address: "일본 후쿠오카현 후쿠오카시", lat: 33.5902, lng: 130.4017, category: "도시", group: "etc", area: "후쿠오카시", country: "일본" },
  ],
  // 띄어쓰기 없는 아주 긴 글자(분류·주소)도 시트를 옆으로 밀지 않는지 보려고
  "긴이름": [
    { placeId: "ChIJlong", name: "博多阪急デパ地下スイーツお惣菜フロア特設会場", address: "FukuokaPrefectureFukuokaCityHakataWardHakataekichuogai1-1HakataHankyuB1F", lat: 33.5899, lng: 130.4203, category: "DepartmentStoreFoodHallSweetsAndDelicatessenFloor", group: "shop", area: "HakataWardFukuokaCityFukuokaPrefecture", country: "일본" },
  ],
  // 도시 이름 찾기에 없는 도시: 그곳의 명소만 나온다
  "호이안": [
    { placeId: "ChIJbridge", name: "Japanese Bridge", address: "베트남 다낭 호이안", lat: 15.8771, lng: 108.326, category: "관광 명소", group: "sight", area: "호이안", country: "베트남" },
    { placeId: "ChIJnight", name: "호이안 야시장", address: "베트남 다낭 호이안 Nguyễn Hoàng", lat: 15.8761, lng: 108.3266, category: "시장", group: "shop", area: "호이안", country: "베트남" },
  ],
  // 이름이 같은 곳이 멀리 떨어져 있다
  "사파": [
    { placeId: "ChIJsapa1", name: "사파", address: "필리핀 바탄 사멀 사파", lat: 14.758, lng: 120.543, category: "기타", group: "etc", area: "사멀", country: "필리핀" },
    { placeId: "ChIJsapa2", name: "사파 IV", address: "필리핀 카비테 로사리오 사파 IV", lat: 14.415, lng: 120.85, category: "기타", group: "etc", area: "로사리오", country: "필리핀" },
    { placeId: "ChIJsapa3", name: "Sa Pa", address: "베트남 라오까이 Sa Pa", lat: 22.34, lng: 103.856, category: "기타", group: "etc", area: "Sa Pa", country: "베트남" },
  ],
  "없는곳": [],
};

const fail = (reason) => Object.assign(new Error(`maps: ${reason}`), { reason });
const authListeners = new Set();
const lateListeners = new Set();

export function onAuthFailure(cb) {
  authListeners.add(cb);
  return () => authListeners.delete(cb);
}

export function onLateArrival(cb) {
  lateListeners.add(cb);
  return () => lateListeners.delete(cb);
}

log.arrive = () => {
  log.fail = null;
  for (const cb of lateListeners) cb();
};

export async function loadMaps(key) {
  await Promise.resolve();
  if (log.fail) throw fail(log.fail);
}

export function mountMap(el, { onPinTap } = {}) {
  log.created += 1;
  const box = document.createElement("div");
  box.className = "fake-map";
  el.append(box);
  let viewport = null;
  const around = (lat, lng) => ({ north: lat + 0.02, south: lat - 0.02, east: lng + 0.03, west: lng - 0.03 });
  return {
    showRoute(points, { line = true } = {}) {
      box.dataset.line = line ? "on" : "off";
      box.replaceChildren(...points.map((p) => {
        const pin = document.createElement("button");
        pin.type = "button";
        pin.className = "fake-pin";
        pin.textContent = String(p.n);
        Object.assign(pin.dataset, { id: p.id, n: String(p.n), group: p.group });
        pin.addEventListener("click", () => onPinTap?.(p.id));
        return pin;
      }));
      if (points.length) {
        const lat = points.reduce((s, p) => s + p.lat, 0) / points.length;
        const lng = points.reduce((s, p) => s + p.lng, 0) / points.length;
        viewport = around(lat, lng);
      }
    },
    showArea(center) {
      el.dataset.center = `${center.lat},${center.lng}`;
      delete el.dataset.fit;
      delete el.dataset.box;
      viewport = around(center.lat, center.lng);
    },
    showBox(box) {
      el.dataset.box = `${box.south},${box.west},${box.north},${box.east}`;
      delete el.dataset.center;
      delete el.dataset.fit;
      viewport = { ...box };
    },
    fitPoints(points) {
      el.dataset.fit = points.map((p) => `${p.lat},${p.lng}`).join(";");
      delete el.dataset.center;
      delete el.dataset.box;
      viewport = around(points[0].lat, points[0].lng);
    },
    focusPin(id) {
      for (const pin of box.querySelectorAll(".fake-pin")) {
        if (pin.dataset.id === id) pin.dataset.focused = "true";
        else delete pin.dataset.focused;
      }
    },
    getViewport() {
      return viewport;
    },
  };
}

export async function searchPlaces(query, bias) {
  log.searches.push({ query, bias });
  await (log.holdSearch ?? Promise.resolve());
  if (query === "오류") throw fail("error");
  return structuredClone(PLACES[query.trim()] ?? []);
}

export async function townNames(text) {
  log.towns.push(text);
  await Promise.resolve();
  if (log.townsFail || text === "오류") throw fail("error");
  return (TOWNS[text.trim()] ?? []).map(([placeId, name, where, type]) => ({ placeId, name, where, types: [type, "political", "geocode"] }));
}

export async function placeDetails(placeId) {
  log.details.push(placeId);
  await (log.holdDetails ?? Promise.resolve());
  const found = [...TOWN_PLACES, ...Object.values(PLACES).flat()].find((p) => p.placeId === placeId);
  if (!found) throw fail("error");
  return structuredClone(found);
}
