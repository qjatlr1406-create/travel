// 연결, 같이 보기 켜고 끄기, 저장소와 맞추는 규칙(설계 '맞추는 규칙' 표)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  connect, disconnect, isShared, sharedTrips, share, unshare, hideTrip, endTrip, settle, sending, accepted, overlay, keepShared,
} from "../js/sync/state.js";
import { emptyState, getTrip, updateItem, addItem, deleteItem } from "../js/store.js";

const D1 = "2027-04-03", D2 = "2027-04-04";
const item = (id, over = {}) => ({ id, time: "", title: id, category: "etc", memo: "", place: "", done: false, pin: null, ...over });
const trip = (id, items = [item("a")], over = {}) => ({
  id, name: `여행 ${id}`, start: D1, end: D2, region: "overseas", dest: null, checklist: [], wishes: [],
  days: { [D1]: { notice: "", items }, [D2]: { notice: "", items: [] } }, ...over,
});
/** 연결된 폰의 상태. entries는 여행 번호 → 맞춘 기록 */
const phone = (trips, entries = {}) => ({ ...connect({ ...emptyState(), trips }, "secret", "me"), sync: { secret: "secret", phone: "me", trips: entries } });
/** 저장소의 기록. 번호는 '<폰>.<몇 번째>.<아무 글자>'이고, from은 그 내용에 든 폰마다의 마지막 번호다 */
const wrote = (rev, trip, from = {}) => ({ rev, from: { ...from, [rev.split(".")[0]]: rev }, trip });
const ended = (rev, prev, from = { you: "you.1.a" }) => ({ rev, prev, gone: true, from });
/** 맞춘 뒤 올라갈 것: { prev, rev, trip, from }. 올릴 것이 없으면 null */
const up = (got) => {
  if (!got.push) return null;
  const { state: _state, ...sent } = sending(got.state, "t", "z");
  return { ...got.push, ...sent };
};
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
  assert.deepEqual(entryOf(state), { rev: null, base: null, from: {} });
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
  const state = { ...synced(), lastTripId: "t" };
  assert.deepEqual([isShared(unshare(state, "t"), "t"), getTrip(unshare(state, "t"), "t").id], [false, "t"]);
  assert.equal(entryOf(unshare(state, "t")).end, true);
  const deleted = endTrip(state, "t");
  assert.deepEqual([getTrip(deleted, "t"), entryOf(deleted).end, deleted.lastTripId], [undefined, true, null]);
  const hidden = hideTrip(state, "t");
  assert.deepEqual([getTrip(hidden, "t"), entryOf(hidden), hidden.lastTripId], [undefined, { hidden: true }, null]);
});

test("deleting a trip that was just switched off still removes it from the other phone", () => {
  const gone = hideTrip(unshare(synced(), "t"), "t"); // 끈 것이 아직 저장소에 안 갔다
  assert.deepEqual([getTrip(gone, "t"), run(gone, first()).push], [undefined, { prev: "you.1.a", gone: true, from: { you: "you.1.a" } }]);
});

test("a trip deleted only here does not come back by itself after it was taken back by link and deleted again", () => {
  const back = { ...hideTrip(synced(), "t"), trips: [trip("t")] };
  const again = hideTrip(back, "t");
  assert.deepEqual([getTrip(again, "t"), entryOf(again)], [undefined, { hidden: true }]);
  idle(again, first());
});

// ---- 처음 올리기와 처음 받기 ----
test("a trip just switched on is uploaded", () => {
  const state = share(phone([trip("t")]), "t");
  assert.deepEqual(up(run(state, null)), { prev: null, rev: "me.1.z", trip: trip("t"), from: { me: "me.1.z" } });
});

test("a trip the other phone shares is added here", () => {
  const got = run(phone([trip("u")]), wrote("you.1.a", trip("t")));
  assert.deepEqual(got.state.trips.map((t) => t.id), ["u", "t"]);
  assert.deepEqual(entryOf(got.state), { rev: "you.1.a", base: trip("t"), from: { you: "you.1.a" } });
  assert.deepEqual([got.push, got.news, got.redraw], [null, { kind: "added", name: "여행 t" }, true]);
});

