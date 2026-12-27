// 연결, 같이 보기 켜고 끄기, 저장소와 맞추는 규칙(설계 '맞추는 규칙' 표)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  connect, disconnect, isShared, sharedTrips, share, unshare, hideTrip, endTrip, settle, sending, overlay, keepShared,
} from "../js/sync/state.js";
import { emptyState, getTrip, updateItem, addItem, deleteItem } from "../js/store.js";

const D1 = "2027-04-03", D2 = "2027-04-04";
const item = (id, over = {}) => ({ id, time: "", title: id, category: "etc", memo: "", place: "", done: false, pin: null, ...over });
const trip = (id, items = [item("a")], over = {}) => ({
  id, name: `여행 ${id}`, start: D1, end: D2, region: "domestic", dest: null, checklist: [],
  days: { [D1]: { notice: "", items }, [D2]: { notice: "", items: [] } }, ...over,
});
/** 연결된 폰의 상태. entries는 여행 번호 → 맞춘 기록 */
const phone = (trips, entries = {}) => ({ ...connect({ ...emptyState(), trips }, "secret", "me"), sync: { secret: "secret", phone: "me", trips: entries } });
const memo = (state, text, id = "t") => updateItem(state, id, D1, "a", { memo: text });
const memoOf = (state, id = "t") => getTrip(state, id).days[D1].items.find((i) => i.id === "a")?.memo;
const entryOf = (state, id = "t") => state.sync.trips[id];
/** 상태를 바꾸지 않는지 함께 본다 */
const run = (state, remote, id = "t") => {
  const before = JSON.stringify([state, remote]);
  const result = settle(state, id, remote);
  assert.equal(JSON.stringify([state, remote]), before, "받은 상태와 기록은 바꾸지 않는다");
  return result;
};
const idle = (state, remote, id = "t") => {
  const got = run(state, remote, id);
  assert.equal(got.state, state, "할 일이 없으면 같은 객체");
  assert.deepEqual([got.push, got.news, got.redraw], [null, null, false]);
};

// ---- 연결과 켜고 끄기 ----
test("connecting starts with nothing shared, and disconnecting keeps every trip on this phone", () => {
  const start = { ...emptyState(), trips: [trip("t"), trip("u")] };
  const state = connect(start, "secret", "me");
  assert.deepEqual(state.sync, { secret: "secret", phone: "me", trips: {} });
  assert.deepEqual(sharedTrips(state), []);
  const off = disconnect(share(state, "t"));
  assert.deepEqual(off, start);
  assert.equal("sync" in off, false);
});

test("sharing marks one trip, and only when this phone is connected", () => {
  const state = share(phone([trip("t"), trip("u")]), "t");
  assert.deepEqual([isShared(state, "t"), isShared(state, "u")], [true, false]);
  assert.deepEqual(sharedTrips(state).map((t) => t.id), ["t"]);
  assert.deepEqual(entryOf(state), { rev: null, base: null });
  const alone = { ...emptyState(), trips: [trip("t")] };
  assert.equal(share(alone, "t"), alone);
  assert.equal(isShared(alone, "t"), false);
});

test("a trip that was never uploaded needs nothing removed from the store", () => {
  const state = share(phone([trip("t")]), "t");
  assert.equal(entryOf(unshare(state, "t")), undefined);
  assert.equal(entryOf(endTrip(state, "t")), undefined);
  assert.equal(entryOf(hideTrip(state, "t")), undefined);
  assert.equal(getTrip(unshare(state, "t"), "t").id, "t");
  assert.equal(getTrip(endTrip(state, "t"), "t"), undefined);
});

test("switching off keeps the trip here, deleting removes it here", () => {
  const state = { ...phone([trip("t")], { t: { rev: "r1", base: trip("t") } }), lastTripId: "t" };
  assert.deepEqual([isShared(unshare(state, "t"), "t"), getTrip(unshare(state, "t"), "t").id], [false, "t"]);
  assert.equal(entryOf(unshare(state, "t")).end, true);
  const ended = endTrip(state, "t");
  assert.deepEqual([getTrip(ended, "t"), entryOf(ended).end, ended.lastTripId], [undefined, true, null]);
  const hidden = hideTrip(state, "t");
  assert.deepEqual([getTrip(hidden, "t"), entryOf(hidden), hidden.lastTripId], [undefined, { hidden: true }, null]);
});

// ---- 처음 올리기와 처음 받기 ----
test("a trip just switched on is uploaded", () => {
  const state = share(phone([trip("t")]), "t");
  assert.deepEqual(run(state, null).push, { prev: null, trip: trip("t") });
});

