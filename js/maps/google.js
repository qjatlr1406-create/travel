// 구글 지도와 장소 검색. 앱은 이 파일이 내보내는 함수만 부른다.
// (다음 단계의 카카오 지도도 같은 모양의 파일로 붙이고, 화면 테스트는 이 파일을 가짜로 바꿔 끼운다.)
// 이 파일은 불러올 때 window·document를 건드리지 않는다. 구글 스크립트는 loadMaps를 부를 때 처음 받는다.
import { categoryGroup, pickArea, GROUP_LABELS, GROUP_COLORS } from "../route.js";

const FIELDS = ["id", "displayName", "formattedAddress", "location", "types", "primaryType", "primaryTypeDisplayName", "addressComponents"];
const TIMEOUT_MS = 10000;
const CALLBACK = "__travelMapsReady";

let loading = null; // 불러오는 중이거나 다 불러온 약속(실패하면 비워서 다시 시도할 수 있게)
let lib = null; // { Map, OverlayView, Polyline, LatLngBounds, SymbolPath, Place }
let authFailed = false;
const authListeners = new Set();

const fail = (reason) => Object.assign(new Error(`maps: ${reason}`), { reason });

/** 키를 구글이 거절하면(불러온 뒤에 알려 오기도 한다) cb를 부른다 */
export function onAuthFailure(cb) {
  authListeners.add(cb);
  return () => authListeners.delete(cb);
}

async function importAll() {
  const [{ Map, OverlayView, Polyline }, { LatLngBounds, SymbolPath }, { Place }] = await Promise.all([
    google.maps.importLibrary("maps"), google.maps.importLibrary("core"), google.maps.importLibrary("places"),
  ]);
  lib = { Map, OverlayView, Polyline, LatLngBounds, SymbolPath, Place };
}

/** 구글 지도 스크립트를 한 번만 불러온다. 실패하면 err.reason이 "nokey" | "auth" | "error" | "timeout"이다. */
export function loadMaps(key) {
  if (!key) return Promise.reject(fail("nokey"));
  if (authFailed) return Promise.reject(fail("auth"));
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    let script = null;
    let done = false;
    const finish = (err) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (!err) return resolve();
      loading = null;
      if (script && !window.google?.maps?.importLibrary) script.remove();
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
    window[CALLBACK] = ready;
    script = document.createElement("script");
    script.async = true;
    script.src = "https://maps.googleapis.com/maps/api/js" +
      `?key=${encodeURIComponent(key)}&v=weekly&language=ko&loading=async&callback=${CALLBACK}`;
    script.onerror = () => finish(fail("error"));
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

/** 구글 Place 객체를 앱이 쓰는 장소 모양으로 바꾼다 */
export function toResult(place) {
  const group = categoryGroup(place.primaryType ?? undefined, place.types ?? []);
  return {
    placeId: place.id,
    name: place.displayName ?? "",
    address: place.formattedAddress ?? "",
    lat: place.location.lat(),
    lng: place.location.lng(),
    category: place.primaryTypeDisplayName || GROUP_LABELS[group],
    group,
    area: pickArea((place.addressComponents ?? []).map((c) => ({ text: c.longText ?? "", types: c.types ?? [] }))),
  };
}

/** 구글 Place 목록을 앱의 장소 목록으로. 위치가 없는 장소는 지도에 놓을 수 없으니 빼고 나머지는 살린다 */
export function toResults(places) {
  return (places ?? []).filter((place) => place?.location).map(toResult);
}

/** 이름으로 장소를 찾는다(최대 5개). bias = { center, radiusM } | null */
export async function searchPlaces(query, bias) {
  const request = { textQuery: query, fields: FIELDS, language: "ko", maxResultCount: 5 };
  if (bias) request.locationBias = { center: bias.center, radius: bias.radiusM };
  const { places } = await lib.Place.searchByText(request);
  return toResults(places);
}

/** place_id로 장소 정보를 다시 받는다(30일 갱신) */
export async function placeDetails(placeId) {
  const place = new lib.Place({ id: placeId, requestedLanguage: "ko" });
  await place.fetchFields({ fields: FIELDS });
  return toResult(place);
}