test("the last synced copy is separate from the trip, so later edits are noticed", () => {
  const { state } = run(phone([]), wrote("you.1.a", trip("t")));
  const edited = memo(state, "고침");
  assert.equal(entryOf(edited).base.days[D1].items[0].memo, "");
  assert.equal(up(run(edited, wrote("you.1.a", trip("t")))).trip.days[D1].items[0].memo, "고침");
  const merged = run(memo(state, "고침"), wrote("you.2.b", trip("t", [item("a", { time: "10:00" })]))).state;
  assert.equal(entryOf(memo(merged, "또 고침")).base.days[D1].items[0].memo, "");
});

test("the same trip already here becomes one, with the other phone's item numbers", () => {
  const theirs = trip("t", [item("x", { title: "a" })]);
  for (const state of [phone([trip("t")]), share(phone([trip("t")]), "t")]) {
    const got = run(state, wrote("you.1.a", theirs));
    assert.deepEqual(got.state.trips, [theirs]);
    assert.deepEqual([got.push, got.news.kind], [null, "added"]);
  }
});

test("a different trip with the same number is kept aside as this phone's own", () => {
  const mine = trip("t", [item("a", { memo: "이 폰에서 적은 것" })]);
  const got = run(phone([mine, trip("u")]), wrote("you.1.a", trip("t")));
  const [shared, other, copy] = got.state.trips;
  assert.deepEqual([shared, other.id], [trip("t"), "u"]);
  assert.equal(copy.name, "여행 t (이 폰에 있던 것)");
  assert.notEqual(copy.id, "t");
  assert.equal(copy.days[D1].items[0].memo, "이 폰에서 적은 것");
  assert.equal(isShared(got.state, copy.id), false);
});

test("records about trips this phone does not have are ignored when they are gone or unreadable", () => {
  idle(phone([trip("u")]), null);
  idle(phone([trip("u")]), ended("you.0.b"));
  idle(phone([trip("u")]), { rev: "you.2.b", unread: true });
});

// ---- 같이 보는 중 ----
/** 상대가 처음 올린 것(you.1.a)과 맞춰 둔 폰 */
const synced = (base = trip("t")) => phone([structuredClone(base)], { t: { rev: "you.1.a", base, from: { you: "you.1.a" } } });
const first = (base = trip("t")) => wrote("you.1.a", base);

test("nothing happens when both sides are as they were", () => {
  idle(synced(), first());
});

test("my edit is uploaded on top of what I last saw", () => {
  const got = run(memo(synced(), "내 메모"), first());
  assert.deepEqual(up(got), { prev: "you.1.a", rev: "me.1.z", trip: trip("t", [item("a", { memo: "내 메모" })]), from: { you: "you.1.a", me: "me.1.z" } });
  assert.equal(got.redraw, false);
});

test("the other phone's edit appears here", () => {
  const theirs = trip("t", [item("a", { memo: "상대 메모" })]);
  const got = run(synced(), wrote("you.2.b", theirs));
  assert.deepEqual(getTrip(got.state, "t"), theirs);
  assert.deepEqual(entryOf(got.state), { rev: "you.2.b", base: theirs, from: { you: "you.2.b" } });
  assert.deepEqual([got.push, got.news, got.redraw], [null, null, true]);
});

test("edits on both sides are merged and uploaded", () => {
  const theirs = trip("t", [item("a", { time: "10:00" })]);
  const got = run(memo(synced(), "내 메모"), wrote("you.2.b", theirs));
  const both = item("a", { time: "10:00", memo: "내 메모" });
  assert.deepEqual(getTrip(got.state, "t").days[D1].items, [both]);
  assert.deepEqual([up(got).prev, up(got).trip.days[D1].items[0]], ["you.2.b", both]);
  assert.deepEqual(entryOf(got.state).base, theirs);
});

