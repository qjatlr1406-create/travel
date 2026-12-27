// 두 폰이 따로 고친 같은 여행을 합치는 규칙(설계 '합치는 규칙')
import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeTrip, sameTrip, sameContent } from "../js/sync/merge.js";
import { updateItem, deleteItem, moveItemToDay, reorderItem, updateTrip, setNotice, addCheck, updateCheck } from "../js/store.js";
import { WISH } from "../js/items.js";

const D1 = "2027-04-03", D2 = "2027-04-04", D3 = "2027-04-05";
const OLD = "2027-01-01T00:00:00.000Z", NEW = "2027-03-01T00:00:00.000Z";

const item = (id, over = {}) => ({ id, time: "", title: id, category: "etc", memo: "", place: "", done: false, pin: null, ...over });
const pin = (placeId, over = {}) => ({
  provider: "google", placeId, name: `곳 ${placeId}`, lat: 34, lng: 135, fetchedAt: OLD, address: "", category: "", group: "etc", area: "", ...over,
});
const pinned = (id, placeId, over = {}) => item(id, { place: `곳 ${placeId}`, pin: pin(placeId, over) });
const dest = (placeId, over = {}) => ({ provider: "google", placeId, name: `도시 ${placeId}`, lat: 34, lng: 135, fetchedAt: OLD, ...over });
const check = (id, over = {}) => ({ id, text: id, done: false, group: "etc", ...over });

/** 3일짜리 여행. days는 날짜마다(WISH는 가고 싶은 곳) 일정 목록 */
const trip = (days = {}, over = {}) => ({
  id: "t", name: "오사카", start: D1, end: D3, region: "overseas", dest: null, checklist: [], wishes: days[WISH] ?? [],
  days: Object.fromEntries([D1, D2, D3].map((d) => [d, { notice: "", items: days[d] ?? [] }])),
  ...over,
});
/** 여행 하나만 담은 상태로 store.js 함수를 써서 고친다 */
const edit = (t, ...changes) => changes.reduce((s, fn) => fn(s), { trips: [t] }).trips[0];
const set = (date, id, fields) => (s) => updateItem(s, "t", date, id, fields);
const drop = (date, id) => (s) => deleteItem(s, "t", date, id);
const itemsOf = (t, date) => (date === WISH ? t.wishes : t.days[date].items);
const ids = (t, date) => itemsOf(t, date).map((i) => i.id);
const find = (t, date, id) => itemsOf(t, date).find((i) => i.id === id);

test("a side that did not change anything takes the other side as it is", () => {
  const base = trip({ [D1]: [item("a"), item("b")] });
  const other = edit(base, set(D1, "a", { memo: "새 메모" }), drop(D1, "b"));
  assert.deepEqual(mergeTrip(base, base, other), other);
  assert.deepEqual(mergeTrip(base, other, base), other);
});

test("merging does not change its arguments", () => {
  const base = trip({ [D1]: [item("a")], [D2]: [item("b")] }, { checklist: [check("c")] });
  const mine = edit(base, set(D1, "a", { memo: "내 메모" }));
  const theirs = edit(base, set(D1, "a", { time: "10:00" }));
  const before = JSON.stringify([base, mine, theirs]);
  mergeTrip(base, mine, theirs);
  assert.equal(JSON.stringify([base, mine, theirs]), before);
});

test("changes to different fields of the trip both survive, and mine wins on the same field", () => {
  const base = trip();
  const mine = { ...base, name: "봄 오사카" };
  const theirs = { ...base, dest: dest("KIX") };
  assert.deepEqual(mergeTrip(base, mine, theirs), { ...base, name: "봄 오사카", dest: dest("KIX") });
  assert.equal(mergeTrip(base, mine, { ...base, name: "오사카 여행" }).name, "봄 오사카");
});

test("start and end move together as one period", () => {
  const base = trip();
  const mine = edit(base, (s) => updateTrip(s, "t", { ...base, start: D2 }));
  const theirs = edit(base, (s) => updateTrip(s, "t", { ...base, end: "2027-04-07" }));
  const merged = mergeTrip(base, mine, theirs);
  assert.deepEqual([merged.start, merged.end], [D2, D3]);
  assert.deepEqual(Object.keys(merged.days), [D2, D3]);
});

