// 구글 지도와 장소 검색. 앱은 이 파일이 내보내는 함수만 부른다.
// (다음 단계의 카카오 지도도 같은 모양의 파일로 붙이고, 화면 테스트는 이 파일을 가짜로 바꿔 끼운다.)
// 이 파일은 불러올 때 window·document를 건드리지 않는다. 구글 스크립트는 loadMaps를 부를 때 처음 받는다.
import { categoryGroup, distanceMeters, pickArea, pickCountry, GROUP_LABELS, GROUP_COLORS } from "../route.js";

const FIELDS = ["id", "displayName", "formattedAddress", "location", "viewport", "types", "primaryType", "primaryTypeDisplayName", "addressComponents"];
const TIMEOUT_MS = 10000;
const CALLBACK = "__travelMapsReady";

let loading = null; // 불러오는 중이거나 다 불러온 약속(실패하면 비워서 다시 시도할 수 있게)
let lib = null; // { Map, OverlayView, Polyline, LatLngBounds, SymbolPath, Place, AutocompleteSuggestion }
let authFailed = false;
let scriptOnTheWay = false; // 구글 스크립트를 받는 중(10초를 넘겨 기다리기를 그만둔 뒤에도 늦게 올 수 있다)
let waiting = null; // 지금 기다리는 loadMaps: { arrive, error }
const authListeners = new Set();
const lateListeners = new Set();

const fail = (reason) => Object.assign(new Error(`maps: ${reason}`), { reason });

/** 키를 구글이 거절하면(불러온 뒤에 알려 오기도 한다) cb를 부른다 */
export function onAuthFailure(cb) {
  authListeners.add(cb);
  return () => authListeners.delete(cb);
}

/** 기다리기를 그만둔(10초) 뒤에 구글 스크립트가 도착하면 cb를 부른다(느린 인터넷). 다음 loadMaps는 도착한 것을 쓴다. */
export function onLateArrival(cb) {
  lateListeners.add(cb);
  return () => lateListeners.delete(cb);
}

/** 구글 스크립트가 도착해 부르는 콜백. 기다리는 쪽이 없으면 늦게 온 것이다. */
function arrived() {
  scriptOnTheWay = false;
  if (waiting) return waiting.arrive();
  for (const cb of lateListeners) cb();
}

async function importAll() {
  const [{ Map, OverlayView, Polyline }, { LatLngBounds, SymbolPath }, { Place, AutocompleteSuggestion }] = await Promise.all([
    google.maps.importLibrary("maps"), google.maps.importLibrary("core"), google.maps.importLibrary("places"),
  ]);
  lib = { Map, OverlayView, Polyline, LatLngBounds, SymbolPath, Place, AutocompleteSuggestion };
}

/** 구글 지도 스크립트를 한 번만 불러온다. 실패하면 err.reason이 "nokey" | "auth" | "error" | "timeout"이다. */
export function loadMaps(key) {
  if (!key) return Promise.reject(fail("nokey"));
  if (authFailed) return Promise.reject(fail("auth"));
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    let done = false;
    const finish = (err) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      waiting = null;
      if (!err) return resolve();
      loading = null;
      reject(err);
    };
    const timer = setTimeout(() => finish(fail("timeout")), TIMEOUT_MS);
    window.gm_authFailure = () => {
      authFailed = true;
      finish(fail("auth"));
      for (const cb of authListeners) cb();
    };
    const ready = () => importAll().then(() => finish(), () => finish(fail("error")));
    if (window.google?.maps?.importLibrary) {
      ready(); // 지난번에 늦게 도착한 스크립트가 있으면 다시 받지 않는다
      return;
    }
    waiting = { arrive: ready, error: () => finish(fail("error")) };
    window[CALLBACK] = arrived;
    if (scriptOnTheWay) return; // 받는 중인 스크립트를 이어서 기다린다(두 번 넣으면 구글이 오류를 낸다)
    scriptOnTheWay = true;
    const script = document.createElement("script");
    script.async = true;
    script.src = "https://maps.googleapis.com/maps/api/js" +
      `?key=${encodeURIComponent(key)}&v=weekly&language=ko&loading=async&callback=${CALLBACK}`;
    script.onerror = () => {
      scriptOnTheWay = false;
      script.remove(); // 다음 시도에서 새로 받는다
      waiting?.error();
    };
    document.head.append(script);
  });
  return loading;
}

let PinOverlay = null;

/** 번호가 들어간 동그란 핀(HTML). 구글 클래스는 불러온 뒤에야 있으므로 처음 쓸 때 만든다. */
function pinClass() {
  if (PinOverlay) return PinOverlay;
  PinOverlay = class extends lib.OverlayView {
    constructor(point, onTap) {
      super();
      this.position = { lat: point.lat, lng: point.lng };
      const el = document.createElement("button");
      el.type = "button";
      el.className = "map-pin";
      el.textContent = String(point.n);
      el.dataset.id = point.id;
      el.setAttribute("aria-label", `${point.n}번 장소`);
      el.style.background = GROUP_COLORS[point.group] ?? GROUP_COLORS.etc;
      el.addEventListener("click", () => onTap?.());
      lib.OverlayView.preventMapHitsAndGesturesFrom(el);
      this.el = el;
    }
    onAdd() {
      this.getPanes().overlayMouseTarget.append(this.el);
    }
    draw() {
      const p = this.getProjection()?.fromLatLngToDivPixel(this.position);
      if (!p) return;
      this.el.style.left = `${p.x}px`;
      this.el.style.top = `${p.y}px`;
    }
    onRemove() {
      this.el.remove();
    }
    setFocused(on) {
      this.el.classList.toggle("focused", on);
    }
  };
  return PinOverlay;
}

const latLng = ({ lat, lng }) => ({ lat, lng });

