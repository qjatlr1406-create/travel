// 저장소와 주고받기: 폰 두 대가 가짜 저장소를 두고 실제 client.js로 맞춘다
import { test } from "node:test";
import assert from "node:assert/strict";
import { createWorld, plainKeys, ROOM } from "./sync-world.js";
import { phonesIn } from "../js/sync/client.js";
import { share, unshare, endTrip, disconnect, isShared, sending } from "../js/sync/state.js";
import { getTrip, updateItem, addItem, updateTrip } from "../js/store.js";

const D1 = "2027-04-03", D2 = "2027-04-04";
const item = (id, over = {}) => ({ id, time: "", title: id, category: "etc", memo: "", place: "", done: false, pin: null, ...over });
const trip = (id, items = [item("a")]) => ({
  id, name: `여행 ${id}`, start: D1, end: D2, region: "overseas", dest: null, checklist: [], wishes: [],
  days: { [D1]: { notice: "", items }, [D2]: { notice: "", items: [] } },
});
const set = (fields, id = "t") => (state) => updateItem(state, id, D1, "a", fields);
const read = (phone, id = "t") => getTrip(phone.state, id)?.days[D1].items.find((i) => i.id === "a");
const puts = (world, id = "t") => world.db.log.filter((w) => w.path.includes(`/trips/${id}`));
const accepted = (world, id = "t") => puts(world, id).filter((w) => w.ok);
const status = (phone) => phone.client.status().kind;
/** 저장소에 지금 있는 여행 내용 */
const stored = (world, id = "t") => {
  const record = world.db.read(`rooms/${ROOM}/trips/${id}`).value;
  if (!record) return null;
  const content = JSON.parse(record.body.slice(2));
  return content.trip ?? content;
};

/** 여행 t를 같이 보고 있는 두 폰 */
async function pair() {
  const world = createWorld();
  const a = world.createPhone("phoneA", [trip("t"), trip("mine")]).open();
  const b = world.createPhone("phoneB").open();
  a.edit((s) => share(s, "t"));
  await world.run(3000);
  return { world, a, b };
}

test("a shared trip appears on the other phone, and other trips never leave this one", async () => {
  const { world, a, b } = await pair();
  assert.deepEqual(b.state.trips, [trip("t")]);
  assert.equal(isShared(b.state, "t"), true);
  assert.deepEqual(b.news, [{ kind: "added", name: "여행 t" }]);
  assert.ok(!JSON.stringify(world.db.log).includes("mine"), "켜지 않은 여행은 번호도 이름도 올리지 않는다");
  assert.deepEqual([a.client.status(), b.client.status()], [{ kind: "ok", others: true }, { kind: "ok", others: true }]);
  assert.deepEqual(a.news, []);
});

test("edits go both ways while both phones are open, within a second", async () => {
  const { world, a, b } = await pair();
  a.edit(set({ memo: "A가 적음" }));
  await world.run(1000);
  assert.equal(read(b).memo, "A가 적음");
  b.edit(set({ time: "10:00" }));
  await world.run(1000);
  assert.deepEqual(read(a), item("a", { memo: "A가 적음", time: "10:00" }));
  assert.deepEqual(a.state.trips.find((t) => t.id === "t"), b.state.trips[0]);
  assert.equal(a.redraws, 1, "내가 고친 것이 올라갔다고 화면을 다시 그리지 않는다");
});

test("quick edits go up together", async () => {
  const { world, a, b } = await pair();
  const before = accepted(world).length;
  for (const memo of ["하", "하나", "하나 둘"]) {
    a.edit(set({ memo }));
    await world.run(50);
  }
  await world.run(2000);
  assert.equal(accepted(world).length - before, 1);
  assert.equal(read(b).memo, "하나 둘");
});

test("edits made at the same moment are both kept", async () => {
  const { world, a, b } = await pair();
  a.edit(set({ memo: "A" }));
  b.edit(set({ time: "10:00" }));
  await world.run(3000);
  assert.ok(puts(world).some((w) => !w.ok), "한쪽은 거절됐다가 합친 뒤 다시 올린다");
  for (const phone of [a, b]) assert.deepEqual(read(phone), item("a", { memo: "A", time: "10:00" }));
  assert.deepEqual([status(a), status(b)], ["ok", "ok"]);
});