test("a trip missing from the store is uploaded again, never deleted here", () => {
  // 새로 고친 것이 없으면 from은 그대로다
  assert.deepEqual(up(run(synced(), null)), { prev: null, rev: "me.0.z", trip: trip("t"), from: { you: "you.1.a" } });
  assert.deepEqual(up(run(memo(synced(), "내 메모"), null)).from, { you: "you.1.a", me: "me.1.z" });
});

test("a record this version cannot read is left alone", () => {
  idle(memo(synced(), "내 메모"), { rev: "you.2.b", unread: true });
});

test("a trip the other phone ended goes away here", () => {
  const state = { ...synced(), lastTripId: "t" };
  const got = run(state, ended("you.0.b", "you.1.a"));
  assert.deepEqual([got.state.trips, entryOf(got.state), got.state.lastTripId], [[], undefined, null]);
  assert.deepEqual([got.push, got.news, got.redraw], [null, { kind: "removed", name: "여행 t" }, true]);
});

test("a trip ended by a phone that had not seen everything I have stays here", () => {
  // 저장소가 비워진 틈에, 내 고침을 못 본 폰이 없앰 표시를 올렸다
  const from = { you: "you.1.a", me: "me.1.x" };
  const state = phone([trip("t")], { t: { rev: "me.1.x", base: trip("t"), from } });
  const got = run(state, ended("you.0.b"));
  assert.deepEqual([getTrip(got.state, "t"), got.news, isShared(got.state, "t")], [trip("t"), { kind: "kept", name: "여행 t" }, false]);
  assert.equal(run(state, ended("you.0.b", "me.1.x", from)).news.kind, "removed");
});

test("a trip the other phone ended stays here if it has edits they never got", () => {
  const got = run(memo(synced(), "못 올린 메모"), ended("you.0.b", "you.1.a"));
  assert.equal(memoOf(got.state), "못 올린 메모");
  assert.equal(isShared(got.state, "t"), false);
  assert.deepEqual([got.push, got.news, got.redraw], [null, { kind: "kept", name: "여행 t" }, true]);
});

// ---- 올렸는데 대답을 못 받았을 때 ----
test("an upload is numbered after my last one, and a retry of the same content keeps its number", () => {
  const first = sending(memo(synced(), "하나"), "t", "x");
  assert.deepEqual([first.rev, first.from], ["me.1.x", { you: "you.1.a", me: "me.1.x" }]);
  assert.deepEqual([memoOf(first.state), first.trip], ["하나", getTrip(first.state, "t")]);
  const again = sending(first.state, "t", "y");
  assert.deepEqual([again.rev, again.state], ["me.1.x", first.state]);
  const second = sending(memo(first.state, "둘"), "t", "y");
  assert.equal(second.rev, "me.2.y", "대답을 못 받은 것도 들어갔을 수 있으니 번호를 다시 쓰지 않는다");
  const done = run(second.state, wrote("me.2.y", second.trip, second.from));
  assert.deepEqual(entryOf(done.state), { rev: "me.2.y", base: second.trip, from: second.from });
  assert.equal(sending(memo(done.state, "셋"), "t", "z").rev, "me.3.z");
});

test("an upload whose answer was lost is recognized even after I sent something newer", () => {
  // '저녁'을 더한 것이 들어갔는데 대답을 못 받았다. 곧 메모도 적어 올렸지만, 상대가 먼저 저녁에 '예약함'이라고 적었다
  const one = sending(addItem(synced(), "t", D1, { title: "저녁" }).state, "t", "x");
  const two = sending(memo(one.state, "내 메모"), "t", "y");
  const theirs = structuredClone(one.trip);
  theirs.days[D1].items[1].memo = "예약함";
  const got = run(two.state, wrote("you.2.b", theirs, one.from));
  assert.deepEqual(getTrip(got.state, "t").days[D1].items.map((i) => i.memo), ["내 메모", "예약함"]);
  assert.equal(got.push.prev, "you.2.b");
});

