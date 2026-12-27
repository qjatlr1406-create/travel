// 이웃 검사(CLAUDE.md 규칙 R7): 같은 주소(qjatlr1406-create.github.io) 아래의 다른 앱 기록·보관함을
// 여행 앱이 첫 설치와 새 버전 때 건드리지 않는지 확인한다. 이름이 비슷한 이웃(travel-diary)도 본다.
// 여행 앱에는 기록 전체 지우기 기능이 없어서, 그 부분은 코드 검사(tests/rules.test.js)가 맡는다.
// 사용: node e2e/neighbors.cjs
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { ROOT, makeSite, serve, cacheVersion, bumpCacheVersion, waitActivated } = require("./pages-server.cjs");

const NEIGHBOR_KEYS = ["neighbor:x", "travel-diary:x"];
const NEIGHBOR_CACHES = ["neighbor-v1", "travel-diary-v1"];

function expectCaches(keys, { has = [], lacks = [] }) {
  const gone = NEIGHBOR_CACHES.filter((k) => !keys.includes(k));
  assert.deepEqual(gone, [], `이웃 보관함이 지워짐: ${gone.join(", ")}`);
  for (const k of has) assert.ok(keys.includes(k), `여행 앱 보관함이 없음: ${k}`);
  for (const k of lacks) assert.ok(!keys.includes(k), `옛 보관함이 남아 있음: ${k}`);
}

(async () => {
  const { emptyState, createTrip } = await import(pathToFileURL(path.join(ROOT, "js/store.js")).href);
  const saved = createTrip(emptyState(), { name: "이웃 확인", start: "2027-02-14", end: "2027-02-15", region: "domestic" }).state;

  const { dir, appDir } = makeSite("travel");
  const { server, base } = await serve(dir);
  const swFile = path.join(appDir, "sw.js");
  const browser = await chromium.launch();
  try {
    const page = await (await browser.newContext()).newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));

    // 1. 이웃 앱들이 먼저 기록과 보관함을 만들어 둔다. 폰에는 여행 일정과 여행 앱 옛 버전(v4) 보관함도 있다.
    await page.goto(`${base}neighbor/`);
    await page.evaluate(async (json) => {
      localStorage.setItem("neighbor:x", "1");
      localStorage.setItem("travel-diary:x", "1");
      localStorage.setItem("travel-app:v1", json);
      for (const name of ["neighbor-v1", "travel-diary-v1", "travel-v4"]) {
        const cache = await caches.open(name);
        await cache.put(new Request("/neighbor/x"), new Response("x"));
      }
    }, JSON.stringify(saved));

    // 2. 첫 설치: 여행 앱 옛 보관함만 지워지고, 이웃 것은 남는다. 저장된 일정은 그대로 보인다.
    const first = cacheVersion(swFile);
    await page.goto(`${base}travel/`);
    await page.locator("h1", { hasText: "내 여행" }).waitFor();
    await page.getByText("이웃 확인").first().waitFor();
    expectCaches(await waitActivated(page), { has: [`travel-${first}`], lacks: ["travel-v4"] });

    // 3. 새 버전: 바로 전 버전 보관함만 지워진다
    const next = bumpCacheVersion(swFile);
    expectCaches(await waitActivated(page, { update: true }), { has: [`travel-${next}`], lacks: [`travel-${first}`] });

    // 4. 저장소: 이웃 기록과 여행 일정이 그대로다
    const values = await page.evaluate((names) => names.map((k) => localStorage.getItem(k)), NEIGHBOR_KEYS);
    const gone = NEIGHBOR_KEYS.filter((k, i) => values[i] !== "1");
    assert.deepEqual(gone, [], `이웃 기록이 지워짐: ${gone.join(", ")}`);
    const trips = await page.evaluate(() => JSON.parse(localStorage.getItem("travel-app:v2") ?? localStorage.getItem("travel-app:v1")).trips.map((t) => t.name));
    assert.deepEqual(trips, ["이웃 확인"], "저장된 일정이 바뀜");

    // 5. 이웃 화면은 여행 앱 서비스 워커가 가로채지 않는다
    await page.goto(`${base}neighbor/`);
    assert.equal(await page.locator("h1").innerText(), "이웃 앱", "이웃 화면 대신 다른 화면이 뜸");
    assert.equal(await page.evaluate(() => navigator.serviceWorker.controller), null, "이웃 화면을 여행 앱 서비스 워커가 맡고 있음");

    assert.deepEqual(errors, [], "페이지 오류");
    console.log("PASS 이웃 앱의 기록과 보관함이 그대로임");
  } finally {
    await browser.close();
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error("FAIL", e.message.split("\n").slice(0, 4).join(" | "));
  process.exit(1);
});
