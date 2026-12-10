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

// ---- 일정 화면 (2차: 번호·거리가 있는 세로 목록) ----
const cardTitles = (page) => page.locator(".tl-item .tl-title").allInnerTexts();
const card = (page, title) => page.locator(".tl-item", { has: page.locator(".tl-title", { hasText: title }) });

async function addItem(page, { time, title, status, place, memo }, shot) {
  await page.getByRole("button", { name: "일정 추가", exact: true }).click();
  const sheet = page.locator("dialog[open]");
  await sheet.waitFor();
  if (time) await sheet.locator("#item-time").fill(time);
  await sheet.locator("#item-title").fill(title);
  if (status) await sheet.locator(".seg", { hasText: status }).click();
  if (place) await sheet.locator("#item-place").fill(place);
  if (memo) await sheet.locator("#item-memo").fill(memo);
  if (shot) await page.screenshot({ path: shot });
  await sheet.getByRole("button", { name: "저장" }).click();
  await card(page, title).waitFor();
}

async function schedule(page, tag) {
  // 강릉 1박 일정 화면에서 시작
  const tabs = page.locator("nav.day-pills a.day-pill");
  assert.equal(await tabs.count(), 2);
  assert.deepEqual(await tabs.allInnerTexts(), ["Day 1", "Day 2"]);
  assert.equal(await tabs.nth(0).getAttribute("aria-current"), "page");
  assert.match(await page.locator(".day-heading").innerText(), /^Day 1\s+02\.14 \(일\)$/);

  await addItem(page, { time: "10:00", title: "안목해변 카페", status: "확정", place: "안목해변 & 카페 #1", memo: "<b>굵게</b>" },
    path.join(SHOTS, `${tag}-sheet.png`));
  const cafe = card(page, "안목해변 카페");
  assert.match(await cafe.innerText(), /확정/);
  assert.equal(await cafe.locator(".tl-meta").innerText(), "안목해변 & 카페 #1 · 10:00");
  assert.equal(await cafe.locator(".tl-memo").innerText(), "<b>굵게</b>");
  assert.equal(await cafe.locator(".tl-dot").count(), 1, "고정 장소가 없으면 번호 대신 점");
  const naver = cafe.getByRole("link", { name: "네이버 지도에서 열기" });
  assert.equal(await naver.innerText(), "지도");
  assert.equal(await naver.getAttribute("href"), "https://map.naver.com/p/search/" + encodeURIComponent("안목해변 & 카페 #1"));

  await addItem(page, { title: "점심" });
  assert.equal(await card(page, "점심").locator(".map-btn").count(), 0);
  await assertTapTargets(page);

  // ⇅편집: 위로·아래로·삭제가 나오고, 실수로 누르지 않게 지도·완료는 숨는다
  assert.equal(await page.getByRole("button", { name: "위로" }).count(), 0);
  await page.getByRole("button", { name: "편집", exact: true }).click();
  assert.equal(await cafe.getByRole("checkbox").count(), 0);
  assert.equal(await cafe.getByRole("link").count(), 0);
  await assertTapTargets(page);
  await card(page, "점심").getByRole("button", { name: "위로" }).click();
  assert.deepEqual(await cardTitles(page), ["점심", "안목해변 카페"]);
  assert.equal(await card(page, "점심").getByRole("button", { name: "위로" }).isDisabled(), true);
  assert.equal(await card(page, "안목해변 카페").getByRole("button", { name: "아래로" }).isDisabled(), true);
  await page.getByRole("button", { name: "완료", exact: true }).click();
  assert.equal(await page.getByRole("button", { name: "위로" }).count(), 0);

  await card(page, "안목해변 카페").getByRole("checkbox", { name: "완료" }).click();
  assert.match(await card(page, "안목해변 카페").getAttribute("class"), /\bdone\b/);

  await page.getByRole("button", { name: "+ 안내 추가" }).click();
  await page.locator("dialog[open] #notice-text").fill("주차는 공영주차장");
  await page.locator("dialog[open]").getByRole("button", { name: "저장" }).click();
  await page.locator(".notice", { hasText: "주차는 공영주차장" }).waitFor();
  await page.screenshot({ path: path.join(SHOTS, `${tag}-schedule.png`) });

  await page.reload();
  await card(page, "점심").waitFor();
  assert.deepEqual(await cardTitles(page), ["점심", "안목해변 카페"]);
  assert.match(await card(page, "안목해변 카페").getAttribute("class"), /\bdone\b/);
  await page.locator(".notice", { hasText: "주차는 공영주차장" }).waitFor();

  await tabs.nth(1).click();
  await page.waitForURL(/day=2027-02-15/);
  await seen(page, "이 날 일정이 아직 없어요");
  assert.match(await page.locator(".day-heading").innerText(), /^Day 2\s+02\.15 \(월\)$/);
  await tabs.nth(0).click();
  await page.waitForURL(/day=2027-02-14/);

  await card(page, "점심").locator(".tl-title").click();
  assert.equal(await page.locator("dialog[open] #item-title").inputValue(), "점심");
  await page.locator("dialog[open]").getByRole("button", { name: "삭제" }).click();
  await page.locator(".tl-item").first().waitFor();
  assert.deepEqual(await cardTitles(page), ["안목해변 카페"]);

  await page.getByRole("link", { name: "여행 목록" }).click();
  await page.getByRole("button", { name: "새 여행" }).click();
  await fillTrip(page, { name: "오사카", start: "2026-12-20", end: "2026-12-23", region: "overseas" });
  await page.waitForURL(/#\/trip\/[\w-]+/);
  await addItem(page, { title: "오사카성", place: "오사카성" });
  const google = card(page, "오사카성").getByRole("link", { name: "구글 지도에서 열기" });
  assert.match(await google.getAttribute("href"), /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=/);
}

// ---- Task 7: 홈 화면 앱, 백업, 오프라인 ----
const tripNames = (page) => page.locator(".trip-card .trip-card-title > span:first-child").allInnerTexts();

async function homeScreenBackupOffline(page, context, tag) {
  const manifest = await (await page.request.get(new URL("manifest.webmanifest", BASE).href)).json();
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.name, "여행");
  for (const size of [180, 192, 512]) {
    const res = await page.request.get(new URL(`icons/icon-${size}.png`, BASE).href);
    assert.equal(res.status(), 200, `icon-${size}`);
    assert.match(res.headers()["content-type"], /image\/png/);
  }
  assert.equal(await page.locator('link[rel="manifest"]').count(), 1);
  assert.equal(await page.locator('link[rel="apple-touch-icon"]').count(), 1);
  assert.equal(await page.locator('meta[name="apple-mobile-web-app-capable"]').getAttribute("content"), "yes");

  // 백업 내보내기
  await page.goto(new URL("#/", BASE).href);
  await page.getByRole("link", { name: "백업" }).click();
  await page.waitForURL(/#\/backup$/);
  await seen(page, "홈 화면에 추가해서 쓰고");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "내보내기" }).click(),
  ]);
  assert.match(download.suggestedFilename(), /^travel-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const backupPath = path.join(SHOTS, `${tag}-backup.json`);
  await download.saveAs(backupPath);

  // 엉뚱한 파일은 거절하고 지금 데이터는 그대로
  await page.locator("#import-file").setInputFiles({ name: "bad.json", mimeType: "application/json", buffer: Buffer.from("hello") });
  await seen(page, "여행 앱 백업 파일이 아니에요");
  await page.goto(new URL("#/", BASE).href);
  await page.locator(".trip-card").first().waitFor();
  assert.deepEqual((await tripNames(page)).sort(), ["강릉 1박", "오사카"]);

  // 여행 하나를 지운 뒤 백업을 가져오면 되돌아온다
  await page.locator(".trip-card", { hasText: "오사카" }).click();
  await page.getByRole("link", { name: "여행 설정" }).click();
  await page.getByRole("button", { name: "여행 삭제" }).click();
  await page.waitForURL(/#\/$/);
  await page.locator(".trip-card").first().waitFor();
  assert.deepEqual(await tripNames(page), ["강릉 1박"]);
  await page.getByRole("link", { name: "백업" }).click();
  await page.locator("#import-file").setInputFiles(backupPath);
  await page.waitForURL(/#\/$/);
  await page.locator(".trip-card", { hasText: "오사카" }).waitFor();
  assert.deepEqual((await tripNames(page)).sort(), ["강릉 1박", "오사카"]);

  // 데이터 없이도 열린다
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  await page.locator(".trip-card").first().waitFor();
  await context.setOffline(true);
  await page.reload();
  await page.locator(".trip-card", { hasText: "강릉 1박" }).waitFor();
  await page.screenshot({ path: path.join(SHOTS, `${tag}-offline.png`) });
  await context.setOffline(false);
}

// ---- 검토 반영: 누르기 쉬운 크기, 저장이 막힌 브라우저, 저장 실패 알림 ----
const TAP_TARGETS = [
  ".tl-item button", ".tl-item a", ".tl-item input[type=checkbox]", ".tl-gap a", ".fab",
  ".trip-top a", ".day-bar a", ".day-bar button",
].join(", ");

async function assertTapTargets(page) {
  const small = await page.$$eval(TAP_TARGETS, (els) =>
    els
      .map((el) => el.closest("label") ?? el)
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { what: el.className || el.tagName, w: Math.round(r.width), h: Math.round(r.height) };
      })
      .filter((r) => r.w < 44 || r.h < 44));
  assert.deepEqual(small, [], "44px보다 작은 버튼");
}

