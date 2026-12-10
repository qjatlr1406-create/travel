import { test } from "node:test";
import assert from "node:assert/strict";
import { STORAGE_KEY, load, save } from "../js/storage.js";
import { emptyState, createTrip } from "../js/store.js";

function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
  };
}

test("STORAGE_KEY is travel-app:v1", () => {
  assert.equal(STORAGE_KEY, "travel-app:v1");
});

test("load with nothing saved gives an empty state and no warning", () => {
  assert.deepEqual(load(fakeStorage()), { state: emptyState(), warning: null });
});

test("save then load round-trips the state", () => {
  const storage = fakeStorage();
  const { state } = createTrip(emptyState(), { name: "강릉", start: "2027-02-14", end: "2027-02-15", region: "domestic" });
  assert.equal(save(storage, state), true);
  assert.deepEqual(load(storage), { state, warning: null });
});

test("load with corrupt data keeps the original aside and warns", () => {
  const storage = fakeStorage({ [STORAGE_KEY]: "{broken" });
  const { state, warning } = load(storage);
  assert.deepEqual(state, emptyState());
  assert.equal(warning, "저장된 일정을 읽지 못했어요. 원본은 따로 보관해 두었어요.");
  assert.equal(storage.map.get("travel-app:corrupt"), "{broken");
});

test("save returns false instead of throwing when storage refuses", () => {
  const storage = { getItem: () => null, setItem: () => { throw new Error("QuotaExceededError"); } };
  assert.equal(save(storage, emptyState()), false);
});

test("load survives a storage whose getItem throws", () => {
  const storage = { getItem: () => { throw new Error("SecurityError"); }, setItem: () => {} };
  const { state, warning } = load(storage);
  assert.deepEqual(state, emptyState());
  assert.equal(typeof warning, "string");
});

test("openStorage uses the browser's localStorage when it is available", async () => {
  const { openStorage } = await import("../js/storage.js");
  const fake = fakeStorage();
  assert.deepEqual(openStorage({ localStorage: fake }), { storage: fake, warning: null });
});

test("openStorage falls back to memory with a warning when the browser blocks storage", async () => {
  const { openStorage } = await import("../js/storage.js");
  const win = {};
  Object.defineProperty(win, "localStorage", { get() { throw new Error("SecurityError: The operation is insecure."); } });
  const { storage, warning } = openStorage(win);
  assert.equal(warning, "이 브라우저가 저장을 막고 있어요. 지금 입력한 내용은 앱을 닫으면 사라져요.");
  assert.equal(save(storage, emptyState()), true);
  assert.deepEqual(load(storage), { state: emptyState(), warning: null });
});

test("load upgrades data saved by the first version", () => {
  const v1 = { version: 1, lastTripId: null, trips: [{ id: "a", name: "강릉", start: "2027-02-14", end: "2027-02-14", region: "domestic",
    days: { "2027-02-14": { notice: "", items: [{ id: "i", title: "카페", time: "", status: "planned", memo: "", place: "안목", done: false }] } } }] };
  const { state, warning } = load(fakeStorage({ [STORAGE_KEY]: JSON.stringify(v1) }));
  assert.equal(warning, null);
  assert.equal(state.version, 2);
  assert.equal(state.trips[0].days["2027-02-14"].items[0].pin, null);
});