test("a longer period from the other side brings its new days", () => {
  const base = trip({ [D1]: [item("a")] });
  const mine = edit(base, set(D1, "a", { memo: "메모" }));
  const longer = edit(base, (s) => updateTrip(s, "t", { ...base, end: "2027-04-06" }), (s) => setNotice(s, "t", "2027-04-06", "마지막 날"));
  const merged = mergeTrip(base, mine, longer);
  assert.equal(merged.end, "2027-04-06");
  assert.deepEqual(merged.days["2027-04-06"], { notice: "마지막 날", items: [] });
  assert.equal(find(merged, D1, "a").memo, "메모");
});

test("changes to different fields of the same item both survive", () => {
  const base = trip({ [D1]: [item("a", { memo: "처음", time: "09:00" })] });
  const mine = edit(base, set(D1, "a", { memo: "내 메모" }));
  const theirs = edit(base, set(D1, "a", { time: "10:30", done: true }));
  assert.deepEqual(find(mergeTrip(base, mine, theirs), D1, "a"), item("a", { memo: "내 메모", time: "10:30", done: true }));
});

test("the same field of the same item keeps mine", () => {
  const base = trip({ [D1]: [item("a", { memo: "처음" })] });
  const merged = mergeTrip(base, edit(base, set(D1, "a", { memo: "내 것" })), edit(base, set(D1, "a", { memo: "상대 것" })));
  assert.equal(find(merged, D1, "a").memo, "내 것");
});

test("place text and pin travel together", () => {
  const base = trip({ [D1]: [pinned("a", "P1")] });
  const mine = edit(base, set(D1, "a", { memo: "메모" }));
  const theirs = edit(base, set(D1, "a", { place: "글자로만", pin: null }));
  const got = find(mergeTrip(base, mine, theirs), D1, "a");
  assert.deepEqual([got.place, got.pin, got.memo], ["글자로만", null, "메모"]);
});

test("my 30-day refresh does not overwrite a place the other side changed", () => {
  const base = trip({ [D1]: [pinned("a", "P1")] });
  const refreshed = trip({ [D1]: [pinned("a", "P1", { fetchedAt: NEW, lat: 34.0001 })] });
  const theirs = trip({ [D1]: [pinned("a", "P2")] });
  assert.equal(find(mergeTrip(base, refreshed, theirs), D1, "a").pin.placeId, "P2");
  assert.equal(find(mergeTrip(base, theirs, refreshed), D1, "a").pin.placeId, "P2", "반대쪽에서 합쳐도 같다");
});

test("the same place keeps whichever side fetched it later", () => {
  const base = trip({ [D1]: [pinned("a", "P1")] }, { dest: dest("KIX") });
  const later = trip({ [D1]: [pinned("a", "P1", { fetchedAt: NEW, lat: 34.5 })] }, { dest: dest("KIX", { fetchedAt: NEW }) });
  const mid = trip({ [D1]: [pinned("a", "P1", { fetchedAt: "2027-02-01T00:00:00.000Z" })] }, { dest: dest("KIX", { fetchedAt: "2027-02-01T00:00:00.000Z" }) });
  for (const merged of [mergeTrip(base, later, mid), mergeTrip(base, mid, later)]) {
    assert.equal(find(merged, D1, "a").pin.fetchedAt, NEW);
    assert.equal(find(merged, D1, "a").pin.lat, 34.5);
    assert.equal(merged.dest.fetchedAt, NEW);
  }
});

test("my refresh of the destination does not overwrite a destination the other side changed", () => {
  const base = trip({}, { dest: dest("KIX") });
  const mine = trip({}, { dest: dest("KIX", { fetchedAt: NEW }) });
  assert.equal(mergeTrip(base, mine, trip({}, { dest: dest("KYT") })).dest.placeId, "KYT");
  assert.equal(mergeTrip(base, mine, trip({}, { dest: null })).dest, null);
});

test("a trip that becomes domestic loses its destination", () => {
  const base = trip({}, { dest: dest("KIX") });
  const mine = { ...base, dest: dest("KYT") };
  const theirs = { ...base, region: "domestic", dest: null };
  const merged = mergeTrip(base, mine, theirs);
  assert.deepEqual([merged.region, merged.dest], ["domestic", null]);
});

