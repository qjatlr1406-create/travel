import { test } from "node:test";
import assert from "node:assert/strict";
import {
  emptyState, createTrip, updateTrip, getTrip, addItem, updateItem, setPin, clearPin, setDest, stalePins,
} from "../js/store.js";
import { WISH } from "../js/items.js";

const D1 = "2026-12-14";
const fukuoka = { name: "후쿠오카", start: "2026-12-14", end: "2026-12-16" };
const PIN = {
  provider: "google", placeId: "ChIJhakata", name: "하카타역", address: "후쿠오카시 하카타구", lat: 33.5897, lng: 130.4207,
  category: "기차역", group: "transit", area: "하카타구", fetchedAt: "2026-12-10T00:00:00.000Z",
};
const PIN2 = { ...PIN, placeId: "ChIJcanal", name: "캐널시티 하카타", lat: 33.5898, lng: 130.4108, category: "쇼핑몰", group: "shop" };
const DEST = { provider: "google", placeId: "ChIJdest", name: "후쿠오카시", lat: 33.5902, lng: 130.4017, fetchedAt: "2026-12-10T00:00:00.000Z" };

test("emptyState is version 2", () => {
  assert.equal(emptyState().version, 2);
});

test("addItem with a pin keeps the pin and uses its name as the place", () => {
  const { state, trip } = createTrip(emptyState(), fukuoka);
  const { item } = addItem(state, trip.id, D1, { title: "하카타역", pin: PIN });
  assert.deepEqual(item.pin, PIN);
  assert.equal(item.place, "하카타역");
  assert.equal(addItem(state, trip.id, D1, { title: "점심" }).item.pin, null);
});

test("setPin replaces the pin and place without touching the old state; clearPin empties both", () => {
  let { state, trip } = createTrip(emptyState(), fukuoka);
  const r = addItem(state, trip.id, D1, { title: "쇼핑", pin: PIN });
  const before = r.state;
  const pinned = setPin(before, trip.id, D1, r.item.id, PIN2);
  assert.equal(getTrip(before, trip.id).days[D1].items[0].pin.placeId, "ChIJhakata");
  assert.deepEqual(getTrip(pinned, trip.id).days[D1].items[0].pin, PIN2);
  assert.equal(getTrip(pinned, trip.id).days[D1].items[0].place, "캐널시티 하카타");
  const cleared = getTrip(clearPin(pinned, trip.id, D1, r.item.id), trip.id).days[D1].items[0];
  assert.equal(cleared.pin, null);
  assert.equal(cleared.place, "");
});

test("updateItem takes the place and the pin it is given, and leaves them alone when it is given neither", () => {
  const { state, trip } = createTrip(emptyState(), fukuoka);
  const r = addItem(state, trip.id, D1, { title: "역", pin: PIN });
  const itemAfter = (fields) => getTrip(updateItem(r.state, trip.id, D1, r.item.id, fields), trip.id).days[D1].items[0];
  assert.deepEqual(itemAfter({ memo: "장소는 그대로" }).pin, PIN);
  assert.deepEqual(itemAfter({ place: "캐널시티 하카타", pin: PIN2 }).pin, PIN2);
  const typed = itemAfter({ place: "서울역", pin: null });
  assert.deepEqual([typed.place, typed.pin], ["서울역", null]);
});

test("createTrip takes a destination, or starts without one", () => {
  assert.deepEqual(createTrip(emptyState(), { ...fukuoka, dest: DEST }).trip.dest, DEST);
  assert.equal(createTrip(emptyState(), fukuoka).trip.dest, null);
});

test("updateTrip keeps the destination unless it is given another one or null", () => {
  const { state, trip } = createTrip(emptyState(), { ...fukuoka, dest: DEST });
  const destAfter = (fields) => getTrip(updateTrip(state, trip.id, { ...fukuoka, ...fields }), trip.id).dest;
  assert.deepEqual(destAfter({ name: "규슈" }), DEST);
  assert.deepEqual(destAfter({ dest: { ...DEST, placeId: "ChIJkyoto", name: "교토시" } }).name, "교토시");
  assert.equal(destAfter({ dest: null }), null);
});

test("setDest sets or clears the destination", () => {
  const { state, trip } = createTrip(emptyState(), fukuoka);
  const withDest = setDest(state, trip.id, DEST);
  assert.deepEqual(getTrip(withDest, trip.id).dest, DEST);
  assert.equal(getTrip(state, trip.id).dest, null);
  assert.equal(getTrip(setDest(withDest, trip.id, null), trip.id).dest, null);
});

test("stalePins lists the destination first, then old pins in day and list order, then the wish list", () => {
  const old = "2026-10-01T00:00:00.000Z";
  let { state, trip } = createTrip(emptyState(), { ...fukuoka, dest: { ...DEST, fetchedAt: old } });
  state = addItem(state, trip.id, "2026-12-15", { title: "B", pin: { ...PIN2, placeId: "ChIJold2", fetchedAt: old } }).state;
  state = addItem(state, trip.id, D1, { title: "fresh", pin: PIN }).state;
  const r = addItem(state, trip.id, D1, { title: "A", pin: { ...PIN, placeId: "ChIJold", fetchedAt: old } });
  state = addItem(r.state, trip.id, D1, { title: "no pin" }).state;
  const w = addItem(state, trip.id, WISH, { title: "W", pin: { ...PIN, placeId: "ChIJwish", fetchedAt: old } });
  state = addItem(w.state, trip.id, WISH, { title: "fresh wish", pin: PIN }).state;
  const t = getTrip(state, trip.id);
  const b = t.days["2026-12-15"].items[0];
  assert.deepEqual(stalePins(t, Date.parse("2026-12-10T00:00:00Z")), [
    { kind: "dest", placeId: "ChIJdest" },
    { kind: "pin", date: D1, itemId: r.item.id, placeId: "ChIJold" },
    { kind: "pin", date: "2026-12-15", itemId: b.id, placeId: "ChIJold2" },
    { kind: "pin", date: WISH, itemId: w.item.id, placeId: "ChIJwish" },
  ]);
  assert.deepEqual(stalePins(t, Date.parse("2026-10-05T00:00:00Z")), []);
});