test("only the last few unanswered uploads are kept, so the phone does not fill up", () => {
  let state = synced();
  for (let i = 1; i <= 10; i++) state = sending(memo(state, `고침 ${i}`), "t", "x").state;
  assert.deepEqual(entryOf(state).sent.map((s) => s.rev), ["me.8.x", "me.9.x", "me.10.x"]);
});

test("an accepted upload becomes the last synced copy, whatever the user did meanwhile", () => {
  const { state, ...sent } = sending(memo(synced(), "하나"), "t", "x");
  const settled = { rev: "me.1.x", base: sent.trip, from: sent.from };
  assert.deepEqual(entryOf(accepted(state, "t", sent)), settled);
  const edited = accepted(memo(state, "둘"), "t", sent);
  assert.deepEqual([entryOf(edited), memoOf(edited)], [settled, "둘"]);
  assert.deepEqual(entryOf(accepted(unshare(state, "t"), "t", sent)), { ...settled, end: true });
  assert.deepEqual(entryOf(accepted(share(unshare(state, "t"), "t"), "t", sent)), settled);
  for (const other of [hideTrip(state, "t"), phone([trip("t")])]) assert.equal(accepted(other, "t", sent), other);
});

test("an accepted end mark finishes switching off or deleting, unless it was switched on again", () => {
  const mark = { rev: "me.0.z", gone: true, from: { you: "you.1.a" } };
  assert.deepEqual(entryOf(accepted(unshare(synced(), "t"), "t", mark)), { off: true, from: { you: "you.1.a" } });
  assert.equal(entryOf(accepted(endTrip(synced(), "t"), "t", mark)), undefined);
  const again = share(unshare(synced(), "t"), "t");
  assert.equal(accepted(again, "t", mark), again);
});

test("my own upload coming back is recognized without a merge", () => {
  const { state, trip: sent, from } = sending(memo(synced(), "하나"), "t", "x");
  const got = run(state, wrote("me.1.x", sent, from));
  assert.deepEqual(entryOf(got.state), { rev: "me.1.x", base: sent, from });
  assert.deepEqual([got.push, got.redraw], [null, false]);
});

test("undoing an edit whose upload was never confirmed stays undone", () => {
  const { state, from } = sending(memo(synced(), "하나"), "t", "x");
  const undone = memo(state, "");
  const sentTrip = getTrip(state, "t");
  const got = run(undone, wrote("me.1.x", sentTrip, from));
  assert.equal(up(got).trip.days[D1].items[0].memo, "");
  const onTop = structuredClone(sentTrip);
  onTop.days[D1].items[0].time = "10:00";
  const after = run(undone, wrote("you.2.b", onTop, from));
  assert.deepEqual(getTrip(after.state, "t").days[D1].items, [item("a", { time: "10:00" })]);
});

test("an upload whose answer was lost is recognized under later edits of the other phone", () => {
  // 일정을 더하자마자 앱을 닫았다. 올라가기는 했고, 그 사이 상대가 그 일정을 두 번 고쳤다
  const { state, from } = sending(addItem(synced(), "t", D1, { title: "저녁" }).state, "t", "x");
  const theirs = structuredClone(getTrip(state, "t"));
  Object.assign(theirs.days[D1].items[1], { memo: "예약함", time: "18:30" });
  const record = wrote("you.3.c", theirs, from);
  const got = run(state, record);
  assert.deepEqual(getTrip(got.state, "t"), theirs);
  assert.deepEqual([got.push, entryOf(got.state)], [null, { rev: "you.3.c", base: theirs, from: record.from }]);
});

test("a trip ended right after my upload went in goes away, even if I never heard that it went in", () => {
  const { state } = sending(memo(synced(), "하나"), "t", "x");
  assert.equal(run(state, ended("you.0.b", "me.1.x", { you: "you.1.a", me: "me.1.x" })).news.kind, "removed");
  assert.equal(run(state, ended("you.0.b", "you.1.a")).news.kind, "kept");
});