test("a trip the other phone shares is added here", () => {
  const got = run(phone([trip("u")]), { rev: "r1", trip: trip("t") });
  assert.deepEqual(got.state.trips.map((t) => t.id), ["u", "t"]);
  assert.deepEqual(entryOf(got.state), { rev: "r1", base: trip("t") });
  assert.deepEqual([got.push, got.news, got.redraw], [null, { kind: "added", name: "여행 t" }, true]);
});

test("the last synced copy is separate from the trip, so later edits are noticed", () => {
  const { state } = run(phone([]), { rev: "r1", trip: trip("t") });
  const edited = memo(state, "고침");
  assert.equal(entryOf(edited).base.days[D1].items[0].memo, "");
  assert.equal(run(edited, { rev: "r1", trip: trip("t") }).push.trip.days[D1].items[0].memo, "고침");
  const merged = run(memo(state, "고침"), { rev: "r2", trip: trip("t", [item("a", { time: "10:00" })]) }).state;
  assert.equal(entryOf(memo(merged, "또 고침")).base.days[D1].items[0].memo, "");
});

test("the same trip already here becomes one, with the other phone's item numbers", () => {
  const theirs = trip("t", [item("x", { title: "a" })]);
  for (const state of [phone([trip("t")]), share(phone([trip("t")]), "t")]) {
    const got = run(state, { rev: "r1", trip: theirs });
    assert.deepEqual(got.state.trips, [theirs]);
    assert.deepEqual([got.push, got.news.kind], [null, "added"]);
  }
});

test("a different trip with the same number is kept aside as this phone's own", () => {
  const mine = trip("t", [item("a", { memo: "이 폰에서 적은 것" })]);
  const got = run(phone([mine, trip("u")]), { rev: "r1", trip: trip("t") });
  const [shared, other, copy] = got.state.trips;
  assert.deepEqual([shared, other.id], [trip("t"), "u"]);
  assert.equal(copy.name, "여행 t (이 폰에 있던 것)");
  assert.notEqual(copy.id, "t");
  assert.equal(copy.days[D1].items[0].memo, "이 폰에서 적은 것");
  assert.equal(isShared(got.state, copy.id), false);
});

test("records about trips this phone does not have are ignored when they are gone or unreadable", () => {
  idle(phone([trip("u")]), null);
  idle(phone([trip("u")]), { rev: "r2", gone: true });
  idle(phone([trip("u")]), { rev: "r2", unread: true });
});

// ---- 같이 보는 중 ----
const synced = (base = trip("t")) => phone([structuredClone(base)], { t: { rev: "r1", base } });

test("nothing happens when both sides are as they were", () => {
  idle(synced(), { rev: "r1", trip: trip("t") });
});

test("my edit is uploaded on top of what I last saw", () => {
  const got = run(memo(synced(), "내 메모"), { rev: "r1", trip: trip("t") });
  assert.equal(got.push.prev, "r1");
  assert.equal(got.push.trip.days[D1].items[0].memo, "내 메모");
  assert.equal(got.redraw, false);
});

test("the other phone's edit appears here", () => {
  const theirs = trip("t", [item("a", { memo: "상대 메모" })]);
  const got = run(synced(), { rev: "r2", trip: theirs });
  assert.deepEqual(getTrip(got.state, "t"), theirs);
  assert.deepEqual(entryOf(got.state), { rev: "r2", base: theirs });
  assert.deepEqual([got.push, got.news, got.redraw], [null, null, true]);
});

test("edits on both sides are merged and uploaded", () => {
  const theirs = trip("t", [item("a", { time: "10:00" })]);
  const got = run(memo(synced(), "내 메모"), { rev: "r2", trip: theirs });
  const both = item("a", { time: "10:00", memo: "내 메모" });
  assert.deepEqual(getTrip(got.state, "t").days[D1].items, [both]);
  assert.deepEqual([got.push.prev, got.push.trip.days[D1].items[0]], ["r2", both]);
  assert.deepEqual(entryOf(got.state).base, theirs);
});

test("a trip missing from the store is uploaded again, never deleted here", () => {
  assert.deepEqual(run(synced(), null).push, { prev: null, trip: trip("t") });
});

test("a record this version cannot read is left alone", () => {
  idle(memo(synced(), "내 메모"), { rev: "r2", unread: true });
});

test("a trip the other phone ended goes away here", () => {
  const state = { ...synced(), lastTripId: "t" };
  const got = run(state, { rev: "r2", gone: true });
  assert.deepEqual([got.state.trips, entryOf(got.state), got.state.lastTripId], [[], undefined, null]);
  assert.deepEqual([got.push, got.news, got.redraw], [null, { kind: "removed", name: "여행 t" }, true]);
});