test("an answer that comes late does not bring back what the other phone changed after it", async () => {
  const { world, a, b } = await pair();
  const seen = [];
  let slow = false;
  a.net.delay = () => (slow ? 4000 : 50);
  a.edit(set({ memo: "A" }));
  await world.run(340); // 올리기가 저장소로 떠났다. 대답은 4초 뒤에 온다
  slow = true;
  await world.run(60);
  slow = false;
  await world.run(600);
  b.edit(set({ memo: "B가 다시 고침" }));
  for (let i = 0; i < 60; i++) {
    await world.run(100);
    seen.push(read(a).memo);
  }
  const first = seen.indexOf("B가 다시 고침");
  assert.ok(first >= 0, `A가 받지 못함: ${[...new Set(seen)]}`);
  assert.deepEqual([...new Set(seen.slice(first))], ["B가 다시 고침"], "한 번 바뀐 것이 되돌아가지 않는다");
  assert.equal(read(b).memo, "B가 다시 고침");
});

test("slow news of my own uploads does not bring an older version back", async () => {
  const { world, a, b } = await pair();
  a.net.delay = (what) => (what === "소식" ? 5000 : 50);
  const seen = [];
  for (let i = 0; i < 120; i++) {
    if (i === 0) a.edit(set({ memo: "하나" }));
    if (i === 10) a.edit(set({ memo: "둘" })); // '하나'가 올라간 뒤. 메아리 둘은 아직 오는 중이다
    await world.run(100);
    if (seen.at(-1) !== read(a).memo) seen.push(read(a).memo);
  }
  assert.deepEqual([seen, read(b).memo], [["하나", "둘"], "둘"]);
});

test("edits made without internet are merged when it comes back", async () => {
  const { world, a, b } = await pair();
  a.setOnline(false);
  a.edit(set({ memo: "비행기에서" }));
  b.edit(set({ time: "10:00" }));
  await world.run(120_000);
  assert.equal(status(a), "offline");
  assert.deepEqual([read(a), read(b)], [item("a", { memo: "비행기에서" }), item("a", { time: "10:00" })]);
  a.setOnline(true);
  await world.run(3000);
  for (const phone of [a, b]) assert.deepEqual(read(phone), item("a", { memo: "비행기에서", time: "10:00" }));
  assert.equal(status(a), "ok");
});

test("a store that does not answer is reported, retried with longer waits, and recovers by itself", async () => {
  const { world, a, b } = await pair();
  a.net.broken = true;
  for (const source of a.sources) source.cut();
  a.edit(set({ memo: "못 올림" }));
  await world.run(10_000);
  assert.equal(status(a), "error");
  const before = a.requests.length + a.opens;
  await world.run(300_000);
  const tries = a.requests.length + a.opens - before;
  assert.ok(tries >= 3 && tries < 15, `5분 동안 ${tries}번`);
  assert.equal(read(a).memo, "못 올림");
  a.net.broken = false;
  await world.run(70_000);
  assert.deepEqual([status(a), read(b).memo], ["ok", "못 올림"]);
});

test("a connection that went quiet is opened again after a minute", async () => {
  const { world, a, b } = await pair();
  for (const source of a.sources) source.cut(true);
  b.edit(set({ memo: "B" }));
  await world.run(30_000);
  assert.equal(read(a).memo, "");
  await world.run(40_000);
  assert.equal(read(a).memo, "B");
});

test("an upload that is accepted but never heard back means the connection is dead", async () => {
  const { world, a, b } = await pair();
  for (const source of a.sources) source.cut(true); // 와이파이에서 LTE로 바뀌었을 때처럼, 올리기는 되는데 소식만 안 온다
  a.edit(set({ memo: "하나" }));
  await world.run(1000);
  a.edit(set({ memo: "둘" }));
  await world.run(15_000);
  assert.deepEqual([read(b).memo, status(a)], ["둘", "ok"]);
});

test("a store that never answers is reported as an error", async () => {
  const { world, a } = await pair();
  a.net.delay = () => 10_000_000;
  a.client.wake({ again: true });
  await world.run(60_000);
  assert.equal(status(a), "error");
});