async function blockedStorage(page, context) {
  await context.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() { throw new DOMException("The operation is insecure.", "SecurityError"); },
    });
  });
  await page.goto(BASE);
  await seen(page, "아직 여행이 없어요");
  await seen(page, "저장을 막고 있어요");
}

const LONG_DAY = {
  version: 1,
  lastTripId: null,
  trips: [{
    id: "t1", name: "긴 하루", start: "2027-03-01", end: "2027-03-01", region: "domestic",
    days: { "2027-03-01": { notice: "", items: Array.from({ length: 14 }, (_, i) => ({
      id: `i${i}`, time: "", title: `일정 ${i + 1}`, status: "planned", memo: "", place: "", done: false,
    })) } },
  }],
};

// 처음 열 때만 저장 공간에 데이터를 넣어 둔다(새로 고침하면 앱이 저장한 내용을 쓴다)
async function seed(context, data) {
  await context.addInitScript((json) => {
    if (!localStorage.getItem("travel-app:v1")) localStorage.setItem("travel-app:v1", json);
  }, JSON.stringify(data));
}

async function saveFailureBanner(page, context, tag) {
  await seed(context, LONG_DAY);
  await page.goto(new URL("#/trip/t1", BASE).href);
  await card(page, "일정 14").waitFor();
  await page.evaluate(() => {
    Storage.prototype.setItem = function () { throw new DOMException("full", "QuotaExceededError"); };
  });
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await card(page, "일정 14").getByRole("checkbox", { name: "완료" }).click();
  const banner = page.locator(".banner-error");
  await banner.waitFor();
  const box = await banner.boundingBox();
  const vp = page.viewportSize();
  await page.screenshot({ path: path.join(SHOTS, `${tag}-save-failed.png`) });
  assert.ok(box.y >= 0 && box.y + box.height <= vp.height, `저장 실패 알림이 화면 밖에 있음 (y=${Math.round(box.y)})`);
}

