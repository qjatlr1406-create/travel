// 브라우저 저장소(localStorage) 읽기·쓰기. 저장소 객체를 인자로 받아 테스트할 수 있게 한다.
import { emptyState, importJson } from "./store.js";
import { readSync } from "./sync/state.js";

export const STORAGE_KEY = "travel-app:v2";
// v7까지 쓰던 자리. 새 자리에 아직 아무것도 없을 때만 읽고, 쓰지는 않는다.
// 새 버전을 올린 뒤에도 옛 버전이 떠 있는 창(크롬 탭)은 여행을 열기만 해도 가진 것을 통째로 저장한다.
// 같은 자리를 쓰면 그때 새로 고친 것과 다른 폰과의 연결이 지워진다.
const OLD_KEY = "travel-app:v1";
const CORRUPT_KEY = "travel-app:corrupt";

const read = (storage) => storage.getItem(STORAGE_KEY) ?? storage.getItem(OLD_KEY);

/** 저장된 글을 상태로 바꾼다. 여행은 백업과 같은 검사를 거치고, 다른 폰과의 연결(sync)은 백업에는 없는 칸이라 따로 읽는다 */
function parse(raw) {
  const state = importJson(raw);
  const sync = readSync(JSON.parse(raw).sync);
  return sync ? { ...state, sync } : state;
}

export function load(storage) {
  let raw;
  try {
    raw = read(storage);
  } catch {
    return { state: emptyState(), warning: "브라우저 저장소를 쓸 수 없어요. 입력한 내용이 저장되지 않을 수 있어요." };
  }
  if (raw === null) return { state: emptyState(), warning: null };
  try {
    return { state: parse(raw), warning: null };
  } catch {
    try {
      storage.setItem(CORRUPT_KEY, raw);
    } catch {
      // 보관도 못 하면 원본은 제자리에 그대로 남아 있다(다음 저장 전까지)
    }
    return { state: emptyState(), warning: "저장된 일정을 읽지 못했어요. 원본은 따로 보관해 두었어요." };
  }
}

export function save(storage, state) {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

/**
 * 같은 폰의 다른 창이 저장한 것이 있으면 그 상태, 없으면 null.
 * 안드로이드에서는 크롬 탭과 홈 화면 앱이 저장 공간을 같이 써서, 옛 창이 새 내용을 덮지 않게 다시 읽는다.
 */
export function reload(storage, state) {
  try {
    const raw = read(storage);
    const mine = JSON.stringify(state);
    if (raw === null || raw === mine) return null;
    const theirs = parse(raw);
    return JSON.stringify(theirs) === mine ? null : theirs;
  } catch {
    return null;
  }
}

// 날씨 예보. 없어져도 다시 받으면 되는 것이라 여행과 따로 두고, 저장하지 못해도 알리지 않는다
const WEATHER_KEY = "travel-app:weather";

/** 받아 둔 예보. 없거나 읽지 못하면 null(쓸 만한 것인지는 weather.js가 본다) */
export function loadWeather(storage) {
  try {
    return JSON.parse(storage.getItem(WEATHER_KEY));
  } catch {
    return null;
  }
}

export function saveWeather(storage, weather) {
  try {
    storage.setItem(WEATHER_KEY, JSON.stringify(weather));
  } catch {
    // 앱이 떠 있는 동안은 받은 것을 그대로 쓴다
  }
}

const BLOCKED_WARNING = "이 브라우저가 저장을 막고 있어요. 지금 입력한 내용은 앱을 닫으면 사라져요.";

/** 브라우저가 저장을 막았을 때 쓰는 임시 저장소(앱을 닫으면 사라짐) */
function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => {
      map.set(k, String(v));
    },
  };
}

/** window.localStorage를 꺼낸다. 꺼내는 것조차 막혀 있으면(사이트 데이터 차단) 임시 저장소와 경고를 돌려준다. */
export function openStorage(win) {
  try {
    const storage = win.localStorage;
    if (!storage) throw new Error("no localStorage");
    return { storage, warning: null };
  } catch {
    return { storage: memoryStorage(), warning: BLOCKED_WARNING };
  }
}
