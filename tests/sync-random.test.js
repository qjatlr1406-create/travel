// 무작위 시험: 폰 2~3대가 마구 고치고, 인터넷이 끊기고, 앱이 꺼졌다 켜진다. 끝에는 모두 같아야 하고 잃은 것이 없어야 한다.
// 같은 씨앗이면 같은 순서로 일어난다. 실패하면 그 씨앗만 다시 돌린다: SEED=17 node --test tests/sync-random.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { createWorld, ROOM } from "./sync-world.js";
import { share, unshare, endTrip, hideTrip, isShared, sharedTrips } from "../js/sync/state.js";
import * as store from "../js/store.js";
import { WISH, itemLists } from "../js/items.js";

const DAYS = ["2027-04-03", "2027-04-04", "2027-04-05"];
const SEEDS = process.env.SEED ? [Number(process.env.SEED)] : Array.from({ length: 300 }, (_, i) => i + 1);

/** 씨앗에서 나오는 0~1 사이 수(mulberry32) */
function dice(seed) {
  let a = seed * 0x9e3779b9;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  const roll = { next, below: (n) => Math.floor(next() * n), chance: (p) => next() < p, of: (list) => list[Math.floor(next() * list.length)] };
  return roll;
}

const item = (id) => ({ id, time: "", title: id, category: "etc", memo: "", place: "", done: false, pin: null });
const makeTrip = (id) => ({
  id, name: id, start: DAYS[0], end: DAYS[2], region: "overseas", dest: null,
  checklist: ["c1", "c2"].map((c) => ({ id: `${id}-${c}`, text: c, done: false, group: "etc" })),
  days: { [DAYS[0]]: { notice: "", items: ["a", "b"].map((i) => item(`${id}-${i}`)) }, [DAYS[1]]: { notice: "", items: [item(`${id}-c`)] }, [DAYS[2]]: { notice: "", items: [] } },
  wishes: [item(`${id}-w`)],
});
const itemsOf = (trip) => itemLists(trip).flatMap(([date, items]) => items.map((i) => ({ date, item: i })));
/** 일정을 넣거나 옮길 곳: 날짜 하나, 또는 가고 싶은 곳 */
const placesOf = (trip) => [...Object.keys(trip.days), WISH];

/** 폰들과 인터넷. 소식이 늦고(가끔 3초), 요청이나 대답이 가끔 사라진다 */
function setUp(roll, makeTrips) {
  const world = createWorld();
  const phones = Array.from({ length: 2 + roll.below(2) }, (_, i) => world.createPhone(`phone${i}`, makeTrips(i)));
  for (const { net } of phones) {
    net.delay = () => (roll.chance(0.05) ? 3000 : 20 + roll.below(200));
    net.loseRequest = () => roll.chance(0.05);
    net.loseReply = () => roll.chance(0.05);
    net.think = () => (roll.chance(0.1) ? roll.below(300) : 0);
  }
  return { world, phones };
}

/** 인터넷과 앱에 생기는 일 하나 */
function disturb(roll, world, phone) {
  const what = roll.next();
  if (what < 0.5) phone.setOnline(!phone.net.up, { silent: roll.chance(0.4) });
  else if (what < 0.75 && phone.client) {
    phone.client.sleep();
    world.at(roll.below(20_000), () => phone.client?.wake());
  } else if (phone.client) {
    phone.kill();
    world.at(4000 + roll.below(20_000), () => phone.client || phone.open());
  }
}

/** 모두 켜고 연결한 채로 둔다 */
async function calmDown(world, phones) {
  for (const phone of phones) {
    Object.assign(phone.net, { delay: () => 50, loseRequest: () => false, loseReply: () => false, think: () => 0 });
    if (!phone.client) phone.open();
    if (!phone.net.up) phone.setOnline(true);
    phone.client.wake();
  }
  await world.run(300_000);
}