test("an item one side deleted goes away when the other left it alone or only refreshed its place", () => {
  const base = trip({ [D1]: [item("a"), pinned("b", "P1")] });
  const deleted = edit(base, drop(D1, "a"), drop(D1, "b"));
  const other = trip({ [D1]: [item("a"), pinned("b", "P1", { fetchedAt: NEW })] }, { name: "다른 이름" });
  assert.deepEqual(ids(mergeTrip(base, deleted, other), D1), []);
  assert.deepEqual(ids(mergeTrip(base, other, deleted), D1), []);
});

test("an item one side deleted and the other edited stays with the edit", () => {
  const base = trip({ [D1]: [item("a"), item("b")] });
  const deleted = edit(base, drop(D1, "a"));
  const edited = edit(base, set(D1, "a", { memo: "꼭 가기" }));
  for (const merged of [mergeTrip(base, deleted, edited), mergeTrip(base, edited, deleted)]) {
    assert.deepEqual(ids(merged, D1), ["a", "b"]);
    assert.equal(find(merged, D1, "a").memo, "꼭 가기");
  }
});

test("moving an item to another day counts as an edit against a delete, and merges with other edits", () => {
  const base = trip({ [D1]: [item("a"), item("b")], [D2]: [item("c")] });
  const moved = edit(base, (s) => moveItemToDay(s, "t", D1, "a", D2));
  const survived = mergeTrip(base, edit(base, drop(D1, "a")), moved);
  assert.deepEqual([ids(survived, D1), ids(survived, D2)], [["b"], ["c", "a"]]);
  const both = mergeTrip(base, edit(base, set(D1, "a", { memo: "메모" })), moved);
  assert.deepEqual([ids(both, D1), ids(both, D2)], [["b"], ["c", "a"]]);
  assert.equal(find(both, D2, "a").memo, "메모");
});

test("items both sides added are all there, in a settled order", () => {
  const base = trip({ [D1]: [item("a")] });
  const mine = trip({ [D1]: [item("front"), item("a"), item("m1"), item("m2")] });
  const theirs = trip({ [D1]: [item("a"), item("t1")] });
  assert.deepEqual(ids(mergeTrip(base, mine, theirs), D1), ["front", "a", "m1", "m2", "t1"]);
});

test("my new order stays and the other side's new item follows the item it was added after", () => {
  const base = trip({ [D1]: [item("a"), item("b"), item("c")] });
  const mine = edit(base, (s) => reorderItem(s, "t", D1, "c", 0));
  const theirs = trip({ [D1]: [item("a"), item("t1"), item("b"), item("c")] });
  assert.deepEqual(ids(mergeTrip(base, mine, theirs), D1), ["c", "a", "t1", "b"]);
});

test("the other side's new order is used when I only added or edited", () => {
  const base = trip({ [D1]: [item("a"), item("b"), item("c")] });
  const mine = trip({ [D1]: [item("a", { memo: "메모" }), item("b"), item("m1"), item("c")] });
  const theirs = edit(base, (s) => reorderItem(s, "t", D1, "a", 2));
  assert.deepEqual(ids(mergeTrip(base, mine, theirs), D1), ["b", "m1", "c", "a"]);
});

test("what I wrote on a day the other side cut off moves to the nearest day", () => {
  const base = trip({ [D2]: [item("b")], [D3]: [item("kept"), item("gone")] });
  const mine = edit(base, set(D3, "kept", { memo: "꼭" }), (s) => setNotice(s, "t", D3, "체크아웃 11시"));
  const theirs = edit(base, (s) => updateTrip(s, "t", { ...base, end: D2 }), (s) => setNotice(s, "t", D2, "일찍 자기"));
  for (const merged of [mergeTrip(base, mine, theirs), mergeTrip(base, theirs, mine)]) {
    assert.deepEqual(Object.keys(merged.days), [D1, D2]);
    assert.deepEqual(ids(merged, D2), ["b", "kept"]);
    assert.equal(merged.days[D2].notice, "일찍 자기\n체크아웃 11시");
  }
});