test("an upload that never arrived is still my own edit", () => {
  const { state } = sending(memo(synced(), "하나"), "t", "x");
  assert.equal(run(state, first()).push.prev, "you.1.a");
  const other = run(state, wrote("you.2.b", trip("t", [item("a", { time: "10:00" })])));
  assert.deepEqual(getTrip(other.state, "t").days[D1].items, [item("a", { memo: "하나", time: "10:00" })]);
  assert.equal(entryOf(other.state).sent, undefined);
});

// ---- 끄기, 지우기 ----
test("switching off tells the store, and is finished when the store says so", () => {
  const off = unshare(synced(), "t");
  const from = { you: "you.1.a" };
  assert.deepEqual(run(off, first()).push, { prev: "you.1.a", gone: true, from });
  assert.deepEqual(run(off, null).push, { prev: null, gone: true, from });
  assert.deepEqual(run(off, { rev: "you.5.e", unread: true }).push, { prev: "you.5.e", gone: true, from });
  const done = run(off, ended("me.0.z", "you.1.a"));
  assert.deepEqual([isShared(done.state, "t"), getTrip(done.state, "t").id, done.news, done.push], [false, "t", null, null]);
  idle(done.state, ended("me.0.z", "you.1.a"));
});

test("switching off keeps what the other phone wrote in the meantime", () => {
  const off = unshare(memo(synced(), "내 메모"), "t");
  const theirs = trip("t", [item("a", { time: "10:00" }), item("b")]);
  const got = run(off, wrote("you.2.b", theirs));
  assert.deepEqual(getTrip(got.state, "t").days[D1].items, [item("a", { memo: "내 메모", time: "10:00" }), item("b")]);
  const push = { prev: "you.2.b", gone: true, from: { you: "you.2.b" } };
  assert.deepEqual([got.push, got.redraw], [push, true]);
  const again = run(got.state, wrote("you.2.b", theirs));
  assert.deepEqual([again.state, again.push], [got.state, push]);
});

test("switching off never claims to have seen what it could not take in", () => {
  // 껐다가 다시 켜서 올리던 중에 또 껐다. 마지막으로 맞춘 내용(base)이 없어 상대가 새로 고친 것을 합칠 수 없다
  const resting = run(unshare(synced(), "t"), ended("me.0.z", "you.1.a")).state;
  const off = unshare(sending(share(resting, "t"), "t", "x").state, "t");
  const got = run(off, wrote("you.2.b", trip("t", [item("a"), item("b")])));
  assert.deepEqual(got.push, { prev: "you.2.b", gone: true, from: { you: "you.1.a" } });
  assert.deepEqual(getTrip(got.state, "t"), trip("t"));
});

test("deleting on both phones leaves the other phone what this one never saw", () => {
  const got = run(endTrip(synced(), "t"), wrote("you.2.b", trip("t", [item("a"), item("b")])));
  assert.deepEqual([got.push, getTrip(got.state, "t"), got.redraw], [{ prev: "you.2.b", gone: true, from: { you: "you.1.a" } }, undefined, false]);
  assert.equal(entryOf(run(got.state, ended("me.0.z", "you.1.a")).state), undefined);
});

test("switching on again right after switching off never loses the trip", () => {
  const again = share(unshare(memo(synced(), "내 메모"), "t"), "t");
  assert.equal(isShared(again, "t"), true);
  // 없앰 표시가 아직 안 들어갔다: 그대로 이어서 맞춘다(따로 남기는 여행을 만들지 않는다)
  const went = run(again, first());
  assert.deepEqual([went.state.trips.length, went.push.prev, memoOf(went.state)], [1, "you.1.a", "내 메모"]);
  // 없앰 표시가 뒤늦게 들어갔다: 내가 올린 것이므로 지우지 않고 다시 올린다
  for (const state of [again, went.state, run(share(unshare(synced(), "t"), "t"), first()).state]) {
    const got = run(state, ended("me.0.z", "you.1.a"));
    assert.equal(getTrip(got.state, "t").id, "t");
    assert.equal(got.push.prev, "me.0.z");
  }
});