/** el 안에 지도를 하나 만든다. points = [{ id, n, lat, lng, group }]. 검색 후보처럼 순서가 없는 핀은 { line: false } */
export function mountMap(el, { onPinTap } = {}) {
  const map = new lib.Map(el, {
    center: { lat: 33.5902, lng: 130.4017 }, zoom: 12,
    disableDefaultUI: true, gestureHandling: "greedy", clickableIcons: false, keyboardShortcuts: false,
  });
  const pins = new Map();
  let line = null;
  const clear = () => {
    for (const pin of pins.values()) pin.setMap(null);
    pins.clear();
    line?.setMap(null);
    line = null;
  };
  return {
    showRoute(points, { line: withLine = true } = {}) {
      clear();
      const Pin = pinClass();
      for (const point of points) {
        const pin = new Pin(point, () => onPinTap?.(point.id));
        pin.setMap(map);
        pins.set(point.id, pin);
      }
      if (points.length === 1) {
        map.setCenter(latLng(points[0]));
        map.setZoom(16);
      } else if (points.length > 1) {
        if (withLine) line = new lib.Polyline({
          map, clickable: false, path: points.map(latLng), strokeOpacity: 0,
          icons: [{
            icon: { path: lib.SymbolPath.CIRCLE, scale: 2, fillColor: "#1d2430", fillOpacity: 0.8, strokeOpacity: 0 },
            offset: "0", repeat: "10px",
          }],
        });
        const bounds = new lib.LatLngBounds();
        for (const point of points) bounds.extend(latLng(point));
        map.fitBounds(bounds, 48);
      }
    },
    showArea(center, zoom) {
      map.setCenter(latLng(center));
      map.setZoom(zoom);
    },
    /** 넓은 여행지(발리, 괌) 전체가 보이게 맞춘다 */
    showBox(box) {
      map.fitBounds(box, 0);
    },
    /** 핀은 그리지 않고 points가 모두 보이게 맞춘다(여행지가 없는 빈 날에 여행 전체 장소) */
    fitPoints(points) {
      if (points.length === 1) {
        map.setCenter(latLng(points[0]));
        map.setZoom(12);
        return;
      }
      const bounds = new lib.LatLngBounds();
      for (const point of points) bounds.extend(latLng(point));
      map.fitBounds(bounds, 48);
    },
    focusPin(id) {
      for (const [pid, pin] of pins) pin.setFocused(pid === id);
      const pin = pins.get(id);
      if (pin) map.panTo(pin.position);
    },
    getViewport() {
      return map.getBounds()?.toJSON() ?? null;
    },
  };
}

const WIDE_M = 40000;

/** 도시보다 넓은 곳(발리, 괌, 스위스)의 네모. 도시와 작은 곳은 가운데를 크게 보여 주면 되므로 null */
function wideBox({ types, country, viewport }) {
  const city = types.includes("locality") || types.includes("colloquial_area")
    || country === "홍콩" || (country === "대만" && !types.includes("country")); // 구글은 가오슝을 주처럼 준다. 그 네모에는 남중국해까지 들어 있다
  if (city || !viewport) return null;
  const { south, west, north, east } = viewport.toJSON();
  return distanceMeters({ lat: south, lng: west }, { lat: north, lng: east }) > WIDE_M ? { south, west, north, east } : null;
}

/** 구글 Place 객체를 앱이 쓰는 장소 모양으로 바꾼다 */
export function toResult(place) {
  const types = place.types ?? [];
  const group = categoryGroup(place.primaryType ?? undefined, types);
  const components = (place.addressComponents ?? []).map((c) => ({ text: c.longText ?? "", types: c.types ?? [] }));
  const country = pickCountry(components);
  const box = wideBox({ types, country, viewport: place.viewport });
  return {
    placeId: place.id,
    name: place.displayName ?? "",
    address: place.formattedAddress ?? "",
    lat: place.location.lat(),
    lng: place.location.lng(),
    category: place.primaryTypeDisplayName || GROUP_LABELS[group],
    group,
    area: pickArea(components),
    country: types.includes("country") ? "" : country, // 나라를 여행지로 고르면 이름이 곧 나라다
    ...(box && { box }),
  };
}

/** 구글 Place 목록을 앱의 장소 목록으로. 위치가 없는 장소는 지도에 놓을 수 없으니 빼고 나머지는 살린다 */
export function toResults(places) {
  return (places ?? []).filter((place) => place?.location).map(toResult);
}

/** 이름으로 장소를 찾는다(최대 5개). bias = { center, radiusM } | { box } | null */
export async function searchPlaces(query, bias) {
  const request = { textQuery: query, fields: FIELDS, language: "ko", maxResultCount: 5 };
  if (bias) request.locationBias = bias.box ?? { center: bias.center, radius: bias.radiusM };
  const { places } = await lib.Place.searchByText(request);
  return toResults(places);
}

/** 도시·지역 이름만 찾는다(최대 5개, 좌표는 없다). 가게 찾기(searchPlaces)에는 나오지 않는 도시 '도쿄'가 여기에는 있다 */
export async function townNames(text, box) {
  const { suggestions } = await lib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
    input: text, language: "ko", includedPrimaryTypes: ["(regions)"], locationBias: box,
  });
  return suggestions.flatMap(({ placePrediction: p }) => (p
    ? [{ placeId: p.placeId, name: p.mainText?.text ?? "", where: p.secondaryText?.text ?? "", types: p.types ?? [] }]
    : []));
}

/** place_id로 장소 정보를 받는다(고른 여행지, 30일 갱신) */
export async function placeDetails(placeId) {
  const place = new lib.Place({ id: placeId, requestedLanguage: "ko" });
  await place.fetchFields({ fields: FIELDS });
  return toResult(place);
}