test("an item that a shorter period pushed to another day still goes away when the other side deleted it", () => {
  // 기간을 줄이면 밖에 있던 일정이 마지막 날로 밀린다. 사람이 고친 것이 아니므로 지운 쪽을 따른다
  const base = trip({ [D2]: [item("a")], [D3]: [item("b"), item("c")] });
  const deleted = edit(base, drop(D3, "b"));
  const pushed = { ...base, end: D2, days: { [D1]: base.days[D1], [D2]: { notice: "", items: [item("a"), item("b"), item("c", { memo: "고침" })] } } };
  for (const got of [mergeTrip(base, deleted, pushed), mergeTrip(base, pushed, deleted)]) assert.deepEqual(ids(got, D2), ["a", "c"]);
  // 밀려난 자리에서 사람이 고쳤거나 다른 날로 옮겼으면 남긴다
  const kept = edit(pushed, set(D2, "b", { memo: "여기서 고침" }));
  assert.deepEqual(ids(mergeTrip(base, deleted, kept), D2), ["a", "b", "c"]);
  const moved = edit(pushed, (s) => moveItemToDay(s, "t", D2, "b", D1));
  assert.deepEqual(ids(mergeTrip(base, deleted, moved), D1), ["b"]);
});

test("wishes merge by id like items: what both sides added, edited and deleted is kept", () => {
  const base = trip({ [WISH]: [item("a"), item("b"), item("c")] });
  const mine = { ...edit(base, set(WISH, "a", { memo: "내 메모" }), drop(WISH, "b")) };
  mine.wishes = [...mine.wishes, item("m1")];
  const theirs = edit(base, set(WISH, "a", { title: "상대 제목" }));
  theirs.wishes = [...theirs.wishes, item("t1")];
  for (const merged of [mergeTrip(base, mine, theirs), mergeTrip(base, theirs, mine)]) {
    assert.deepEqual(ids(merged, WISH).toSorted(), ["a", "c", "m1", "t1"]);
    assert.deepEqual([find(merged, WISH, "a").memo, find(merged, WISH, "a").title], ["내 메모", "상대 제목"]);
  }
});

test("giving a wish a day, or taking the day away, merges like moving to another day", () => {
  const base = trip({ [D1]: [item("d")], [WISH]: [item("a"), item("b")] });
  const dated = edit(base, (s) => moveItemToDay(s, "t", WISH, "a", D2), (s) => moveItemToDay(s, "t", D1, "d", WISH));
  const edited = edit(base, set(WISH, "a", { memo: "메모" }), set(D1, "d", { time: "10:00" }));
  for (const merged of [mergeTrip(base, dated, edited), mergeTrip(base, edited, dated)]) {
    assert.deepEqual([ids(merged, D1), ids(merged, D2), ids(merged, WISH)], [[], ["a"], ["b", "d"]]);
    assert.deepEqual([find(merged, D2, "a").memo, find(merged, WISH, "d").time], ["메모", "10:00"]);
  }
  // 옮긴 것은 지운 것을 이긴다
  const deleted = edit(base, drop(WISH, "a"), drop(D1, "d"));
  for (const merged of [mergeTrip(base, dated, deleted), mergeTrip(base, deleted, dated)]) {
    assert.deepEqual([ids(merged, D2), ids(merged, WISH)], [["a"], ["b", "d"]]);
  }
});

test("a change of the period never pushes a wish onto a day", () => {
  const base = trip({ [D1]: [item("d")], [D3]: [item("z")], [WISH]: [item("a"), item("b")] });
  const mine = edit(base, set(WISH, "a", { memo: "메모" }), drop(WISH, "b"), set(D3, "z", { memo: "메모" }));
  const theirs = edit(base, (s) => updateTrip(s, "t", { ...base, end: D2 }));
  for (const merged of [mergeTrip(base, mine, theirs), mergeTrip(base, theirs, mine)]) {
    assert.deepEqual([ids(merged, D1), ids(merged, D2), ids(merged, WISH)], [["d"], ["z"], ["a"]]);
  }
});

test("the wish list keeps the order one side changed", () => {
  const base = trip({ [WISH]: [item("a"), item("b"), item("c")] });
  const mine = edit(base, (s) => reorderItem(s, "t", WISH, "c", 0));
  const theirs = trip({ [WISH]: [item("a"), item("t1"), item("b"), item("c")] });
  assert.deepEqual(ids(mergeTrip(base, mine, theirs), WISH), ["c", "a", "t1", "b"]);
});