// ---- 해외 여행: 번호·거리 배지·구글 링크 ----
// 지도 모듈 요청을 가짜로 바꾼다. 서비스 워커가 받은 요청은 가로챌 수 없어서 이 문맥은 서비스 워커를 막는다.
async function useFakeMaps(context) {
  await context.route("**/js/maps/google.js", (route) =>
    route.fulfill({ path: path.join(__dirname, "fake-maps.js"), contentType: "text/javascript; charset=utf-8" }));
}

// e2e/fake-maps.js의 후보와 같은 장소
const HAKATA = {
  placeId: "ChIJhakata", name: "하카타역", address: "후쿠오카현 후쿠오카시 하카타구 하카타에키추오가이 1-1",
  lat: 33.5897, lng: 130.4207, category: "기차역", group: "transit", area: "하카타구",
};
const CANAL = {
  placeId: "ChIJcanal", name: "캐널시티 하카타", address: "후쿠오카현 후쿠오카시 하카타구 스미요시 1-2",
  lat: 33.5898, lng: 130.4108, category: "쇼핑몰", group: "shop", area: "하카타구",
};
const LONG_TITLE = "하카타 한큐 백화점 지하 식품관 博多阪急 デパ地下スイーツ・お惣菜フロア HakataHankyuDepartmentStoreFoodHallSweetsFloor";
const LONG_MEMO = "https://www.hankyu-dept.co.jp/hakata/shopnews/detail/very-long-path-without-any-spaces-1234567890";

function fukuokaTrip() {
  const fetchedAt = new Date().toISOString();
  const pin = (place) => ({ provider: "google", ...place, fetchedAt });
  const item = (id, title, fields = {}) =>
    ({ id, time: "", title, status: "planned", memo: "", place: "", done: false, pin: null, ...fields });
  return {
    version: 2,
    lastTripId: null,
    trips: [{
      id: "t2", name: "후쿠오카 여행", start: "2026-12-14", end: "2026-12-16", region: "overseas", dest: null,
      days: {
        "2026-12-14": { notice: "도착하면 호텔에 짐부터 맡기기", items: [
          item("a1", "하카타역", { time: "10:00", status: "confirmed", place: "하카타역", pin: pin(HAKATA) }),
          item("a2", "점심", { time: "12:00" }),
          item("a3", "캐널시티 하카타", { place: "캐널시티 하카타", pin: pin(CANAL) }),
          item("a4", LONG_TITLE, { status: "candidate", place: "博多阪急", memo: LONG_MEMO }),
        ] },
      },
    }],
  };
}

