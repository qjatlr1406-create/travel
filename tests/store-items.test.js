import { test } from "node:test";
import assert from "node:assert/strict";
import {
  emptyState, createTrip, updateTrip, getTrip, addItem, updateItem, deleteItem, moveItem,
  toggleDone, setNotice, defaultDay, moveItemToDay, reorderItem, setPin,
} from "../js/store.js";
import { WISH, itemsOn, itemLists, allItems } from "../js/items.js";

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

// ---- 가고 싶은 곳: 날짜를 아직 안 정한 일정(trip.wishes). 날짜 자리에 WISH를 넘긴다 ----
const wishTitles = (state, tripId) => getTrip(state, tripId).wishes.map((i) => i.title);

function withWishes() {
  let { state, tripId, ids } = setup();
  const wishIds = [];
  for (const title of ["다자이후", "해변", "공원"]) {
    const r = addItem(state, tripId, WISH, { title, category: "sight" });
    state = r.state;
    wishIds.push(r.item.id);
  }
  return { state, tripId, ids, wishIds };
}

test("a new trip starts with an empty wish list", () => {
  const { state, tripId } = setup();
  assert.deepEqual(getTrip(state, tripId).wishes, []);
});

test("the item functions work on the wish list and leave the days alone", () => {
  const { state, tripId, wishIds } = withWishes();
  const wishes = (next) => getTrip(next, tripId).wishes;
  assert.deepEqual(wishTitles(state, tripId), ["다자이후", "해변", "공원"]);
  assert.equal(wishes(updateItem(state, tripId, WISH, wishIds[0], { memo: "매화 떡" }))[0].memo, "매화 떡");
  assert.deepEqual(wishes(setPin(state, tripId, WISH, wishIds[1], PIN))[1].pin, PIN);
  assert.deepEqual(wishTitles(moveItem(state, tripId, WISH, wishIds[0], 1), tripId), ["해변", "다자이후", "공원"]);
  assert.deepEqual(wishTitles(reorderItem(state, tripId, WISH, wishIds[2], 0), tripId), ["공원", "다자이후", "해변"]);
  assert.equal(reorderItem(state, tripId, WISH, wishIds[2], 2), state);
  const next = deleteItem(state, tripId, WISH, wishIds[1]);
  assert.deepEqual(wishTitles(next, tripId), ["다자이후", "공원"]);
  assert.deepEqual(titles(next, tripId), ["A", "B", "C"]);
});

test("moveItemToDay gives a wish a day, or takes the day away, and keeps everything written", () => {
  let { state, tripId, ids, wishIds } = withWishes();
  state = updateItem(state, tripId, WISH, wishIds[0], { time: "14:00", memo: "매화 떡", pin: PIN, place: PIN.name });
  const wish = getTrip(state, tripId).wishes[0];
  const dated = moveItemToDay(state, tripId, WISH, wishIds[0], DAY);
  assert.deepEqual(wishTitles(dated, tripId), ["해변", "공원"]);
  assert.deepEqual(titles(dated, tripId), ["A", "B", "C", "다자이후"]);
  assert.deepEqual(getTrip(dated, tripId).days[DAY].items[3], wish);
  const back = moveItemToDay(dated, tripId, DAY, ids[1], WISH);
  assert.deepEqual(wishTitles(back, tripId), ["해변", "공원", "B"]);
  assert.deepEqual(titles(back, tripId), ["A", "C", "다자이후"]);
  assert.equal(moveItemToDay(state, tripId, WISH, wishIds[0], WISH), state);
  assert.equal(moveItemToDay(state, tripId, WISH, "nope", DAY), state);
  assert.equal(moveItemToDay(state, tripId, DAY, wishIds[0], NEXT_DAY), state, "그 날에 없는 일정");
});

test("changing the period keeps the wish list, and a notice cannot be written on it", () => {
  const { state, tripId } = withWishes();
  const trip = getTrip(state, tripId);
  const short = updateTrip(state, tripId, { ...trip, start: "2026-12-22", end: "2026-12-22" });
  assert.deepEqual(wishTitles(short, tripId), ["다자이후", "해변", "공원"]);
  assert.deepEqual(setNotice(state, tripId, WISH, "안내"), state);
});

test("itemsOn, itemLists and allItems look at the days in order, then at the wish list", () => {
  let { state, tripId } = withWishes();
  state = addItem(state, tripId, "2026-12-20", { title: "첫날" }).state;
  const trip = getTrip(state, tripId);
  assert.equal(itemsOn(trip, DAY), trip.days[DAY].items);
  assert.equal(itemsOn(trip, WISH), trip.wishes);
  assert.equal(itemsOn(trip, "2027-01-01"), undefined);
  assert.deepEqual(itemLists(trip).map(([date, items]) => [date, items.length]),
    [["2026-12-20", 1], [DAY, 3], [NEXT_DAY, 0], ["2026-12-23", 0], [WISH, 3]]);
  assert.deepEqual(allItems(trip).map((i) => i.title), ["첫날", "A", "B", "C", "다자이후", "해변", "공원"]);
});
