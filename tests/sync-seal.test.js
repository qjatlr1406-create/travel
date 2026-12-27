// 여행을 암호로 잠그고 열기, 두 폰을 잇는 연결 링크
import { test } from "node:test";
import assert from "node:assert/strict";
import { newSecret, newPhone, newTag, openRoom, joinLink, joinMessage, findJoin } from "../js/sync/seal.js";
import { makeRev } from "../js/sync/state.js";
import { emptyState, createTrip, addItem, addCheck, getTrip } from "../js/store.js";

const BASE = "https://qjatlr1406-create.github.io/travel/";

function sampleTrip() {
  let { state, trip } = createTrip(emptyState(), { name: "오사카 🌸", start: "2027-04-03", end: "2027-04-05" });
  state = addItem(state, trip.id, "2027-04-03", { title: "이치란", category: "food", memo: "현금만" }).state;
  state = addCheck(state, trip.id, "여권", "pack");
  return getTrip(state, trip.id);
}

test("a sealed trip opens again with the same secret", async () => {
  const secret = newSecret();
  const trip = sampleTrip();
  const mine = await openRoom(secret), theirs = await openRoom(secret);
  assert.equal(mine.room, theirs.room);
  const content = { trip, from: { phoneA: "phoneA.1", phoneB: "phoneB.7" } };
  assert.deepEqual(await theirs.open(trip.id, await mine.seal(trip.id, content)), content);
});

test("the mark of an ended trip is sealed like a trip", async () => {
  const { seal, open } = await openRoom(newSecret());
  const mark = { gone: true, from: { phoneA: "phoneA.1.x" } };
  const body = await seal("t", mark);
  assert.deepEqual(await open("t", body), mark);
  assert.equal(await open("u", body), null, "다른 여행 자리에 옮기면 열리지 않는다");
});

test("what is stored shows neither the trip nor the secret", async () => {
  const secret = newSecret();
  const trip = sampleTrip();
  const { room, seal } = await openRoom(secret);
  const body = await seal(trip.id, { trip, from: {} });
  assert.match(room, /^[0-9a-f]{32}$/);
  const secretHex = Buffer.from(secret, "base64url").toString("hex");
  assert.ok(!room.includes(secretHex) && room !== secretHex);
  const bytes = Buffer.from(body.slice(2), "base64url").toString("latin1");
  for (const word of ["오사카", "이치란", "2027-04-03", "days"]) assert.ok(!bytes.includes(Buffer.from(word).toString("latin1")), word);
  assert.notEqual(body, await seal(trip.id, { trip, from: {} }), "같은 내용도 잠글 때마다 다르다");
});

test("another secret, another trip number or a changed body does not open", async () => {
  const trip = sampleTrip();
  const { seal, open } = await openRoom(newSecret());
  const body = await seal(trip.id, { trip, from: {} });
  const other = await openRoom(newSecret());
  assert.equal(await other.open(trip.id, body), null);
  assert.equal(await open("other-trip", body), null);
  const at = Math.floor(body.length / 2);
  assert.equal(await open(trip.id, body.slice(0, at) + (body[at] === "A" ? "B" : "A") + body.slice(at + 1)), null);
  for (const bad of ["", "1.", "1.abc", "1.!!!", undefined, 3]) assert.equal(await open(trip.id, bad), null, String(bad));
});

test("a newer format, or something that is not a trip this version knows, does not open", async () => {
  const trip = sampleTrip();
  const { seal, open } = await openRoom(newSecret());
  const body = await seal(trip.id, { trip, from: {} });
  assert.equal(await open(trip.id, body.replace(/^1\./, "2.")), null);
  for (const odd of [{ ...trip, start: "2027-04-31" }, { ...trip, id: "someone-else" }, null]) {
    assert.equal(await open(trip.id, await seal(trip.id, { trip: odd, from: {} })), null);
  }
  assert.equal(await open(trip.id, await seal(trip.id, null)), null);
});

test("a domestic trip from a phone on v8 opens like any other trip", async () => {
  const trip = sampleTrip();
  const { seal, open } = await openRoom(newSecret());
  const body = await seal(trip.id, { trip: { ...trip, region: "domestic" }, from: {} });
  assert.deepEqual(await open(trip.id, body), { trip, from: {} });
});

test("secrets and numbers are random and fit where they are used", () => {
  assert.match(newSecret(), /^[A-Za-z0-9_-]{22}$/);
  assert.notEqual(newSecret(), newSecret());
  const phone = newPhone();
  assert.match(phone, /^[A-Za-z0-9_-]{16}$/);
  const rev = makeRev(phone, 99_999, newTag());
  assert.ok(rev.startsWith(`${phone}.99999.`) && rev.length <= 40, rev); // 40자: 저장소 규칙
  assert.notEqual(newTag(), newTag());
});

test("the connection message carries the secret in a link", () => {
  const secret = newSecret();
  const message = joinMessage(joinLink(BASE, secret));
  const [first, how, link] = message.split("\n");
  assert.equal(first, "[루트온] 여행을 같이 보려면 이 링크로 폰을 연결해 주세요.");
  assert.equal(how, "연결하는 법: 링크를 눌러 안내를 따라 주세요. 다른 사람에게는 보내지 마세요.");
  assert.equal(link, `${BASE}#/j/1.${secret}`);
  assert.deepEqual(findJoin(message), { secret });
  assert.deepEqual(findJoin(`${message}\n고마워~`), { secret });
  assert.deepEqual(findJoin(`#/j/1.${secret}`), { secret });
});

test("findJoin tells a cut, damaged or newer link apart, and ignores other text", () => {
  const link = joinLink(BASE, "abcdefghijklmnopqrstuv");
  assert.deepEqual(findJoin(link.slice(0, -1)), { error: "cut" });
  assert.deepEqual(findJoin(`${BASE}#/j/`), { error: "cut" });
  assert.deepEqual(findJoin(`${link}x`), { error: "bad" });
  assert.deepEqual(findJoin(link.replace("#/j/1.", "#/j/2.")), { error: "newer" });
  assert.equal(findJoin("안녕하세요"), null);
  assert.equal(findJoin(undefined), null);
});

test("findJoin knows the trip links that versions up to v8 sent", () => {
  const old = `${BASE}#/r/1.12.AAAAAAAAAAAA`;
  assert.deepEqual(findJoin(old), { error: "old" });
  assert.deepEqual(findJoin(`[루트온] '강릉' 일정을 보냈어요.\n${old}`), { error: "old" });
  assert.deepEqual(findJoin(`${old}\n${BASE}#/j/1.abcdefghijklmnopqrstuv`), { secret: "abcdefghijklmnopqrstuv" }, "연결 링크도 있으면 그것을 쓴다");
});