test("switching off and on again still recognizes an upload whose answer was lost", () => {
  const { state, ...sent } = sending(addItem(synced(), "t", D1, { title: "저녁" }).state, "t", "x");
  const theirs = structuredClone(sent.trip);
  theirs.days[D1].items[1].memo = "예약함";
  const got = run(share(unshare(state, "t"), "t"), wrote("you.2.b", theirs, sent.from));
  assert.deepEqual(getTrip(got.state, "t"), theirs);
});

test("a trip this phone kept can be shared again after the other phone ended it", () => {
  const kept = run(memo(synced(), "못 올린 메모"), ended("you.0.b", "you.1.a")).state;
  const got = run(share(kept, "t"), ended("you.0.b", "you.1.a"));
  assert.deepEqual([up(got).prev, up(got).trip.days[D1].items[0].memo], ["you.0.b", "못 올린 메모"]);
});

test("a trip deleted only here stays away until it is ended everywhere", () => {
  const hidden = hideTrip(synced(), "t");
  idle(hidden, first());
  idle(hidden, wrote("you.2.b", trip("t", [item("b")])));
  idle(hidden, null);
  const over = run(hidden, ended("you.0.c", "you.2.b"));
  assert.equal(entryOf(over.state), undefined);
  assert.equal(run(over.state, wrote("you.3.d", trip("t"))).news.kind, "added");
});

test("a shared trip whose copy went missing here is put back", () => {
  const got = run({ ...synced(), trips: [] }, first());
  assert.deepEqual([got.state.trips, got.push], [[trip("t")], null]);
  idle(got.state, first());
  assert.equal(entryOf(run({ ...synced(), trips: [] }, null).state), undefined);
  assert.equal(entryOf(run({ ...synced(), trips: [] }, ended("you.0.b", "you.1.a")).state), undefined);
});

test("nothing is settled on a phone that is not connected", () => {
  idle({ ...emptyState(), trips: [trip("t")] }, first(trip("t", [])));
});

// ---- 이어진 여행인지, 갈라진 여행인지 ----
test("switching off, editing and switching on again carries on for a phone that was away", () => {
  // 이 폰(me)이 껐다가, 고치고, 다시 켰다
  const from = { you: "you.1.a", me: "me.4.q" };
  const shared = phone([trip("t")], { t: { rev: "me.4.q", base: trip("t"), from } });
  const off = run(unshare(shared, "t"), ended("me.0.z", "me.4.q")).state;
  const again = share(memo(off, "끈 동안 적음"), "t");
  assert.equal(run(again, ended("me.0.z", "me.4.q")).push.prev, "me.0.z");
  const sent = sending(again, "t", "r");
  assert.deepEqual([sent.rev, sent.from], ["me.5.r", { you: "you.1.a", me: "me.5.r" }]);

  // 그동안 닫혀 있던 상대 폰: 못 올린 고침이 있어도 하나로 합쳐진다
  const away = { ...phone([trip("t", [item("a", { time: "10:00" })])], { t: { rev: "me.4.q", base: trip("t"), from } }) };
  away.sync = { ...away.sync, phone: "you" };
  const got = run(away, wrote(sent.rev, sent.trip, sent.from));
  assert.deepEqual(got.state.trips.map((t) => t.name), ["여행 t"]);
  assert.deepEqual(getTrip(got.state, "t").days[D1].items, [item("a", { memo: "끈 동안 적음", time: "10:00" })]);
});

