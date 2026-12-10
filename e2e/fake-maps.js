// 화면 테스트용 가짜 지도. js/maps/google.js와 같은 함수를 내보낸다(구글에 접속하지 않는다).
// 시험은 window.__fakeMaps.fail = null | "error" | "auth"로 실패를 고르고,
// 기록(created: 만든 지도 수, searches: [{ query, bias }], details: [placeId])을 읽는다.
// holdDetails에 약속을 넣으면 placeDetails가 그 약속이 끝날 때까지 기다린다(받는 중인 때를 시험하려고).
const log = (window.__fakeMaps ??= {});
log.fail ??= null;
log.created ??= 0;
log.searches ??= [];
log.details ??= [];

const PLACES = {
  "하카타역": [
    { placeId: "ChIJhakata", name: "하카타역", address: "후쿠오카현 후쿠오카시 하카타구 하카타에키추오가이 1-1", lat: 33.5897, lng: 130.4207, category: "기차역", group: "transit", area: "하카타구" },
    { placeId: "ChIJbusterm", name: "하카타 버스터미널", address: "후쿠오카현 후쿠오카시 하카타구 하카타에키추오가이 2-1", lat: 33.5911, lng: 130.4196, category: "버스 터미널", group: "transit", area: "하카타구" },
    { placeId: "ChIJjrcity", name: "JR 하카타 시티", address: "후쿠오카현 후쿠오카시 하카타구 하카타에키추오가이 1-1", lat: 33.5903, lng: 130.4199, category: "쇼핑몰", group: "shop", area: "하카타구" },
  ],
  "캐널시티": [
    { placeId: "ChIJcanal", name: "캐널시티 하카타", address: "후쿠오카현 후쿠오카시 하카타구 스미요시 1-2", lat: 33.5898, lng: 130.4108, category: "쇼핑몰", group: "shop", area: "하카타구" },
  ],
  "이치란": [
    { placeId: "ChIJichiran", name: "이치란 본점", address: "후쿠오카현 후쿠오카시 하카타구 나카스 5-3-2", lat: 33.5932, lng: 130.4036, category: "라멘 전문점", group: "food", area: "하카타구" },
  ],
  "후쿠오카": [
    { placeId: "ChIJfukuoka", name: "후쿠오카시", address: "일본 후쿠오카현 후쿠오카시", lat: 33.5902, lng: 130.4017, category: "도시", group: "etc", area: "후쿠오카시" },
  ],
  "없는곳": [],
};

const fail = (reason) => Object.assign(new Error(`maps: ${reason}`), { reason });
const authListeners = new Set();

export function onAuthFailure(cb) {
  authListeners.add(cb);
  return () => authListeners.delete(cb);
}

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
      viewport = around(center.lat, center.lng);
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
  await Promise.resolve();
  if (query === "오류") throw fail("error");
  return structuredClone(PLACES[query.trim()] ?? []);
}

export async function placeDetails(placeId) {
  log.details.push(placeId);
  await (log.holdDetails ?? Promise.resolve());
  const found = Object.values(PLACES).flat().find((p) => p.placeId === placeId);
  if (!found) throw fail("error");
  return structuredClone(found);
}