/** 끝난 뒤 늘 맞아야 하는 것: 폰마다 같이 보는 여행이 저장소와 똑같고, 할 일이 남아 있지 않다 */
function checkSettled(seed, world, phones) {
  const records = Object.fromEntries(Object.entries(world.db.read(`rooms/${ROOM}/trips`).value ?? {})
    .map(([id, { rev, body }]) => [id, { rev, ...JSON.parse(body.slice(2)) }]));
  for (const phone of phones) {
    const where = `씨앗 ${seed}, ${phone.name}`;
    assert.deepEqual(phone.errors, [], where);
    assert.equal(phone.client.status().kind, "ok", where);
    for (const [id, record] of Object.entries(records)) {
      const entry = phone.state.sync.trips[id];
      if (record.gone) assert.ok(!entry || entry.off, `${where}: 없앤 여행 ${id}을 아직 붙들고 있다`);
      else if (!entry?.hidden) {
        const { trip, from } = record;
        assert.deepEqual(store.getTrip(phone.state, id), trip, `${where}: ${id}가 저장소와 다르다`);
        const { sent: _sent, ...settled } = entry; // 못 간 올리기의 흔적은 다음에 올릴 때까지 남아 있어도 된다
        assert.deepEqual(settled, { rev: record.rev, base: trip, from }, `${where}: ${id} 기록`);
      }
    }
    for (const [id, entry] of Object.entries(phone.state.sync.trips)) assert.ok(entry.off || entry.hidden || records[id]?.trip, `${where}: 저장소에 없는 여행 ${id}`);
  }
}