test("a copy that lacks edits I already had is never merged as if they were deleted", () => {
  // 저장소에 세 번째 폰이 옛날에 갈라진 여행을 올렸다: 내가 아는 상대의 두 번째 고침이 들어 있지 않다
  const base = trip("t", [item("a"), item("b")]);
  const known = { you: "you.2.b", me: "me.1.x" };
  const older = trip("t", [item("a")]);
  const records = [wrote("third.1.k", older), wrote("third.1.k", older, { you: "you.1.a", me: "me.1.x" })];
  const shared = phone([structuredClone(base)], { t: { rev: "you.2.b", base, from: known } });
  for (const record of records) {
    for (const [what, state] of [["같이 보는 중", shared], ["방금 다시 켬", share(unshare(shared, "t"), "t")]]) {
      const got = run(state, record);
      const [now, copy] = got.state.trips;
      assert.deepEqual(now, older, what);
      assert.deepEqual([copy.name, copy.days[D1].items.map((i) => i.id), isShared(got.state, copy.id)], ["여행 t (이 폰에 있던 것)", ["a", "b"], false], what);
      assert.deepEqual([got.push, entryOf(got.state)], [null, { rev: "third.1.k", base: older, from: record.from }], what);
    }
    const same = run(phone([structuredClone(older)], { t: { rev: "you.2.b", base: older, from: known } }), record);
    assert.equal(same.state.trips.length, 1, "내용이 같으면 하나로 둔다");
    // 끄는 중이면 합치지 않고 끈다. 없앰 표시에 내가 아는 것만 적으므로, 더 아는 폰에서는 지워지지 않는다
    const off = run(unshare(shared, "t"), record);
    assert.deepEqual([off.push, getTrip(off.state, "t"), off.redraw], [{ prev: "third.1.k", gone: true, from: known }, base, false]);
  }
});

test("an older copy in the store gets my newer one on top, without a second trip", () => {
  // 저장소가 비워진 뒤 뒤처져 있던 폰이 옛것을 먼저 올렸다: 새로 고친 것은 없어서 번호는 0번째, from도 옛것이다
  const base = trip("t", [item("a"), item("b")]);
  const known = { you: "you.2.b", me: "me.1.x" };
  const old = { rev: "you.0.k", from: { you: "you.1.a" }, trip: trip("t") };
  const state = phone([structuredClone(base)], { t: { rev: "you.2.b", base, from: known } });
  const got = run(state, old);
  assert.deepEqual([got.state, up(got)], [state, { prev: "you.0.k", rev: "me.0.z", trip: base, from: known }]);
  const edited = run(memo(state, "내 메모"), old);
  assert.deepEqual([edited.state.trips.length, up(edited).from], [1, { ...known, me: "me.2.z" }]);
  // 껐다가 다시 켠 폰: 마지막으로 맞춘 내용은 없어도, 저장소에 모르는 것이 없으면 내 것을 올린다
  const off = run(unshare(state, "t"), ended("me.0.z", "you.2.b", known)).state;
  const again = run(share(memo(off, "끈 동안 적음"), "t"), old);
  assert.deepEqual([again.state.trips.length, up(again).prev, up(again).from], [1, "you.0.k", { ...known, me: "me.2.z" }]);
});

test("a trip that was switched off is forgotten once it is deleted here", () => {
  const off = run(unshare(synced(), "t"), ended("me.0.z", "you.1.a")).state;
  assert.deepEqual(entryOf(off), { off: true, from: { you: "you.1.a" } });
  assert.equal(entryOf(run({ ...off, trips: [] }, ended("me.0.z", "you.1.a")).state), undefined);
  assert.equal(run(off, wrote("you.2.b", trip("t"), { you: "you.1.a" })).news.kind, "added", "상대가 다시 켜면 새로 받는다");
  assert.deepEqual(entryOf(unshare(share(off, "t"), "t")), { off: true, from: { you: "you.1.a" } });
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
  const state = phone([trip("t"), trip("u"), trip("off")], { t: { rev: "you.1.a", base: trip("t") }, off: { rev: "you.2.b", base: trip("off"), end: true } });
  const file = { version: 2, lastTripId: "n", trips: [{ ...trip("t"), name: "파일의 옛것" }, trip("n")] };
  const got = keepShared(state, file);
  assert.deepEqual(got.trips.map((t) => t.name), ["여행 t", "여행 n"]);
  assert.deepEqual([got.sync, got.lastTripId], [state.sync, "n"]);
  const alone = { ...emptyState(), trips: [trip("u")] };
  assert.deepEqual(keepShared(alone, file), file);
});
