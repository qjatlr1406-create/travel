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
