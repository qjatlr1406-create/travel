import { test } from "node:test";
import assert from "node:assert/strict";
import {
  emptyState, createTrip, getTrip, addItem, updateItem, deleteItem, moveItem,
  toggleDone, setNotice, defaultDay, STATUS_LABELS,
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

test("STATUS_LABELS maps the four statuses to Korean", () => {
  assert.deepEqual(STATUS_LABELS, { confirmed: "확정", planned: "예정", candidate: "후보", check: "확인 필요" });
});

test("addItem appends with defaults: planned, not done, empty optional fields", () => {
  const { state, tripId } = setup();
  const item = getTrip(state, tripId).days[DAY].items[0];
  assert.equal(item.status, "planned");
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

test("updateItem keeps id and position", () => {
  const { state, tripId, ids } = setup();
  const next = updateItem(state, tripId, DAY, ids[1], { title: "B2", status: "confirmed" });
  const items = getTrip(next, tripId).days[DAY].items;
  assert.equal(items[1].id, ids[1]);
  assert.equal(items[1].title, "B2");
  assert.equal(items[1].status, "confirmed");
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