test("a trip the store keeps refusing does not stop the others or hammer the store", async () => {
  const { world, a, b } = await pair();
  a.edit((s) => share(s, "mine"));
  await world.run(2000);
  a.edit((s) => updateItem(s, "t", D1, "a", { memo: "가".repeat(300_001) }));
  await world.run(2000);
  const tries = puts(world).filter((w) => !w.ok).length;
  a.edit((s) => updateItem(s, "mine", D1, "a", { memo: "다른 여행" }));
  await world.run(60_000);
  assert.equal(read(b, "mine").memo, "다른 여행");
  assert.equal(status(a), "error");
  assert.ok(tries >= 1 && puts(world).filter((w) => !w.ok).length <= tries + 3);
  a.edit(set({ memo: "짧게" }));
  await world.run(3000);
  assert.deepEqual([read(b).memo, status(a)], ["짧게", "ok"]);
});

test("going to the background sends the rest at once and stops listening", async () => {
  const { world, a, b } = await pair();
  a.edit(set({ memo: "나가기 직전" }));
  a.client.sleep();
  await world.run(200);
  const last = a.requests.at(-1);
  assert.deepEqual([last.method, last.keepalive, a.sources.size], ["PUT", true, 0]);
  await world.run(500);
  assert.equal(read(b).memo, "나가기 직전");
  b.edit(set({ time: "10:00" }));
  await world.run(60_000);
  assert.equal(read(a).time, "");
  a.client.wake();
  await world.run(1000);
  assert.equal(read(a).time, "10:00");
});

test("an app closed before the answer came keeps the other phone's later edits", async () => {
  const { world, a, b } = await pair();
  a.edit((s) => addItem(s, "t", D1, { title: "저녁" }).state);
  await world.run(330);
  a.kill();
  await world.run(2000);
  const dinner = () => getTrip(b.state, "t").days[D1].items.find((i) => i.title === "저녁");
  const fix = (fields) => (s) => updateItem(s, "t", D1, dinner().id, fields);
  b.edit(fix({ memo: "예약함" }));
  await world.run(1000);
  b.edit(fix({ time: "18:30" }));
  await world.run(1000);
  a.open();
  await world.run(2000);
  assert.deepEqual([dinner().memo, dinner().time], ["예약함", "18:30"]);
  assert.deepEqual(getTrip(a.state, "t"), getTrip(b.state, "t"));
});

test("switching off removes the trip from the other phone and leaves it here", async () => {
  const { world, a, b } = await pair();
  b.edit((s) => unshare(s, "t"));
  await world.run(2000);
  assert.equal(getTrip(a.state, "t"), undefined);
  assert.deepEqual(a.news, [{ kind: "removed", name: "여행 t" }]);
  assert.deepEqual([getTrip(b.state, "t").id, isShared(b.state, "t"), b.state.sync.trips.t.off], ["t", false, true]);
  assert.equal(stored(world).gone, true);
});

test("switching off and leaving the app at once does not bring the shared trip back", async () => {
  const { world, a, b } = await pair();
  a.net.delay = (what) => (what === "소식" ? 3000 : 50);
  a.edit((s) => unshare(s, "t"));
  await world.run(450); // 저장소는 받았다고 했는데 그 소식은 아직 오는 중이다
  a.client.sleep();
  await world.run(2000);
  assert.deepEqual([a.state.trips.map((t) => t.id), isShared(a.state, "t"), a.news, b.state.trips], [["t", "mine"], false, [], []]);
});

test("switching off and on again in a moment keeps the trip on both phones", async () => {
  const { world, a, b } = await pair();
  for (const wait of [0, 100, 320, 380, 450]) {
    a.edit((s) => unshare(s, "t"));
    await world.run(wait);
    a.edit((s) => share(s, "t"));
    await world.run(4000);
    for (const phone of [a, b]) assert.equal(isShared(phone.state, "t"), true, `${wait}ms, ${phone.name}`);
    assert.equal(b.state.trips.length, 1);
  }
});

