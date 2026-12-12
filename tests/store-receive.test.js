import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyState, createTrip, addItem, addCheck, getTrip, receiveTrip } from "../js/store.js";

function twoTrips() {
  let { state, trip: a } = createTrip(emptyState(), { name: "강릉", start: "2027-02-14", end: "2027-02-15", region: "domestic" });
  let b;
  ({ state, trip: b } = createTrip(state, { name: "후쿠오카 여행", start: "2026-12-14", end: "2026-12-16", region: "overseas" }));
  state = addItem(state, b.id, "2026-12-14", { time: "12:00", title: "이치란 라멘", category: "food", memo: "현금만" }).state;
  state = addCheck(state, b.id, "여권", "pack");
  return { state, a: getTrip(state, a.id), b: getTrip(state, b.id) };
}

// 보낸 쪽이 만드는 모양: 일정·체크리스트 번호가 없다
function sent(trip) {
  const t = structuredClone(trip);
  for (const day of Object.values(t.days)) for (const item of day.items) delete item.id;
  for (const check of t.checklist) delete check.id;
  return t;
}

test("receiveTrip adds a trip it does not have at the end and gives items and checks new ids", () => {
  const { state: other, b } = twoTrips();
  const start = emptyState();
  const { state, trip, replaced } = receiveTrip(start, sent(b));
  assert.equal(replaced, false);
  assert.equal(state.trips.length, 1);
  assert.equal(trip.id, b.id, "여행 번호는 보낸 것 그대로");
  const item = trip.days["2026-12-14"].items[0];
  assert.equal(typeof item.id, "string");
  assert.ok(item.id.length > 0);
  assert.equal(typeof trip.checklist[0].id, "string");
  assert.deepEqual({ ...item, id: "" }, { ...b.days["2026-12-14"].items[0], id: "" });
  assert.deepEqual(start, emptyState(), "받은 상태는 바꾸지 않는다");
  assert.equal(other.trips.length, 2);
});

test("receiveTrip replaces a trip with the same id in its place and leaves the others alone", () => {
  const { state: before, a, b } = twoTrips();
  const changed = sent(b);
  changed.name = "후쿠오카 가족여행";
  changed.days["2026-12-15"].items.push({ time: "09:00", title: "다자이후", category: "sight", memo: "", place: "", done: false, pin: null });
  const { state, trip, replaced } = receiveTrip(before, changed);
  assert.equal(replaced, true);
  assert.deepEqual(state.trips.map((t) => t.id), [a.id, b.id], "자리 그대로");
  assert.equal(getTrip(state, b.id).name, "후쿠오카 가족여행");
  assert.equal(getTrip(state, b.id).days["2026-12-15"].items[0].title, "다자이후");
  assert.deepEqual(getTrip(state, a.id), a);
  assert.equal(trip.name, "후쿠오카 가족여행");
  assert.equal(getTrip(before, b.id).name, "후쿠오카 여행", "받은 상태는 바꾸지 않는다");
});

test("receiveTrip keeps ids that came with the trip", () => {
  const { b } = twoTrips();
  const { trip } = receiveTrip(emptyState(), structuredClone(b));
  assert.deepEqual(trip, b);
});

test("receiveTrip refuses things that are not a trip", () => {
  const { state, b } = twoTrips();
  for (const bad of [null, "글", [], {}, { ...sent(b), name: 3 }, { ...sent(b), start: "2026-12-20" }, { ...sent(b), region: "space" },
    { ...sent(b), days: { "2026-12-14": { notice: "", items: [{ title: 3 }] } } }]) {
    assert.equal(receiveTrip(state, bad), null, JSON.stringify(bad)?.slice(0, 60));
  }
});

test("receiveTrip refuses a trip longer than a year (a broken or made-up link)", () => {
  const { b } = twoTrips();
  assert.equal(receiveTrip(emptyState(), { ...sent(b), start: "1900-01-01", end: "2900-12-31", days: {} }), null);
  assert.notEqual(receiveTrip(emptyState(), { ...sent(b), start: "2026-01-01", end: "2026-12-31", days: {} }), null);
});
