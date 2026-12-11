import { test } from "node:test";
import assert from "node:assert/strict";
import {
  emptyState, createTrip, getTrip, addItem, updateItem, deleteItem, moveItem,
  toggleDone, setNotice, defaultDay, moveItemToDay, reorderItem, setPin,
} from "../js/store.js";

const DAY = "2026-12-21";

function setup() {
  let { state, trip } = createTrip(emptyState(), {
    name: "오사카", start: "2026-12-20", end: "2026-12-23", region: "overseas",
  });
  const ids = [];
  for (const title of ["A", "B", "C"]) {
    const r = addItem(state, trip.id, DAY, { title });
    state = r.state;
    ids.push(r.item.id);
  }
  return { state, tripId: trip.id, ids };
}

const titles = (state, tripId) => getTrip(state, tripId).days[DAY].items.map((i) => i.title);

test("addItem appends with defaults: category etc, no status, not done, empty optional fields", () => {
  const { state, tripId } = setup();
  const item = getTrip(state, tripId).days[DAY].items[0];
  assert.equal(item.category, "etc");
  assert.equal("status" in item, false);
  assert.equal(item.done, false);
  assert.equal(item.time, "");
  assert.equal(item.memo, "");
  assert.equal(item.place, "");
  assert.deepEqual(titles(state, tripId), ["A", "B", "C"]);
});

test("moveItem moves up and down and stops at the ends", () => {
  const { state, tripId, ids } = setup();
  const up = moveItem(state, tripId, DAY, ids[1], -1);
  assert.deepEqual(titles(up, tripId), ["B", "A", "C"]);
  assert.deepEqual(titles(moveItem(state, tripId, DAY, ids[0], -1), tripId), ["A", "B", "C"]);
  assert.deepEqual(titles(moveItem(state, tripId, DAY, ids[2], 1), tripId), ["A", "B", "C"]);
  assert.deepEqual(titles(state, tripId), ["A", "B", "C"]);
});

test("toggleDone twice returns to not done", () => {
  const { state, tripId, ids } = setup();
  const once = toggleDone(state, tripId, DAY, ids[0]);
  assert.equal(getTrip(once, tripId).days[DAY].items[0].done, true);
  const twice = toggleDone(once, tripId, DAY, ids[0]);
  assert.equal(getTrip(twice, tripId).days[DAY].items[0].done, false);
});

test("addItem stores the given category", () => {
  const { state, tripId } = setup();
  const { item } = addItem(state, tripId, DAY, { title: "캐널시티", category: "shop" });
  assert.equal(item.category, "shop");
  assert.equal(getTrip(addItem(state, tripId, DAY, { title: "x", category: "shop" }).state, tripId).days[DAY].items[3].category, "shop");
});

test("updateItem keeps id and position and changes the category", () => {
  const { state, tripId, ids } = setup();
  const next = updateItem(state, tripId, DAY, ids[1], { title: "B2", category: "bar" });
  const items = getTrip(next, tripId).days[DAY].items;
  assert.equal(items[1].id, ids[1]);
  assert.equal(items[1].title, "B2");
  assert.equal(items[1].category, "bar");
});

test("setPin (30-day refresh) keeps the category", () => {
  const { state, tripId, ids } = setup();
  const bar = updateItem(state, tripId, DAY, ids[0], { category: "bar" });
  const pinned = setPin(bar, tripId, DAY, ids[0], { ...PIN, group: "food" });
  assert.equal(getTrip(pinned, tripId).days[DAY].items[0].category, "bar");
});

test("deleteItem removes one card", () => {
  const { state, tripId, ids } = setup();
  assert.deepEqual(titles(deleteItem(state, tripId, DAY, ids[0]), tripId), ["B", "C"]);
});

test("setNotice trims whitespace", () => {
  const { state, tripId } = setup();
  const next = setNotice(state, tripId, DAY, "  주유패스  ");
  assert.equal(getTrip(next, tripId).days[DAY].notice, "주유패스");
});

test("defaultDay is today during the trip, otherwise the first day", () => {
  const trip = { start: "2026-12-20", end: "2026-12-23" };
  assert.equal(defaultDay(trip, "2026-12-22"), "2026-12-22");
  assert.equal(defaultDay(trip, "2026-12-10"), "2026-12-20");
});

// ---- 2차 2단계: 다른 날로 옮기기, 끌어 놓을 자리 ----
const NEXT_DAY = "2026-12-22";
const PIN = {
  provider: "google", placeId: "p1", name: "하카타역", lat: 33.59, lng: 130.42,
  fetchedAt: "2026-12-11T00:00:00.000Z", address: "", category: "기차역", group: "transit", area: "하카타구",
};
const titlesOn = (state, tripId, date) => getTrip(state, tripId).days[date].items.map((i) => i.title);

test("moveItemToDay moves to the end of the other day and keeps id, pin, memo and done", () => {
  let { state, tripId, ids } = setup();
  state = addItem(state, tripId, NEXT_DAY, { title: "D" }).state;
  state = setPin(state, tripId, DAY, ids[0], PIN);
  state = updateItem(state, tripId, DAY, ids[0], { memo: "표 사기", category: "transit" });
  state = toggleDone(state, tripId, DAY, ids[0]);
  const before = getTrip(state, tripId).days[DAY].items[0];

  const next = moveItemToDay(state, tripId, DAY, ids[0], NEXT_DAY);
  assert.deepEqual(titlesOn(next, tripId, DAY), ["B", "C"]);
  assert.deepEqual(titlesOn(next, tripId, NEXT_DAY), ["D", "A"]);
  assert.deepEqual(getTrip(next, tripId).days[NEXT_DAY].items[1], before);
  assert.deepEqual(titlesOn(state, tripId, DAY), ["A", "B", "C"], "받은 상태는 그대로");
});

test("moveItemToDay returns the same state for the same day, a missing day or a missing item", () => {
  const { state, tripId, ids } = setup();
  assert.equal(moveItemToDay(state, tripId, DAY, ids[0], DAY), state);
  assert.equal(moveItemToDay(state, tripId, DAY, ids[0], "2027-01-01"), state);
  assert.equal(moveItemToDay(state, tripId, DAY, "nope", NEXT_DAY), state);
  assert.equal(moveItemToDay(state, "no-trip", DAY, ids[0], NEXT_DAY), state);
});

test("reorderItem puts the item at the index it has after the move, clamped to the list", () => {
  const { state, tripId, ids } = setup();
  assert.deepEqual(titles(reorderItem(state, tripId, DAY, ids[0], 2), tripId), ["B", "C", "A"]);
  assert.deepEqual(titles(reorderItem(state, tripId, DAY, ids[2], 0), tripId), ["C", "A", "B"]);
  assert.deepEqual(titles(reorderItem(state, tripId, DAY, ids[1], 99), tripId), ["A", "C", "B"]);
  assert.deepEqual(titles(reorderItem(state, tripId, DAY, ids[1], -5), tripId), ["B", "A", "C"]);
  assert.deepEqual(titles(state, tripId), ["A", "B", "C"], "받은 상태는 그대로");
});

test("reorderItem returns the same state when the place does not change or the item is missing", () => {
  const { state, tripId, ids } = setup();
  assert.equal(reorderItem(state, tripId, DAY, ids[1], 1), state);
  assert.equal(reorderItem(state, tripId, DAY, "nope", 0), state);
});