test("one phone switching off while the other switches on, for two trips at once, comes to rest", async () => {
  // 여행 t는 A가 끄고 B가 켜며, 여행 u는 그 반대다. 서로의 소식이 엇갈려도 끝없이 주고받지 않아야 한다
  const world = createWorld();
  const phones = [["phoneA", "t", "u"], ["phoneB", "u", "t"]].map(([name, off, on]) => {
    const phone = world.createPhone(name, [trip("t"), trip("u")]);
    phone.edit((s) => unshare(sending(share(s, off), off, "x").state, off));
    phone.edit((s) => share(s, on));
    return phone.open();
  });
  await world.run(20_000);
  const before = world.db.log.length;
  await world.run(20_000);
  assert.equal(world.db.log.length, before, "더 주고받을 것이 없다");
  for (const phone of phones) assert.equal(status(phone), "ok");
});

test("on a very slow connection (roaming) the first news is given more time with each try", async () => {
  const { world, a, b } = await pair();
  b.kill();
  a.edit(set({ memo: "로밍" }));
  b.net.delay = (what) => (what === "소식" ? 40_000 : 50); // 방에 있는 것을 다 받는 데 40초
  b.open();
  await world.run(120_000);
  assert.deepEqual([read(b).memo, status(b)], ["로밍", "ok"]);
  // 아예 응답이 없는 연결은 그래도 끊고 다시 한다
  b.net.delay = (what) => (what === "소식" ? 10 ** 9 : 50);
  const before = b.opens;
  b.client.wake({ again: true });
  await world.run(600_000);
  assert.ok(b.opens - before >= 5, `${b.opens - before}번`);
});

test("deleting on both phones", async () => {
  const { world, a, b } = await pair();
  a.edit((s) => endTrip(s, "t"));
  await world.run(2000);
  assert.deepEqual([a.state.trips.map((t) => t.id), b.state.trips, a.state.sync.trips], [["mine"], [], {}]);
});

test("deleting on both phones while offline does not take what the other phone added since", async () => {
  const { world, a, b } = await pair();
  a.setOnline(false);
  a.edit((s) => endTrip(s, "t"));
  b.edit((s) => addItem(s, "t", D1, { title: "호텔 예약" }).state);
  await world.run(60_000);
  a.setOnline(true);
  await world.run(5000);
  assert.deepEqual([a.state.trips.map((t) => t.id), a.state.sync.trips], [["mine"], {}]);
  assert.deepEqual(getTrip(b.state, "t").days[D1].items.map((i) => i.title), ["a", "호텔 예약"]);
  assert.equal(isShared(b.state, "t"), false);
  assert.deepEqual(b.news.at(-1), { kind: "kept", name: "여행 t" });
});

test("an emptied store gets the trips back and deletes nothing", async () => {
  const { world, a, b } = await pair();
  a.edit(set({ memo: "마지막" }));
  await world.run(2000);
  world.db.write(`rooms/${ROOM}`, null);
  await world.run(3000);
  for (const phone of [a, b]) assert.equal(read(phone).memo, "마지막");
  assert.equal(stored(world).days[D1].items[0].memo, "마지막");
  assert.deepEqual(Object.keys(world.db.read(`rooms/${ROOM}/phones`).value).sort(), ["phoneA", "phoneB"]);
});

test("a trip uploaded again to an emptied store is heard, even if its first answer was lost", async () => {
  const { world, a, b } = await pair();
  a.edit((s) => share(s, "mine"));
  await world.run(330);
  a.net.loseReply = () => true; // 올라갔는데 대답을 못 받았고, 곧 저장소가 비워졌다
  await world.run(100);
  world.db.write(`rooms/${ROOM}`, null);
  a.net.loseReply = () => false;
  await world.run(10_000);
  assert.equal(stored(world, "mine")?.id, "mine");
  for (const phone of [a, b]) assert.deepEqual([isShared(phone.state, "mine"), status(phone)], [true, "ok"], phone.name);
});

test("a record written by a newer version is left alone and the user is told to update", async () => {
  const { world, a } = await pair();
  const now = world.db.read(`rooms/${ROOM}/trips/t`).value.rev;
  assert.equal(world.db.write(`rooms/${ROOM}/trips/t`, { rev: "new.1", prev: now, body: "2.다른 모양" }), true);
  await world.run(1000);
  a.edit(set({ memo: "내 고침" }));
  await world.run(5000);
  assert.equal(status(a), "update");
  assert.equal(world.db.read(`rooms/${ROOM}/trips/t`).value.rev, "new.1");
  assert.equal(read(a).memo, "내 고침");
});

