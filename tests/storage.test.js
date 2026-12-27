import { test } from "node:test";
import assert from "node:assert/strict";
import { STORAGE_KEY, load, save, reload, loadWeather, saveWeather } from "../js/storage.js";
import { emptyState, createTrip, setNotice } from "../js/store.js";
import { connect, share, sending, accepted, isShared } from "../js/sync/state.js";

function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
  };
}

const OLD_KEY = "travel-app:v1"; // v7까지 쓰던 자리

test("STORAGE_KEY is travel-app:v2", () => {
  assert.equal(STORAGE_KEY, "travel-app:v2");
});

test("what the previous version saved is carried over once, and never written to", () => {
  const { state: old, trip } = createTrip(emptyState(), { name: "강릉", start: "2027-02-14", end: "2027-02-15" });
  const raw = JSON.stringify(old);
  const storage = fakeStorage({ [OLD_KEY]: raw });
  assert.deepEqual(load(storage), { state: old, warning: null });
  // 새 버전이 아직 아무것도 저장하지 않았으면, 옛 창에서 고친 것도 이어받는다
  const later = setNotice(old, trip.id, "2027-02-14", "옛 창에서 적음");
  storage.setItem(OLD_KEY, JSON.stringify(later));
  assert.deepEqual(reload(storage, old), later);
  const mine = setNotice(later, trip.id, "2027-02-15", "새 버전에서 적음");
  save(storage, mine);
  assert.deepEqual([load(storage).state, storage.map.get(OLD_KEY)], [mine, JSON.stringify(later)]);
});

test("a window still running the previous version cannot overwrite the trips or the connection", () => {
  const { state } = connected();
  const storage = fakeStorage();
  save(storage, state);
  storage.setItem(OLD_KEY, JSON.stringify(emptyState())); // 옛 창은 가진 것을 통째로 저장한다
  assert.deepEqual([reload(storage, state), load(storage).state], [null, state]);
});

test("load with nothing saved gives an empty state and no warning", () => {
  assert.deepEqual(load(fakeStorage()), { state: emptyState(), warning: null });
});

test("save then load round-trips the state", () => {
  const storage = fakeStorage();
  const { state } = createTrip(emptyState(), { name: "강릉", start: "2027-02-14", end: "2027-02-15" });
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

/** 연결하고 여행 하나를 같이 보기로 켜서 올리는 중인 상태 */
function connected() {
  const { state, trip } = createTrip(emptyState(), { name: "강릉", start: "2027-02-14", end: "2027-02-15" });
  return { state: sending(share(connect(state, "abcdefghijklmnopqrstuv", "me"), trip.id), trip.id, "x").state, id: trip.id };
}

test("the connection and what was last synced are saved together with the trips", () => {
  const storage = fakeStorage();
  const { state } = connected();
  save(storage, state);
  assert.deepEqual(load(storage), { state, warning: null });
  assert.deepEqual([...storage.map.keys()], [STORAGE_KEY], "새 저장 키를 만들지 않는다");
});

test("a domestic trip that v8 shared is read the same everywhere, so nothing looks edited after the update", () => {
  // 여행, 마지막으로 맞춘 내용(base), 올리던 것(sent)이 모두 국내인 v8의 상태
  const { state, id } = connected();
  const [{ rev }] = state.sync.trips[id].sent;
  const synced = accepted(state, id, { rev, trip: state.trips[0], from: { me: rev } });
  for (const now of [state, synced]) {
    const v8 = JSON.stringify(now).replaceAll('"region":"overseas"', '"region":"domestic"');
    assert.equal(v8.split('"region":"domestic"').length, 3, "여행과 맞춘 기록 하나");
    assert.deepEqual(load(fakeStorage({ [STORAGE_KEY]: v8 })).state, now);
  }
});

test("a damaged connection is dropped but the trips stay", () => {
  const { state } = connected();
  for (const sync of [null, 3, [], {}, { ...state.sync, secret: "short" }, { ...state.sync, phone: "" }, { ...state.sync, trips: [] }]) {
    const { state: got, warning } = load(fakeStorage({ [STORAGE_KEY]: JSON.stringify({ ...state, sync }) }));
    assert.deepEqual([got.trips, "sync" in got, warning], [state.trips, false, null], JSON.stringify(sync));
  }
});

test("a damaged record of one trip does not break the others", () => {
  const { state, id } = connected();
  const trips = {
    ...state.sync.trips, x: { rev: 3, base: { id: "x" }, sent: [{ rev: "me.2.b" }, "?"], from: { you: 3, me: "me.2.b" } }, y: { hidden: true, junk: 1 }, z: "?",
    w: { rev: "you.1.a", base: null, end: true }, v: { off: true, from: { you: "you.1.a" }, junk: 1 }, u: { off: true },
  };
  const got = load(fakeStorage({ [STORAGE_KEY]: JSON.stringify({ ...state, sync: { ...state.sync, trips } }) })).state;
  assert.equal(isShared(got, id), true);
  assert.deepEqual(got.sync.trips, {
    [id]: state.sync.trips[id], x: { rev: null, base: null, from: { me: "me.2.b" } }, y: { hidden: true },
    w: { rev: "you.1.a", base: null, from: {}, end: true }, v: { off: true, from: { you: "you.1.a" } }, u: { off: true, from: {} },
  });
});

test("reload gives what another window of the same phone saved, and null when nothing changed", () => {
  const storage = fakeStorage();
  const { state, id } = connected();
  assert.equal(reload(storage, state), null, "저장된 것이 없으면 지금 것을 둔다");
  save(storage, state);
  assert.equal(reload(storage, state), null);
  const other = setNotice(state, id, "2027-02-14", "다른 창에서 적음");
  save(storage, other);
  assert.deepEqual(reload(storage, state), other);
  storage.setItem(STORAGE_KEY, "{broken");
  assert.equal(reload(storage, state), null);
  assert.equal(reload({ getItem: () => { throw new Error("SecurityError"); } }, state), null);

  // 옛 버전이 저장한 글은 읽을 때 빠진 칸이 채워져서 글이 다르다. 내용이 같으면 바뀐 것이 아니다
  const old = { version: 1, trips: [{ id: "t", name: "강릉", start: "2027-02-14", end: "2027-02-14", region: "domestic", days: {} }] };
  storage.setItem(STORAGE_KEY, JSON.stringify(old));
  assert.equal(reload(storage, load(storage).state), null);
});

test("the weather is kept under its own key, apart from the trips", () => {
  const storage = fakeStorage({});
  assert.equal(loadWeather(storage), null);
  saveWeather(storage, { "33.59,130.40": { at: 5, days: {} } });
  assert.deepEqual([...storage.map.keys()], ["travel-app:weather"]);
  assert.deepEqual(loadWeather(storage), { "33.59,130.40": { at: 5, days: {} } });
});

test("a broken weather is nothing, and a storage that refuses is no problem", () => {
  assert.equal(loadWeather(fakeStorage({ "travel-app:weather": "{broken" })), null);
  const refuses = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("full"); } };
  assert.equal(loadWeather(refuses), null);
  saveWeather(refuses, {}); // 던지지 않는다
});