test("random edits from every phone meet, and nothing nobody deleted is lost", async () => {
  for (const seed of SEEDS) {
    const roll = dice(seed);
    const { world, phones } = setUp(roll, (i) => (i === 0 ? [makeTrip("t")] : []));
    for (const phone of phones) phone.open();
    phones[0].edit((s) => share(s, "t"));
    await world.run(20_000);

    const withPeriod = seed % 4 === 0; // 기간을 바꾸는 씨앗에서는 어느 날에 있는지는 보지 않는다
    const wiped = seed % 5 === 0; // 저장소가 도중에 비워지는 씨앗. 여행이 갈라질 수 있어서, 어느 폰 어느 여행에든 남아 있는지 본다
    const editors = phones.length;
    const wrote = new Map(); // 번호 → 칸마다 마지막으로 쓴 값. 칸마다 쓰는 폰이 하나씩이라 끝에는 그 값이어야 한다
    const known = new Set(itemsOf(makeTrip("t")).map(({ item: i }) => i.id));
    const checks = new Set(["t-c1", "t-c2"]);
    const deleted = new Set(), touched = new Map();
    const trip = { };
    const note = (id, fields) => wrote.set(id, { ...wrote.get(id), ...fields });
    let n = 0;

    const edit = (who) => {
      const phone = phones[who];
      const now = store.getTrip(phone.state, "t");
      if (!now) return;
      const spots = itemsOf(now);
      const spot = roll.of(spots);
      const value = `${who}-${++n}`;
      const change = (fn) => phone.edit(fn);
      const touch = (id) => touched.set(id, (touched.get(id) ?? new Set()).add(who));
      const what = roll.below(100);
      if (what < 15) {
        const date = roll.of(placesOf(now));
        let made;
        change((s) => {
          const done = store.addItem(s, "t", date, { title: value });
          made = done.item.id;
          return done.state;
        });
        known.add(made);
        note(made, { title: value, wish: date === WISH, ...(!withPeriod && { date }) });
      } else if (what < 50 && spot) {
        // 0번 폰은 메모와 날짜, 1번 폰은 시간과 완료, 마지막 폰은 제목
        const id = spot.item.id;
        touch(id);
        if (who === 0 && roll.chance(0.4)) {
          const to = roll.of(placesOf(now));
          change((s) => store.moveItemToDay(s, "t", spot.date, id, to));
          note(id, { wish: to === WISH, ...(!withPeriod && { date: to }) });
        } else if (who === 0) {
          change((s) => store.updateItem(s, "t", spot.date, id, { memo: value }));
          note(id, { memo: value });
        } else if (who === 1 && roll.chance(0.4)) {
          change((s) => store.toggleDone(s, "t", spot.date, id));
          note(id, { done: !spot.item.done });
        } else if (who === 1) {
          change((s) => store.updateItem(s, "t", spot.date, id, { time: value }));
          note(id, { time: value });
        }
        if (who === editors - 1 && roll.chance(0.5)) {
          const at = itemsOf(store.getTrip(phone.state, "t")).find((x) => x.item.id === id);
          change((s) => store.updateItem(s, "t", at.date, id, { title: value }));
          note(id, { title: value });
        }
      } else if (what < 58 && spot) {
        deleted.add(spot.item.id);
        deleted[spot.item.id] = who;
        change((s) => store.deleteItem(s, "t", spot.date, spot.item.id));
      } else if (what < 72 && spot) {
        change((s) => store.reorderItem(s, "t", spot.date, spot.item.id, roll.below(5)));
      } else if (what < 80) {
        change((s) => store.addCheck(s, "t", value, roll.of(store.CHECK_GROUPS)));
        checks.add(value);
      } else if (what < 88 && now.checklist.length) {
        const check = roll.of(now.checklist);
        change((s) => store.toggleCheck(s, "t", check.id));
      } else if (who === 0 && what < 92) {
        change((s) => store.updateTrip(s, "t", { ...now, name: value }));
        trip.name = value;
      } else if (who === 0 && withPeriod && what < 96) {
        // 기간을 줄이면 없어지는 날의 일정은 먼저 옮겨 둔다(그대로 두면 사람이 지운 것이 된다)
        const end = (trip.end = roll.of(DAYS));
        const outside = spots.filter((x) => x.date !== WISH && x.date > end);
        for (const x of outside) touch(x.item.id);
        change((s) => store.updateTrip(outside.reduce((next, x) => store.moveItemToDay(next, "t", x.date, x.item.id, end), s), "t", { ...now, end }));
      } else if (who === 1 && !withPeriod) {
        change((s) => store.setNotice(s, "t", DAYS[1], value));
        trip.notice = value;
      }
    };

    for (let step = 0; step < 80; step++) {
      const who = roll.below(phones.length);
      if (wiped && roll.chance(0.05)) world.db.write(`rooms/${ROOM}`, null);
      else if (roll.chance(0.12)) disturb(roll, world, phones[who]);
      else if (phones[who].client) edit(who);
      await world.run(roll.chance(0.1) ? roll.below(40_000) : roll.below(700));
    }
    await calmDown(world, phones);

    checkSettled(seed, world, phones);
    if (wiped) {
      checkNothingLost(seed, phones, [...known].filter((id) => !deleted.has(id)), wrote, checks);
      continue;
    }
    const last = store.getTrip(phones[0].state, "t");
    const found = new Map(itemsOf(last).map((x) => [x.item.id, x]));
    assert.equal(found.size, itemsOf(last).length, `씨앗 ${seed}: 같은 일정이 두 번 있다`);
    for (const phone of phones) assert.equal(phone.state.trips.length, 1, `씨앗 ${seed}: 여행이 갈라졌다`);
    for (const id of known) {
      const { date, wish, ...fields } = wrote.get(id) ?? {};
      if (deleted.has(id)) {
        // 다른 폰이 건드린 적이 없는 일정은 지운 대로 없어진다.
        // 기간을 줄였다가 도로 늘리는 사이 저절로 밀려난 일정은 사람이 옮긴 것과 구별할 수 없어서 남는다
        const others = [...(touched.get(id) ?? [])].filter((p) => p !== deleted[id]);
        if (!others.length && !withPeriod) assert.ok(!found.has(id), `씨앗 ${seed}: 지운 ${id}이 되살아났다`);
        continue;
      }
      assert.ok(found.has(id), `씨앗 ${seed}: 아무도 지우지 않은 ${id}이 없어졌다`);
      const now = found.get(id);
      for (const [key, value] of Object.entries(fields)) assert.equal(now.item[key], value, `씨앗 ${seed}: ${id}의 ${key}`);
      if (date) assert.equal(now.date, date, `씨앗 ${seed}: ${id}의 날짜`);
      if (wish !== undefined) assert.equal(now.date === WISH, wish, `씨앗 ${seed}: ${id}이 가고 싶은 곳에 있어야 하는지`);
    }
    const texts = new Set(last.checklist.flatMap((c) => [c.id, c.text]));
    for (const check of checks) assert.ok(texts.has(check), `씨앗 ${seed}: 체크리스트 ${check}이 없어졌다`);
    if (trip.name) assert.equal(last.name, trip.name, `씨앗 ${seed}: 여행 이름`);
    if (trip.end) assert.equal(last.end, trip.end, `씨앗 ${seed}: 종료일`);
    if (trip.notice) assert.equal(last.days[DAYS[1]].notice, trip.notice, `씨앗 ${seed}: 안내`);
  }
});