test("leaving takes this phone out, and the last one clears the room", async () => {
  const { world, a, b } = await pair();
  const leave = (phone) => {
    const { client } = phone;
    phone.edit(disconnect);
    return client.leave();
  };
  const gone = leave(a);
  await world.run(2000);
  await gone;
  assert.deepEqual(world.db.read(`rooms/${ROOM}/phones`).value, { phoneB: true });
  assert.deepEqual([a.state.trips.map((t) => t.id), a.sources.size], [["t", "mine"], 0]);
  assert.deepEqual(b.client.status(), { kind: "ok", others: false });
  const last = leave(b);
  await world.run(2000);
  await last;
  assert.equal(world.db.read(`rooms/${ROOM}`).value, null);
  assert.equal(b.state.trips.length, 1);
});

test("a phone that connects and goes straight to another app is already in the room", async () => {
  // [연결 링크 보내기]를 누르면 공유 창에서 바로 카톡으로 넘어간다. 그때 방이 없으면 받은 쪽이 연결할 수 없다
  const world = createWorld();
  const a = world.createPhone("phoneA").open();
  a.net.delay = (what) => (what === "소식" || what === "듣기" ? 5000 : 50);
  a.client.enter();
  a.client.sleep();
  await world.run(1000);
  assert.deepEqual(world.db.read(`rooms/${ROOM}/phones`).value, { phoneA: true });
  assert.equal(a.requests[0].keepalive, true, "앱을 나가도 브라우저가 끝까지 보낸다");
});

test("connecting without internet is not an error, and is finished later", async () => {
  const world = createWorld();
  const a = world.createPhone("phoneA").open();
  a.net.up = false;
  a.client.enter();
  await world.run(1000);
  assert.deepEqual(a.errors, []);
  a.setOnline(true);
  await world.run(3000);
  assert.deepEqual(world.db.read(`rooms/${ROOM}/phones`).value, { phoneA: true });
});

test("phonesIn tells which phones are in a room, and fails if the store could not be asked", async () => {
  const { world } = await pair();
  const fetch = async (url) => {
    const { ok, value } = world.db.read(new URL(url).pathname.replace(/\.json$/, ""));
    return { ok, status: ok ? 200 : 401, json: async () => value };
  };
  assert.deepEqual((await phonesIn("https://db.example", plainKeys.room, fetch)).sort(), ["phoneA", "phoneB"]);
  assert.deepEqual(await phonesIn("https://db.example", "f".repeat(32), fetch), []);
  await assert.rejects(phonesIn("https://db.example", "x", fetch));
  await assert.rejects(phonesIn("https://db.example", ROOM, async () => { throw new TypeError("offline"); }));
});

test("a changed period and an item added on the cut day end up the same on both phones", async () => {
  const { world, a, b } = await pair();
  a.setOnline(false);
  a.edit((s) => addItem(s, "t", D2, { title: "둘째 날 아침" }).state);
  b.edit((s) => updateTrip(s, "t", { ...getTrip(s, "t"), end: D1 }));
  await world.run(2000);
  a.setOnline(true);
  await world.run(3000);
  assert.deepEqual(getTrip(a.state, "t"), getTrip(b.state, "t"));
  assert.deepEqual(getTrip(a.state, "t").days[D1].items.map((i) => i.title), ["a", "둘째 날 아침"]);
});

test("one trip the store cannot take does not stop the others", async () => {
  const { world, a, b } = await pair();
  a.edit((s) => share({ ...s, trips: [trip("a.b"), ...s.trips] }, "a.b")); // 저장소 주소에 쓸 수 없는 번호
  await world.run(2000);
  a.edit((s) => share(s, "mine"));
  await world.run(5000);
  assert.deepEqual(b.state.trips.map((t) => t.id), ["t", "mine"]);
  assert.equal(status(a), "error");
});

test("a room emptied in the middle of an upload still gets this phone back", async () => {
  const { world, a } = await pair();
  a.net.delay = (what) => (what === "PUT 대답" ? 1000 : 50);
  a.edit(set({ memo: "올리는 중" }));
  await world.run(500);
  world.db.write(`rooms/${ROOM}`, null);
  await world.run(6000);
  assert.equal(stored(world).days[D1].items[0].memo, "올리는 중");
  assert.equal(world.db.read(`rooms/${ROOM}/phones/phoneA`).value, true);
});

