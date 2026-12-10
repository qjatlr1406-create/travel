// 브라우저 저장소(localStorage) 읽기·쓰기. 저장소 객체를 인자로 받아 테스트할 수 있게 한다.
import { emptyState, importJson } from "./store.js";

export const STORAGE_KEY = "travel-app:v1";
const CORRUPT_KEY = "travel-app:corrupt";

export function load(storage) {
  let raw;
  try {
    raw = storage.getItem(STORAGE_KEY);
  } catch {
    return { state: emptyState(), warning: "브라우저 저장소를 쓸 수 없어요. 입력한 내용이 저장되지 않을 수 있어요." };
  }
  if (raw === null) return { state: emptyState(), warning: null };
  try {
    return { state: importJson(raw), warning: null };
  } catch {
    try {
      storage.setItem(CORRUPT_KEY, raw);
    } catch {
      // 보관도 못 하면 원본은 STORAGE_KEY에 그대로 남아 있다(다음 저장 전까지)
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