/** 갈라져서 따로 남은 여행까지 모두 뒤져, 일정과 마지막으로 쓴 값이 어딘가에는 있는지 */
function checkNothingLost(seed, phones, ids, wrote, checks) {
  const trips = phones.flatMap((p) => p.state.trips);
  const items = trips.flatMap((t) => itemsOf(t).map((x) => x.item));
  for (const id of ids) {
    const copies = items.filter((x) => x.id === id);
    assert.ok(copies.length, `씨앗 ${seed}: 아무도 지우지 않은 ${id}이 없어졌다`);
    // 켰다 끈 완료 표시는 보지 않는다: 대답을 못 받은 채 저장소가 비워지면, 되돌린 것인지 처음 그대로인지 알 수 없다
    const { date: _date, wish: _wish, done: _done, ...fields } = wrote.get(id) ?? {};
    for (const [key, value] of Object.entries(fields)) assert.ok(copies.some((x) => x[key] === value), `씨앗 ${seed}: ${id}의 ${key}(${value})`);
  }
  const texts = new Set(trips.flatMap((t) => t.checklist.flatMap((c) => [c.id, c.text])));
  for (const check of checks) assert.ok(texts.has(check), `씨앗 ${seed}: 체크리스트 ${check}이 없어졌다`);
}

test("random switching, deleting and hiding settles everywhere, and switching alone loses nothing", async () => {
  for (const seed of SEEDS) {
    const roll = dice(seed + 10_000);
    const { world, phones } = setUp(roll, (i) => [makeTrip(`t${i}`)]);
    for (const phone of phones) phone.open();
    const removed = new Set(); // 누가 여행을 지울 때 거기 있던 일정. 없어져도 된다
    const gentle = seed % 2 === 0; // 켜고 끄기만 하는 씨앗
    const made = new Map(phones.flatMap((_, i) => itemsOf(makeTrip(`t${i}`)).map(({ item: x }) => [x.id, `t${i}`])));
    let n = 0;

    for (let step = 0; step < 60; step++) {
      const phone = roll.of(phones);
      const what = roll.next();
      if (seed % 4 === 0 && roll.chance(0.03)) world.db.write(`rooms/${ROOM}`, null);
      else if (what < 0.15) disturb(roll, world, phone);
      else if (phone.client) {
        const shared = sharedTrips(phone.state).map((t) => t.id);
        const local = phone.state.trips.map((t) => t.id).filter((id) => !isShared(phone.state, id));
        const id = roll.of(shared);
        if (what < 0.35 && local.length) phone.edit((s) => share(s, roll.of(local)));
        else if (what < 0.5 && id) phone.edit((s) => unshare(s, id));
        else if (what < 0.56 && !gentle && phone.state.trips.length) {
          const target = roll.of(phone.state.trips); // 같이 보지 않거나 끄는 중인 여행도
          for (const { item: gone } of itemsOf(target)) removed.add(gone.id);
          phone.edit((s) => (isShared(s, target.id) && roll.chance(0.5) ? endTrip : hideTrip)(s, target.id));
        } else if (id) {
          const date = roll.of([...DAYS, WISH]);
          phone.edit((s) => {
            const done = store.addItem(s, id, date, { title: `${++n}` });
            made.set(done.item.id, id);
            return done.state;
          });
        }
      }
      await world.run(roll.chance(0.1) ? roll.below(40_000) : roll.below(900));
    }
    await calmDown(world, phones);

    checkSettled(seed, world, phones);
    const left = new Set(phones.flatMap((p) => p.state.trips.flatMap((t) => itemsOf(t).map((x) => x.item.id))));
    for (const [id, tripId] of made) if (!removed.has(id)) assert.ok(left.has(id), `씨앗 ${seed}: ${tripId}의 ${id}이 없어졌다`);
  }
});