test("an answer read before reconnecting does not undo what the new connection said", async () => {
  const { world, a, b } = await pair();
  a.net.delay = (what) => (what === "GET 대답" ? 4000 : 50);
  b.edit(set({ time: "10:00" }));
  a.edit(set({ memo: "A" }));
  await world.run(600); // A는 거절돼서 다시 읽었고, 그 대답이 4초 뒤에 온다
  b.edit(set({ time: "11:00" }));
  await world.run(900);
  a.client.wake({ again: true });
  await world.run(8000);
  for (const phone of [a, b]) assert.deepEqual(read(phone), item("a", { memo: "A", time: "11:00" }));
  assert.deepEqual([status(a), status(b)], ["ok", "ok"]);
});

test("a mistake in the app is reported, not taken for a lost connection", async () => {
  const { world, a, b } = await pair();
  a.net.broken = true;
  a.edit(set({ memo: "하나" }));
  await world.run(3000);
  assert.deepEqual(a.errors, [], "저장소가 답하지 않는 것은 앱의 잘못이 아니다");
  a.net.broken = false;
  await world.run(10_000);
  b.net.crash = new TypeError("앱이 틀렸다");
  a.edit(set({ memo: "둘" }));
  await world.run(3000);
  assert.equal(b.errors[0], b.net.crash);
});

test("one dropped connection is not reported as a broken store", async () => {
  const { world, a, b } = await pair();
  a.edit(set({ memo: "A" }));
  await world.run(330);
  let lost = 0;
  a.net.loseReply = () => ++lost === 1; // 올린 대답도, 듣던 연결도 함께 끊겼다
  for (const source of a.sources) source.cut();
  await world.run(3000);
  assert.equal(lost > 0, true);
  assert.deepEqual([a.statuses.includes("error"), status(a), read(b).memo], [false, "ok", "A"]);
});

test("leaving in the middle of an upload leaves nothing behind", async () => {
  const world = createWorld();
  const a = world.createPhone("phoneA", [trip("t")]).open();
  await world.run(2000);
  a.net.delay = (what) => (what === "PUT" ? 2000 : 50);
  a.edit((s) => share(s, "t"));
  await world.run(400); // 첫 올리기가 가는 중이다
  const { client } = a;
  a.edit(disconnect);
  const left = client.leave();
  await world.run(20_000);
  await left;
  assert.equal(world.db.read(`rooms/${ROOM}`).value, null);
});

test("news that comes while the previous record is being opened is not waited for again", async () => {
  const { world, a, b } = await pair();
  a.net.think = () => 1000;
  b.edit(set({ title: "하나" }));
  await world.run(420); // A가 '하나'를 여는 중이다. 다 열기 전에 '둘'의 소식이 온다
  b.edit(set({ title: "둘" }));
  a.edit(set({ memo: "A" }));
  await world.run(6000);
  for (const phone of [a, b]) assert.deepEqual([read(phone).title, read(phone).memo, status(phone)], ["둘", "A", "ok"], phone.name);
});

test("news that is several steps behind never brings an older version back", async () => {
  const { world, a, b } = await pair();
  // A의 실시간 소식만 3초 늦다. 그 사이 B가 두 번 고치고, A의 올리기는 거절된다
  a.net.delay = (what) => (what === "소식" ? 3000 : 50);
  b.edit(set({ memo: "하나" }));
  await world.run(1000);
  b.edit(set({ memo: "둘" }));
  await world.run(1000);
  a.edit(set({ time: "10:00" }));
  const seen = [];
  for (let i = 0; i < 100; i++) {
    await world.run(100);
    if (seen.at(-1) !== read(a).memo) seen.push(read(a).memo);
  }
  assert.ok(!seen.some((memo, i) => i > 0 && seen.indexOf(memo) < i), `되돌아간 적이 있다: ${seen}`);
  for (const phone of [a, b]) assert.deepEqual(read(phone), item("a", { memo: "둘", time: "10:00" }));
  assert.deepEqual([status(a), status(b)], ["ok", "ok"]);
});