test("a trip the other phone ended stays here if it has edits they never got", () => {
  const got = run(memo(synced(), "못 올린 메모"), { rev: "r2", gone: true });
  assert.equal(memoOf(got.state), "못 올린 메모");
  assert.equal(entryOf(got.state), undefined);
  assert.deepEqual([got.push, got.news, got.redraw], [null, { kind: "kept", name: "여행 t" }, true]);
});

// ---- 올렸는데 대답을 못 받았을 때 ----
test("an upload remembers what it sent, and a retry of the same content keeps its number", () => {
  const first = sending(memo(synced(), "하나"), "t", "me.1");
  assert.equal(first.rev, "me.1");
  assert.equal(memoOf(first.state), "하나");
  assert.deepEqual(entryOf(first.state).sent, { rev: "me.1", trip: getTrip(first.state, "t") });
  assert.equal(sending(first.state, "t", "me.2").rev, "me.1");
  assert.equal(sending(memo(first.state, "둘"), "t", "me.2").rev, "me.2");
});

test("my own upload coming back is recognized without a merge", () => {
  const { state } = sending(memo(synced(), "하나"), "t", "me.1");
  const got = run(state, { rev: "me.1", prev: "r1", trip: getTrip(state, "t") });
  assert.deepEqual(entryOf(got.state), { rev: "me.1", base: getTrip(state, "t") });
  assert.deepEqual([got.push, got.redraw], [null, false]);
});

test("undoing an edit whose upload was never confirmed stays undone", () => {
  const { state } = sending(memo(synced(), "하나"), "t", "me.1");
  const undone = memo(state, "");
  const sentTrip = getTrip(state, "t");
  const got = run(undone, { rev: "me.1", prev: "r1", trip: sentTrip });
  assert.equal(got.push.trip.days[D1].items[0].memo, "");
  const onTop = structuredClone(sentTrip);
  onTop.days[D1].items[0].time = "10:00";
  const after = run(undone, { rev: "r3", prev: "me.1", trip: onTop });
  assert.deepEqual(getTrip(after.state, "t").days[D1].items, [item("a", { time: "10:00" })]);
});

test("an upload that never arrived is still my own edit", () => {
  const { state } = sending(memo(synced(), "하나"), "t", "me.1");
  assert.equal(run(state, { rev: "r1", trip: trip("t") }).push.prev, "r1");
  const other = run(state, { rev: "r2", prev: "r1", trip: trip("t", [item("a", { time: "10:00" })]) });
  assert.deepEqual(getTrip(other.state, "t").days[D1].items, [item("a", { memo: "하나", time: "10:00" })]);
  assert.equal(entryOf(other.state).sent, undefined);
});

// ---- 끄기, 지우기 ----
test("switching off tells the store, and is finished when the store says so", () => {
  const off = unshare(synced(), "t");
  assert.deepEqual(run(off, { rev: "r1", trip: trip("t") }).push, { prev: "r1", gone: true });
  assert.deepEqual(run(off, null).push, { prev: null, gone: true });
  assert.deepEqual(run(off, { rev: "r5", unread: true }).push, { prev: "r5", gone: true });
  const done = run(off, { rev: "me.9", prev: "r1", gone: true });
  assert.deepEqual([entryOf(done.state), getTrip(done.state, "t").id, done.news], [undefined, "t", null]);
});

test("switching off keeps what the other phone wrote in the meantime", () => {
  const off = unshare(memo(synced(), "내 메모"), "t");
  const theirs = trip("t", [item("a", { time: "10:00" }), item("b")]);
  const got = run(off, { rev: "r2", trip: theirs });
  assert.deepEqual(getTrip(got.state, "t").days[D1].items, [item("a", { memo: "내 메모", time: "10:00" }), item("b")]);
  assert.deepEqual([got.push, got.redraw], [{ prev: "r2", gone: true }, true]);
  const again = run(got.state, { rev: "r2", trip: theirs });
  assert.deepEqual([again.state, again.push], [got.state, { prev: "r2", gone: true }]);
});

test("deleting on both phones wins over an edit made in the meantime", () => {
  const got = run(endTrip(synced(), "t"), { rev: "r2", trip: trip("t", [item("b")]) });
  assert.deepEqual([got.push, getTrip(got.state, "t"), got.redraw], [{ prev: "r2", gone: true }, undefined, false]);
});