async function overseasTimeline(page, context, tag) {
  await seed(context, fukuokaTrip());
  await page.goto(new URL("#/trip/t2", BASE).href);
  await card(page, "캐널시티 하카타").waitFor();
  assert.equal(await page.locator(".trip-dates").innerText(), "2026.12.14 - 12.16");

  // 번호는 고정한 장소에만 붙고, 장소 없는 일정은 점
  assert.deepEqual(await page.locator(".tl-num").allInnerTexts(), ["1", "2"]);
  assert.equal(await card(page, "점심").locator(".tl-dot").count(), 1);
  assert.equal(await card(page, "점심").locator(".tl-num").count(), 0);
  assert.equal(await card(page, "하카타역").getByRole("button", { name: "지도에서 1번 보기" }).count(), 1);
  assert.equal(await card(page, "하카타역").locator(".tl-meta").innerText(), "기차역 · 하카타구 · 10:00");
  assert.equal(await page.locator("#item-a4 .tl-meta").innerText(), "博多阪急");

  // 거리 배지: 1번과 2번 사이에 하나, 2번 카드 바로 위, 누르면 구글 길찾기
  const badge = page.locator("li.tl-gap > a.dist-badge");
  assert.equal(await badge.count(), 1);
  assert.match(await badge.innerText(), /^\d+m · 길찾기$/);
  assert.match(await badge.getAttribute("aria-label"), /^1번에서 2번까지 \d+m, 길찾기 열기$/);
  const dir = await badge.getAttribute("href");
  assert.ok(dir.includes("origin_place_id=ChIJhakata") && dir.includes("destination_place_id=ChIJcanal"), dir);
  assert.equal(await page.locator("#item-a3").evaluate((el) => el.previousElementSibling.className), "tl-gap");

  // [지도]: 고정한 장소는 place_id로, 글자로만 적은 장소는 이름 검색으로 연다
  const pinned = card(page, "하카타역").getByRole("link", { name: "구글 지도에서 열기" });
  assert.match(await pinned.getAttribute("href"), /query_place_id=ChIJhakata/);
  const typed = page.locator("#item-a4").getByRole("link", { name: "구글 지도에서 열기" });
  assert.equal(await typed.getAttribute("href"), "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent("博多阪急"));

  // 긴 제목·메모도 화면 옆으로 넘치지 않는다
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `가로로 ${overflow}px 넘침`);
  await assertTapTargets(page);
  await page.screenshot({ path: path.join(SHOTS, `${tag}-timeline.png`), fullPage: true });

  // 편집 모드에서 지우기
  await page.getByRole("button", { name: "편집", exact: true }).click();
  await page.locator("#item-a4").getByRole("button", { name: "삭제" }).click();
  await page.locator("#item-a4").waitFor({ state: "detached" });
  assert.deepEqual(await cardTitles(page), ["하카타역", "점심", "캐널시티 하카타"]);
  assert.equal(await page.locator("li.tl-gap").count(), 1);
}

async function mainFlow(page, context, tag) {
  await listAndTripForm(page, tag);
  await schedule(page, tag);
  await homeScreenBackupOffline(page, context, tag);
}

const SCENARIOS = [
  ["기본 흐름", mainFlow],
  ["해외 여행 일정", overseasTimeline, { fakeMaps: true }],
  ["저장이 막힌 브라우저", blockedStorage],
  ["저장 실패 알림", saveFailureBanner],
];

async function scenario(browser, deviceName, tag, name, fn, { fakeMaps = false } = {}) {
  const context = await browser.newContext({
    ...devices[deviceName], acceptDownloads: true, ...(fakeMaps && { serviceWorkers: "block" }),
  });
  if (fakeMaps) await useFakeMaps(context);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("dialog", (d) => d.accept());
  try {
    await fn(page, context, tag);
    assert.deepEqual(errors, [], "페이지 오류");
    console.log(`PASS ${deviceName} · ${name}`);
    return true;
  } catch (e) {
    console.log(`FAIL ${deviceName} · ${name}: ${e.message.split("\n").slice(0, 6).join(" | ")}`);
    return false;
  } finally {
    await context.close();
  }
}

(async () => {
  const browser = await chromium.launch();
  let ok = true;
  try {
    for (const [deviceName, tag] of DEVICES) {
      for (const [name, fn, opts] of SCENARIOS) ok = (await scenario(browser, deviceName, tag, name, fn, opts)) && ok;
    }
  } finally {
    await browser.close();
  }
  console.log(ok ? "ALL PASS" : "SOME FAILED");
  process.exit(ok ? 0 : 1);
})();
