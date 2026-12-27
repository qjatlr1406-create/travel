// 진짜 저장소(또는 구글 공식 시험용 저장소)에서 규칙과 실시간 받기를 확인한다. 끝나면 시험용 방을 지운다.
// 사용: node e2e/real-sync.cjs https://<이름>.asia-southeast1.firebasedatabase.app
//       node e2e/real-sync.cjs http://travel.localhost:9000   (공식 시험용 저장소)
// 앱 화면(localhost:8123)과 다른 주소를 부르므로, 폰 브라우저가 하는 것과 같은 조건이다.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const http = require("node:http");

const DB = (process.argv[2] || "").replace(/\/+$/, "");
if (!/^https?:\/\//.test(DB)) {
  console.error("저장소 주소를 적어 주세요. 예: node e2e/real-sync.cjs https://이름.asia-southeast1.firebasedatabase.app");
  process.exit(1);
}

const TARGET_MS = 5000; // 한쪽에서 저장한 뒤 다른 쪽에 도착할 때까지

(async () => {
  // 앱이 있는 주소를 흉내 내는 빈 화면
  const site = http.createServer((_req, res) => {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end("<!doctype html><title>시험</title>");
  });
  await new Promise((resolve) => site.listen(0, resolve));
  const browser = await chromium.launch();
  const room = crypto.randomBytes(16).toString("hex");
  let failed = false;
  const check = async (name, fn) => {
    try {
      const note = await fn();
      console.log(`PASS ${name}${note ? ` (${note})` : ""}`);
    } catch (e) {
      failed = true;
      console.log(`FAIL ${name}: ${e.message.split("\n").slice(0, 3).join(" | ")}`);
    }
  };
  try {
    const page = await (await browser.newContext()).newPage();
    await page.goto(`http://localhost:${site.address().port}/`);
    /** 화면 안에서 저장소를 부른다(다른 주소라 브라우저의 CORS 검사를 거친다) */
    const call = (method, path, body) => page.evaluate(async ([url, m, b]) => {
      const res = await fetch(url, { method: m, ...(b !== undefined && { body: JSON.stringify(b) }) });
      return { status: res.status, body: await res.json().catch(() => null) };
    }, [`${DB}/${path}.json`, method, body]);
    const trip = `rooms/${room}/trips/t1`;

    await check("방 목록은 볼 수 없다", async () => {
      assert.equal((await call("GET", "")).status, 401);
      assert.equal((await call("GET", "rooms")).status, 401);
      assert.equal((await call("GET", "rooms/short")).status, 401);
    });
    await check("방 밖이나 모르는 칸에는 쓸 수 없다", async () => {
      assert.equal((await call("PUT", "other", true)).status, 401);
      assert.equal((await call("PUT", `rooms/${room}/other`, true)).status, 401);
      assert.equal((await call("PUT", `rooms/${room}`, { trips: { t1: { rev: "a", body: "x" } } })).status, 401);
    });
    await check("없는 방은 비어 있다고 나온다", async () => {
      assert.deepEqual(await call("GET", `rooms/${room}`), { status: 200, body: null });
    });
    await check("폰을 적고 여행을 처음 올린다", async () => {
      assert.equal((await call("PUT", `rooms/${room}/phones/p1`, true)).status, 200);
      assert.equal((await call("PUT", trip, { rev: "r1", body: "하나" })).status, 200);
    });
    await check("지금 것을 모르고는 덮어쓰지 못한다", async () => {
      assert.equal((await call("PUT", trip, { rev: "r2", body: "모르고" })).status, 401);
      assert.equal((await call("PUT", trip, { rev: "r2", prev: "r0", body: "옛것 보고" })).status, 401);
      assert.equal((await call("PUT", `${trip}/body`, "속만")).status, 401);
      assert.equal((await call("DELETE", trip)).status, 401);
      assert.deepEqual((await call("GET", trip)).body, { rev: "r1", body: "하나" });
    });
    await check("지금 것을 보고 쓰면 바뀐다", async () => {
      assert.equal((await call("PUT", trip, { rev: "r2", prev: "r1", body: "둘" })).status, 200);
    });
    await check("모양이 틀린 것은 받지 않는다", async () => {
      assert.equal((await call("PUT", trip, { rev: "r3", prev: "r2" })).status, 401);
      assert.equal((await call("PUT", trip, { rev: "r3", prev: "r2", body: "x", gone: true })).status, 401);
      assert.equal((await call("PUT", trip, { rev: "r3", prev: "r2", body: "x", extra: 1 })).status, 401);
      assert.equal((await call("PUT", trip, { rev: "r3", prev: "r2", body: "x".repeat(300_001) })).status, 401);
    });
    await check("실시간으로 받는다", async () => {
      const ms = await page.evaluate(async ([db, r, path]) => {
        const seen = [];
        const source = new EventSource(`${db}/rooms/${r}.json`);
        const next = (want) => new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error(`${want}을(를) 못 받음: ${JSON.stringify(seen).slice(0, 200)}`)), 15000);
          const look = () => {
            if (!seen.some((e) => JSON.stringify(e).includes(want))) return setTimeout(look, 10);
            clearTimeout(timer);
            return resolve();
          };
          look();
        });
        source.addEventListener("put", (e) => seen.push(JSON.parse(e.data)));
        source.addEventListener("error", () => seen.push({ error: source.readyState }));
        await next('"r2"'); // 처음 열 때 지금 내용이 온다
        if (seen[0].path !== "/") throw new Error(`첫 소식의 자리: ${seen[0].path}`);
        const times = [];
        for (let i = 3; i < 13; i++) {
          const start = performance.now();
          const res = await fetch(`${db}/${path}.json`, { method: "PUT", body: JSON.stringify({ rev: `r${i}`, prev: `r${i - 1}`, body: `내용 ${i}` }) });
          if (!res.ok) throw new Error(`쓰기 ${res.status}`);
          await next(`"r${i}"`);
          times.push(performance.now() - start);
        }
        source.close();
        return Math.max(...times);
      }, [DB, room, trip]);
      assert.ok(ms < TARGET_MS, `${Math.round(ms)}ms 걸림`);
      return `열 번 중 가장 늦은 것 ${Math.round(ms)}ms`;
    });
    await check("없앤 여행 표시를 남기고, 방을 통째로 지울 수 있다", async () => {
      assert.equal((await call("PUT", trip, { rev: "g1", prev: "r12", gone: true })).status, 200);
      assert.equal((await call("DELETE", `rooms/${room}`)).status, 200);
      assert.deepEqual(await call("GET", `rooms/${room}`), { status: 200, body: null });
    });
  } finally {
    await browser.close();
    site.close();
  }
  console.log(failed ? "SOME FAILED" : "ALL PASS");
  process.exit(failed ? 1 : 0);
})();
