import { test } from "node:test";
import assert from "node:assert/strict";
import {
  emptyState, createTrip, getTrip, addCheck, toggleCheck, updateCheck, deleteCheck, exportJson, importJson,
  CHECK_GROUPS, CHECK_GROUP_LABELS,
} from "../js/store.js";

function setup() {
  const { state, trip } = createTrip(emptyState(), {
    name: "후쿠오카", start: "2026-12-14", end: "2026-12-16", region: "overseas",
  });
  return { state, tripId: trip.id };
}
const checks = (state, tripId) => getTrip(state, tripId).checklist;
const texts = (state, tripId) => checks(state, tripId).map((c) => c.text);

test("createTrip starts with an empty checklist", () => {
  const { state, tripId } = setup();
  assert.deepEqual(checks(state, tripId), []);
});

test("addCheck trims and appends at the end, blank text changes nothing", () => {
  let { state, tripId } = setup();
  state = addCheck(state, tripId, "  동전파스 ");
  state = addCheck(state, tripId, "로이스 초콜릿");
  assert.deepEqual(texts(state, tripId), ["동전파스", "로이스 초콜릿"]);
  const [first] = checks(state, tripId);
  assert.equal(first.done, false);
  assert.ok(typeof first.id === "string" && first.id.length > 0);
  assert.equal(addCheck(state, tripId, "   "), state);
});

test("toggleCheck flips done", () => {
  let { state, tripId } = setup();
  state = addCheck(state, tripId, "여권 사본");
  const id = checks(state, tripId)[0].id;
  const once = toggleCheck(state, tripId, id);
  assert.equal(checks(once, tripId)[0].done, true);
  assert.equal(checks(toggleCheck(once, tripId, id), tripId)[0].done, false);
  assert.equal(checks(state, tripId)[0].done, false, "받은 상태는 그대로");
});

test("updateCheck changes the text, blank text changes nothing", () => {
  let { state, tripId } = setup();
  state = addCheck(state, tripId, "로이스 초콜릿");
  const id = checks(state, tripId)[0].id;
  assert.deepEqual(texts(updateCheck(state, tripId, id, { text: " 로이스 생초콜릿 ", group: "etc" }), tripId), ["로이스 생초콜릿"]);
  assert.equal(updateCheck(state, tripId, id, { text: "  ", group: "buy" }), state);
});

test("CHECK_GROUPS are the four sections in screen order", () => {
  assert.deepEqual(CHECK_GROUPS, ["pack", "buy", "todo", "etc"]);
  assert.deepEqual(CHECK_GROUPS.map((g) => CHECK_GROUP_LABELS[g]), ["챙길 것", "살 것", "할 일", "기타"]);
});

test("addCheck puts the item into the given group, unknown groups into etc", () => {
  let { state, tripId } = setup();
  state = addCheck(state, tripId, "충전기", "pack");
  state = addCheck(state, tripId, "이상한 칸", "zzz");
  state = addCheck(state, tripId, "칸 없음");
  assert.deepEqual(checks(state, tripId).map((c) => c.group), ["pack", "etc", "etc"]);
});

test("updateCheck to a new group moves it to the end and keeps done; same group keeps its place", () => {
  let { state, tripId } = setup();
  state = addCheck(state, tripId, "a", "pack");
  state = addCheck(state, tripId, "b", "pack");
  state = addCheck(state, tripId, "c", "buy");
  const [a, b] = checks(state, tripId);
  state = toggleCheck(state, tripId, b.id);
  const moved = updateCheck(state, tripId, b.id, { text: "b2", group: "buy" });
  assert.deepEqual(checks(moved, tripId).map((c) => [c.text, c.group, c.done]),
    [["a", "pack", false], ["c", "buy", false], ["b2", "buy", true]]);
  const same = updateCheck(state, tripId, a.id, { text: "a2", group: "pack" });
  assert.deepEqual(texts(same, tripId), ["a2", "b", "c"]);
});

test("deleteCheck removes only that one", () => {
  let { state, tripId } = setup();
  for (const t of ["A", "B", "C"]) state = addCheck(state, tripId, t);
  const id = checks(state, tripId)[1].id;
  assert.deepEqual(texts(deleteCheck(state, tripId, id), tripId), ["A", "C"]);
});

test("importJson: old data without a checklist (version 1) gets an empty list", () => {
  const old = {
    version: 1, lastTripId: null,
    trips: [{ id: "t1", name: "강릉", start: "2027-02-14", end: "2027-02-14", region: "domestic",
      days: { "2027-02-14": { notice: "", items: [] } } }],
  };
  assert.deepEqual(importJson(JSON.stringify(old)).trips[0].checklist, []);
});

test("importJson drops broken checklist entries and gives missing ids", () => {
  const { state, tripId } = setup();
  const data = JSON.parse(exportJson(state));
  data.trips[0].checklist = [
    { id: "c1", text: "여권", done: true }, { text: "  " }, { id: "c3", text: 5 }, { text: "동전파스", done: "yes" }, "x",
  ];
  const list = getTrip(importJson(JSON.stringify(data)), tripId).checklist;
  assert.equal(list.length, 2);
  assert.deepEqual(list[0], { id: "c1", text: "여권", done: true, group: "etc" });
  assert.equal(list[1].text, "동전파스");
  assert.equal(list[1].done, false);
  assert.ok(typeof list[1].id === "string" && list[1].id.length > 0);
});

test("importJson puts checklist items without a valid group into etc", () => {
  const { state, tripId } = setup();
  const data = JSON.parse(exportJson(state));
  data.trips[0].checklist = [
    { id: "c1", text: "여권" }, { id: "c2", text: "동전파스", group: "bogus" }, { id: "c3", text: "환전", group: 5 },
    { id: "c4", text: "로이스", group: "buy" },
  ];
  const list = getTrip(importJson(JSON.stringify(data)), tripId).checklist;
  assert.deepEqual(list.map((c) => c.group), ["etc", "etc", "etc", "buy"]);
});

test("importJson: a checklist that is not a list becomes empty", () => {
  const { state, tripId } = setup();
  const data = JSON.parse(exportJson(state));
  data.trips[0].checklist = "살 것";
  assert.deepEqual(getTrip(importJson(JSON.stringify(data)), tripId).checklist, []);
});