test("switching on again right after switching off never loses the trip", () => {
  const again = share(unshare(memo(synced(), "내 메모"), "t"), "t");
  assert.equal(isShared(again, "t"), true);
  // 없앰 표시가 아직 안 들어갔다: 그대로 이어서 맞춘다(따로 남기는 여행을 만들지 않는다)
  const went = run(again, { rev: "r1", trip: trip("t") });
  assert.deepEqual([went.state.trips.length, went.push.prev, memoOf(went.state)], [1, "r1", "내 메모"]);
  // 없앰 표시가 뒤늦게 들어갔다: 내가 올린 것이므로 지우지 않고 다시 올린다
  for (const state of [again, went.state, run(share(unshare(synced(), "t"), "t"), { rev: "r1", trip: trip("t") }).state]) {
    const got = run(state, { rev: "me.7", prev: "r1", gone: true });
    assert.equal(getTrip(got.state, "t").id, "t");
    assert.equal(got.push.prev, "me.7");
  }
});

test("a trip this phone kept can be shared again after the other phone ended it", () => {
  const kept = run(memo(synced(), "못 올린 메모"), { rev: "r2", gone: true }).state;
  const got = run(share(kept, "t"), { rev: "r2", gone: true });
  assert.deepEqual([got.push.prev, got.push.trip.days[D1].items[0].memo], ["r2", "못 올린 메모"]);
});

test("a trip deleted only here stays away until it is ended everywhere", () => {
  const hidden = hideTrip(synced(), "t");
  idle(hidden, { rev: "r1", trip: trip("t") });
  idle(hidden, { rev: "r2", trip: trip("t", [item("b")]) });
  idle(hidden, null);
  const ended = run(hidden, { rev: "r3", gone: true });
  assert.equal(entryOf(ended.state), undefined);
  assert.equal(run(ended.state, { rev: "r4", trip: trip("t") }).news.kind, "added");
});

test("a shared trip whose copy went missing here is put back", () => {
  const got = run({ ...synced(), trips: [] }, { rev: "r1", trip: trip("t") });
  assert.deepEqual([got.state.trips, got.push], [[trip("t")], null]);
  assert.equal(entryOf(run({ ...synced(), trips: [] }, null).state), undefined);
  assert.equal(entryOf(run({ ...synced(), trips: [] }, { rev: "r2", gone: true }).state), undefined);
});

test("nothing is settled on a phone that is not connected", () => {
  idle({ ...emptyState(), trips: [trip("t")] }, { rev: "r1", trip: trip("t", []) });
});

// ---- 열어 둔 시트, 백업 ----
test("a sheet saves onto what the trip became while it was open", () => {
  const shown = trip("t", [item("a"), item("b")]);
  const now = { ...emptyState(), trips: [trip("t", [item("a", { memo: "상대 메모" }), item("b"), item("c")])] };
  const only = { trips: [shown] };
  const timed = overlay(now, shown, getTrip(updateItem(only, "t", D1, "a", { time: "09:00" }), "t"));
  assert.deepEqual(getTrip(timed, "t").days[D1].items, [item("a", { memo: "상대 메모", time: "09:00" }), item("b"), item("c")]);
  const added = overlay(now, shown, getTrip(addItem(only, "t", D1, { title: "새것" }).state, "t"));
  assert.deepEqual(getTrip(added, "t").days[D1].items.map((i) => i.title), ["a", "b", "새것", "c"]);
  const removed = overlay(now, shown, getTrip(deleteItem(only, "t", D1, "b"), "t"));
  assert.deepEqual(getTrip(removed, "t").days[D1].items.map((i) => i.id), ["a", "c"]);
});

test("a sheet saved after the trip went away brings it back as this phone's own", () => {
  const shown = trip("t");
  const got = overlay(phone([trip("u")]), shown, { ...shown, name: "고친 이름" });
  assert.deepEqual(got.trips.map((t) => t.name), ["여행 u", "고친 이름"]);
  assert.equal(isShared(got, "t"), false);
});

test("importing a backup keeps the shared trips and the connection, and replaces the rest", () => {
  const state = phone([trip("t"), trip("u"), trip("off")], { t: { rev: "r1", base: trip("t") }, off: { rev: "r2", base: trip("off"), end: true } });
  const file = { version: 2, lastTripId: "n", trips: [{ ...trip("t"), name: "파일의 옛것" }, trip("n")] };
  const got = keepShared(state, file);
  assert.deepEqual(got.trips.map((t) => t.name), ["여행 t", "여행 n"]);
  assert.deepEqual([got.sync, got.lastTripId], [state.sync, "n"]);
  const alone = { ...emptyState(), trips: [trip("u")] };
  assert.deepEqual(keepShared(alone, file), file);
});
