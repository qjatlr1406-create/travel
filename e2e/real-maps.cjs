// 가짜 없이 진짜 구글 지도로 확인한다: 지도, 번호 핀 2개, 장소 검색.
// 사용: 로컬 서버를 띄운 뒤 node e2e/real-maps.cjs [http://localhost:8123/]
// 키가 localhost:8123에서도 쓰이게 묶여 있고 이 컴퓨터에서 구글에 접속할 수 있어야 한다.
// 돌릴 때마다 구글 사용량에 지도 1건, 장소 검색 1건이 들어간다(매월 무료 한도 안).
const { chromium, devices } = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");

const BASE = process.argv[2] || "http://localhost:8123/";
const SHOTS = path.join(__dirname, "shots");
fs.mkdirSync(SHOTS, { recursive: true });

// 오늘 받은 좌표로 심어서 30일 갱신(장소 다시 받기)이 일어나지 않게 한다
const fetchedAt = new Date().toISOString();
const pin = (placeId, name, lat, lng, category, group) =>
  ({ provider: "google", placeId, name, address: "", lat, lng, category, group, area: "하카타구", fetchedAt });
const item = (id, title, p) =>
  ({ id, time: "", title, status: "planned", memo: "", place: p.name, done: false, pin: p });
const DATA = {
  version: 2,
  lastTripId: null,
  trips: [{
    id: "t2", name: "후쿠오카 (실제 지도 확인)", start: "2026-12-14", end: "2026-12-16", region: "overseas",
    dest: { provider: "google", placeId: "check-fukuoka", name: "후쿠오카시", lat: 33.5902, lng: 130.4017, fetchedAt },
    days: {
      "2026-12-14": { notice: "", items: [
        item("a1", "하카타역", pin("check-hakata", "하카타역", 33.5897, 130.4207, "기차역", "transit")),
        item("a2", "캐널시티 하카타", pin("check-canal", "캐널시티 하카타", 33.5898, 130.4108, "쇼핑몰", "shop")),
      ] },
    },
  }],
};

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ ...devices["iPhone 13"], serviceWorkers: "block" });
  await context.addInitScript((json) => {
    if (!localStorage.getItem("travel-app:v1")) localStorage.setItem("travel-app:v1", json);
  }, JSON.stringify(DATA));
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  try {
    await page.goto(new URL("#/trip/t2", BASE).href);
    await page.locator(".map-area .gm-style").first().waitFor({ timeout: 20000 });
    await page.locator(".map-area .map-pin").nth(1).waitFor({ timeout: 20000 });
    assert.equal(await page.locator(".map-area .map-pin").count(), 2, "지도 핀 수");
    // 핀은 지도 그림(타일)보다 먼저 나온다. 회색 지도로 끝나지 않는지 타일이 붙을 때까지 본다
    await page.waitForFunction(() => [...document.querySelectorAll(".map-area .gm-style img")]
      .some((img) => /\/vt/.test(img.src) && img.complete && img.naturalWidth > 0), null, { timeout: 20000 });
    await page.screenshot({ path: path.join(SHOTS, "real-map.png") });

    const sheet = page.locator("dialog[open]");
    await page.getByRole("button", { name: "일정 추가", exact: true }).click();
    await sheet.locator("#place-q").fill("하카타역");
    await sheet.getByRole("button", { name: "검색", exact: true }).click();
    await sheet.locator(".place-result").first().waitFor({ timeout: 20000 });
    const count = await sheet.locator(".place-result").count();
    const first = (await sheet.locator(".place-result .result-name").first().innerText()).trim();
    await page.screenshot({ path: path.join(SHOTS, "real-search.png") });
    console.log(`PASS 진짜 구글 지도: 핀 2개, '하카타역' 검색 후보 ${count}개 (첫 후보: ${first})`);
  } catch (e) {
    const message = await page.locator(".map-message, .search-status").allInnerTexts().catch(() => []);
    console.log([
      `FAIL ${e.message.split("\n")[0]}`,
      message.length && `화면 안내: ${message.join(" / ")}`,
      errors.length && `페이지 오류: ${errors.slice(0, 3).join(" / ")}`,
    ].filter(Boolean).join(" | "));
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