test("notices of different days both survive, and mine wins on the same day", () => {
  const base = trip();
  const mine = edit(base, (s) => setNotice(s, "t", D1, "내 안내"), (s) => setNotice(s, "t", D2, "둘 다 고침(나)"));
  const theirs = edit(base, (s) => setNotice(s, "t", D3, "상대 안내"), (s) => setNotice(s, "t", D2, "둘 다 고침(상대)"));
  const merged = mergeTrip(base, mine, theirs);
  assert.deepEqual([D1, D2, D3].map((d) => merged.days[d].notice), ["내 안내", "둘 다 고침(나)", "상대 안내"]);
});

test("checklists merge by field, addition and deletion", () => {
  const base = trip({}, { checklist: [check("여권"), check("우산"), check("충전기")] });
  const mine = edit(base, (s) => addCheck(s, "t", "선크림", "buy"));
  mine.checklist = mine.checklist.map((c) => (c.id === "여권" ? { ...c, done: true } : c)).filter((c) => c.id !== "우산");
  const theirs = edit(base, (s) => updateCheck(s, "t", "여권", { text: "여권 두 개", group: "etc" }), (s) => addCheck(s, "t", "멀미약", "buy"));
  const merged = mergeTrip(base, mine, theirs);
  assert.deepEqual(merged.checklist.map((c) => [c.text, c.done]), [["여권 두 개", true], ["충전기", false], ["선크림", false], ["멀미약", false]]);
});

test("fields this version does not know follow the same rule", () => {
  const base = { ...trip({ [D1]: [item("a", { color: "red" })] }), theme: "sea" };
  const mine = edit({ ...base, theme: "mountain" }, set(D1, "a", { memo: "메모" }));
  const theirs = { ...edit(base, set(D1, "a", { color: "blue" })), budget: 3 };
  const merged = mergeTrip(base, mine, theirs);
  assert.deepEqual([merged.theme, merged.budget, find(merged, D1, "a").color], ["mountain", 3, "blue"]);
});

test("sameTrip ignores only key order and undefined", () => {
  const a = trip({ [D1]: [item("a")] });
  const shuffled = JSON.parse(JSON.stringify(a));
  shuffled.days = Object.fromEntries(Object.entries(shuffled.days).reverse());
  assert.equal(sameTrip(a, { ...shuffled, extra: undefined }), true);
  assert.equal(sameTrip(a, edit(a, set(D1, "a", { done: true }))), false);
  assert.equal(sameTrip(trip({ [D1]: [item("a"), item("b")] }), trip({ [D1]: [item("b"), item("a")] })), false);
  assert.equal(sameTrip(a, null), false);
});

test("sameContent ignores item and check numbers and place refreshes, but not what the user wrote", () => {
  const a = trip({ [D1]: [pinned("a", "P1", { fetchedAt: OLD }), item("b", { place: "시장" })] }, { dest: dest("KIX"), checklist: [check("c", { text: "여권" })] });
  const copy = trip({ [D1]: [pinned("x", "P1", { fetchedAt: NEW, lat: 34.2 }), item("y", { title: "b", place: "시장" })] },
    { dest: dest("KIX", { fetchedAt: NEW }), checklist: [check("z", { text: "여권" })] });
  copy.days[D1].items[0].title = "a";
  assert.equal(sameContent(a, copy), true);
  assert.equal(sameContent(a, edit(copy, set(D1, "y", { place: "야시장" }))), false);
  assert.equal(sameContent(a, edit(copy, set(D1, "x", { done: true }))), false);
  assert.equal(sameContent(a, { ...copy, name: "교토" }), false);
  const wish = (id, over) => ({ wishes: [{ ...pinned(id, "P2", { fetchedAt: over?.fetchedAt ?? OLD }), title: "절", ...over?.item }] });
  assert.equal(sameContent({ ...a, ...wish("w") }, { ...copy, ...wish("v", { fetchedAt: NEW }) }), true);
  assert.equal(sameContent({ ...a, ...wish("w") }, copy), false);
  assert.equal(sameContent({ ...a, ...wish("w") }, { ...copy, ...wish("v", { item: { memo: "메모" } }) }), false);
});
