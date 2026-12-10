// 폰 크기 시나리오 테스트. 사용: node e2e/smoke.cjs http://localhost:8123/
const { chromium, devices } = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");

const BASE = process.argv[2] || "http://localhost:8123/";
const SHOTS = path.join(__dirname, "shots");
fs.mkdirSync(SHOTS, { recursive: true });

const DEVICES = [
  ["iPhone 13", "iphone"],
  ["Pixel 7", "android"],
];

const seen = (page, text) => page.getByText(text, { exact: false }).first().waitFor({ timeout: 4000 });

async function fillTrip(page, { name, start, end, region }) {
  await page.locator("#trip-name").fill(name);
  await page.locator("#trip-start").fill(start);
  await page.locator("#trip-end").fill(end);
  await page.locator(".seg", { hasText: region === "domestic" ? "국내" : "해외" }).click();
  await page.getByRole("button", { name: "저장" }).click();
}

// ---- Task 5: 목록과 여행 설정 ----
async function listAndTripForm(page, tag) {
  await page.goto(BASE);
  await seen(page, "아직 여행이 없어요");
  await page.getByRole("button", { name: "새 여행" }).click();
  await page.waitForURL(/#\/new$/);

  await fillTrip(page, { name: "강릉 1박", start: "2027-02-15", end: "2027-02-14", region: "domestic" });
  await seen(page, "종료일이 시작일보다 빠릅니다");
  assert.match(page.url(), /#\/new$/);

  await fillTrip(page, { name: "강릉 1박", start: "2027-02-14", end: "2027-02-15", region: "domestic" });
  await page.waitForURL(/#\/trip\/[\w-]+/);
  await page.locator("h1", { hasText: "강릉 1박" }).waitFor();

  await page.getByRole("link", { name: "여행 목록" }).click();
  await page.waitForURL(/#\/$/);
  const card = page.locator(".trip-card", { hasText: "강릉 1박" });
  await card.waitFor();
  const cardText = await card.innerText();
  assert.match(cardText, /국내/);
  assert.match(cardText, /2027\/2\/14 ~ 2\/15/);
  await page.screenshot({ path: path.join(SHOTS, `${tag}-list.png`) });

  // 해시 없이 다시 열면 마지막으로 본 여행이 열린다
  await page.goto(BASE.replace(/#.*$/, ""));
  await page.waitForURL(/#\/trip\/[\w-]+/);
  await page.locator("h1", { hasText: "강릉 1박" }).waitFor();
}

async function run(deviceName, tag) {
  const browser = await chromium.launch();
  const context = await browser.newContext({ ...devices[deviceName], acceptDownloads: true });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("dialog", (d) => d.accept());
  try {
    await listAndTripForm(page, tag);
    assert.deepEqual(errors, [], "페이지 오류");
    console.log(`PASS ${deviceName}`);
  } finally {
    await browser.close();
  }
}

(async () => {
  for (const [name, tag] of DEVICES) await run(name, tag);
  console.log("ALL PASS");
})().catch((e) => {
  console.error("FAIL", e.message);
  process.exit(1);
});
