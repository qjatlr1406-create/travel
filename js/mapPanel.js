// 지도 칸: 구글 지도를 언제 불러올지 정하고, 큰 지도(일정 화면)와 작은 지도(일정 시트)를 하나씩만 만들어 다시 쓴다.
// 지도는 만들 때마다 구글 요금 계산에 들어가므로 화면을 다시 그려도 새로 만들지 않는다.
import { loadMaps, mountMap, onAuthFailure, onLateArrival } from "./maps/google.js";
import { GOOGLE_MAPS_KEY } from "./config.js";

let status = "idle"; // idle | loading | ready | offline | error | auth
let pending = null;
let watchingOnline = false;
const listeners = new Set();

function setStatus(next) {
  if (status === next) return;
  status = next;
  // 화면을 그리는 도중에 불려도 다시 그리기가 겹치지 않도록 알림은 조금 뒤에 보낸다
  queueMicrotask(() => {
    for (const cb of listeners) cb(status);
  });
}

// 구글이 키를 거절하면(지도를 만든 뒤에 알려 오기도 한다)
onAuthFailure(() => setStatus("auth"));

// 느린 인터넷: 10초를 넘겨 '불러오지 못했어요'가 된 뒤에 지도가 도착하면 [다시 시도]를 누르지 않아도 바로 쓴다
onLateArrival(() => {
  if (status === "error") retryMaps();
});

export const mapsStatus = () => status;

export function onMapsChange(cb) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function start() {
  if (!watchingOnline) {
    watchingOnline = true;
    // 인터넷이 다시 연결되면 한 번 더 불러 본다
    window.addEventListener("online", () => {
      if (status === "offline" || status === "error") retryMaps();
    });
  }
  if (navigator.onLine === false) {
    setStatus("offline");
    return Promise.resolve(false);
  }
  setStatus("loading");
  pending = loadMaps(GOOGLE_MAPS_KEY)
    .then(() => {
      setStatus("ready");
      return true;
    }, (err) => {
      setStatus(err?.reason === "auth" ? "auth" : "error");
      return false;
    })
    .finally(() => {
      pending = null;
    });
  return pending;
}

/** 지도가 필요할 때 부른다. 한 번 실패하면 저절로 다시 부르지 않는다([다시 시도]나 인터넷 연결 때 retryMaps) */
export function ensureMaps() {
  if (status === "ready") return Promise.resolve(true);
  if (pending) return pending;
  if (status === "error" || status === "auth") return Promise.resolve(false);
  return start();
}

export function retryMaps() {
  if (status === "ready") return Promise.resolve(true);
  if (pending) return pending;
  if (status === "auth") return Promise.resolve(false);
  return start();
}

/** 처음 부를 때 지도를 하나 만들고 그 뒤로는 같은 것을 돌려준다. 지도를 불러온(ready) 뒤에만 부른다. */
function lazyMap(className) {
  let made = null;
  let onPinTap = null;
  const get = (options = {}) => {
    if ("onPinTap" in options) onPinTap = options.onPinTap;
    if (!made) {
      const el = document.createElement("div");
      el.className = className;
      made = { el, handle: mountMap(el, { onPinTap: (id) => onPinTap?.(id) }) };
    }
    return made;
  };
  get.peek = () => made; // 만들지 않고 들여다보기(없으면 null)
  return get;
}

/** 일정 화면 위쪽의 큰 지도 → { el, handle } */
export const mainMap = lazyMap("main-map");
/** 일정 추가·수정 시트 안의 작은 지도 → { el, handle } */
export const miniMap = lazyMap("mini-map");
