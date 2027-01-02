// 폰 크기 시나리오 테스트. 사용: node e2e/smoke.cjs http://localhost:8123/
const { chromium, devices } = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");
const { createDb, serve } = require("./fake-db.cjs");

const BASE = process.argv[2] || "http://localhost:8123/";
// 이름에 이 글자가 든 시나리오만 돌린다(쉼표로 여럿). 고치는 동안 빨리 보려고
const ONLY = process.env.ONLY ? process.env.ONLY.split(",") : null;
const JOBS = Number(process.env.JOBS ?? 4); // 한 번에 돌리는 수
const WAIT = Number(process.env.WAIT ?? 30000); // 보일 때까지 기다리는 시간(ms). 고치는 동안 실패를 빨리 보려면 줄인다
const SHOTS = path.join(__dirname, "shots");
fs.mkdirSync(SHOTS, { recursive: true });

const DEVICES = [
  ["iPhone 13", "iphone"],
  ["Pixel 7", "android"],
];

const seen = (page, text) => page.getByText(text, { exact: false }).first().waitFor({ timeout: 4000 });
/** 앱은 올해가 아닌 기간 앞에 연도를 붙인다. 시험을 어느 해에 돌려도 맞게 */
const dated = (year, text) => (new Date().getFullYear() === year ? text : `${year}.${text}`);

/** 기간 달력에서 그 날짜가 보일 때까지 달을 넘기고 누른다 */
async function tapDay(cal, date) {
  const [y, m] = date.split("-").map(Number);
  const want = `${y}년 ${m}월`;
  for (let i = 0; i < 36; i++) {
    const title = await cal.locator(".cal-title").innerText();
    if (title === want) break;
    const [ty, tm] = title.match(/\d+/g).map(Number);
    await cal.getByRole("button", { name: ty * 12 + tm < y * 12 + m ? "다음 달" : "이전 달" }).click();
  }
  assert.equal(await cal.locator(".cal-title").innerText(), want);
  await cal.locator(`.cal-day[data-date="${date}"]`).click();
}

/** 여행 설정의 '여행 기간' 줄을 눌러 달력에서 시작·끝 날짜를 누르고 [완료] */
async function pickPeriod(page, start, end) {
  await page.locator("#trip-period").click();
  const cal = page.locator("dialog.range-sheet[open]");
  await cal.waitFor();
  await tapDay(cal, start);
  await tapDay(cal, end);
  await cal.getByRole("button", { name: "완료" }).click();
  await cal.waitFor({ state: "detached" });
}

async function fillTrip(page, { name, start, end }) {
  await page.locator("#trip-name").fill(name);
  await pickPeriod(page, start, end);
  await page.getByRole("button", { name: "저장", exact: true }).click();
}

// ---- Task 5: 목록과 여행 설정 ----
async function listAndTripForm(page, tag) {
  await page.goto(BASE);
  await seen(page, "아직 여행이 없어요");
  await page.getByRole("button", { name: "새 여행" }).click();
  await page.waitForURL(/#\/new$/);

  // 국내·해외는 고르지 않는다(v9). 연결한 폰이 없으면 고르는 칸(.seg)이 하나도 없다
  await page.locator("#trip-name").waitFor();
  assert.equal(await page.locator(".form .seg").count(), 0);
  assert.doesNotMatch(await page.locator(".form").innerText(), /국내|해외/);
  assert.deepEqual(await page.locator(".form .field").evaluateAll((els) => els.map((el) => (el.querySelector("legend") ?? el).firstChild.textContent)),
    ["여행 이름", "여행 기간", "여행지 (선택)"]);

  // 기간 없이 저장하면 알려 준다
  await page.locator("#trip-name").fill("강릉 1박");
  assert.equal(await page.locator("#trip-period .period-value").innerText(), "날짜를 골라 주세요");
  await page.getByRole("button", { name: "저장" }).click();
  await seen(page, "시작일과 종료일을 입력해 주세요");
  assert.match(page.url(), /#\/new$/);

  // 달력: 2.15 다음에 더 이른 2.14를 누르면 2.14가 새 시작이 되고, 끝을 누를 때까지 [완료]는 못 누른다
  await page.locator("#trip-period").click();
  const cal = page.locator("dialog.range-sheet[open]");
  await cal.waitFor();
  await tapDay(cal, "2027-02-15");
  await tapDay(cal, "2027-02-14");
  assert.equal(await cal.locator(".range-text").innerText(), dated(2027, "2.14(일) – 끝 날짜를 눌러 주세요"));
  assert.ok(await cal.getByRole("button", { name: "완료" }).isDisabled(), "끝 날짜 전에는 [완료]를 못 누른다");
  await tapDay(cal, "2027-02-15");
  assert.equal(await cal.locator(".range-text").innerText(), dated(2027, "2.14(일) – 2.15(월) · 1박 2일"));
  await cal.getByRole("button", { name: "완료" }).click();
  await cal.waitFor({ state: "detached" });
  assert.equal(await page.locator("#trip-period .period-value").innerText(), dated(2027, "2.14(일) – 2.15(월) · 1박 2일"));
  await page.getByRole("button", { name: "저장" }).click();
  await page.waitForURL(/#\/trip\/[\w-]+/);
  await page.locator("h1", { hasText: "강릉 1박" }).waitFor();

  await page.getByRole("link", { name: "여행 목록" }).click();
  await page.waitForURL(/#\/$/);
  const card = page.locator(".trip-card", { hasText: "강릉 1박" });
  await card.waitFor();
  assert.doesNotMatch(await card.innerText(), /국내|해외/);
  assert.equal(await card.locator(".trip-period").innerText(), dated(2027, "2.14(일) – 2.15(월) · 1박 2일"));
  assert.match(await card.locator(".hero-count").innerText(), /^D-\d+$/);
  assert.equal(await card.locator(".hero-shared").count(), 0, "같이 보지 않는 여행에는 알약이 없다");
  assert.match(await page.locator(".today-line").innerText(), /^\d{1,2}월 \d{1,2}일 \([일월화수목금토]\)$/);
  await page.screenshot({ path: path.join(SHOTS, `${tag}-list.png`) });

  // 해시 없이 다시 열면 마지막으로 본 여행이 열린다
  await page.goto(BASE.replace(/#.*$/, ""));
  await page.waitForURL(/#\/trip\/[\w-]+/);
  await page.locator("h1", { hasText: "강릉 1박" }).waitFor();
}

// ---- 일정 화면 (2차: 번호·거리가 있는 세로 목록) ----
const cardTitles = (page) => page.locator(".tl-item .tl-title").allInnerTexts();
const card = (page, title) => page.locator(".tl-item", { has: page.locator(".tl-title", { hasText: title }) });
const wishPill = (page) => page.locator('.day-pill[data-date="wish"]');
const dayPills = (page) => page.locator('.day-pill:not([data-date="wish"])');

// 시간 바퀴: 키보드 ↓로 값을 맞춘다(끝이 이어지므로 아래로만 가도 닿는다)
async function setWheel(wheel, value) {
  await wheel.focus();
  const count = Number(await wheel.getAttribute("aria-valuemax")) + 1;
  const now = Number(await wheel.getAttribute("aria-valuenow"));
  for (let i = 0; i < (value - now + count) % count; i++) await wheel.press("ArrowDown");
  assert.equal(Number(await wheel.getAttribute("aria-valuenow")), value);
}

/** 일정 시트의 시간 줄을 눌러 바퀴로 "HH:MM"을 고르고 [완료] */
async function pickTime(page, time) {
  await page.locator("dialog[open] #item-time-btn").click();
  const sheet = page.locator("dialog.time-sheet[open]");
  await sheet.waitFor();
  const [hh, mm] = time.split(":").map(Number);
  await setWheel(sheet.getByRole("spinbutton", { name: "시" }), hh);
  await setWheel(sheet.getByRole("spinbutton", { name: "분" }), mm);
  await sheet.getByRole("button", { name: "완료" }).click();
  await sheet.waitFor({ state: "detached" });
}

const checkedCategory = (sheet) => sheet.locator("input[name=category]:checked").getAttribute("value");

async function addItem(page, { time, title, category, place, memo }, shot) {
  await page.getByRole("button", { name: "일정 추가", exact: true }).click();
  const sheet = page.locator("dialog[open]");
  await sheet.waitFor();
  if (time) await pickTime(page, time);
  await sheet.locator("#item-title").fill(title);
  if (category) await sheet.locator(".cat-tile", { hasText: category }).click();
  if (place) await sheet.locator("#place-q").fill(place); // 후보를 고르지 않으면 적은 글자가 장소로 남는다
  if (memo) await sheet.locator("#item-memo").fill(memo);
  if (shot) await page.screenshot({ path: shot });
  await sheet.getByRole("button", { name: "저장" }).click();
  await card(page, title).waitFor();
}

async function schedule(page, tag) {
  // 강릉 1박 일정 화면에서 시작
  const tabs = dayPills(page);
  assert.equal(await tabs.count(), 2);
  // Day 알약: 'Day 1'과 작은 날짜 '2.14 일'. 날 제목은 'Day 1'과 흐린 '2월 14일 (일)'
  assert.deepEqual(await tabs.locator(".day-pill-n").allInnerTexts(), ["Day 1", "Day 2"]);
  assert.deepEqual(await tabs.locator(".day-pill-date").allInnerTexts(), ["2.14 일", "2.15 월"]);
  assert.equal(await tabs.nth(0).getAttribute("aria-current"), "page");
  assert.match(await page.locator(".day-heading").innerText(), /^Day 1\s+2월 14일 \(일\)$/);
  // A 다이어리: 일정 화면도 아이보리 바탕
  assert.equal(await styleOf(page.locator("body"), "backgroundColor"), "rgb(250, 246, 239)");

  // 새 일정 시트: 위에 삭제가 없고, 아래 버튼은 [취소] [저장] 두 개
  await page.getByRole("button", { name: "일정 추가", exact: true }).click();
  const newSheet = page.locator("dialog[open]");
  await newSheet.waitFor();
  assert.equal(await newSheet.locator(".sheet-action").count(), 0);
  assert.deepEqual(await newSheet.locator(".sheet-buttons button").allInnerTexts(), ["취소", "저장"]);
  // A 다이어리 일정 시트: 크림색 판과 버튼 줄, 모래색 손잡이, 테두리 없는 모래색 입력 칸, 날짜·시간 상자도 모래색
  assert.equal(await styleOf(newSheet, "backgroundColor"), "rgb(255, 253, 249)");
  assert.equal(await styleOf(newSheet.locator(".sheet-buttons"), "backgroundColor"), "rgb(255, 253, 249)");
  assert.equal(await styleOf(newSheet.locator(".sheet-grip-bar"), "backgroundColor"), "rgb(220, 207, 189)");
  assert.deepEqual(await newSheet.locator("#item-title").evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).borderTopWidth]),
    ["rgb(246, 240, 231)", "0px"]);
  assert.deepEqual(await newSheet.locator(".when-box").evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).borderTopWidth]),
    ["rgb(246, 240, 231)", "0px"]);
  // 상자 안 Day 칩: 고른 날은 어두운 색, 나머지는 테두리 없는 흰 알약
  assert.equal(await styleOf(newSheet.locator(".day-chip", { hasText: "Day 1" }).locator("span"), "backgroundColor"), "rgb(43, 42, 40)");
  assert.deepEqual(await newSheet.locator(".day-chip", { hasText: "Day 2" }).locator("span").evaluate((el) =>
    [getComputedStyle(el).backgroundColor, getComputedStyle(el).borderTopWidth]), ["rgb(255, 255, 255)", "0px"]);
  // 카테고리 칸: 안 고른 칸은 모래색 72px, 고른 칸(기타)은 연한 색 바탕에 진한 색 2px 안쪽 선
  assert.deepEqual(await newSheet.locator(".cat-tile", { hasText: "관광" }).locator(".cat-face").evaluate((el) =>
    [getComputedStyle(el).backgroundColor, getComputedStyle(el).height]), ["rgb(246, 240, 231)", "72px"]);
  assert.deepEqual(await newSheet.locator(".cat-tile", { hasText: "기타" }).locator(".cat-face").evaluate((el) =>
    [getComputedStyle(el).backgroundColor, getComputedStyle(el).boxShadow]), ["rgb(241, 243, 245)", "rgb(95, 107, 122) 0px 0px 0px 2px inset"]);
  // [취소]는 모래색, [저장]은 어두운 색. 시트의 모든 글자는 제 바탕과 4.5:1 이상
  assert.equal(await styleOf(newSheet.getByRole("button", { name: "취소" }), "backgroundColor"), "rgb(241, 232, 218)");
  assert.equal(await styleOf(newSheet.getByRole("button", { name: "저장" }), "backgroundColor"), "rgb(43, 42, 40)");
  assert.ok(await assertTextContrast(page, "dialog[open], dialog[open] *") >= 10);
  // 카테고리 8칸(4×2), 새 일정은 '기타'
  assert.deepEqual(await newSheet.locator(".cat-tile").allInnerTexts(), ["관광", "식사", "카페", "술", "쇼핑", "숙소", "이동", "기타"]);
  assert.equal(await checkedCategory(newSheet), "etc");
  assert.equal(await newSheet.getByText("장소를 고르면 저절로 골라져요").count(), 1);
  assert.equal(await newSheet.getByText("상태").count(), 0, "상태 칸이 남아 있음");
  await assertTapTargets(page, "dialog[open] .cat-tile");
  await newSheet.getByRole("button", { name: "취소" }).click();
  await newSheet.waitFor({ state: "detached" });

  await addItem(page, { time: "10:00", title: "안목해변 카페", category: "카페", place: "안목해변 & 카페 #1", memo: "<b>굵게</b>" },
    path.join(SHOTS, `${tag}-sheet.png`));
  const cafe = card(page, "안목해변 카페");
  assert.equal(await cafe.locator(".tl-meta").innerText(), "안목해변 & 카페 #1");
  assert.equal(await cafe.locator(".tl-time").innerText(), "10:00");
  assert.equal(await cafe.locator(".cat-chip").innerText(), "카페");
  assert.equal(await cafe.locator(".tl-dot .cat-circle svg").count(), 1, "카테고리 아이콘 동그라미");
  assert.equal(await cafe.locator(".tl-memo").innerText(), "<b>굵게</b>");
  assert.equal(await cafe.locator(".tl-memo b, .tl-memo a").count(), 0, "메모 글은 HTML로 넣지 않는다");
  assert.equal(await cafe.locator(".tl-dot").count(), 1, "고정 장소가 없으면 번호 대신 점");
  assert.equal(await page.getByRole("button", { name: "보내기" }).count(), 0); // v9에서 뺐다: 여행은 같이 보기로 본다
  const google = cafe.getByRole("link", { name: "구글 지도에서 열기" });
  assert.equal(await google.innerText(), "지도");
  assert.equal(await google.getAttribute("href"), "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent("안목해변 & 카페 #1"));

  await addItem(page, { title: "점심" });
  assert.equal(await card(page, "점심").locator(".cat-chip").innerText(), "기타");
  assert.equal(await card(page, "점심").locator(".map-btn").count(), 0);
  assert.equal(await card(page, "점심").locator(".tl-time").count(), 0, "시간이 없으면 시간 표시도 없다");
  await assertTapTargets(page);

  // ⇅편집은 날 제목 줄 오른쪽에 있다: 위로·아래로·삭제가 나오고, 실수로 누르지 않게 지도·완료는 숨는다
  const head = await page.locator(".day-heading").boundingBox();
  const edit = await page.getByRole("button", { name: "편집", exact: true }).boundingBox();
  assert.ok(Math.abs(head.y + head.height / 2 - (edit.y + edit.height / 2)) < 4 && edit.x > head.x + head.width, "[편집]이 날 제목 줄 오른쪽에 없다");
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

  // 다녀옴 동그라미: 안 누른 것은 모래 갈색 테두리, 누르면 어두운 바탕
  assert.equal(await styleOf(card(page, "점심").locator(".item-check"), "borderTopColor"), "rgb(154, 139, 122)");
  await card(page, "안목해변 카페").getByRole("checkbox", { name: "완료" }).click();
  assert.match(await card(page, "안목해변 카페").getAttribute("class"), /\bdone\b/);
  assert.equal(await styleOf(card(page, "안목해변 카페").locator(".item-check"), "backgroundColor"), "rgb(43, 42, 40)");

  await page.getByRole("button", { name: "+ 안내 추가" }).click();
  await page.locator("dialog[open] #notice-text").fill("주차는 공영주차장");
  await page.locator("dialog[open]").getByRole("button", { name: "저장" }).click();
  await page.locator(".notice", { hasText: "주차는 공영주차장" }).waitFor();
  assert.ok(await assertTextContrast(page, ".trip-view, .trip-view *") >= 10);
  await page.screenshot({ path: path.join(SHOTS, `${tag}-schedule.png`) });

  await page.reload();
  await card(page, "점심").waitFor();
  assert.deepEqual(await cardTitles(page), ["점심", "안목해변 카페"]);
  assert.match(await card(page, "안목해변 카페").getAttribute("class"), /\bdone\b/);
  await page.locator(".notice", { hasText: "주차는 공영주차장" }).waitFor();

  await tabs.nth(1).click();
  await page.waitForURL(/day=2027-02-15/);
  await seen(page, "이 날 일정이 아직 없어요");
  assert.match(await page.locator(".day-heading").innerText(), /^Day 2\s+2월 15일 \(월\)$/);
  await tabs.nth(0).click();
  await page.waitForURL(/day=2027-02-14/);

  await card(page, "안목해변 카페").locator(".tl-title").click();
  assert.equal(await checkedCategory(page.locator("dialog[open]")), "cafe");
  await page.locator("dialog[open]").locator(".cat-tile", { hasText: "술" }).click();
  await page.locator("dialog[open]").getByRole("button", { name: "저장" }).click();
  await page.locator("dialog[open]").waitFor({ state: "detached" });
  assert.equal(await card(page, "안목해변 카페").locator(".cat-chip").innerText(), "술");
  await page.reload();
  await card(page, "안목해변 카페").waitFor();
  assert.equal(await card(page, "안목해변 카페").locator(".cat-chip").innerText(), "술");

  await card(page, "점심").locator(".tl-title").click();
  assert.equal(await page.locator("dialog[open] #item-title").inputValue(), "점심");
  // 고치는 일정 시트: [삭제]는 제목 오른쪽 위, 아래 버튼은 [취소] [저장]
  const editSheet = page.locator("dialog[open]");
  const action = editSheet.locator(".sheet-action");
  assert.equal(await action.innerText(), "삭제");
  const actionBox = await action.boundingBox();
  const titleBox = await editSheet.locator(".sheet-title").boundingBox();
  assert.ok(Math.abs(actionBox.y + actionBox.height / 2 - (titleBox.y + titleBox.height / 2)) < 6, "삭제는 제목과 같은 줄");
  assert.ok(actionBox.x > titleBox.x + titleBox.width / 2, "삭제는 오른쪽");
  assert.deepEqual(await editSheet.locator(".sheet-buttons button").allInnerTexts(), ["취소", "저장"]);
  await assertTapTargets(page, "dialog[open] .sheet-action, dialog[open] .sheet-buttons button");
  await page.locator("dialog[open]").getByRole("button", { name: "삭제" }).click();
  await page.locator(".tl-item").first().waitFor();
  assert.deepEqual(await cardTitles(page), ["안목해변 카페"]);

  await page.getByRole("link", { name: "여행 목록" }).click();
  await page.getByRole("button", { name: "새 여행" }).click();
  await fillTrip(page, { name: "오사카", start: "2026-12-20", end: "2026-12-23" });
  await page.waitForURL(/#\/trip\/[\w-]+/);
  await seen(page, "여행지를 정하거나 장소를 추가하면 지도가 보여요");
  // 검색 칸에 적고 후보를 고르지 않아도 적은 이름이 장소로 남고, 구글 지도 검색으로 열린다(검색하지 않으니 구글에 접속하지 않는다)
  await page.getByRole("button", { name: "일정 추가", exact: true }).click();
  const sheet = page.locator("dialog[open]");
  await sheet.locator("#place-q").fill("오사카성 천수각");
  await sheet.locator("#item-title").fill("오사카성");
  await sheet.getByRole("button", { name: "저장" }).click();
  const osaka = card(page, "오사카성");
  await osaka.waitFor();
  assert.equal(await osaka.locator(".tl-meta").innerText(), "오사카성 천수각");
}

// ---- 백업 ----
const tripNames = (page) => page.locator(".trip-card .trip-name").allInnerTexts();

async function backupRestore(page, context, tag) {
  // 체크리스트도 백업에 들어간다: 오사카에 하나 적어 둔다
  await page.goto(new URL("#/", BASE).href);
  await page.locator(".trip-card", { hasText: "오사카" }).click();
  await page.locator(".trip-top a.head-btn", { hasText: "체크리스트" }).click();
  await page.locator("#check-text-pack").fill("여권");
  await page.locator("#check-text-pack").press("Enter");
  await page.locator(".check-row", { hasText: "여권" }).waitFor();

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
  const saved = JSON.parse(fs.readFileSync(backupPath, "utf8"));
  const savedItems = saved.trips.flatMap((t) => Object.values(t.days).flatMap((d) => d.items));
  assert.ok(savedItems.length > 0 && savedItems.every((i) => typeof i.category === "string" && !("status" in i)),
    "백업의 일정에 category가 없거나 status가 남음");
  const osakaChecks = saved.trips.find((t) => t.name === "오사카").checklist;
  assert.deepEqual(osakaChecks.map(({ text, done, group }) => ({ text, done, group })), [{ text: "여권", done: false, group: "pack" }]);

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
  // 되돌아온 오사카의 체크리스트도 그대로
  await page.locator(".trip-card", { hasText: "오사카" }).click();
  assert.equal(await page.locator(".trip-top a.head-btn", { hasText: "체크리스트" }).getAttribute("aria-label"), "체크리스트, 남은 것 1개");
}

// ---- 홈 화면 앱과 오프라인: 앱 파일을 폰에 보관해 두고, 인터넷 없이 열어도 목록과 일정이 보인다 ----
const NEW_FILES = [
  "js/route.js", "js/config.js", "js/ui.js", "js/mapPanel.js", "js/placeSearch.js", "js/maps/google.js", "js/timeWheel.js",
  "js/rangeCalendar.js", "js/dragSort.js", "js/towns.js",
  "js/sync/merge.js", "js/sync/state.js", "js/sync/seal.js", "js/sync/client.js", "js/sync/view.js",
];

async function offlineApp(page, context, tag) {
  await context.route("https://maps.googleapis.com/**", (route) => route.abort()); // 진짜 구글에는 접속하지 않는다
  await seed(context, fukuokaTrip());
  await page.goto(BASE);
  await page.locator(".trip-card", { hasText: "후쿠오카 여행" }).waitFor();
  assert.match(await page.locator(".trip-card", { hasText: "후쿠오카 여행" }).innerText(), /D-\d+|여행 중|다녀옴/);

  // 홈 화면에 추가할 때 쓰는 매니페스트와 아이콘: 앱 이름 '루트온'
  const manifest = await (await page.request.get(new URL("manifest.webmanifest", BASE).href)).json();
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.name, "루트온");
  assert.equal(manifest.short_name, "루트온");
  assert.equal(await page.title(), "루트온");
  assert.equal(await page.locator('meta[name="apple-mobile-web-app-title"]').getAttribute("content"), "루트온");
  // 안드로이드 위 상태 줄과 여는 화면도 앱 바탕과 같은 아이보리
  assert.equal(manifest.theme_color, "#FAF6EF");
  assert.equal(manifest.background_color, "#FAF6EF");
  assert.equal(await page.locator('meta[name="theme-color"]').getAttribute("content"), "#FAF6EF");
  for (const size of [180, 192, 512]) {
    const res = await page.request.get(new URL(`icons/icon-${size}.png`, BASE).href);
    assert.equal(res.status(), 200, `icon-${size}`);
    assert.match(res.headers()["content-type"], /image\/png/);
    // 그림(시안 A '루트')은 모래색 바탕을 꽉 채운다(예전 파랑이 아님). 안드로이드가 둥글게 잘라 내는 곳,
    // 곧 가운데 지름 80% 동그라미 밖에는 바탕색만 있다
    const pic = await page.evaluate(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext("2d");
      ctx.drawImage(img, 0, 0);
      const { data } = ctx.getImageData(0, 0, c.width, c.height);
      const px = (x, y) => Array.from(data.slice((y * c.width + x) * 4, (y * c.width + x) * 4 + 3));
      const isSand = ([r, g, b]) => Math.abs(r - 241) <= 2 && Math.abs(g - 232) <= 2 && Math.abs(b - 218) <= 2;
      const half = c.width / 2;
      let outside = 0;
      for (let y = 0; y < c.height; y++) {
        for (let x = 0; x < c.width; x++) {
          if (Math.hypot(x + 0.5 - half, y + 0.5 - half) > half * 0.8 && !isSand(px(x, y))) outside++;
        }
      }
      return { w: img.naturalWidth, h: img.naturalHeight, corner: px(2, 2), cornerSand: isSand(px(2, 2)), outside };
    }, new URL(`icons/icon-${size}.png`, BASE).href);
    assert.deepEqual([pic.w, pic.h], [size, size], `icon-${size} 크기`);
    assert.ok(pic.cornerSand, `icon-${size} 귀퉁이 색 ${pic.corner}`);
    assert.equal(pic.outside, 0, `icon-${size}: 가운데 80% 밖에 그림이 있다`);
  }
  assert.equal(await page.locator('link[rel="manifest"]').count(), 1);
  assert.equal(await page.locator('link[rel="apple-touch-icon"]').count(), 1);
  assert.equal(await page.locator('meta[name="apple-mobile-web-app-capable"]').getAttribute("content"), "yes");

  // 폰에 보관할 파일 목록(sw.js의 FILES)은 모두 서버에 있다
  const sw = await (await page.request.get(new URL("sw.js", BASE).href)).text();
  const files = [...sw.match(/const FILES = \[([\s\S]*?)\];/)[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  for (const f of files) assert.equal((await page.request.get(new URL(f, BASE).href)).status(), 200, f);

  // 인터넷 없이 다시 열면 목록이 보이고, 일정 화면은 지도 대신 안내와 함께 줄·번호가 보인다
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  await page.locator(".trip-card").first().waitFor();
  await context.setOffline(true);
  await page.reload();
  await page.locator(".trip-card", { hasText: "후쿠오카 여행" }).waitFor();
  await page.screenshot({ path: path.join(SHOTS, `${tag}-offline.png`) });
  await page.goto(new URL("#/trip/t2", BASE).href);
  await page.reload();
  await seen(page, "인터넷이 연결되면 지도가 보여요");
  await card(page, "캐널시티 하카타").waitFor();
  assert.deepEqual(await page.locator(".tl-num").allInnerTexts(), ["1", "2"]);
  await page.screenshot({ path: path.join(SHOTS, `${tag}-offline-trip.png`) });

  // 2차에서 새로 만든 파일도 보관 목록에 있다
  for (const f of NEW_FILES) assert.ok(files.includes(`./${f}`), `sw.js FILES에 ${f}가 없음`);
}

// ---- 검토 반영: 누르기 쉬운 크기, 저장이 막힌 브라우저, 저장 실패 알림 ----
// 메모 속 링크는 글 줄 안의 링크라 44px 규칙에서 뺀다(WCAG 2.5.8의 '문장 안 링크' 예외)
const TAP_TARGETS = [
  ".tl-item button", ".tl-item a:not(.memo-link)", ".tl-item input[type=checkbox]", ".tl-gap a", ".fab",
  ".trip-top a", ".day-bar a", ".day-head button", ".sheet-handle",
].join(", ");

async function assertTapTargets(page, selector = TAP_TARGETS) {
  const small = await page.$$eval(selector, (els) =>
    els
      .map((el) => el.closest("label") ?? el)
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { what: el.className || el.tagName, w: Math.round(r.width), h: Math.round(r.height) };
      })
      .filter((r) => r.w < 44 || r.h < 44));
  assert.deepEqual(small, [], `44px보다 작은 버튼: ${JSON.stringify(small)}`);
}

// 아이폰은 빠르게 두 번 누르면 화면을 확대한다. 누르는 곳마다 touch-action: manipulation(두 손가락 확대·스크롤은 그대로)
async function assertNoDoubleTapZoom(page, selector) {
  const { total, zoomable } = await page.$$eval(selector, (els) => ({
    total: els.length,
    zoomable: els
      .filter((el) => !["manipulation", "none"].includes(getComputedStyle(el).touchAction))
      .map((el) => el.className || el.tagName),
  }));
  assert.ok(total > 0, `${selector}에 맞는 곳이 없음`);
  assert.deepEqual(zoomable, [], `빠르게 두 번 누르면 확대될 수 있는 곳: ${JSON.stringify(zoomable)}`);
}

/** 글자 색과 바탕색의 대비(WCAG). 둘 다 getComputedStyle의 "rgb(r, g, b)" */
function contrastRatio(fg, bg) {
  const lum = (css) => {
    const [r, g, b] = css.match(/[\d.]+/g).slice(0, 3).map((v) => {
      const c = Number(v) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05);
}

/** 계산된 CSS 값 하나(pseudo는 "::before" 등) */
const styleOf = (loc, prop, pseudo = null) => loc.evaluate((el, [p, ps]) => getComputedStyle(el, ps)[p], [prop, pseudo]);

/** selector에 맞는 곳의 보이는 글자가 모두 제 바탕(가장 가까운 칠한 조상)과 대비 4.5:1 이상. 지도 칸 안은 뺀다. 확인한 글자 수를 돌려준다 */
async function assertTextContrast(page, selector) {
  const texts = await page.$$eval(selector, (els) => els
    .filter((el) => !el.closest(".map-area") && el.getClientRects().length > 0)
    .filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()))
    .map((el) => {
      let bg = "rgb(255, 255, 255)";
      for (let p = el; p; p = p.parentElement) {
        const c = getComputedStyle(p).backgroundColor;
        if (c !== "rgba(0, 0, 0, 0)" && c !== "transparent") {
          bg = c;
          break;
        }
      }
      return [el.textContent.trim(), getComputedStyle(el).color, bg];
    }));
  for (const [text, fg, bg] of texts) {
    const ratio = contrastRatio(fg, bg);
    assert.ok(ratio >= 4.5, `'${text}'의 대비 ${ratio.toFixed(2)}:1 (${fg} / ${bg})`);
  }
  return texts.length;
}

/** 판의 둥근 위 모서리 바깥이 그려져 있다. 크롬은 옆으로 미는 줄이 든 긴 판에서 그 두 곳을 빼먹기도 한다(뒤 화면이 어두워지지 않은 채 비친다) */
async function assertCornersDrawn(page, sheet) {
  const { x, y, width } = await sheet.boundingBox();
  const shot = (await page.screenshot({ scale: "css" })).toString("base64");
  const alphas = await page.evaluate(async ([data, spots]) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const canvas = new OffscreenCanvas(image.width, image.height).getContext("2d");
    canvas.drawImage(image, 0, 0);
    return spots.map(([left, top]) => canvas.getImageData(left, top, 1, 1).data[3]);
  }, [shot, [[Math.round(x) + 2, Math.round(y) + 2], [Math.round(x + width) - 3, Math.round(y) + 2]]]);
  assert.deepEqual(alphas, [255, 255], "판 모서리 바깥이 그려지지 않았다");
}

/** 판 바깥(어두운 곳)을 손가락으로 누른다: 판 위쪽 빈 곳의 가운데 */
async function tapOutside(page, sheet) {
  const box = await sheet.boundingBox();
  assert.ok(box.y > 40, `판 위에 누를 바깥이 없음(${box.y}px)`);
  await page.touchscreen.tap(box.x + box.width / 2, box.y / 2);
}

// 아이폰은 글자가 16px보다 작은 입력 칸을 누르면 화면을 확대한다
const TEXT_INPUTS =(scope) => `${scope} input:not([type=radio]):not([type=checkbox]):not([type=hidden]), ${scope} textarea`;
async function assertInputFont(page, selector) {
  const small = await page.$$eval(selector, (els) => els
    .map((el) => ({ what: el.id || el.type, size: parseFloat(getComputedStyle(el).fontSize) }))
    .filter((r) => r.size < 16));
  assert.deepEqual(small, [], `16px보다 작은 입력 칸: ${JSON.stringify(small)}`);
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
    id: "t1", name: "긴 하루", start: "2027-03-01", end: "2027-03-01", region: "overseas",
    days: { "2027-03-01": { notice: "", items: Array.from({ length: 14 }, (_, i) => ({
      id: `i${i}`, time: "", title: `일정 ${i + 1}`, status: "planned", memo: "", place: "", done: false,
    })) } },
  }],
};

// 처음 열 때만 저장 공간에 데이터를 넣어 둔다(새로 고침하면 앱이 저장한 내용을 쓴다)
async function seed(context, data) {
  await context.addInitScript((json) => {
    if (!localStorage.getItem("travel-app:v2")) localStorage.setItem("travel-app:v2", json);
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

// ---- 날씨의 가짜 답 ----
const WEATHER = "https://api.open-meteo.com/**";
/** 날씨를 묻는 곳을 바꿔 둔다. reply를 주지 않으면 예보가 없다는 답이라 아무것도 보이지 않는다. 진짜 주소는 어떤 시험에서도 부르지 않는다 */
const fakeWeather = (target, reply = () => ({ daily: null })) => target.route(WEATHER, async (route) => {
  const answer = await reply(route.request().url());
  if (!answer) return route.abort();
  return route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*" }, json: answer });
});
/** 오늘부터 16일의 예보(받는 모양은 Open-Meteo와 같다): 비 → 맑음 → 흐림 → 눈 → 뇌우 → 구름 조금 → 안개를 되풀이한다 */
function forecast({ warmer = 0 } = {}) {
  const days = Array.from({ length: 16 }, (_, i) => i);
  const daily = (list) => days.map((i) => list[i % list.length]);
  return {
    latitude: 33.6, longitude: 130.4, utc_offset_seconds: 32400, timezone: "Asia/Tokyo",
    daily: {
      time: days.map((i) => dayFromToday(i)),
      weather_code: daily([61, 0, 3, 71, 95, 2, 45]),
      temperature_2m_max: days.map((i) => 12.4 + warmer + i),
      temperature_2m_min: days.map((i) => 3.6 + warmer - i * 2),
      precipitation_probability_max: daily([64, 0, 29, 30, 20, null, 5]),
    },
  };
}

// ---- 고정한 장소: 번호·거리 배지·구글 링크 ----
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
const A4_MEMO = `지하 1층 식품관\n${LONG_MEMO}`; // 둘째 줄부터 링크: 두 줄에서 자르면 링크 끝이 가려진다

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
          item("a4", LONG_TITLE, { status: "candidate", place: "博多阪急", memo: A4_MEMO }),
        ] },
      },
    }],
  };
}

async function pinnedTimeline(page, context, tag) {
  await seed(context, fukuokaTrip());
  await page.goto(new URL("#/trip/t2", BASE).href);
  await card(page, "캐널시티 하카타").waitFor();
  assert.match(await page.locator(".trip-dates").innerText(), /^(2026\.)?12\.14\(월\) – 12\.16\(수\)( · (D-\d+|여행 중))?$/);
  assert.equal(await page.getByRole("link", { name: "여행 설정" }).innerText(), "설정");
  assert.equal(await page.locator(".notice svg").count(), 1, "안내 상자 앞에 ⓘ 아이콘");

  // A 다이어리 일정 화면: 바탕과 지도 위 판은 아이보리, 판 손잡이는 모래색
  assert.equal(await styleOf(page.locator("body"), "backgroundColor"), "rgb(250, 246, 239)");
  assert.equal(await styleOf(page.locator(".has-map .sheet"), "backgroundColor"), "rgb(250, 246, 239)");
  assert.equal(await styleOf(page.locator(".sheet-grip"), "backgroundColor"), "rgb(220, 207, 189)");
  // 머리줄: 체크리스트·설정은 모래색 아이콘 칸 아래 작은 글자. 기간 뒤 '· D-n'(또는 '여행 중')은 #C0390B
  const tiles = page.locator(".trip-top .head-btn .head-tile");
  assert.equal(await tiles.count(), 2);
  assert.deepEqual(await tiles.evaluateAll((els) => els.map((el) => getComputedStyle(el).backgroundColor)),
    ["rgb(241, 232, 218)", "rgb(241, 232, 218)"]);
  const when = (await page.locator(".trip-dates").innerText()).match(/ · (D-\d+|여행 중)$/)?.[1];
  if (when) {
    assert.equal(await page.locator(".trip-dates .trip-dday").innerText(), when);
    assert.equal(await styleOf(page.locator(".trip-dates .trip-dday"), "color"), "rgb(192, 57, 11)");
  }
  // Day 알약: 'Day 1'과 작은 '12.14 월'. 고른 날은 어두운 바탕, 나머지는 테두리 없는 흰 알약에 그림자
  const pill1 = dayPills(page).nth(0);
  const pill2 = dayPills(page).nth(1);
  assert.equal(await pill1.locator(".day-pill-n").innerText(), "Day 1");
  assert.equal(await pill1.locator(".day-pill-date").innerText(), "12.14 월");
  assert.equal(await styleOf(pill1, "backgroundColor"), "rgb(43, 42, 40)");
  assert.deepEqual(await pill2.evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).borderTopWidth]),
    ["rgb(255, 255, 255)", "0px"]);
  assert.notEqual(await styleOf(pill2, "boxShadow"), "none");
  assert.equal(await page.locator(".day-heading-date").innerText(), "12월 14일 (월)");
  // 왼쪽 줄: 카테고리 연한 색 40px 동그라미를 점선(#CDBFA9)으로 잇고, 번호는 어두운 작은 원
  assert.deepEqual(await card(page, "하카타역").locator(".cat-circle").evaluate((el) =>
    [getComputedStyle(el).width, getComputedStyle(el).backgroundColor]), ["40px", "rgb(237, 239, 242)"]);
  assert.deepEqual(await page.locator("#item-a1").evaluate((el) => {
    const line = getComputedStyle(el, "::before");
    return [line.borderLeftStyle, line.borderLeftColor];
  }), ["dotted", "rgb(205, 191, 169)"]);
  assert.equal(await styleOf(page.locator(".tl-num-badge").first(), "backgroundColor"), "rgb(43, 42, 40)");
  // 카드: 흰색, 테두리 없음, 그림자. 제목은 17px 굵게, 길면 줄임표 없이 여러 줄
  const a4card = page.locator("#item-a4 .tl-card");
  assert.deepEqual(await a4card.evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).borderTopWidth]),
    ["rgb(255, 255, 255)", "0px"]);
  assert.notEqual(await styleOf(a4card, "boxShadow"), "none");
  const a4title = page.locator("#item-a4 .tl-title");
  assert.deepEqual(await a4title.evaluate((el) => [getComputedStyle(el).fontSize, getComputedStyle(el).fontWeight]), ["17px", "800"]);
  assert.notEqual(await styleOf(a4title, "textOverflow"), "ellipsis");
  assert.ok((await a4title.boundingBox()).height > 30, "긴 제목이 한 줄로 잘렸다");
  // [지도]는 #F3ECE1 알약, 거리 표시는 흰 알약, [+]는 58px 어두운 원
  assert.equal(await styleOf(card(page, "하카타역").locator(".map-pill"), "backgroundColor"), "rgb(243, 236, 225)");
  assert.equal(await styleOf(page.locator(".dist-pill"), "backgroundColor"), "rgb(255, 255, 255)");
  assert.deepEqual(await page.locator(".fab").evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).width]),
    ["rgb(43, 42, 40)", "58px"]);
  assert.ok(await assertTextContrast(page, ".trip-view, .trip-view *") >= 10);

  // 번호는 고정한 장소에만 붙고, 장소 없는 일정은 점
  assert.deepEqual(await page.locator(".tl-num").allInnerTexts(), ["1", "2"]);
  assert.equal(await card(page, "점심").locator(".tl-dot").count(), 1);
  assert.equal(await card(page, "점심").locator(".tl-num").count(), 0);
  assert.equal(await card(page, "하카타역").getByRole("button", { name: "지도에서 1번 보기" }).count(), 1);
  assert.equal(await card(page, "하카타역").locator(".tl-meta").innerText(), "기차역 · 하카타구");
  assert.equal(await card(page, "하카타역").locator(".tl-time").innerText(), "10:00");
  // 예전 상태(확정·후보)는 사라지고 카테고리가 채워진다: 핀이 있으면 장소 묶음, 없으면 기타
  assert.equal(await card(page, "하카타역").locator(".cat-chip").innerText(), "이동");
  assert.equal(await page.locator("#item-a4 .cat-chip").innerText(), "기타");
  assert.equal(await page.locator(".tag").count(), 0);
  assert.doesNotMatch(await page.locator(".timeline").innerText(), /확정|후보|예정/);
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

  // 메모 속 주소는 #1C5FD4 밑줄 링크. 링크가 든 메모는 두 줄에서 자르지 않는다(뒤쪽 링크도 누를 수 있게)
  const memo = page.locator("#item-a4 .tl-memo");
  const memoLink = memo.locator("a.memo-link");
  assert.equal(await memoLink.count(), 1);
  assert.equal(await memoLink.getAttribute("href"), LONG_MEMO);
  assert.equal(await memoLink.getAttribute("target"), "_blank");
  assert.equal(await memoLink.getAttribute("rel"), "noopener");
  assert.equal(await memo.innerText(), A4_MEMO);
  assert.deepEqual(await memoLink.evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el).textDecorationLine]),
    ["rgb(28, 95, 212)", "underline"]);
  assert.ok(await memo.evaluate((el) => el.scrollHeight <= el.clientHeight + 1), "링크가 든 메모가 잘렸다");
  // 링크를 누르면 새 창으로 열리고 일정 시트는 열리지 않는다(그 주소는 가짜로 'ok'를 돌려준다)
  await context.route((url) => url.href === LONG_MEMO, (route) => route.fulfill({ contentType: "text/plain", body: "ok" }));
  const [opened] = await Promise.all([context.waitForEvent("page"), memoLink.click()]);
  await opened.waitForLoadState();
  assert.equal(opened.url(), LONG_MEMO);
  await opened.close();
  assert.equal(await page.locator("dialog[open]").count(), 0, "링크를 눌렀는데 일정 시트가 열렸다");
  // 링크 밖 메모 글자('지하 1층 식품관')를 누르면 지금처럼 일정 시트가 열린다
  await memo.click({ position: { x: 6, y: 8 } });
  const a4Sheet = page.locator("dialog[open]");
  assert.equal(await a4Sheet.locator("#item-title").inputValue(), LONG_TITLE);
  await a4Sheet.getByRole("button", { name: "취소", exact: true }).click();
  await a4Sheet.waitFor({ state: "detached" });

  // 긴 제목·메모도 화면 옆으로 넘치지 않는다(지도 화면에서는 일정 판이 따로 스크롤되므로 판도 본다)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `가로로 ${overflow}px 넘침`);
  const panelOverflow = await page.locator(".sheet-scroll").evaluate((el) => el.scrollWidth - el.clientWidth);
  assert.ok(panelOverflow <= 0, `일정 판이 가로로 ${panelOverflow}px 넘침`);
  await assertTapTargets(page);
  await page.screenshot({ path: path.join(SHOTS, `${tag}-timeline.png`), fullPage: true });

  // 편집 모드에서 지우기
  await page.getByRole("button", { name: "편집", exact: true }).click();
  await page.locator("#item-a4").getByRole("button", { name: "삭제" }).click();
  await page.locator("#item-a4").waitFor({ state: "detached" });
  assert.deepEqual(await cardTitles(page), ["하카타역", "점심", "캐널시티 하카타"]);
  assert.equal(await page.locator("li.tl-gap").count(), 1);

  // 여행지가 없는 빈 날: 다른 날에 고정한 장소가 모두 보이게 지도를 맞춘다(핀은 그리지 않는다)
  await page.locator(".day-pill", { hasText: "Day 2" }).click();
  await page.waitForFunction((f) => document.querySelector(".map-area [data-fit]")?.dataset.fit === f,
    `${HAKATA.lat},${HAKATA.lng};${CANAL.lat},${CANAL.lng}`);
  assert.equal(await page.locator(".map-area .fake-pin").count(), 0);
}

// ---- v8까지 만든 국내 여행: 지우지 않고, 다른 여행처럼 구글 지도로 보인다 ----
// k1: 장소를 글자로만 적은 국내 여행. k2: 해외에서 장소를 고정한 뒤 국내로 바꾼 여행(핀은 숨은 채 남아 있었다)
function domesticTrips() {
  const item = (id, title, fields = {}) =>
    ({ id, time: "", title, category: "etc", memo: "", place: "", done: false, pin: null, ...fields });
  const trip = (id, name, from, items) => ({
    id, name, start: dayFromToday(from), end: dayFromToday(from + 1), region: "domestic", dest: null,
    checklist: [{ id: `${id}-c`, text: "우산", done: false, group: "pack" }],
    days: { [dayFromToday(from)]: { notice: "주차는 공영주차장", items }, [dayFromToday(from + 1)]: { notice: "", items: [] } },
  });
  return {
    version: 2, lastTripId: null,
    trips: [
      trip("k1", "강릉 여행", 5, [item("g1", "커피거리", { time: "10:00", place: "안목해변", memo: "바다 보이는 자리" }), item("g2", "점심")]),
      trip("k2", "부산 여행", 20, [item("b1", "하카타역", { place: "하카타역", pin: { provider: "google", ...HAKATA, fetchedAt: new Date().toISOString() } })]),
    ],
  };
}

async function oldDomestic(page, context, tag) {
  await seed(context, domesticTrips());
  await page.goto(BASE + "#/");
  await page.locator(".trip-card").first().waitFor();
  assert.deepEqual(await tripNames(page), ["강릉 여행", "부산 여행"]);
  assert.doesNotMatch(await page.locator(".list-view").innerText(), /국내|해외/);

  // 적어 둔 것은 모두 그대로이고, [지도]는 구글 지도에서 그 이름으로 찾는다
  await page.locator(".trip-card", { hasText: "강릉 여행" }).click();
  await card(page, "커피거리").waitFor();
  assert.deepEqual(await cardTitles(page), ["커피거리", "점심"]);
  assert.equal(await card(page, "커피거리").locator(".tl-meta").innerText(), "안목해변");
  assert.equal(await card(page, "커피거리").locator(".tl-memo").innerText(), "바다 보이는 자리");
  assert.equal(await card(page, "커피거리").locator(".tl-time").innerText(), "10:00");
  await page.locator(".notice", { hasText: "주차는 공영주차장" }).waitFor();
  assert.equal(await page.locator(".trip-top a.head-btn", { hasText: "체크리스트" }).getAttribute("aria-label"), "체크리스트, 남은 것 1개");
  assert.equal(await card(page, "커피거리").getByRole("link", { name: "구글 지도에서 열기" }).getAttribute("href"),
    "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent("안목해변"));
  await page.screenshot({ path: path.join(SHOTS, `${tag}-old-domestic.png`) });

  // 여행지를 정하면 지도가 나온다
  await page.locator(".map-message", { hasText: "여행지를 정하거나 장소를 추가하면 지도가 보여요" }).getByRole("link", { name: "여행지 정하기" }).click();
  const dest = page.locator("fieldset.dest-field");
  await searchFor(dest, "후쿠오카");
  await dest.locator(".pinned-place", { hasText: "후쿠오카 · 일본" }).waitFor();
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await page.waitForFunction((c) => document.querySelector(".map-area [data-center]")?.dataset.center === c,
    `${FUKUOKA_CITY.lat},${FUKUOKA_CITY.lng}`);
  assert.deepEqual(await cardTitles(page), ["커피거리", "점심"]);

  // 숨어 있던 고정 장소는 도로 지도에 보인다
  await page.goto(new URL("#/trip/k2", BASE).href);
  await page.locator('.map-area .fake-pin[data-id="b1"]').waitFor();
  assert.equal(await card(page, "하카타역").locator(".tl-num").innerText(), "1");

  // 다시 열어도 그대로 있다
  await page.reload();
  await card(page, "하카타역").waitFor();
  assert.deepEqual((await storedTrips(page)).map((t) => [t.id, t.name, t.dest?.name ?? null]), [["k1", "강릉 여행", "후쿠오카"], ["k2", "부산 여행", null]]);
}

// ---- 가고 싶은 곳: 날짜를 안 정한 곳을 모아 두고, 정해지면 Day로 옮긴다 ----
const NO_WISH_YET = "가고 싶은 곳을 모아 두세요. 날짜는 나중에 정하면 돼요.";

async function wishList(page, context, tag) {
  await seed(context, fukuokaTrip());
  await page.goto(new URL("#/trip/t2", BASE).href);
  await card(page, "하카타역").waitFor();
  const sheet = page.locator("dialog[open]");
  const pins = page.locator(".map-area .fake-pin");
  const chip = (name) => sheet.locator("label.day-chip", { hasText: new RegExp(`^${name}$`) });
  const line = () => page.locator(".map-area .fake-map").getAttribute("data-line");
  const saved = async () => (await storedTrips(page)).find((t) => t.id === "t2");
  const closed = () => sheet.waitFor({ state: "detached" });
  await pins.nth(1).waitFor();
  assert.equal(await line(), "on", "Day의 장소는 점선으로 잇는다");

  // Day 줄 맨 앞의 칸. 비었으면 '모아 두기'이고, 들어가면 무엇을 하는 곳인지 적혀 있다
  assert.equal(await page.locator(".day-pills a").first().getAttribute("data-date"), "wish");
  assert.deepEqual(await wishPill(page).locator("span").allInnerTexts(), ["가고 싶은 곳", "모아 두기"]);
  await wishPill(page).click();
  await page.waitForURL(/#\/trip\/t2\?day=wish$/);
  await seen(page, NO_WISH_YET);
  assert.equal(await page.locator(".day-heading").innerText(), "가고 싶은 곳");
  assert.equal(await wishPill(page).getAttribute("aria-current"), "page");
  assert.equal(await page.getByRole("button", { name: "편집", exact: true }).count(), 0);
  assert.equal(await page.getByRole("button", { name: /안내/ }).count(), 0, "날마다의 안내는 여기 없다");

  // [+]: 날짜는 [미정]이 골라져 있고 시간 줄이 없다. 장소를 고르면 지도에 번호로 보인다
  await page.getByRole("button", { name: "가고 싶은 곳 추가", exact: true }).click();
  await sheet.locator(".sheet-title", { hasText: "가고 싶은 곳 추가" }).waitFor();
  assert.deepEqual(await sheet.locator(".day-chip").allInnerTexts(), ["미정", "Day 1", "Day 2", "Day 3"]);
  assert.ok(await chip("미정").locator("input").isChecked());
  assert.equal(await sheet.locator(".when-date").innerText(), "가고 싶은 곳");
  assert.equal(await sheet.locator("#item-time-btn").isVisible(), false, "날짜가 없는데 시간을 묻는다");
  await assertTapTargets(page, "dialog[open] .day-chip");
  await page.screenshot({ path: path.join(SHOTS, `${tag}-wish-sheet.png`) });
  await searchFor(sheet, "이치란");
  await sheet.locator(".place-result").first().click();
  await sheet.getByRole("button", { name: "저장" }).click();
  await closed();
  const ramen = card(page, "이치란 본점");
  assert.equal(await ramen.locator(".tl-num").innerText(), "1");
  assert.deepEqual(await wishPill(page).locator("span").allInnerTexts(), ["가고 싶은 곳", "1곳"]);
  await page.getByRole("button", { name: "가고 싶은 곳 추가", exact: true }).click();
  await sheet.locator("#item-title").fill("온천");
  await sheet.locator("#item-memo").fill("비 오면 가기");
  await sheet.getByRole("button", { name: "저장" }).click();
  await closed();

  // Day 1의 '점심 12:00'(완료)과 '캐널시티'를 [미정]으로: 가고 싶은 곳 화면으로 와서 강조한다. 시간·완료는 보이지 않을 뿐 지워지지 않는다
  await dayPills(page).nth(0).click();
  await card(page, "점심").getByRole("checkbox", { name: "완료" }).check();
  for (const title of ["점심", "캐널시티 하카타"]) {
    await dayPills(page).nth(0).click();
    await card(page, title).locator(".tl-title").click();
    assert.ok(await sheet.locator("#item-time-btn").isVisible());
    await chip("미정").click();
    assert.equal(await sheet.locator("#item-time-btn").isVisible(), false);
    assert.equal(await sheet.locator(".when-date").innerText(), "가고 싶은 곳");
    await sheet.getByRole("button", { name: "저장" }).click();
    await page.waitForURL(/day=wish$/);
    await page.locator(".tl-item.flash", { hasText: title }).waitFor();
  }
  assert.deepEqual(await cardTitles(page), ["이치란 본점", "온천", "점심", "캐널시티 하카타"]);
  assert.equal(await wishPill(page).locator(".day-pill-date").innerText(), "4곳");
  const lunch = card(page, "점심");
  assert.equal(await lunch.locator(".tl-time").count(), 0, "가고 싶은 곳에 시간이 보인다");
  assert.doesNotMatch(await lunch.getAttribute("class"), /\bdone\b/);
  assert.equal(await page.locator(".tl-item").getByRole("checkbox").count(), 0, "가고 싶은 곳에 완료가 있다");

  // 순서가 없으니 번호만 보이고 점선·거리·카드 사이 세로줄은 없다. 카드에는 [지도]와 [날짜]
  const numbered = await page.locator(".tl-item:has(.tl-num)").evaluateAll((els) => els.map((el, i) => `${i + 1}:${el.dataset.item}`));
  assert.equal(numbered.length, 2);
  await page.waitForFunction((want) => [...document.querySelectorAll(".map-area .fake-pin")].map((el) => `${el.dataset.n}:${el.dataset.id}`).join() === want,
    numbered.join());
  assert.equal(await line(), "off", "가고 싶은 곳을 점선으로 이었다");
  assert.equal(await page.locator(".tl-gap").count(), 0);
  assert.equal(await styleOf(page.locator(".tl-item").nth(1), "display", "::before"), "none");
  assert.deepEqual(await ramen.locator(".map-pill").allInnerTexts(), ["지도", "날짜"]);
  assert.deepEqual(await card(page, "온천").locator(".map-pill").allInnerTexts(), ["날짜"]);
  await assertTapTargets(page);
  await assertNoDoubleTapZoom(page, `${TAP_TARGETS}, .tl-body`);
  assert.ok(await assertTextContrast(page, ".trip-view, .trip-view *") >= 10);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `가로로 ${overflow}px 넘침`);
  await page.waitForTimeout(2100); // 강조가 가신 뒤에 찍는다
  await page.screenshot({ path: path.join(SHOTS, `${tag}-wish.png`) });

  // [날짜] → Day를 고르면 그날 맨 끝으로 가고, 보던 화면은 그대로다(이어서 정할 수 있게)
  await ramen.getByRole("button", { name: "날짜 정하기" }).click();
  await sheet.locator(".sheet-title", { hasText: "날짜 정하기" }).waitFor();
  await sheet.getByText("이치란 본점").waitFor();
  assert.deepEqual(await sheet.locator(".date-row").evaluateAll((els) => els.map((el) => [...el.children].map((c) => c.textContent))), [
    ["Day 1", "12월 14일 (월)", "일정 2개"], ["Day 2", "12월 15일 (화)", "비어 있음"], ["Day 3", "12월 16일 (수)", "비어 있음"]]);
  await assertTapTargets(page, "dialog[open] button");
  assert.ok(await assertTextContrast(page, "dialog[open], dialog[open] *") >= 10);
  await page.screenshot({ path: path.join(SHOTS, `${tag}-wish-date.png`) });
  await tapOutside(page, sheet); // 고르기만 하는 시트라 바깥을 눌러도 닫힌다
  await closed();
  assert.equal((await cardTitles(page)).length, 4, "고르지 않고 닫았는데 옮겨졌다");
  await ramen.getByRole("button", { name: "날짜 정하기" }).click();
  await sheet.locator(".date-row", { hasText: "Day 3" }).click();
  await page.locator(".toast[role=status]", { hasText: "Day 3으로 옮겼어요" }).waitFor();
  // 알림이 떠 있는 동안에도 그 아래 카드를 누를 수 있다(이어서 정하는데 2초씩 막지 않게)
  assert.equal(await page.evaluate(({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest(".toast")), await middle(page.locator(".toast"))), false,
    "알림이 아래를 못 누르게 가린다");
  assert.equal(await sheet.count(), 0);
  assert.match(page.url(), /day=wish$/);
  assert.deepEqual(await cardTitles(page), ["온천", "점심", "캐널시티 하카타"]);

  // 일정 시트에서 Day를 고르면 그날로 가고, 적어 둔 시간과 완료 표시가 도로 보인다
  await lunch.locator(".tl-title").click();
  await sheet.locator(".sheet-title", { hasText: "가고 싶은 곳 수정" }).waitFor();
  await chip("Day 2").click();
  assert.equal(await sheet.locator(".when-value").innerText(), "12:00");
  await sheet.getByRole("button", { name: "저장" }).click();
  await page.waitForURL(/day=2026-12-15$/);
  await page.locator(".tl-item.flash", { hasText: "점심" }).waitFor();
  assert.equal(await lunch.locator(".tl-time").innerText(), "12:00");
  assert.ok(await lunch.getByRole("checkbox", { name: "완료" }).isChecked());

  // 꾹 눌러 끌기: Day에서 '가고 싶은 곳' 칸으로, 거기서 Day 칸으로
  const cdp = await context.newCDPSession(page);
  await page.waitForTimeout(300);
  await touchDrag(cdp, page, await middle(lunch.locator(".tl-title")), await middle(wishPill(page)));
  await page.locator(".toast[role=status]", { hasText: "가고 싶은 곳으로 옮겼어요" }).waitFor();
  assert.match(page.url(), /day=2026-12-15$/);
  assert.deepEqual(await cardTitles(page), []);
  await wishPill(page).click();
  await lunch.waitFor();
  assert.deepEqual(await cardTitles(page), ["온천", "캐널시티 하카타", "점심"]);
  await touchDrag(cdp, page, await middle(card(page, "온천").locator(".tl-title")), await middle(dayPills(page).nth(0)));
  await page.locator(".toast[role=status]", { hasText: "Day 1로 옮겼어요" }).waitFor();
  assert.deepEqual(await cardTitles(page), ["캐널시티 하카타", "점심"]);
  await touchDrag(cdp, page, await middle(lunch.locator(".tl-title")), await middle(card(page, "캐널시티 하카타").locator(".cat-chip")));
  await page.waitForFunction(() => [...document.querySelectorAll(".tl-title")].map((el) => el.textContent).join() === "점심,캐널시티 하카타");

  // [편집]: 순서 바꾸기와 지우기. 그동안 [지도]·[날짜]는 숨는다
  await page.getByRole("button", { name: "편집", exact: true }).click();
  assert.equal(await page.locator(".tl-item .map-pill").count(), 0);
  await lunch.getByRole("button", { name: "아래로" }).click();
  assert.deepEqual(await cardTitles(page), ["캐널시티 하카타", "점심"]);
  await lunch.getByRole("button", { name: "삭제" }).click();
  await lunch.waitFor({ state: "detached" });
  await page.getByRole("button", { name: "완료", exact: true }).click();

  // 체크리스트에 갔다 와도, 새로 고쳐도 그대로다
  await page.locator(".trip-top a.head-btn", { hasText: "체크리스트" }).click();
  await page.getByRole("link", { name: "일정으로" }).click();
  await page.waitForURL(/#\/trip\/t2\?day=wish$/);
  await page.reload();
  await card(page, "캐널시티 하카타").waitFor();
  assert.deepEqual(await cardTitles(page), ["캐널시티 하카타"]);
  const trip = await saved();
  assert.deepEqual(trip.wishes.map((i) => i.title), ["캐널시티 하카타"]);
  assert.deepEqual(Object.values(trip.days).map((d) => d.items.map((i) => i.title)), [["하카타역", LONG_TITLE, "온천"], [], ["이치란 본점"]]);
  assert.equal(trip.days["2026-12-14"].items.at(-1).memo, "비 오면 가기");
  await card(page, "캐널시티 하카타").locator(".tl-title").click();
  await sheet.getByRole("button", { name: "삭제", exact: true }).click();
  await seen(page, NO_WISH_YET);
}

/** 여행지도 없고 날마다의 일정도 없는데 가고 싶은 곳만 모은 여행: 지도가 보이고, 30일 지난 좌표도 다시 받는다 */
async function onlyWishes(page, context) {
  const data = fukuokaTrip();
  const old = new Date(Date.now() - 40 * 86400000).toISOString();
  const [trip] = data.trips;
  const { items } = trip.days["2026-12-14"];
  Object.assign(trip, { days: {}, wishes: [items[0], { ...items[2], pin: { ...items[2].pin, fetchedAt: old } }] });
  await seed(context, data);
  await page.goto(new URL("#/trip/t2?day=wish", BASE).href);
  await page.locator('.map-area .fake-pin[data-id="a3"]').waitFor();
  await page.waitForFunction(() => {
    const [{ wishes }] = JSON.parse(localStorage.getItem("travel-app:v2")).trips;
    return wishes.find((i) => i.id === "a3").pin.fetchedAt.slice(0, 10) === new Date().toISOString().slice(0, 10);
  });
  assert.deepEqual(await page.evaluate(() => window.__fakeMaps.details), ["ChIJcanal"]);
  // 빈 날을 열면 모아 둔 곳이 모두 보이게 맞춘다
  await dayPills(page).nth(1).click();
  await page.waitForFunction((f) => document.querySelector(".map-area [data-fit]")?.dataset.fit === f,
    `${HAKATA.lat},${HAKATA.lng};${CANAL.lat},${CANAL.lng}`);
}

// ---- 날씨 ----
/** w1: 어제 떠나 17일 뒤에 끝나는 후쿠오카 여행(예보는 오늘부터 16일). w2: 여행지가 없다. w3: 40일 뒤에 떠난다 */
function weatherTrips() {
  const item = (id, title) => ({ id, time: "", title, category: "etc", memo: "", place: "", done: false, pin: null });
  const dest = { provider: "google", ...FUKUOKA_CITY, fetchedAt: new Date().toISOString() };
  const trip = (id, name, from, to, place) => ({
    id, name, start: dayFromToday(from), end: dayFromToday(to), region: "overseas", dest: place, checklist: [], wishes: [item(`${id}-w`, "온천")],
    days: { [dayFromToday(Math.max(from, 0))]: { notice: "", items: [item(`${id}-a`, "커피거리"), item(`${id}-b`, "점심"), item(`${id}-c`, "라멘집")] } },
  });
  return { version: 2, lastTripId: null, trips: [trip("w1", "후쿠오카 여행", -1, 17, dest), trip("w2", "아직 안 정한 여행", 0, 2, null), trip("w3", "먼 여행", 40, 42, dest)] };
}
const skyButton = (page) => page.getByRole("button", { name: /^날씨: / });

async function weatherLine(page, context, tag) {
  const calls = [];
  let open;
  const gate = new Promise((resolve) => (open = resolve));
  await fakeWeather(page, async (url) => {
    calls.push(url);
    await gate; // 느린 인터넷
    return forecast();
  });
  await seed(context, weatherTrips());

  // 여행지가 없거나 멀리 남은 여행은 묻지도 않는다
  for (const [id, title] of [["w2", "커피거리"], ["w3", "커피거리"]]) {
    await page.goto(new URL(`#/trip/${id}`, BASE).href);
    await card(page, title).waitFor();
    await page.waitForTimeout(200);
    assert.equal(await skyButton(page).count(), 0);
  }
  assert.deepEqual(calls, []);

  // 받기 전에는 아무것도 없고, 오면 저절로 나온다. 그 자리의 높이가 정해져 있어 목록이 밀리지 않는다
  await goto(page, "#/trip/w1");
  await card(page, "커피거리").waitFor();
  assert.equal(await page.locator(".day-heading").innerText().then((t) => t.slice(0, 5)), "Day 2", "오늘의 Day로 열린다");
  assert.equal(await skyButton(page).count(), 0);
  const at = (await card(page, "커피거리").boundingBox()).y;
  open();
  await skyButton(page).waitFor();
  assert.equal((await card(page, "커피거리").boundingBox()).y, at, "날씨가 오면서 목록이 밀렸다");
  assert.equal(await skyButton(page).innerText().then((t) => t.replace(/\s+/g, " ").trim()), "4° / 12° 비 64%");
  assert.equal(await skyButton(page).getAttribute("aria-label"), "날씨: 비, 최저 4도, 최고 12도, 비 올 확률 64%");
  assert.equal(calls.length, 1);
  assert.equal(calls[0], "https://api.open-meteo.com/v1/forecast?latitude=33.59&longitude=130.40"
    + "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=16");
  await assertTapTargets(page);
  await assertNoDoubleTapZoom(page, ".day-head button, .sky-credit a");
  assert.ok(await assertTextContrast(page, ".day-head, .day-head *, .sky-credit, .sky-credit *") >= 4);
  await page.screenshot({ path: path.join(SHOTS, `${tag}-weather.png`) });

  // 비 올 확률은 30%부터, 비나 눈 그림이 나오는 날은 낮아도 적는다. 지난 날과 예보가 없는 먼 날, 가고 싶은 곳에는 없다
  const line = async (n) => {
    await dayPills(page).nth(n - 1).click();
    await page.locator(".day-heading", { hasText: new RegExp(`^Day ${n} `) }).waitFor();
    return (await skyButton(page).count()) ? (await skyButton(page).innerText()).replace(/\s+/g, " ").trim() : null;
  };
  assert.equal(await line(3), "2° / 13°");
  assert.equal(await line(4), "0° / 14°", "29%는 적지 않는다");
  assert.equal(await line(5), "-2° / 15° 비·눈 30%");
  assert.equal(await skyButton(page).getAttribute("aria-label"), "날씨: 눈, 최저 -2도, 최고 15도, 비나 눈이 올 확률 30%");
  assert.equal(await line(6), "-4° / 16° 비 20%");
  assert.equal(await line(7), "-6° / 17°", "확률을 모르는 날");
  assert.equal(await line(17), "-26° / 27°");
  assert.equal(await line(18), null);
  assert.equal(await page.locator(".sky-credit").count(), 0);
  assert.equal(await line(1), null);
  await wishPill(page).click();
  await card(page, "온천").waitFor();
  assert.equal(await skyButton(page).count(), 0);

  // 누르면 여행 날짜 모두의 날씨. 받은 때와 출처(링크)가 있고, 바깥을 누르면 닫힌다
  assert.equal(await line(2), "4° / 12° 비 64%");
  assert.equal(await page.locator(".sky-credit a").getAttribute("href"), "https://open-meteo.com/");
  await skyButton(page).click();
  const sheet = page.locator("dialog[open]");
  await sheet.locator(".sheet-title", { hasText: "날씨" }).waitFor();
  assert.equal(await sheet.locator(".sheet-sub").innerText(), "후쿠오카시");
  await page.waitForTimeout(100);
  assert.equal(await sheet.evaluate((el) => el.scrollTop), 0, "긴 여행의 날씨가 아래로 밀린 채 열린다");
  await page.screenshot({ path: path.join(SHOTS, `${tag}-weather-sheet.png`) });
  const rows = await sheet.locator(".sky-row").evaluateAll((els) => els.map((el) => el.innerText.replace(/\s+/g, " ").trim()));
  assert.equal(rows.length, 19);
  assert.match(rows[0], /^Day 1 \d+\.\d+ . 지난 날$/);
  assert.match(rows[1], /^Day 2 \d+\.\d+ . 비 4° \/ 12° 비 64%$/);
  assert.match(rows[2], /^Day 3 \d+\.\d+ . 맑음 2° \/ 13°$/);
  assert.match(rows[17], /^Day 18 \d+\.\d+ . 아직 예보가 없어요$/);
  assert.match(await sheet.locator(".sky-note").innerText(), /^오늘 \d\d:\d\d에 받은 예보예요\.\n+Open-Meteo\.com · CC BY 4\.0$/);
  assert.deepEqual(await sheet.locator(".sky-note a").evaluateAll((els) => els.map((a) => [a.href, a.target, a.rel])), [
    ["https://open-meteo.com/", "_blank", "noopener"], ["https://creativecommons.org/licenses/by/4.0/", "_blank", "noopener"]]);
  assert.ok(await assertTextContrast(page, "dialog[open], dialog[open] *") >= 20);
  assert.ok(await sheet.evaluate((el) => el.scrollWidth <= el.clientWidth), "시트가 옆으로 넘침");
  await assertTapTargets(page, "dialog[open] button, dialog[open] a");
  await tapOutside(page, sheet);
  await sheet.waitFor({ state: "detached" });

  // 다시 열면 받아 둔 것이 바로 보인다. 3시간이 안 됐으면 다시 묻지 않는다
  await page.reload();
  await skyButton(page).waitFor();
  await page.waitForTimeout(300);
  assert.equal(calls.length, 1);
  assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).sort()), ["travel-app:v2", "travel-app:weather"]);

  // 어제 받은 예보에 든 어제 날씨는 보이지 않는다
  await page.evaluate(([yesterday, today]) => {
    const all = JSON.parse(localStorage.getItem("travel-app:weather"));
    for (const { days } of Object.values(all)) days[yesterday] = days[today];
    localStorage.setItem("travel-app:weather", JSON.stringify(all));
  }, [dayFromToday(-1), dayFromToday(0)]);
  await page.reload();
  await skyButton(page).click();
  assert.match(await sheet.locator(".sky-row").first().innerText(), /지난 날$/);
  await sheet.getByRole("button", { name: "닫기" }).click();
  await sheet.waitFor({ state: "detached" });
  assert.equal(await line(1), null);
}

/** 날씨를 못 받거나, 하던 일이 있는데 도착하거나, 끈 버전 */
async function weatherTrouble(page, context) {
  let reply = () => null; // 인터넷이 없다
  const calls = [];
  await fakeWeather(page, (url) => {
    calls.push(url);
    return reply();
  });
  await seed(context, weatherTrips());
  // 시간이 흐른 것처럼 폰 시계를 앞으로 돌릴 수 있게 한다
  await context.addInitScript(() => {
    const real = Date.now.bind(Date);
    window.later = 0;
    Date.now = () => real() + window.later;
  });
  await page.goto(new URL("#/trip/w1", BASE).href);
  await card(page, "커피거리").waitFor();
  const asked = (n) => page.waitForTimeout(150).then(() => assert.equal(calls.length, n));
  const comeBack = async () => {
    await setHidden(page, true);
    await setHidden(page, false);
  };
  await asked(1);
  assert.equal(await skyButton(page).count(), 0);

  // 못 받았으면 5분은 다시 묻지 않는다. 인터넷이 돌아오면 바로 받는다
  await comeBack();
  await asked(1);
  let give;
  reply = () => new Promise((resolve) => (give = () => resolve(forecast())));
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await asked(2);

  // 일정을 적는 시트가 열린 사이 도착: 적던 글자는 그대로이고, 뒤 화면에 날씨가 나온다
  await page.getByRole("button", { name: "일정 추가", exact: true }).click();
  const sheet = page.locator("dialog[open]");
  await sheet.locator("#item-title").fill("적던 글자");
  give();
  await skyButton(page).waitFor({ state: "attached" });
  assert.equal(await sheet.locator("#item-title").inputValue(), "적던 글자");
  await sheet.getByRole("button", { name: "취소" }).click();
  await sheet.waitFor({ state: "detached" });

  // 다른 앱을 보다 돌아왔을 때도, 받은 지 3시간이 지났으면 새로 받는다
  await comeBack();
  await asked(2);
  reply = () => forecast({ warmer: 5 });
  await page.evaluate(() => (window.later = 3 * 3600e3 + 1000));
  await comeBack();
  await page.waitForFunction(() => document.querySelector(".sky-btn")?.textContent.includes("17°"));
  await asked(3);
  await page.evaluate(() => (window.later = 0));

  // 닫아 뒀다가 4시간 뒤에 열면 새로 받는다. 그사이 카드를 끌고 있으면 놓은 뒤에 바뀐다
  const age = (hours) => page.evaluate((h) => {
    const all = JSON.parse(localStorage.getItem("travel-app:weather"));
    for (const entry of Object.values(all)) entry.at -= h * 3600e3;
    localStorage.setItem("travel-app:weather", JSON.stringify(all));
  }, hours);
  await age(3 + 4); // 앞의 것은 시계를 3시간 앞으로 돌린 채 받았다
  reply = () => new Promise((resolve) => (give = () => resolve(forecast({ warmer: 10 }))));
  await page.reload();
  await skyButton(page).waitFor();
  assert.match(await skyButton(page).innerText(), /17°/, "새로 받는 동안 옛 예보가 사라졌다");
  await asked(4);
  const cdp = await context.newCDPSession(page);
  const from = await middle(card(page, "커피거리").locator(".tl-title"));
  const last = await card(page, "라멘집").boundingBox();
  await touch(cdp, "touchStart", from);
  await page.waitForTimeout(600);
  await page.locator(".drag-ghost").waitFor();
  give();
  await stored(page, "travel-app:weather", '"max":22');
  await page.waitForTimeout(500);
  await touchSlide(cdp, page, from, { x: from.x, y: last.y + last.height - 4 });
  assert.equal(await page.locator(".drag-active").count(), 1, "끄는 중에 다시 그렸다");
  await touch(cdp, "touchEnd");
  await page.waitForFunction(() => [...document.querySelectorAll(".tl-title")].map((el) => el.textContent).join() === "점심,라멘집,커피거리");
  await page.waitForFunction(() => document.querySelector(".sky-btn")?.textContent.includes("22°"));

  // 받지 못하면 이틀 안의 것까지 보인다
  reply = () => null;
  for (const [hours, seen] of [[40, 1], [20, 0]]) {
    await age(hours);
    await page.reload();
    await card(page, "커피거리").waitFor();
    assert.equal(await skyButton(page).count(), seen, `${hours}시간 더 지났다`);
  }

  // 주소를 비운 버전: 받아 둔 것이 있어도 보이지 않고 묻지 않는다
  await context.route("**/js/config.js", (route) => route.fulfill({
    contentType: "text/javascript; charset=utf-8", body: 'export const GOOGLE_MAPS_KEY = "";\nexport const SYNC_URL = "";\nexport const WEATHER_URL = "";\n',
  }));
  await age(-60);
  const before = calls.length;
  await page.reload();
  await card(page, "커피거리").waitFor();
  await asked(before);
  assert.equal(await skyButton(page).count(), 0);
}

// ---- 좁은 폰 ----
const WIDTHS = [320, 360, 390, 412]; // 요즘 폰의 폭. 가장 좁은 것부터

/** 긴 이름과 아흐레짜리 여행으로, 옆으로 넘치거나 낱말 가운데서 줄이 바뀌는 곳이 없는지 */
async function narrowPhone(page, context) {
  const widen = (width) => page.setViewportSize({ width, height: 640 });
  await widen(WIDTHS[0]);
  const { daily, ...rest } = forecast();
  const every = (value) => daily.time.map(() => value);
  await fakeWeather(page, () => ({ ...rest, daily: { // 가장 긴 날씨 줄: -12° / 10° 비·눈 100%
    time: daily.time, weather_code: every(85), temperature_2m_max: every(10), temperature_2m_min: every(-12), precipitation_probability_max: every(100),
  } }));
  const long = "가나다라마바사아자차카타파하 가나다라마바사아자차카타파하 여행";
  const item = (id, title, over = {}) => ({ id, time: "10:00", title, category: "food", memo: long, place: long, done: false, pin: null, ...over });
  const trip = (id, from) => ({
    id, name: long, start: dayFromToday(from), end: dayFromToday(from + 8), region: "overseas",
    dest: { provider: "google", ...FUKUOKA_CITY, fetchedAt: new Date().toISOString() },
    checklist: id === "n1" ? [{ id: "k", text: long, done: false, group: "pack" }] : [], wishes: [item(`${id}-w`, long), item(`${id}-v`, "온천")],
    days: { [dayFromToday(from)]: { notice: long, items: [item(`${id}-a`, long), item(`${id}-b`, "점심")] } },
  });
  await seed(context, { version: 2, lastTripId: null, trips: [trip("n1", 5), trip("n2", 20), { ...trip("n3", 40), dest: null }] });
  const sheet = page.locator("dialog[open]");
  // 옆으로 넘치는 것, 그리고 두 줄로 갈라진 낱말("추가하/면"). 한 줄에 다 들어가지 않는 긴 이름은 갈라져도 된다
  const flaws = () => page.evaluate(() => {
    const wide = document.documentElement.scrollWidth > innerWidth ? ["화면이 옆으로 넘침"] : [];
    const seen = [...document.querySelectorAll("#app *, dialog[open] *")].filter((el) => el.getBoundingClientRect().width && !el.closest(".map-area, svg"));
    for (const el of seen) {
      const { left, right } = el.getBoundingClientRect();
      if ((right > innerWidth + 1 || left < -1) && !el.closest(".day-pills, .day-chips, .trip-chips")) wide.push(`넘침 ${el.tagName}.${el.className}`);
      for (const node of el.childNodes) {
        if (node.nodeType !== Node.TEXT_NODE) continue;
        for (const { 0: word, index } of node.data.matchAll(/\S{2,11}(?=\s|$)/g)) {
          if (index && /\S/.test(node.data[index - 1])) continue; // 더 긴 낱말의 끝
          const range = document.createRange();
          range.setStart(node, index);
          range.setEnd(node, index + word.length);
          if (new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size > 1) wide.push(`갈라짐 '${word}' .${el.className}`);
        }
      }
    }
    return wide;
  });
  const fits = async (what) => {
    const found = {};
    for (const width of WIDTHS) {
      await widen(width);
      for (const flaw of await flaws()) (found[flaw] ??= []).push(width);
    }
    await widen(WIDTHS[0]);
    assert.deepEqual(found, {}, what);
  };
  const close = async (name) => {
    await sheet.getByRole("button", { name, exact: true }).click();
    await sheet.waitFor({ state: "detached" });
  };

  await page.goto(new URL("#/", BASE).href);
  await page.locator(".hero").waitFor();
  await fits("여행 목록");
  for (const [hash, ready] of [
    ["#/new", "#trip-name"], ["#/trip/n1/edit", "#trip-name"], ["#/trip/n1/list", ".checklist-view"], ["#/trip/n3", ".map-message"], ["#/trip/n3?day=wish", ".tl-item"],
    ["#/sync", ".sync-lead"], [`#/j/1.${newSecret()}`, ".receive-view"], [OLD_TRIP_LINK.slice(OLD_TRIP_LINK.indexOf("#")), ".receive-view"], ["#/backup", ".notice-text"],
  ]) {
    await goto(page, hash);
    await page.locator(ready).first().waitFor();
    await fits(hash);
  }
  await goto(page, "#/trip/n1");
  await skyButton(page).waitFor();
  await fits("일정");
  assert.equal(await skyButton(page).innerText().then((t) => t.replace(/\s+/g, " ").trim()), "-12° / 10° 비·눈 100%");
  const tops = await skyButton(page).evaluate((el) => [...el.children].map((part) => part.getBoundingClientRect()).map(({ top, height }) => Math.round(top + height / 2)));
  assert.ok(Math.max(...tops) - Math.min(...tops) <= 2, `날씨가 두 줄이 됐다: ${tops}`);
  await skyButton(page).click();
  await fits("날씨 시트");
  await close("닫기");
  await card(page, "점심").locator(".tl-title").click();
  await fits("일정 시트");
  await close("취소");
  await wishPill(page).click();
  await card(page, "온천").waitFor();
  await fits("가고 싶은 곳");
  await card(page, "온천").locator(".tl-title").click();
  await fits("가고 싶은 곳 시트");
  await close("취소");
  await page.getByRole("button", { name: "날짜 정하기" }).first().click();
  await fits("날짜 시트");
  await close("취소");
  await goto(page, "#/trip/n2/list");
  await page.locator(".bring-btn").click();
  await fits("체크리스트 가져오기");
  await close("취소");
}

// ---- 두 폰 시험의 도구 ----
// 폰 공유 창은 가짜다: 받은 글을 __shared에 모으고, __shareMode가 ok(보냄)·abort(사용자가 닫음)·denied(열리지 않음)
async function fakeShare(context) {
  await context.addInitScript(() => {
    window.__shareMode = "ok";
    window.__shared = [];
    Navigator.prototype.share = function share(data) {
      window.__shared.push(data);
      if (window.__shareMode === "abort") return Promise.reject(new DOMException("닫음", "AbortError"));
      if (window.__shareMode === "denied") return Promise.reject(new DOMException("막힘", "NotAllowedError"));
      return Promise.resolve();
    };
  });
}

const deviceOf = (tag) => DEVICES.find(([, t]) => t === tag)[0];

/** 다른 폰: 저장 공간이 따로인 새 context. standalone이면 홈 화면 앱 안처럼 보이게 한다 */
async function otherPhone(context, tag, { standalone = false } = {}) {
  const other = await context.browser().newContext({ ...devices[deviceOf(tag)], serviceWorkers: "block" });
  other.setDefaultTimeout(WAIT);
  await fakeWeather(other);
  await useFakeMaps(other);
  await other.grantPermissions(["clipboard-read", "clipboard-write"]);
  if (standalone) {
    await other.addInitScript(() => {
      const real = window.matchMedia.bind(window);
      window.matchMedia = (q) => (q.includes("display-mode: standalone")
        ? { matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }
        : real(q));
    });
  }
  const page = await other.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  return { other, page, errors };
}

const storedTrips = async (page) => JSON.parse(await page.evaluate(() => localStorage.getItem("travel-app:v2"))).trips;

// ---- 여행 기간 달력 ----
// p1: 이번 달이 아닌 여행(2027.2.14~15), 2.15에 일정이 하나 있다
const PERIOD_TRIP = {
  version: 2,
  lastTripId: null,
  trips: [{
    id: "p1", name: "강릉 겨울", start: "2027-02-14", end: "2027-02-15", region: "overseas", dest: null, checklist: [],
    days: {
      "2027-02-14": { notice: "", items: [] },
      "2027-02-15": { notice: "", items: [
        { id: "c1", time: "", title: "커피거리", status: "planned", memo: "", place: "", done: false, pin: null },
      ] },
    },
  }],
};

async function tripPeriod(page, context, tag) {
  await seed(context, PERIOD_TRIP);
  await page.goto(new URL("#/new", BASE).href);
  const cal = page.locator("dialog.range-sheet[open]");
  const done = cal.getByRole("button", { name: "완료" });
  const rangeText = cal.locator(".range-text");
  const periodValue = page.locator("#trip-period .period-value");

  // 새 여행은 이번 달(오늘의 해·달)로 열리고, 오늘 표시가 하나 있다
  await page.locator("#trip-period").click();
  await cal.waitFor();
  const now = new Date();
  assert.equal(await cal.locator(".cal-title").innerText(), `${now.getFullYear()}년 ${now.getMonth() + 1}월`);
  assert.equal(await cal.locator(".cal-day.today").count(), 1);
  assert.equal(await rangeText.innerText(), "시작 날짜를 눌러 주세요");
  assert.ok(await done.isDisabled(), "아무것도 고르지 않으면 [완료]를 못 누른다");
  // 못 누르는 [완료]는 모래색 바탕에 흐린 글자(5.2:1)
  assert.deepEqual(await done.evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color]),
    ["rgb(241, 232, 218)", "rgb(107, 94, 82)"]);

  // 시작 → 끝: 위 글자, 사이 칸, 눌린 표시, 일요일 빨강·토요일 파랑
  await tapDay(cal, "2026-12-14");
  assert.equal(await rangeText.innerText(), dated(2026, "12.14(월) – 끝 날짜를 눌러 주세요"));
  await tapDay(cal, "2026-12-16");
  assert.equal(await rangeText.innerText(), dated(2026, "12.14(월) – 12.16(수) · 2박 3일"));
  assert.deepEqual(await cal.locator(".cal-day.in-range").evaluateAll((els) => els.map((el) => el.dataset.date)), ["2026-12-15"]);
  const day14 = cal.locator('.cal-day[data-date="2026-12-14"]');
  assert.equal(await day14.getAttribute("aria-label"), "12월 14일");
  assert.equal(await day14.getAttribute("aria-pressed"), "true");
  assert.match(await day14.getAttribute("class"), /\bis-start\b/);
  assert.match(await cal.locator('.cal-day[data-date="2026-12-16"]').getAttribute("class"), /\bis-end\b/);
  assert.equal(await cal.locator('.cal-day[data-date="2026-12-15"]').getAttribute("aria-pressed"), "false");
  assert.match(await cal.locator('.cal-day[data-date="2026-12-13"]').getAttribute("class"), /\bsun\b/);
  assert.match(await cal.locator('.cal-day[data-date="2026-12-19"]').getAttribute("class"), /\bsat\b/);
  assert.equal(await styleOf(cal.locator('.cal-day[data-date="2026-12-19"]'), "color"), "rgb(28, 95, 212)");
  // A 다이어리: 시작·끝 날은 어두운 원, 사이 날은 모래색 띠(시작 칸은 오른쪽 반만)
  assert.equal(await styleOf(day14, "backgroundColor"), "rgb(43, 42, 40)");
  assert.equal(await styleOf(cal.locator('.cal-day[data-date="2026-12-15"]').locator(".."), "backgroundColor"), "rgb(241, 232, 218)");
  assert.match(await styleOf(day14.locator(".."), "backgroundImage"), /rgb\(241, 232, 218\) 50%/);
  await assertTapTargets(page, "dialog.range-sheet .cal-day, dialog.range-sheet .cal-nav, dialog.range-sheet .sheet-buttons button");
  await assertNoDoubleTapZoom(page, "dialog.range-sheet .cal-day, dialog.range-sheet .cal-nav, dialog.range-sheet .sheet-buttons button");
  const overflow = await cal.evaluate((el) => el.scrollWidth - el.clientWidth);
  assert.ok(overflow <= 0, `달력이 가로로 ${overflow}px 넘침`);
  await page.screenshot({ path: path.join(SHOTS, `${tag}-period.png`) });
  await done.click();
  await cal.waitFor({ state: "detached" });
  assert.equal(await periodValue.innerText(), dated(2026, "12.14(월) – 12.16(수) · 2박 3일"));

  // 같은 날을 두 번 누르면 당일치기. [취소]하면 원래 기간 그대로
  await page.locator("#trip-period").click();
  await cal.waitFor();
  assert.equal(await cal.locator(".cal-title").innerText(), "2026년 12월");
  await tapDay(cal, "2026-12-20");
  await tapDay(cal, "2026-12-20");
  assert.equal(await rangeText.innerText(), dated(2026, "12.20(일) · 당일치기"));
  await cal.getByRole("button", { name: "취소" }).click();
  await cal.waitFor({ state: "detached" });
  assert.equal(await periodValue.innerText(), dated(2026, "12.14(월) – 12.16(수) · 2박 3일"));

  // 판 바깥(어두운 곳)을 눌러도 [취소]와 같다
  await page.locator("#trip-period").click();
  await cal.waitFor();
  await tapDay(cal, "2026-12-21");
  await tapOutside(page, cal);
  await cal.waitFor({ state: "detached", timeout: 2000 });
  assert.equal(await periodValue.innerText(), dated(2026, "12.14(월) – 12.16(수) · 2박 3일"));

  // 저장된 여행의 설정: 달력이 그 여행의 달에서 열린다
  await page.goto(new URL("#/trip/p1/edit", BASE).href);
  assert.equal(await periodValue.innerText(), dated(2027, "2.14(일) – 2.15(월) · 1박 2일"));
  await page.locator("#trip-period").click();
  await cal.waitFor();
  assert.equal(await cal.locator(".cal-title").innerText(), "2027년 2월");

  // 일정이 있는 2.15를 빼면 저장할 때 묻는다. '취소'하면 기간도 일정도 그대로
  await tapDay(cal, "2027-02-14");
  await tapDay(cal, "2027-02-14");
  await done.click();
  await cal.waitFor({ state: "detached" });
  page.removeAllListeners("dialog");
  const asked = new Promise((resolve) => page.once("dialog", (d) => {
    resolve(d.message());
    d.dismiss();
  }));
  await page.getByRole("button", { name: "저장" }).click();
  assert.match(await asked, /일정이 지워져요/);
  page.on("dialog", (d) => d.accept());
  assert.match(page.url(), /#\/trip\/p1\/edit$/);
  await page.goto(new URL("#/trip/p1?day=2027-02-15", BASE).href);
  await card(page, "커피거리").waitFor();
  assert.equal(await dayPills(page).count(), 2);
}

// ---- 일정을 다른 날로 옮기기 (일정 시트의 Day 칩) ----
// 후쿠오카(3일)에 더해, Day 칩이 옆으로 넘치는 열흘짜리 여행
function moveTrips() {
  const data = fukuokaTrip();
  data.trips.push({
    id: "t10", name: "열흘 여행", start: "2027-04-01", end: "2027-04-10", region: "overseas", dest: null, checklist: [],
    days: { "2027-04-09": { notice: "", items: [] } },
  });
  return data;
}

async function moveToDay(page, context, tag) {
  await seed(context, moveTrips());
  await page.goto(new URL("#/trip/t2", BASE).href);
  await card(page, "하카타역").waitFor();
  const sheet = page.locator("dialog[open]");
  const chip = (name) => sheet.locator("label.day-chip", { hasText: new RegExp(`^${name}$`) });
  const picked = () => sheet.locator("input[name=item-day]:checked").getAttribute("value");
  const addButton = page.getByRole("button", { name: "일정 추가", exact: true });

  // 옮겨도 완료 표시가 남는지 보려고 하카타역을 먼저 완료로 둔다
  await card(page, "하카타역").getByRole("checkbox", { name: "완료" }).check();

  // 시트를 열면 이 날(Day 1)이 골라져 있고, 날짜 줄에 그 날짜
  await card(page, "하카타역").locator(".tl-title").click();
  await sheet.locator(".when-day").waitFor();
  assert.equal(await sheet.locator(".when-date").innerText(), "12.14 (월)");
  assert.equal(await picked(), "2026-12-14");
  await assertTapTargets(page, "dialog[open] .day-chip");

  // Day 2를 고르면 날짜 줄이 바뀐다. 메모도 고쳐 저장하면 Day 2 화면으로 가서 그 일정을 강조한다
  await chip("Day 2").click();
  assert.equal(await sheet.locator(".when-date").innerText(), "12.15 (화)");
  await sheet.locator("#item-memo").fill("짐 맡기고 출발");
  await sheet.getByRole("button", { name: "저장" }).click();
  await page.waitForFunction(() => location.hash === "#/trip/t2?day=2026-12-15");
  await page.locator("#item-a1.flash").waitFor();
  const moved = card(page, "하카타역");
  assert.deepEqual(await cardTitles(page), ["하카타역"]);
  assert.equal(await moved.locator(".tl-num").innerText(), "1");
  assert.equal(await moved.locator(".tl-time").innerText(), "10:00");
  assert.equal(await moved.locator(".cat-chip").innerText(), "이동", "카테고리가 그대로");
  assert.equal(await moved.locator(".tl-memo").innerText(), "짐 맡기고 출발");
  assert.ok(await moved.getByRole("checkbox", { name: "완료" }).isChecked(), "완료 표시가 그대로");

  // Day 1에는 없고, 번호는 캐널시티가 1번
  await page.locator(".day-pill", { hasText: "Day 1" }).click();
  await card(page, "캐널시티 하카타").waitFor();
  assert.deepEqual(await cardTitles(page), ["점심", "캐널시티 하카타", LONG_TITLE]);
  assert.deepEqual(await page.locator(".tl-num").allInnerTexts(), ["1"]);

  // 새 일정은 보고 있는 날(Day 2)이 골라져 있다. Day 3을 골라 저장하면 Day 3 맨 끝에 붙는다
  await page.locator(".day-pill", { hasText: "Day 2" }).click();
  await card(page, "하카타역").waitFor();
  await addButton.click();
  await sheet.locator(".when-day").waitFor();
  assert.equal(await picked(), "2026-12-15");
  assert.equal(await sheet.locator(".when-date").innerText(), "12.15 (화)");
  await sheet.locator("#item-title").fill("공항 가기");
  await chip("Day 3").click();
  await sheet.getByRole("button", { name: "저장" }).click();
  await page.waitForFunction(() => location.hash === "#/trip/t2?day=2026-12-16");
  await page.locator(".tl-item.flash", { hasText: "공항 가기" }).waitFor();
  assert.deepEqual(await cardTitles(page), ["공항 가기"]);

  // 날이 많으면 칩 줄만 옆으로 밀리고 시트는 넘치지 않는다. 고른 날(Day 9) 칩이 보이는 자리에 있다
  await page.goto(new URL("#/trip/t10?day=2027-04-09", BASE).href);
  await seen(page, "이 날 일정이 아직 없어요");
  await addButton.click();
  await sheet.locator(".when-day").waitFor();
  assert.equal(await picked(), "2027-04-09");
  const chips = sheet.locator(".day-chips");
  const { sw, cw } = await chips.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth }));
  assert.ok(sw > cw, `열흘이면 칩 줄이 옆으로 넘친다 (${sw} <= ${cw})`);
  const sheetOverflow = await sheet.evaluate((el) => el.scrollWidth - el.clientWidth);
  assert.ok(sheetOverflow <= 0, `일정 시트가 가로로 ${sheetOverflow}px 넘침`);
  const inView = await chips.evaluate((el) => {
    const c = el.querySelector("input:checked").closest("label").getBoundingClientRect();
    const r = el.getBoundingClientRect();
    return c.left >= r.left - 1 && c.right <= r.right + 1;
  });
  assert.ok(inView, "고른 날(Day 9) 칩이 보인다");
  await page.screenshot({ path: path.join(SHOTS, `${tag}-day-chips.png`) });
}

// ---- 꾹 눌러 끌어 옮기기 (크롬 터치 신호) ----
// 후쿠오카(지도 판 안에서 스크롤)와 일정 14개짜리 긴 하루(창이 스크롤)
function dragTrips() {
  const data = fukuokaTrip();
  data.trips.push({ ...LONG_DAY.trips[0], dest: null, checklist: [] });
  return data;
}

/** 손가락 하나의 터치 신호. p가 없으면 손을 뗀다 */
const touch = (cdp, type, p) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: p ? [{ x: p.x, y: p.y }] : [] });

async function touchSlide(cdp, page, from, to, steps = 12) {
  for (let i = 1; i <= steps; i++) {
    await touch(cdp, "touchMove", { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps });
    await page.waitForTimeout(16);
  }
}

/** 꾹 누르고(hold ms) 끌어서, stay ms 머문 뒤 놓는다 */
async function touchDrag(cdp, page, from, to, { hold = 600, stay = 0 } = {}) {
  await touch(cdp, "touchStart", from);
  await page.waitForTimeout(hold);
  await touchSlide(cdp, page, from, to);
  if (stay) await page.waitForTimeout(stay);
  await touch(cdp, "touchEnd");
}

const middle = async (loc) => {
  const b = await loc.boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
// 제목이 똑같은 카드('일정 1'이 '일정 10'과 섞이지 않게)
const exactCard = (page, title) => page.locator(".tl-item", { has: page.locator(".tl-title", { hasText: new RegExp(`^${title}$`) }) });

async function longPressDrag(page, context, tag) {
  await seed(context, dragTrips());
  await page.goto(new URL("#/trip/t2", BASE).href);
  await card(page, "하카타역").waitFor();
  const cdp = await context.newCDPSession(page);
  const ghost = page.locator(".drag-ghost");
  const sheet = page.locator("dialog[open]");
  assert.deepEqual(await cardTitles(page), ["하카타역", "점심", "캐널시티 하카타", LONG_TITLE]);
  await assertNoDoubleTapZoom(page, `${TAP_TARGETS}, .tl-body`);

  // 짧게 누르면 지금처럼 일정 시트가 열린다
  await card(page, "점심").locator(".tl-title").tap();
  await sheet.waitFor();
  await sheet.getByRole("button", { name: "취소" }).click();
  await sheet.waitFor({ state: "detached" });

  // 목록을 크게 해서(판 손잡이) 네 카드가 다 보이게 한다
  await page.locator(".sheet-handle").click();
  await page.locator(".sheet-high").waitFor();
  await page.waitForTimeout(400);

  // 0.6초 누르면 들린다(복제본, 원래 자리는 빈칸). 캐널시티 아래로 끌어 놓으면 순서와 번호가 바뀐다
  const from = await middle(card(page, "하카타역").locator(".tl-title"));
  const canal = await card(page, "캐널시티 하카타").boundingBox();
  await touch(cdp, "touchStart", from);
  await page.waitForTimeout(600);
  await ghost.waitFor();
  assert.match(await page.locator("#item-a1").getAttribute("class"), /\bdrag-origin\b/); // 들린 복제본이 아니라 원래 자리
  await touchSlide(cdp, page, from, { x: from.x, y: canal.y + canal.height - 4 });
  await page.screenshot({ path: path.join(SHOTS, `${tag}-drag.png`) });
  await touch(cdp, "touchEnd");
  await ghost.waitFor({ state: "detached" });
  const moved = ["점심", "캐널시티 하카타", "하카타역", LONG_TITLE];
  assert.deepEqual(await cardTitles(page), moved);
  assert.equal(await card(page, "캐널시티 하카타").locator(".tl-num").innerText(), "1");
  assert.equal(await card(page, "하카타역").locator(".tl-num").innerText(), "2");
  assert.equal(await sheet.count(), 0, "끌어 놓은 뒤에는 일정 시트가 열리지 않는다");
  await page.reload();
  await card(page, "하카타역").waitFor();
  assert.deepEqual(await cardTitles(page), moved);

  // 바로 밀면 스크롤일 뿐 들리지 않는다
  const lunch = await middle(card(page, "점심").locator(".tl-title"));
  await touch(cdp, "touchStart", lunch);
  for (let i = 1; i <= 2; i++) await touch(cdp, "touchMove", { x: lunch.x, y: lunch.y - 20 * i });
  await touch(cdp, "touchEnd");
  await page.waitForTimeout(600);
  assert.equal(await ghost.count(), 0, "바로 밀었는데 들림");
  assert.deepEqual(await cardTitles(page), moved);

  // 완료 동그라미를 꾹 눌러도 들리지 않는다. 끌기 뒤에도 완료는 그대로 눌린다
  const check = page.locator("#item-a2 .check-hit");
  await touch(cdp, "touchStart", await middle(check));
  await page.waitForTimeout(600);
  assert.equal(await ghost.count(), 0, "완료 동그라미에서 들림");
  await touch(cdp, "touchEnd");
  await page.waitForTimeout(300);
  assert.deepEqual(await cardTitles(page), moved);
  const was = await page.locator("#item-a2 .item-check").isChecked();
  await check.tap();
  await page.waitForFunction((w) => document.querySelector("#item-a2 .item-check")?.checked === !w, was);

  // Day 2 버튼 위에 놓으면 그날 맨 끝으로 옮기고 알려 준다. 화면은 그대로 Day 1
  const hash = new URL(page.url()).hash;
  const day2 = page.locator(".day-pill", { hasText: "Day 2" });
  const lunchNow = await middle(card(page, "점심").locator(".tl-title"));
  await touch(cdp, "touchStart", lunchNow);
  await page.waitForTimeout(600);
  await ghost.waitFor();
  await touchSlide(cdp, page, lunchNow, await middle(day2));
  assert.match(await day2.getAttribute("class"), /\bdrop-target\b/);
  await touch(cdp, "touchEnd");
  await ghost.waitFor({ state: "detached" });
  await page.locator(".toast[role=status]", { hasText: "Day 2로 옮겼어요" }).waitFor();
  assert.equal(new URL(page.url()).hash, hash);
  assert.deepEqual(await cardTitles(page), ["캐널시티 하카타", "하카타역", LONG_TITLE]);
  await day2.click();
  await card(page, "점심").waitFor();
  assert.deepEqual(await cardTitles(page), ["점심"]);

  // 편집 모드에서는 꾹 눌러도 들리지 않는다(↑↓만)
  await page.locator(".day-pill", { hasText: "Day 1" }).click();
  await card(page, "하카타역").waitFor();
  await page.getByRole("button", { name: "편집", exact: true }).click();
  await touch(cdp, "touchStart", await middle(card(page, "하카타역").locator(".tl-title")));
  await page.waitForTimeout(600);
  assert.equal(await ghost.count(), 0, "편집 모드에서 들림");
  await touch(cdp, "touchEnd");
  // 편집 모드에서 꾹 눌렀다 떼면 길게 누른 '누르기'라 일정 시트가 열리기도 한다(아이폰): 열렸으면 닫는다
  await page.waitForTimeout(300);
  if (await sheet.count()) {
    await sheet.getByRole("button", { name: "취소" }).click();
    await sheet.waitFor({ state: "detached" });
  }
  await page.getByRole("button", { name: "완료", exact: true }).click();

  // 긴 하루(창이 스크롤): 화면 아래 끝에 머물면 저절로 내려가고, 놓으면 일정 1이 아래로 옮겨진다
  await page.goto(new URL("#/trip/t1", BASE).href);
  await exactCard(page, "일정 1").waitFor();
  const first = await middle(exactCard(page, "일정 1").locator(".tl-title"));
  await touchDrag(cdp, page, first, { x: first.x, y: page.viewportSize().height - 8 }, { stay: 1500 });
  await ghost.waitFor({ state: "detached" });
  const titles = await cardTitles(page);
  assert.ok(titles.indexOf("일정 1") > 0, `일정 1이 그대로 맨 위: ${titles}`);
  assert.ok(await page.evaluate(() => window.scrollY) > 0, "끝에 머물렀는데 저절로 내려가지 않음");

  // 노트북: 마우스로 꾹 누른 채 끌어도 옮겨진다
  const desk = await context.browser().newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: "block" });
  await fakeWeather(desk);
  try {
    await seed(desk, dragTrips());
    const dp = await desk.newPage();
    const deskErrors = [];
    dp.on("pageerror", (e) => deskErrors.push(e.message));
    await dp.goto(new URL("#/trip/t1", BASE).href);
    await exactCard(dp, "일정 3").waitFor();
    const m3 = await middle(exactCard(dp, "일정 3").locator(".tl-title"));
    const m1 = await middle(exactCard(dp, "일정 1").locator(".tl-title"));
    await dp.mouse.move(m3.x, m3.y);
    await dp.mouse.down();
    await dp.waitForTimeout(600);
    await dp.locator(".drag-ghost").waitFor();
    for (let i = 1; i <= 10; i++) await dp.mouse.move(m3.x, m3.y + ((m1.y - 20 - m3.y) * i) / 10);
    await dp.mouse.up();
    await dp.locator(".drag-ghost").waitFor({ state: "detached" });
    assert.deepEqual((await cardTitles(dp)).slice(0, 3), ["일정 3", "일정 1", "일정 2"]);
    assert.equal(await dp.locator("dialog[open]").count(), 0, "마우스로 놓은 뒤 일정 시트가 열림");
    assert.deepEqual(deskErrors, []);
  } finally {
    await desk.close();
  }
}

// ---- 체크리스트: 네 칸(챙길 것·살 것·할 일·기타)에 적고 네모 칸으로 체크한다 ----
const hasFocus = (loc) => loc.evaluate((el) => el === document.activeElement);
const checklistLink = (page) => page.locator(".trip-top a.head-btn", { hasText: "체크리스트" });
const checkSection = (page, group) => page.locator(`.check-group[data-group="${group}"]`);
const sectionTexts = (page, group) => checkSection(page, group).locator(".check-text").allInnerTexts();
const sectionCount = (page, group, text) => checkSection(page, group).locator(".check-count", { hasText: text }).waitFor();

async function checklist(page, context, tag) {
  const data = fukuokaTrip();
  data.trips[0].checklist = [{ id: "c-old", text: "여권", done: false }]; // 칸(group)이 없는 예전 항목
  await seed(context, data);
  await page.goto(new URL("#/trip/t2?day=2026-12-15", BASE).href);
  await checklistLink(page).waitFor();
  assert.equal(await checklistLink(page).getAttribute("aria-label"), "체크리스트, 남은 것 1개");
  await assertTapTargets(page);
  await checklistLink(page).click();
  await page.waitForURL(/#\/trip\/t2\/list\?day=2026-12-15$/);
  await page.locator(".checklist-view h1", { hasText: "체크리스트" }).waitFor();
  assert.equal(await page.locator(".checklist-view .trip-dates").innerText(), "후쿠오카 여행");

  // 네 칸이 이 순서로 늘 보인다. 예전 항목은 '기타'에, 빈 칸에는 수가 없다
  assert.deepEqual(await page.locator(".check-group-name").allInnerTexts(), ["챙길 것", "살 것", "할 일", "기타"]);
  assert.deepEqual(await sectionTexts(page, "etc"), ["여권"]);
  assert.equal(await checkSection(page, "pack").locator(".check-count").count(), 0);
  assert.equal(await checkSection(page, "etc").locator(".check-count").innerText(), "0/1");
  const pack = page.locator("#check-text-pack");
  const buy = page.locator("#check-text-buy");
  const todo = page.locator("#check-text-todo");
  assert.equal(await pack.getAttribute("placeholder"), "＋ 챙길 것 추가");
  assert.equal(await buy.getAttribute("aria-label"), "살 것 추가");

  // 칸마다 붙인다(엔터나 [추가]). 붙인 뒤에도 그 칸에 커서가 남아 바로 다음 것을 적는다
  await pack.fill("동전파스");
  await pack.press("Enter");
  await checkSection(page, "pack").locator(".check-row", { hasText: "동전파스" }).waitFor();
  assert.equal(await pack.inputValue(), "");
  assert.ok(await hasFocus(pack), "엔터로 추가한 뒤 그 칸에 커서가 없음");
  await buy.fill("로이스 초콜릿");
  await checkSection(page, "buy").getByRole("button", { name: "추가", exact: true }).click();
  await checkSection(page, "buy").locator(".check-row", { hasText: "로이스 초콜릿" }).waitFor();
  assert.equal(await buy.inputValue(), "");
  assert.ok(await hasFocus(buy), "[추가]를 누른 뒤 그 칸에 커서가 없음");
  await pack.fill("   ");
  await pack.press("Enter");
  assert.deepEqual(await sectionTexts(page, "pack"), ["동전파스"]);
  await pack.fill("<b>굵게</b>");
  await pack.press("Enter");
  await pack.fill(LONG_MEMO);
  await pack.press("Enter");
  await checkSection(page, "pack").locator(".check-row").nth(2).waitFor();
  assert.deepEqual(await sectionTexts(page, "pack"), ["동전파스", "<b>굵게</b>", LONG_MEMO]);
  assert.deepEqual(await sectionTexts(page, "buy"), ["로이스 초콜릿"]);
  assert.equal(await page.locator(".check-list b").count(), 0, "적은 글자가 HTML로 그려짐");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `체크리스트가 옆으로 ${overflow}px 넘침`);

  // 네모 체크: 체크해도 그 자리에 있고 줄을 긋지 않는다. 글자만 흐려지고 칸의 수가 바뀐다
  const box = page.getByRole("checkbox", { name: "동전파스" });
  assert.ok(Number.parseFloat(await box.evaluate((el) => getComputedStyle(el).borderTopLeftRadius)) <= 8, "체크칸이 네모가 아님");
  await box.click();
  await sectionCount(page, "pack", "1/3");
  assert.ok(await box.isChecked());
  assert.equal(await box.evaluate((el) => getComputedStyle(el).backgroundColor), "rgb(43, 42, 40)");
  assert.deepEqual(await sectionTexts(page, "pack"), ["동전파스", "<b>굵게</b>", LONG_MEMO], "체크한 줄이 자리를 옮김");
  const doneText = checkSection(page, "pack").locator(".check-text", { hasText: "동전파스" });
  assert.equal(await doneText.evaluate((el) => getComputedStyle(el).textDecorationLine), "none", "줄이 그어짐");
  assert.equal(await doneText.evaluate((el) => getComputedStyle(el).color), "rgb(107, 94, 82)");
  assert.equal(await page.getByText("체크한 것").count(), 0);

  // 적다 만 글자는 칸마다 따로 남는다: 다른 줄을 체크·풀기·고쳐도 지워지지 않는다
  await todo.fill("환전");
  await buy.fill("선크림");
  await box.click();
  await sectionCount(page, "pack", "0/3");
  assert.equal(await todo.inputValue(), "환전", "체크를 풀자 할 일 칸에 적던 글자가 지워짐");
  assert.equal(await buy.inputValue(), "선크림", "체크를 풀자 살 것 칸에 적던 글자가 지워짐");

  // 글자를 누르면 고치기 시트: 내용과 칸 고르기(지금 칸이 골라져 있다). 비우고 저장하면 안내
  const sheet = page.locator("dialog[open]");
  await page.getByRole("button", { name: "로이스 초콜릿", exact: true }).click();
  await sheet.locator(".sheet-title", { hasText: "체크리스트 고치기" }).waitFor();
  assert.equal(await sheet.locator("#check-edit").inputValue(), "로이스 초콜릿");
  assert.deepEqual(await sheet.locator(".seg").allInnerTexts(), ["챙길 것", "살 것", "할 일", "기타"]);
  assert.equal(await sheet.locator("input[name=check-group]:checked").getAttribute("value"), "buy");
  await assertInputFont(page, TEXT_INPUTS("dialog[open]"));
  await assertTapTargets(page, "dialog[open] button, dialog[open] .seg span");
  await sheet.locator("#check-edit").fill("로이스 생초콜릿");
  await sheet.getByRole("button", { name: "저장" }).click();
  await sheet.waitFor({ state: "detached" });
  assert.deepEqual(await sectionTexts(page, "buy"), ["로이스 생초콜릿"]);
  assert.equal(await todo.inputValue(), "환전", "다른 줄을 고치자 적던 글자가 지워짐");
  await page.getByRole("button", { name: "로이스 생초콜릿", exact: true }).click();
  await sheet.locator("#check-edit").fill("");
  await sheet.getByRole("button", { name: "저장" }).click();
  await sheet.getByText("내용을 입력해 주세요").waitFor();
  await sheet.getByRole("button", { name: "취소" }).click();
  await sheet.waitFor({ state: "detached" });
  assert.deepEqual(await sectionTexts(page, "buy"), ["로이스 생초콜릿"]);

  // 칸 옮기기: 체크한 '동전파스'를 할 일로 → 할 일 칸 맨 아래, 체크는 그대로, 적던 글자도 그대로
  await box.click();
  await sectionCount(page, "pack", "1/3");
  await page.getByRole("button", { name: "동전파스", exact: true }).click();
  await sheet.locator(".seg", { hasText: "할 일" }).click();
  await sheet.getByRole("button", { name: "저장" }).click();
  await sheet.waitFor({ state: "detached" });
  assert.deepEqual(await sectionTexts(page, "pack"), ["<b>굵게</b>", LONG_MEMO]);
  assert.deepEqual(await sectionTexts(page, "todo"), ["동전파스"]);
  assert.ok(await page.getByRole("checkbox", { name: "동전파스" }).isChecked(), "칸을 옮기자 체크가 풀림");
  assert.equal(await checkSection(page, "todo").locator(".check-count").innerText(), "1/1");
  assert.equal(await todo.inputValue(), "환전", "칸을 옮기자 적던 글자가 지워짐");

  // [삭제]는 한 번 묻는다: '취소'하면 그대로, '확인'하면 사라진다
  await page.getByRole("button", { name: "<b>굵게</b>", exact: true }).click();
  page.removeAllListeners("dialog");
  const asked = new Promise((resolve) => page.once("dialog", (d) => {
    resolve(d.message());
    d.dismiss();
  }));
  await sheet.getByRole("button", { name: "삭제" }).click();
  assert.equal(await asked, "'<b>굵게</b>'을(를) 지울까요?");
  page.on("dialog", (d) => d.accept());
  assert.equal(await sheet.count(), 1, "삭제를 취소했는데 시트가 닫힘");
  await sheet.getByRole("button", { name: "삭제" }).click();
  await sheet.waitFor({ state: "detached" });
  assert.deepEqual(await sectionTexts(page, "pack"), [LONG_MEMO]);
  assert.equal(await buy.inputValue(), "선크림", "다른 줄을 지우자 적던 글자가 지워짐");
  await todo.fill("");
  await buy.fill("");

  await assertTapTargets(page, ".checklist-view a, .checklist-view button, .checklist-view input[type=checkbox]");
  await assertNoDoubleTapZoom(page, ".checklist-view a, .checklist-view button, .checklist-view input, .checklist-view label");
  await assertInputFont(page, TEXT_INPUTS(".checklist-view"));
  await page.screenshot({ path: path.join(SHOTS, `${tag}-checklist.png`), fullPage: true });

  // 새로 고침해도 그대로. 저장된 항목마다 칸(group)이 있다
  await page.reload();
  await checkSection(page, "todo").locator(".check-row").first().waitFor();
  assert.deepEqual(await sectionTexts(page, "todo"), ["동전파스"]);
  assert.ok(await page.getByRole("checkbox", { name: "동전파스" }).isChecked());
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("travel-app:v2")).trips[0].checklist.map((c) => [c.text, c.group]));
  assert.deepEqual(saved, [["여권", "etc"], ["로이스 생초콜릿", "buy"], [LONG_MEMO, "pack"], ["동전파스", "todo"]]);

  // ←: 보던 날의 일정 화면으로. 머리줄에 모든 칸을 합친 남은 수가 보인다
  await page.getByRole("link", { name: "일정으로" }).click();
  await page.waitForURL(/#\/trip\/t2\?day=2026-12-15$/);
  await checklistLink(page).waitFor();
  assert.equal(await checklistLink(page).getAttribute("aria-label"), "체크리스트, 남은 것 3개");
  assert.equal(await checklistLink(page).locator(".head-badge").innerText(), "3");
  await assertTapTargets(page);
  await page.screenshot({ path: path.join(SHOTS, `${tag}-checklist-head.png`) });

  // 없는 여행의 체크리스트 주소는 여행 목록으로
  await page.goto(new URL("#/trip/nope/list", BASE).href);
  await page.locator(".trip-card", { hasText: "후쿠오카 여행" }).waitFor();
}

// ---- 지난 여행의 체크리스트 가져오기 ----
/** 새 여행 하나와, 체크리스트가 든 지난 여행 둘·나중 여행 하나·빈 여행 하나 */
function bringTrips() {
  let n = 0;
  const lines = (list) => list.map(([text, group, done = true]) => ({ id: `c${++n}`, text, group, done }));
  const trip = (id, name, start, checklist) =>
    ({ id, name, start, end: start, region: "overseas", dest: null, days: {}, wishes: [], checklist: lines(checklist) });
  return {
    version: 2, lastTripId: null,
    trips: [
      trip("t-now", "오사카 여행", "2027-03-01", []),
      trip("t-spring", "봄 여행", "2027-05-01", [["돗자리", "pack"]]),
      trip("t-jeju", "제주 여행", "2026-05-01", [["선크림", "pack"], ["여 권", "pack"], ["감귤 초콜릿", "buy"]]),
      trip("t-fuk", "후쿠오카 여행", "2026-12-14", [["여권", "pack"], ["동전파스", "buy"], ["충전기", "pack", false], ["환전", "todo"],
        ["우산", "pack"], ["<b>굵게</b>", "etc"], [LONG_MEMO, "etc"]]),
      trip("t-empty", "빈 여행", "2026-11-01", []),
    ],
  };
}

async function bringChecks(page, context, tag) {
  await seed(context, bringTrips());
  await page.goto(new URL("#/trip/t-now/list", BASE).href);
  const bring = page.getByRole("button", { name: "지난 여행에서 가져오기", exact: true });
  const sheet = page.locator("dialog[open]");
  const chip = (name) => sheet.locator(".trip-chip", { hasText: name });
  const line = (text) => sheet.getByRole("checkbox", { name: text, exact: true });
  const ticked = () => sheet.locator(".bring-row:has(input:checked)").allInnerTexts();
  const go = () => sheet.locator("button[type=submit]");
  const shown = () => sheet.locator(".bring-group").evaluateAll((els) => els.map((el) =>
    [el.querySelector("legend").textContent, ...[...el.querySelectorAll(".bring-row")].map((r) => r.textContent)]));

  // 목록이 비었으면 단추가 맨 위에 있다
  await bring.waitFor();
  const top = async (loc) => (await loc.boundingBox()).y;
  assert.ok(await top(bring) < await top(page.locator(".check-group").first()), "빈 목록인데 단추가 맨 위가 아니다");
  await assertTapTargets(page, ".checklist-view button, .checklist-view a");
  await page.screenshot({ path: path.join(SHOTS, `${tag}-bring-button.png`) });

  // 지난 여행부터 가까운 순. 칸마다 나눠 보이고 '챙길 것'만 미리 골라져 있다
  await bring.click();
  await sheet.locator(".sheet-title", { hasText: "지난 여행에서 가져오기" }).waitFor();
  assert.deepEqual(await sheet.locator(".trip-chip").evaluateAll((els) => els.map((el) => [...el.querySelectorAll("span span")].map((c) => c.textContent))),
    [["후쿠오카 여행", "2026.12"], ["제주 여행", "2026.5"], ["봄 여행", "2027.5"]]);
  assert.ok(await chip("후쿠오카").locator("input").isChecked());
  assert.deepEqual(await shown(), [["챙길 것", "여권", "충전기", "우산"], ["살 것", "동전파스"], ["할 일", "환전"], ["기타", "<b>굵게</b>", LONG_MEMO]]);
  assert.equal(await sheet.locator(".bring-row b").count(), 0, "적은 글자가 HTML로 그려짐");
  assert.deepEqual(await ticked(), ["여권", "충전기", "우산"]);
  assert.equal(await go().innerText(), "3개 가져오기");
  await assertTapTargets(page, "dialog[open] button, dialog[open] .trip-chip, dialog[open] .bring-row");
  await assertNoDoubleTapZoom(page, "dialog[open] button, dialog[open] label, dialog[open] input");
  assert.ok(await assertTextContrast(page, "dialog[open], dialog[open] *") >= 10);
  assert.ok(await sheet.evaluate((el) => el.scrollWidth <= el.clientWidth), "시트가 옆으로 넘침");
  await page.screenshot({ path: path.join(SHOTS, `${tag}-bring.png`) });

  // 고른 것은 여행마다 따로 기억한다. 하나도 고르지 않으면 누를 수 없다
  await line("우산").uncheck();
  await line("동전파스").check();
  assert.equal(await go().innerText(), "3개 가져오기");
  await chip("제주").click();
  assert.deepEqual(await shown(), [["챙길 것", "선크림", "여 권"], ["살 것", "감귤 초콜릿"]]);
  assert.equal(await go().innerText(), "2개 가져오기");
  for (const text of ["선크림", "여 권"]) await line(text).uncheck();
  assert.ok(await go().isDisabled());
  await chip("후쿠오카").click();
  assert.deepEqual(await ticked(), ["여권", "충전기", "동전파스"]);

  // [취소]하면 그대로다
  await sheet.getByRole("button", { name: "취소" }).click();
  await sheet.waitFor({ state: "detached" });
  assert.equal(await page.locator(".check-row").count(), 0);

  // 가져온 줄은 같은 칸에, 체크가 풀린 채 들어온다. 적다 만 글자는 그대로다
  await page.locator("#check-text-todo").fill("숙소 예약");
  await bring.click();
  await line("우산").uncheck();
  await line("동전파스").check();
  await go().click();
  await sheet.waitFor({ state: "detached" });
  await page.locator(".toast[role=status]", { hasText: "3개를 가져왔어요" }).waitFor();
  assert.deepEqual(await sectionTexts(page, "pack"), ["여권", "충전기"]);
  assert.deepEqual(await sectionTexts(page, "buy"), ["동전파스"]);
  assert.equal(await page.locator(".check-row input:checked").count(), 0, "가져온 줄이 체크돼 있다");
  assert.equal(await page.locator("#check-text-todo").inputValue(), "숙소 예약");
  assert.ok(await top(bring) > await top(page.locator(".check-group").last()), "목록이 있는데 단추가 맨 아래가 아니다");
  await bring.scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(SHOTS, `${tag}-bring-after.png`) });

  // 이미 있는 줄은 띄어쓰기가 달라도 다시 보이지 않는다. 다 가져와서 남은 여행이 하나면 여행 이름만 보인다
  await bring.click();
  assert.deepEqual(await shown(), [["챙길 것", "우산"], ["할 일", "환전"], ["기타", "<b>굵게</b>", LONG_MEMO]]);
  await chip("제주").click();
  assert.deepEqual(await shown(), [["챙길 것", "선크림"], ["살 것", "감귤 초콜릿"]]);
  await chip("봄 여행").click();
  await go().click();
  for (const [name, more] of [["후쿠오카", ["환전", "<b>굵게</b>", LONG_MEMO]], ["제주", ["감귤 초콜릿"]]]) {
    await sheet.waitFor({ state: "detached" });
    await bring.click();
    if (name === "제주") {
      assert.equal(await sheet.locator(".trip-chip").count(), 0);
      assert.equal(await sheet.locator(".sheet-sub").innerText(), "제주 여행 · 2026.5");
    } else await chip(name).click();
    for (const text of more) await line(text).check();
    await go().click();
  }
  await sheet.waitFor({ state: "detached" });
  assert.equal(await bring.count(), 0, "가져올 것이 없는데 단추가 있다");
  assert.deepEqual(await sectionTexts(page, "pack"), ["여권", "충전기", "돗자리", "우산", "선크림"]);

  // 새로 고쳐도 그대로이고, 가져온 여행의 체크리스트는 바뀌지 않는다
  await page.reload();
  await checkSection(page, "pack").locator(".check-row").first().waitFor();
  const trips = await storedTrips(page);
  const before = bringTrips().trips;
  for (const id of ["t-spring", "t-jeju", "t-fuk"]) {
    assert.deepEqual(trips.find((t) => t.id === id).checklist, before.find((t) => t.id === id).checklist);
  }
  const now = trips.find((t) => t.id === "t-now").checklist;
  assert.equal(now.length, 10);
  assert.ok(now.every((c) => !c.done && !/^c\d+$/.test(c.id)), "체크나 번호까지 가져왔다");
}

// ---- 지도 판 (가짜 지도) ----
const FUKUOKA_CITY ={ placeId: "ChIJfukuoka", name: "후쿠오카시", lat: 33.5902, lng: 130.4017 };

// t3: 여행지 후쿠오카, Day 1은 장소 없는 일정 6개 뒤에 하카타역(30일 지난 핀)·점심·캐널시티(핀), Day 2는 비어 있다
// t4: 여행지도 고정 장소도 없는 여행
function mapTrips() {
  const fresh = new Date().toISOString();
  const old = new Date(Date.now() - 40 * 86400000).toISOString();
  const pin = (place, fetchedAt = fresh) => ({ provider: "google", ...place, fetchedAt });
  const item = (id, title, fields = {}) =>
    ({ id, time: "", title, status: "planned", memo: "", place: "", done: false, pin: null, ...fields });
  return {
    version: 2,
    lastTripId: null,
    trips: [
      {
        id: "t3", name: "후쿠오카 지도", start: "2026-12-14", end: "2026-12-15", region: "overseas",
        dest: { provider: "google", ...FUKUOKA_CITY, fetchedAt: fresh },
        days: {
          "2026-12-14": { notice: "", items: [
            ...Array.from({ length: 6 }, (_, i) => item(`f${i + 1}`, `자유 일정 ${i + 1}`)),
            item("a1", "하카타역", { place: "하카타역", pin: pin(HAKATA, old) }),
            item("a2", "점심"),
            item("a3", "캐널시티 하카타", { place: "캐널시티 하카타", pin: pin(CANAL), category: "bar" }),
          ] },
        },
      },
      { id: "t4", name: "아직 빈 여행", start: "2026-12-20", end: "2026-12-21", region: "overseas", dest: null, days: {} },
    ],
  };
}

const waitSheet = (page, size) =>
  page.waitForFunction((s) => document.querySelector(".sheet")?.classList.contains(`sheet-${s}`), size, { timeout: 4000 });
const sheetSize = async (page) => (await page.locator(".sheet").getAttribute("class")).match(/\bsheet-(low|mid|high)\b/)[1];

async function mapPanel(page, context, tag) {
  await seed(context, mapTrips());
  await page.goto(new URL("#/trip/t3", BASE).href);
  const pins = page.locator(".map-area .fake-pin");
  await pins.first().waitFor();
  assert.match(await page.locator(".trip-view").getAttribute("class"), /\bhas-map\b/);
  assert.deepEqual(await pins.evaluateAll((els) => els.map((el) => `${el.dataset.n}:${el.dataset.id}`)), ["1:a1", "2:a3"]);
  // 지도 번호 색은 일정의 카테고리(a3은 쇼핑몰 핀이지만 '술'로 고른 일정)
  assert.deepEqual(await pins.evaluateAll((els) => els.map((el) => el.dataset.group)), ["transit", "bar"]);
  assert.equal(await card(page, "캐널시티 하카타").locator(".cat-chip").innerText(), "술");

  // 30일 지난 좌표는 place_id로 다시 받아 오늘 날짜로 저장한다(한 번만)
  await page.waitForFunction(() => {
    const saved = JSON.parse(localStorage.getItem("travel-app:v2"));
    const a1 = saved.trips[0].days["2026-12-14"].items.find((i) => i.id === "a1");
    return a1.pin.fetchedAt.slice(0, 10) === new Date().toISOString().slice(0, 10);
  });
  assert.deepEqual(await page.evaluate(() => window.__fakeMaps.details), ["ChIJhakata"]);

  // 판은 보통 높이로 시작한다. 번호를 누르면 지도가 그 핀으로 가고, 목록 크게였으면 보통으로 내린다
  const handle = page.getByRole("button", { name: "일정 판 높이 바꾸기" });
  assert.equal(await sheetSize(page), "mid");
  await handle.click();
  assert.equal(await sheetSize(page), "high");
  await page.getByRole("button", { name: "지도에서 1번 보기" }).click();
  assert.equal(await sheetSize(page), "mid");
  await page.locator('.fake-pin[data-n="1"][data-focused="true"]').waitFor();

  // 손잡이를 누르면 보통 → 목록 크게 → 지도 크게 → 보통
  for (const next of ["high", "low", "mid"]) {
    await handle.click();
    assert.equal(await sheetSize(page), next);
  }

  // 손잡이를 끌면 가까운 높이에 멈춘다(끌기 끝의 누르기로 한 단계 더 넘어가지 않는다)
  const dragHandle = async (dy) => {
    const box = await handle.boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + dy, { steps: 8 });
    await page.mouse.up();
  };
  await dragHandle(-400);
  await waitSheet(page, "high");
  await dragHandle(450);
  await waitSheet(page, "low");
  await handle.click();
  assert.equal(await sheetSize(page), "mid");

  // 핀을 누르면 판이 그 일정으로 스크롤하고 잠깐 강조한다
  await page.locator('.fake-pin[data-n="2"]').click();
  assert.match(await page.locator("#item-a3").getAttribute("class"), /\bflash\b/);
  await page.waitForFunction(() => {
    const r = document.getElementById("item-a3").getBoundingClientRect();
    const box = document.querySelector(".sheet-scroll").getBoundingClientRect();
    return r.top >= box.top - 1 && r.bottom <= box.bottom + 1;
  });

  // 판을 끝까지 스크롤하면 마지막 일정이 + 버튼에 가리지 않는다
  await page.locator(".sheet-scroll").evaluate((el) => { el.scrollTop = el.scrollHeight; });
  const last = await page.locator(".tl-item").last().boundingBox();
  const fab = await page.locator(".fab").boundingBox();
  assert.ok(last.y + last.height <= fab.y, `마지막 일정 아래 끝 ${Math.round(last.y + last.height)} > + 버튼 위 ${Math.round(fab.y)}`);
  await assertTapTargets(page);
  await page.screenshot({ path: path.join(SHOTS, `${tag}-map.png`) });

  // 편집으로 순서를 바꾸면 핀 번호도 바뀐다
  await page.getByRole("button", { name: "편집", exact: true }).click();
  await card(page, "캐널시티 하카타").getByRole("button", { name: "위로" }).click();
  await card(page, "캐널시티 하카타").getByRole("button", { name: "위로" }).click();
  await page.waitForFunction(() => document.querySelector('.fake-pin[data-n="1"]')?.dataset.id === "a3");
  await page.getByRole("button", { name: "완료", exact: true }).click();

  // 완료를 체크하고 다른 날로 갔다 와도 지도는 하나만 만든다. 핀이 없는 날은 여행지를 가운데에
  await card(page, "점심").getByRole("checkbox", { name: "완료" }).click();
  await page.locator(".day-pill", { hasText: "Day 2" }).click();
  await page.waitForURL(/day=2026-12-15/);
  await page.waitForFunction((c) => document.querySelector(".map-area [data-center]")?.dataset.center === c,
    `${FUKUOKA_CITY.lat},${FUKUOKA_CITY.lng}`);
  assert.equal(await pins.count(), 0);
  await page.locator(".day-pill", { hasText: "Day 1" }).click();
  await pins.first().waitFor();
  assert.equal(await page.evaluate(() => window.__fakeMaps.created), 1);
}

async function mapFallbacks(page, context, tag) {
  await seed(context, mapTrips());
  await context.addInitScript(() => {
    window.__fakeMaps = { fail: sessionStorage.getItem("fakeMapsFail") ?? "error" };
  });

  // 여행지도 고정 장소도 없으면 지도를 부르지 않고 안내만
  await page.goto(new URL("#/trip/t4", BASE).href);
  await seen(page, "여행지를 정하거나 장소를 추가하면 지도가 보여요");
  assert.equal(await page.getByRole("link", { name: "여행지 정하기" }).getAttribute("href"), "#/trip/t4/edit");
  assert.equal(await page.evaluate(() => window.__fakeMaps.created), 0);

  // 불러오기 실패: 안내와 목록이 보이고, 다시 시도하면 지도가 나온다
  await page.goto(new URL("#/trip/t3", BASE).href);
  await seen(page, "지도를 불러오지 못했어요");
  await card(page, "캐널시티 하카타").waitFor();
  assert.equal(await page.locator(".trip-view.has-map").count(), 0);
  // 한 줄 안내는 모래색 상자(아이보리 바탕 위)
  assert.equal(await styleOf(page.locator(".map-message"), "backgroundColor"), "rgb(241, 232, 218)");
  assert.equal(await styleOf(page.locator("body"), "backgroundColor"), "rgb(250, 246, 239)");
  await assertTextContrast(page, ".trip-view, .trip-view *");
  await assertTapTargets(page);
  await page.screenshot({ path: path.join(SHOTS, `${tag}-map-failed.png`) });
  const sheet = page.locator("dialog[open]");
  await page.getByRole("button", { name: "일정 추가", exact: true }).click();
  await sheet.locator("#item-place").waitFor();
  assert.equal(await sheet.locator("#place-q").count(), 0);
  await sheet.getByRole("button", { name: "취소" }).click();
  await card(page, "캐널시티 하카타").locator(".tl-title").click();
  await sheet.locator(".pinned-place").waitFor();
  assert.equal(await sheet.getByRole("button", { name: "바꾸기" }).count(), 0);
  await sheet.locator("#item-memo").fill("지도 없이 고친 메모");
  await sheet.getByRole("button", { name: "저장" }).click();
  await card(page, "캐널시티 하카타").locator(".tl-memo", { hasText: "지도 없이 고친 메모" }).waitFor();
  assert.equal(await card(page, "캐널시티 하카타").locator(".tl-num").count(), 1);
  // 여행 설정의 여행지 칸도 고를 수 없다는 안내만 보여 준다
  await page.goto(new URL("#/trip/t4/edit", BASE).href);
  await page.locator(".dest-field", { hasText: "인터넷이 연결되면 여행지를 고를 수 있어요." }).waitFor();
  assert.equal(await page.locator("#place-q").count(), 0);
  await page.goto(new URL("#/trip/t3", BASE).href);
  await seen(page, "지도를 불러오지 못했어요");
  await page.evaluate(() => { window.__fakeMaps.fail = null; });
  await page.getByRole("button", { name: "다시 시도" }).click();
  await page.locator(".map-area .fake-pin").first().waitFor();

  // 느린 인터넷: 10초를 넘겨 '불러오지 못했어요'가 된 뒤에 지도가 도착하면 누르지 않아도 지도가 나온다
  await page.evaluate(() => sessionStorage.setItem("fakeMapsFail", "timeout"));
  await page.reload();
  await seen(page, "지도를 불러오지 못했어요");
  await page.evaluate(() => window.__fakeMaps.arrive());
  await page.locator(".map-area .fake-pin").first().waitFor();

  // 구글이 키를 거절하면
  await page.evaluate(() => sessionStorage.setItem("fakeMapsFail", "auth"));
  await page.reload();
  await seen(page, "지도 키에 문제가 있어요");
  await card(page, "캐널시티 하카타").waitFor();
}

// ---- 일정 시트의 장소 검색 (가짜 지도) ----
// t5: 여행지 후쿠오카, Day 1에 1차처럼 글자로만 적은 장소 하나, Day 2는 비어 있다
function searchTrip() {
  const fresh = new Date().toISOString();
  return {
    version: 2,
    lastTripId: null,
    trips: [{
      id: "t5", name: "후쿠오카 여행", start: "2026-12-14", end: "2026-12-15", region: "overseas",
      dest: { provider: "google", ...FUKUOKA_CITY, fetchedAt: fresh },
      days: {
        "2026-12-14": { notice: "", items: [
          { id: "v1", time: "", title: "캐널시티 구경", status: "planned", memo: "", place: "캐널시티", done: false, pin: null },
        ] },
      },
    }],
  };
}

async function searchFor(sheet, query, how = "button") {
  await sheet.locator("#place-q").fill(query);
  if (how === "enter") await sheet.locator("#place-q").press("Enter");
  else await sheet.getByRole("button", { name: "검색", exact: true }).click();
}

async function placeSearchFlow(page, context, tag) {
  await seed(context, searchTrip());
  await page.goto(new URL("#/trip/t5?day=2026-12-15", BASE).href);
  await page.waitForFunction(() => document.querySelector(".map-area [data-center]")); // 큰 지도가 여행지를 보여 준 뒤
  const sheet = page.locator("dialog[open]");
  const addButton = page.getByRole("button", { name: "일정 추가", exact: true });

  // 검색: 후보가 목록과 작은 지도 핀(점선 없이)으로 나오고, 여행지 근처부터 찾는다
  await addButton.click();
  await sheet.locator("#place-q").waitFor();
  await sheet.getByText("목록에서 고르면 지도에 번호로 나와요. 고르지 않으면 적은 이름만 저장돼요.").waitFor();
  await sheet.getByText("장소를 고르면 저절로 골라져요").waitFor();
  assert.equal(await checkedCategory(sheet), "etc");
  await assertInputFont(page, TEXT_INPUTS("dialog[open]"));
  await searchFor(sheet, "하카타역");
  await sheet.locator(".place-result").nth(2).waitFor();
  assert.equal(await sheet.locator("ul.place-results > li > button.place-result").count(), 3);
  assert.deepEqual(await sheet.locator(".place-result .result-n").allInnerTexts(), ["1", "2", "3"], "작은 지도의 핀과 같은 번호");
  await sheet.locator(".mini-map-box .fake-pin").nth(2).waitFor({ timeout: 5000 }); // 칸 크기가 정해진 뒤에 그린다
  assert.equal(await sheet.locator(".mini-map-box .fake-pin").count(), 3);
  assert.equal(await sheet.locator(".mini-map-box .fake-map").getAttribute("data-line"), "off");
  assert.match(await sheet.locator(".place-search").innerText(), /Google 지도/);
  const bias = await page.evaluate(() => window.__fakeMaps.searches[0].bias);
  assert.ok(Math.abs(bias.center.lat - FUKUOKA_CITY.lat) < 1e-6 && Math.abs(bias.center.lng - FUKUOKA_CITY.lng) < 1e-6,
    JSON.stringify(bias));
  await assertTapTargets(page, "dialog[open] .search-row button, dialog[open] .place-result"); // 지도 핀은 Task 5의 .map-pin 규칙
  await page.screenshot({ path: path.join(SHOTS, `${tag}-search.png`) });

  // 첫 후보를 고르면 고정되고, 빈 제목은 장소 이름으로 채워진다
  await sheet.locator(".place-result").first().click();
  const pinned = sheet.locator(".pinned-place");
  await pinned.waitFor();
  assert.match(await pinned.innerText(), /하카타역/);
  assert.match(await pinned.innerText(), /기차역 · 하카타구/);
  assert.doesNotMatch(await sheet.innerText(), /📍/u, "그림 문자 대신 선 아이콘");
  assert.equal(await pinned.locator("svg").count(), 1);
  assert.equal(await sheet.locator("#item-title").inputValue(), "하카타역");
  assert.equal(await checkedCategory(sheet), "transit", "장소를 고르면 카테고리가 저절로 골라진다");
  await sheet.locator(".mini-map-box .fake-pin").first().waitFor();
  assert.equal(await sheet.locator(".mini-map-box .fake-pin").count(), 1);
  await assertTapTargets(page, "dialog[open] .pinned-place button");
  await page.screenshot({ path: path.join(SHOTS, `${tag}-pinned.png`) });
  await assertCornersDrawn(page, sheet);
  await sheet.getByRole("button", { name: "저장" }).click();
  const hakata = card(page, "하카타역");
  await hakata.waitFor();
  assert.equal(await hakata.locator(".tl-num").innerText(), "1");
  assert.equal(await hakata.locator(".tl-meta").innerText(), "기차역 · 하카타구");
  assert.equal(await hakata.locator(".cat-chip").innerText(), "이동");

  // 고른 장소의 묶음이 '기타'면 사용자가 고른 카테고리를 그대로 둔다
  await addButton.click();
  await sheet.locator(".cat-tile", { hasText: "술" }).click();
  await searchFor(sheet, "후쿠오카");
  await sheet.locator(".place-result").first().click();
  await sheet.locator(".pinned-place").waitFor();
  assert.equal(await checkedCategory(sheet), "bar");
  await sheet.getByRole("button", { name: "취소" }).click();
  await sheet.waitFor({ state: "detached" });

  // 찾는 곳이 없을 때(키보드의 검색 키로도 찾고, 시트는 닫히지 않는다): 고르지 않고 저장하면 적은 이름이 장소로 남는다
  await addButton.click();
  await searchFor(sheet, "없는곳", "enter");
  await sheet.getByText("찾는 장소가 없어요. 다른 이름으로 검색해 보세요.").waitFor();
  await sheet.locator("#item-title").fill("작은 가게");
  await sheet.getByRole("button", { name: "저장" }).click();
  const smallShop = card(page, "작은 가게");
  await smallShop.waitFor();
  assert.equal(await smallShop.locator(".tl-meta").innerText(), "없는곳");
  assert.equal(await smallShop.locator(".tl-dot").count(), 1);
  // 검색이 실패할 때
  await addButton.click();
  await searchFor(sheet, "오류");
  await sheet.getByText("검색하지 못했어요. 인터넷 연결을 확인해 주세요.").waitFor();

  // [검색]과 키보드 검색 키를 빨리 여러 번 눌러도 한 번만 찾는다(검색마다 구글 사용량이 쌓인다)
  await page.evaluate(() => {
    window.__fakeMaps.holdSearch = new Promise((resolve) => { window.__releaseSearch = resolve; });
  });
  const searchesBefore = await page.evaluate(() => window.__fakeMaps.searches.length);
  await sheet.locator("#place-q").fill("캐널시티");
  await sheet.getByRole("button", { name: "검색", exact: true }).click();
  await sheet.getByRole("button", { name: "검색", exact: true }).click();
  await sheet.locator("#place-q").press("Enter");
  await page.evaluate(() => {
    window.__fakeMaps.holdSearch = null;
    window.__releaseSearch();
  });
  await sheet.locator(".place-result").first().waitFor();
  assert.equal(await page.evaluate(() => window.__fakeMaps.searches.length) - searchesBefore, 1);
  // 후보가 나오면 키보드를 내린다(아이폰에서 키보드가 후보 목록을 가리지 않게)
  assert.notEqual(await page.evaluate(() => document.activeElement?.id), "place-q");

  // 띄어쓰기 없는 아주 긴 이름·분류·주소도 시트를 옆으로 밀지 않는다
  await searchFor(sheet, "긴이름");
  await sheet.locator(".place-result").first().waitFor();
  const sheetOverflow = await sheet.evaluate((el) => el.scrollWidth - el.clientWidth);
  assert.ok(sheetOverflow <= 0, `시트가 가로로 ${sheetOverflow}px 넘침`);
  await sheet.getByRole("button", { name: "취소" }).click();

  // 취소하면 아무것도 바뀌지 않는다
  await hakata.locator(".tl-title").click();
  await sheet.getByRole("button", { name: "장소 빼기" }).click();
  await sheet.getByRole("button", { name: "취소" }).click();
  assert.equal(await hakata.locator(".tl-num").count(), 1);

  // [바꾸기]에서 고르지 않고 저장하면 지금 장소를 그대로 둔다
  await hakata.locator(".tl-title").click();
  await sheet.getByRole("button", { name: "바꾸기" }).click();
  await sheet.locator("#place-q").fill("다른 곳");
  await sheet.getByText("고르지 않으면 지금 장소(하카타역)를 그대로 둬요.").waitFor();
  await sheet.getByRole("button", { name: "저장" }).click();
  await sheet.waitFor({ state: "detached" });
  assert.equal(await hakata.locator(".tl-num").count(), 1);
  assert.equal(await hakata.locator(".tl-meta").innerText(), "기차역 · 하카타구");

  // [바꾸기]: 자동으로 채운 제목은 새 장소 이름으로 바뀐다
  await hakata.locator(".tl-title").click();
  await sheet.getByRole("button", { name: "바꾸기" }).click();
  await searchFor(sheet, "캐널시티");
  await sheet.locator(".place-result").first().click();
  await sheet.locator(".pinned-place").waitFor();
  assert.equal(await sheet.locator("#item-title").inputValue(), "캐널시티 하카타");
  assert.equal(await checkedCategory(sheet), "shop");
  // 손으로 고친 제목은 그대로 둔다
  await sheet.locator("#item-title").fill("쇼핑");
  await sheet.getByRole("button", { name: "바꾸기" }).click();
  await searchFor(sheet, "이치란");
  await sheet.locator(".place-result").first().click();
  await sheet.locator(".pinned-place").waitFor();
  assert.equal(await sheet.locator("#item-title").inputValue(), "쇼핑");
  await sheet.getByRole("button", { name: "저장" }).click();
  const shopping = card(page, "쇼핑");
  await shopping.waitFor();
  assert.equal(await shopping.locator(".tl-meta").innerText(), "라멘 전문점 · 하카타구");

  // [장소 빼기] 뒤 저장하면 점이 되고 [지도]가 없다
  await shopping.locator(".tl-title").click();
  await sheet.getByRole("button", { name: "장소 빼기" }).click();
  await sheet.getByRole("button", { name: "저장" }).click();
  await shopping.locator(".tl-dot").waitFor();
  assert.equal(await shopping.locator(".map-btn").count(), 0);

  // 1차에서 글자로만 적은 장소: "장소: 캐널시티" [위치 고정] → 그 글자로 검색
  await page.locator(".day-pill", { hasText: "Day 1" }).click();
  await card(page, "캐널시티 구경").locator(".tl-title").click();
  await sheet.getByText("장소: 캐널시티").waitFor();
  await sheet.getByRole("button", { name: "위치 고정" }).click();
  await sheet.locator(".place-result").first().waitFor();
  assert.equal(await page.evaluate(() => window.__fakeMaps.searches.at(-1).query), "캐널시티");
  await sheet.getByRole("button", { name: "취소" }).click();

  // 큰 지도와 작은 지도, 둘만 만든다
  assert.equal(await page.evaluate(() => window.__fakeMaps.created), 2);
}

// ---- 여행 설정의 여행지 (가짜 지도) ----
async function tripDestination(page, context, tag) {
  await seed(context, mapTrips());
  await page.goto(new URL("#/new", BASE).href);
  const dest = page.locator("fieldset.dest-field");
  const save = page.getByRole("button", { name: "저장", exact: true });

  await page.locator("#trip-name").fill("후쿠오카 가족여행");
  await pickPeriod(page, "2026-12-14", "2026-12-16");
  await dest.waitFor();
  await assertInputFont(page, TEXT_INPUTS(".form"));
  assert.equal(await dest.locator("legend").innerText(), "여행지 (선택)");
  assert.match(await dest.innerText(), /지도를 처음 열 위치예요\. 장소를 검색할 때도 이 근처부터 찾아요\./);

  // 도시 이름을 적고 검색하면 바로 정해진다. 이때 지도를 처음 불러와도 적어 둔 이름은 그대로다
  await searchFor(dest, "후쿠오카");
  await dest.locator(".pinned-place", { hasText: "후쿠오카 · 일본" }).waitFor({ timeout: 4000 });
  assert.doesNotMatch(await dest.innerText(), /📍/u, "그림 문자 대신 선 아이콘");
  assert.equal(await page.locator("#trip-name").inputValue(), "후쿠오카 가족여행");
  await assertTapTargets(page, ".dest-field .pinned-place button");
  await page.screenshot({ path: path.join(SHOTS, `${tag}-dest.png`) });
  await save.click();

  // 일정 화면의 지도는 여행지에서 열리고, 장소 검색도 그 근처부터 찾는다
  await page.waitForURL(/#\/trip\/[\w-]+$/);
  await page.waitForFunction((c) => document.querySelector(".map-area [data-center]")?.dataset.center === c,
    `${FUKUOKA_CITY.lat},${FUKUOKA_CITY.lng}`);
  const sheet = page.locator("dialog[open]");
  await page.getByRole("button", { name: "일정 추가", exact: true }).click();
  await searchFor(sheet, "하카타역");
  await sheet.locator(".place-result").first().waitFor();
  const bias = await page.evaluate(() => window.__fakeMaps.searches.at(-1).bias);
  assert.ok(Math.abs(bias.center.lat - FUKUOKA_CITY.lat) < 1e-6 && Math.abs(bias.center.lng - FUKUOKA_CITY.lng) < 1e-6,
    JSON.stringify(bias));
  await sheet.getByRole("button", { name: "취소" }).click();

  // 30일 지난 좌표를 뒤에서 받아 저장해도, 고치던 여행 설정은 다시 그려지지 않는다
  await page.evaluate(() => {
    window.__fakeMaps.holdDetails = new Promise((resolve) => { window.__releaseDetails = resolve; });
  });
  await page.goto(new URL("#/trip/t3", BASE).href);
  await page.waitForFunction((id) => window.__fakeMaps.details.at(-1) === id, HAKATA.placeId);
  await page.getByRole("link", { name: "여행 설정" }).click();
  await page.locator("#trip-name").fill("후쿠오카 지도 2");
  await page.evaluate(() => window.__releaseDetails());
  await page.waitForFunction(() => {
    const saved = JSON.parse(localStorage.getItem("travel-app:v2"));
    const a1 = saved.trips.find((t) => t.id === "t3").days["2026-12-14"].items.find((i) => i.id === "a1");
    return a1.pin.fetchedAt.slice(0, 10) === new Date().toISOString().slice(0, 10);
  });
  assert.equal(await page.locator("#trip-name").inputValue(), "후쿠오카 지도 2");

  // [지우기]를 누르면 검색 칸이 다시 나오고, 저장하면 여행지가 없어진다
  await dest.locator(".pinned-place", { hasText: "후쿠오카시" }).waitFor();
  await dest.getByRole("button", { name: "지우기" }).click();
  await dest.locator("#place-q").waitFor();
  assert.equal(await dest.locator(".pinned-place").count(), 0);
  await save.click();
  await page.waitForURL(/#\/trip\/t3$/);
  const t3 = await page.evaluate(() => JSON.parse(localStorage.getItem("travel-app:v2")).trips.find((t) => t.id === "t3"));
  assert.equal(t3.dest, null);
  assert.equal(t3.name, "후쿠오카 지도 2");
}

// ---- 여행지 찾기: 도시는 한 번에 정해지고, 어디인지 모를 때만 고른다 (가짜 지도) ----
async function townSearch(page, context, tag) {
  await seed(context, mapTrips());
  await page.goto(new URL("#/new", BASE).href);
  const dest = page.locator("fieldset.dest-field");
  const save = page.getByRole("button", { name: "저장", exact: true });
  const picked = (text) => dest.locator(".pinned-name").getByText(text, { exact: true }).waitFor();
  const change = () => dest.getByRole("button", { name: "바꾸기" }).click();
  const asked = () => page.evaluate(() => {
    const { towns, details, searches, created } = window.__fakeMaps;
    return { towns, details, searches: searches.map((q) => q.query), created };
  });
  await page.locator("#trip-name").fill("봄 여행");
  await pickPeriod(page, "2027-03-01", "2027-03-03");

  const guide = dest.getByText("원하는 곳이 안 나오면 나라 이름을 같이 적어 보세요.");
  assert.equal(await guide.count(), 0, "처음 고를 때는 안내가 없다");

  // '도쿄': 구글의 첫 답은 도쿄도지만 도시 도쿄로 바로 정해진다. 고를 목록도, 도쿄 안을 가리키는 작은 지도도 없다
  await searchFor(dest, "도쿄", "enter");
  await picked("도쿄 · 일본");
  assert.equal(await dest.locator(".place-result, .mini-map-box").count(), 0);
  assert.deepEqual(await asked(), { towns: ["도쿄"], details: ["ChIJtokyo"], searches: [], created: 0 });
  await page.screenshot({ path: path.join(SHOTS, `${tag}-town.png`) });

  // 이름이 같은 곳이 여기저기 있으면 이름과 주소를 보고 고른다. 번호도 지도도 없다
  await change();
  await guide.waitFor();
  await searchFor(dest, "사파", "enter");
  await dest.getByText("맞는 곳을 고르세요. 없으면 나라 이름을 같이 적어 보세요.").waitFor();
  assert.ok(!(await hasFocus(dest.locator("#place-q"))), "키보드가 목록을 가리지 않게 내린다");
  assert.deepEqual(await dest.locator(".place-result").allInnerTexts(),
    ["사파\n필리핀 바탄 사멀 사파", "사파 IV\n필리핀 카비테 로사리오 사파 IV", "Sa Pa\n베트남 라오까이 Sa Pa"]);
  assert.equal(await dest.locator(".mini-map-box").count(), 0);
  assert.ok(await dest.getByText("Google 지도", { exact: true }).isVisible(), "지도 없이 구글의 장소를 보이면 출처를 적는다");
  await assertTapTargets(page, ".dest-field .place-result");
  await page.screenshot({ path: path.join(SHOTS, `${tag}-town-list.png`) });
  await dest.locator(".place-result", { hasText: "베트남" }).click();
  await picked("Sa Pa · 베트남");

  // 답이 밥집 하나뿐이면 그 이름의 도시가 아닐 수 있으니 바로 정하지 않는다
  await change();
  await searchFor(dest, "이치란");
  await dest.locator(".place-result", { hasText: "이치란 본점" }).waitFor();
  assert.equal(await dest.locator(".pinned-place").count(), 0);

  // 구글이 도시로 모르는 이름도 명소가 한 동네에 모여 있으면 그 동네로 정해진다
  await searchFor(dest, "호이안");
  await picked("호이안 · 베트남");

  // 도시 이름 찾기만 안 되면 장소 검색으로 찾는다
  await change();
  await page.evaluate(() => { window.__fakeMaps.townsFail = true; });
  await searchFor(dest, "하카타역");
  await picked("하카타역 · 일본");
  await page.evaluate(() => { window.__fakeMaps.townsFail = false; });

  // 찾지 못하면 어떻게 적어야 하는지 알려 준다. 고르기 전에는 앞서 정한 곳이 그대로다
  await change();
  await searchFor(dest, "없는곳");
  await dest.getByText("찾는 곳이 없어요. 나라 이름을 같이 적거나 영어로 적어 보세요.").waitFor();
  await searchFor(dest, "오류");
  await dest.getByText("검색하지 못했어요. 인터넷 연결을 확인해 주세요.").waitFor();

  // 넓은 곳은 지도를 처음 열 때 전체가 보인다
  await searchFor(dest, "발리");
  await picked("발리 · 인도네시아");
  await save.click();
  await page.waitForURL(/#\/trip\/[\w-]+$/);
  await page.waitForFunction(() => document.querySelector(".map-area [data-box]")?.dataset.box === "-8.87,114.43,-8.04,115.72");

  // 도시로 바꾸면 도시 가운데를 보여 준다
  await page.getByRole("link", { name: "여행 설정" }).click();
  await change();
  await searchFor(dest, "오사카");
  await picked("오사카 · 일본");
  await save.click();
  await page.waitForFunction(() => document.querySelector(".map-area [data-center]")?.dataset.center === "34.6937,135.5023");
  assert.equal(await page.locator(".map-area [data-box]").count(), 0);

  // 30일이 지나 좌표를 다시 받는다: 저장된 여행지를 40일 전에 받은 것으로 바꾸고 다시 열면 새로 받은 것이 저장된다
  const springDest = async () => (await storedTrips(page)).find((t) => t.name === "봄 여행").dest;
  const refreshed = async (dest) => {
    await page.evaluate((saved) => {
      const data = JSON.parse(localStorage.getItem("travel-app:v2"));
      data.trips.find((t) => t.name === "봄 여행").dest = { ...saved, fetchedAt: new Date(Date.now() - 40 * 86400000).toISOString() };
      localStorage.setItem("travel-app:v2", JSON.stringify(data));
    }, dest);
    await page.reload();
    await page.waitForFunction((day) =>
      JSON.parse(localStorage.getItem("travel-app:v2")).trips.find((t) => t.name === "봄 여행").dest.fetchedAt.startsWith(day), new Date().toISOString().slice(0, 10));
    return springDest();
  };
  // 적은 이름이 구글 이름(오사카시)으로 바뀌지 않는다
  const osaka = await refreshed(await springDest());
  assert.deepEqual([osaka.name, osaka.country, osaka.placeId], ["오사카", "일본", "ChIJosaka"]);
  // 예전 버전에서 고른 도쿄도는 보던 대로 가운데를 보여 준다. 먼 섬까지 든 네모가 새로 생기지 않는다
  const tokyoto = { provider: "google", placeId: "ChIJtokyoto", name: "도쿄도", country: "일본", lat: 35.6, lng: 139.6 };
  const kept = await refreshed(tokyoto);
  assert.deepEqual([kept.name, kept.lat, kept.lng, kept.box], ["도쿄도", 35.6764, 139.65, undefined]);
  await page.waitForFunction(() => document.querySelector(".map-area [data-center]")?.dataset.center === "35.6764,139.65");
  // 네모가 있던 곳은 네모도 새로 받는다
  const bali = await refreshed({ provider: "google", placeId: "ChIJbali", name: "발리", country: "인도네시아", lat: -8.4, lng: 115.1, box: { south: -9, west: 114, north: -8, east: 116 } });
  assert.deepEqual(bali.box, { south: -8.87, west: 114.43, north: -8.04, east: 115.72 });
}

// ---- 여행 목록: 가까운 여행 큰 카드, 남은 날, 지난 여행 ----
// 오늘에서 n일 떨어진 날짜(브라우저와 같은 이 컴퓨터의 날짜 기준)
function dayFromToday(n) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function listTrips(heroStart) {
  const trip = (id, name, start, end, extra = {}) =>
    ({ id, name, start, end, region: "overseas", dest: null, checklist: [], days: {}, ...extra });
  return {
    version: 2,
    lastTripId: null,
    trips: [
      trip("p1", "오사카 가족여행", dayFromToday(-60), dayFromToday(-58)),
      trip("n1", "부산 주말", dayFromToday(29), dayFromToday(30)),
      trip("h1", "후쿠오카 여행", dayFromToday(heroStart), dayFromToday(heroStart + 2), {
        dest: { provider: "google", ...FUKUOKA_CITY, country: "일본", fetchedAt: new Date().toISOString() },
      }),
    ],
  };
}

const PERIOD = (nights) => new RegExp(`^(\\d{4}\\.)?\\d{1,2}\\.\\d{1,2}\\([일월화수목금토]\\) – (\\d{4}\\.)?\\d{1,2}\\.\\d{1,2}\\([일월화수목금토]\\) · ${nights}$`);

async function tripList(page, context, tag) {
  await seed(context, listTrips(3));
  await page.goto(BASE + "#/");
  const hero = page.locator(".trip-card.hero");
  await hero.waitFor();
  assert.deepEqual(await page.locator("h2.group").allInnerTexts(), ["다가오는 여행", "지난 여행"]);
  assert.deepEqual(await tripNames(page), ["후쿠오카 여행", "부산 주말", "오사카 가족여행"]);

  // 가장 가까운 여행: 큰 카드에 D-3, 떠나기까지 3일, 기간 · 2박 3일, 여행지
  assert.equal(await hero.locator(".trip-name").innerText(), "후쿠오카 여행");
  assert.equal(await hero.locator(".hero-count").innerText(), "D-3");
  assert.equal(await hero.locator(".hero-sub").innerText(), "떠나기까지 3일");
  assert.match(await hero.locator(".trip-period").innerText(), PERIOD("2박 3일"));
  assert.equal(await hero.locator(".trip-dest").innerText(), "후쿠오카시 · 일본");

  // A 다이어리: 아이보리 바탕, 모래색 [백업], 어두운 [+ 새 여행]
  const bgOf = (loc) => loc.evaluate((el) => getComputedStyle(el).backgroundColor);
  assert.equal(await bgOf(page.locator("body")), "rgb(250, 246, 239)");
  assert.deepEqual(await page.locator(".list-top .pill-btn").allInnerTexts(), ["백업"]);
  for (const pill of await page.locator(".list-top .pill-btn").all()) assert.equal(await bgOf(pill), "rgb(241, 232, 218)");
  assert.equal(await bgOf(page.locator(".new-trip")), "rgb(43, 42, 40)");
  // 큰 카드: 모래색 띠, 흰 동그라미 안 비행기, D-3은 32px #C0390B
  assert.equal(await bgOf(hero.locator(".hero-band")), "rgb(239, 229, 211)");
  assert.equal(await bgOf(hero.locator(".hero-vehicle")), "rgb(255, 255, 255)");
  assert.equal(await hero.locator(".hero-vehicle svg").count(), 1);
  assert.equal(await hero.locator(".hero-shared").count(), 0);
  assert.deepEqual(await hero.locator(".hero-count").evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el).fontSize]),
    ["rgb(192, 57, 11)", "32px"]);

  // 나머지 여행은 표 모양: 떼는 칸(시작 월·일), 홈 두 개, 점선, 오른쪽 D-29. 지난 여행은 '다녀옴'
  const TICKET_SUB = /^(\d{4}\.)?\d{1,2}\.\d{1,2}\([일월화수목금토]\) – (\d{4}\.)?\d{1,2}\.\d{1,2}\([일월화수목금토]\)$/;
  const next = page.locator(".trip-card.ticket", { hasText: "부산 주말" });
  const busan = dayFromToday(29);
  assert.equal(await next.locator(".ticket-stub .ticket-month").innerText(), `${Number(busan.slice(5, 7))}월`);
  assert.equal(await next.locator(".ticket-stub .ticket-day").innerText(), String(Number(busan.slice(8, 10))));
  assert.deepEqual(await next.locator(".ticket-stub").evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color]),
    ["rgb(229, 238, 255)", "rgb(28, 95, 212)"]);
  assert.match(await next.locator(".ticket-sub").innerText(), TICKET_SUB);
  assert.equal(await next.locator(".ticket-when").innerText(), "D-29");
  assert.equal(await next.locator(".ticket-notch").count(), 2);
  assert.equal(await next.locator(".ticket-main").evaluate((el) => getComputedStyle(el).borderLeftStyle), "dashed");
  const past = page.locator(".trip-card.ticket", { hasText: "오사카 가족여행" });
  assert.match(await past.getAttribute("class"), /\bpast\b/);
  assert.equal(await bgOf(past.locator(".ticket-stub")), "rgb(241, 232, 218)");
  assert.match(await past.locator(".ticket-sub").innerText(), TICKET_SUB);
  assert.equal(await past.locator(".ticket-when").innerText(), "다녀옴");

  // 큰 카드·표 카드의 모든 글자는 제 바탕과 대비 4.5:1 이상
  const checked = await assertTextContrast(page, ".trip-card, .trip-card *");
  assert.ok(checked >= 10, `글자 ${checked}개`);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `가로로 ${overflow}px 넘침`);
  await assertTapTargets(page, ".trip-card, .list-top a, .bottom-actions button");
  await page.screenshot({ path: path.join(SHOTS, `${tag}-list-new.png`) });

  // 띄어쓰기 없는 아주 긴 이름도 큰 카드·표 카드에서 옆으로 넘치지 않는다(줄을 바꾼다)
  const longNames = listTrips(3);
  for (const t of longNames.trips) t.name = `${t.id}${"후쿠오카".repeat(4)}${"Fukuoka".repeat(8)}`;
  await page.evaluate((json) => localStorage.setItem("travel-app:v2", json), JSON.stringify(longNames));
  await page.reload();
  await hero.waitFor();
  assert.equal(await page.locator(".trip-card").count(), 3);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(wide <= 0, `긴 이름에 가로로 ${wide}px 넘침`);
  const spill = await page.$$eval(".trip-card", (els) => els.map((el) => el.scrollWidth - el.clientWidth).filter((d) => d > 0));
  assert.deepEqual(spill, [], "긴 이름이 카드 밖으로 넘침");
  await page.screenshot({ path: path.join(SHOTS, `${tag}-list-long.png`) });

  // 여행 중이면 큰 카드에 '여행 중'과 'N일째'
  await page.evaluate((json) => localStorage.setItem("travel-app:v2", json), JSON.stringify(listTrips(-1)));
  await page.reload();
  await hero.waitFor();
  assert.equal(await hero.locator(".hero-count").innerText(), "여행 중");
  assert.equal(await hero.locator(".hero-sub").innerText(), "2일째");
}

// ---- 시간 바퀴 ----
const TIME_TRIP = {
  version: 2,
  lastTripId: null,
  trips: [{
    id: "tw", name: "시간 시험", start: "2027-03-01", end: "2027-03-01", region: "overseas", dest: null, checklist: [],
    days: { "2027-03-01": { notice: "", items: [] } },
  }],
};

const wheelIs = (page, label, value) => page.waitForFunction(([l, v]) =>
  document.querySelector(`dialog.time-sheet [aria-label="${l}"]`)?.getAttribute("aria-valuenow") === v, [label, value]);

async function timeWheel(page, context, tag) {
  await seed(context, TIME_TRIP);
  await page.goto(new URL("#/trip/tw", BASE).href);
  await seen(page, "이 날 일정이 아직 없어요");
  const timeSheet = page.locator("dialog.time-sheet[open]");
  const timeBtn = page.locator("dialog[open] #item-time-btn");
  const timeValue = page.locator("dialog[open] .when-value");
  const hour = timeSheet.getByRole("spinbutton", { name: "시" });
  const minute = timeSheet.getByRole("spinbutton", { name: "분" });
  const addButton = page.getByRole("button", { name: "일정 추가", exact: true });

  // 일정 시트 순서: 장소 → 제목 → 날짜·시간 → 카테고리 → 메모
  await addButton.click();
  await timeBtn.waitFor();
  const tops = await page.evaluate(() => ["#place-q", "#item-title", "#item-time-btn", ".cat-grid", "#item-memo"]
    .map((sel) => document.querySelector(`dialog[open] ${sel}`).getBoundingClientRect().top));
  assert.deepEqual([...tops].sort((a, b) => a - b), tops, `일정 시트 순서가 다름: ${tops}`);

  // 새 일정은 시간 '없음', 바퀴는 00:00에서 시작한다
  assert.equal(await timeValue.innerText(), "없음");
  // 시간 줄은 한 줄(56px): '없음'이 줄 가운데에 있다
  const rowBox = await timeBtn.boundingBox();
  const valueBox = await timeValue.boundingBox();
  assert.ok(rowBox.height <= 60, `시간 줄 높이 ${rowBox.height}px`);
  assert.ok(Math.abs(valueBox.y + valueBox.height / 2 - (rowBox.y + rowBox.height / 2)) <= 3, "'없음'이 시간 줄 가운데에서 벗어남");
  await timeBtn.click();
  await timeSheet.waitFor();
  assert.equal(await hour.getAttribute("aria-valuenow"), "0");
  assert.equal(await minute.getAttribute("aria-valuenow"), "0");
  // 고른 줄은 모래색 띠
  assert.equal(await styleOf(timeSheet.locator(".wheel-band"), "backgroundColor"), "rgb(241, 232, 218)");
  await assertTapTargets(page, "dialog.time-sheet .sheet-action, dialog.time-sheet .sheet-buttons button");
  await assertNoDoubleTapZoom(page, "dialog.time-sheet .wheel, dialog.time-sheet .sheet-action, dialog.time-sheet .sheet-buttons button");
  // 바퀴에 보이는 다섯 숫자 모두 바탕과 대비 4.5:1 이상(가운데에서 먼 숫자도)
  const sheetBg = await timeSheet.evaluate((el) => getComputedStyle(el).backgroundColor);
  const shown = await hour.evaluate((el) => {
    const box = el.getBoundingClientRect();
    return [...el.querySelectorAll(".wheel-row")]
      .filter((row) => {
        const r = row.getBoundingClientRect();
        return r.bottom > box.top + 1 && r.top < box.bottom - 1;
      })
      .map((row) => [row.textContent, getComputedStyle(row).color]);
  });
  assert.deepEqual(shown.map(([text]) => text), ["22", "23", "00", "01", "02"]);
  for (const [text, color] of shown) {
    const ratio = contrastRatio(color, sheetBg);
    assert.ok(ratio >= 4.5, `바퀴 숫자 ${text}의 대비 ${ratio.toFixed(2)}:1(${color})`);
  }
  const overflow = await timeSheet.evaluate((el) => el.scrollWidth - el.clientWidth);
  assert.ok(overflow <= 0, `시간 판이 가로로 ${overflow}px 넘침`);
  await page.screenshot({ path: path.join(SHOTS, `${tag}-time.png`) });

  // ↑는 위 숫자: 00 → 23, ↓로 다시 00
  await hour.focus();
  await hour.press("ArrowUp");
  assert.equal(await hour.getAttribute("aria-valuenow"), "23");
  assert.equal(await hour.getAttribute("aria-valuetext"), "23시");
  await hour.press("ArrowDown");
  assert.equal(await hour.getAttribute("aria-valuenow"), "0");

  // 보이는 숫자를 누르면 가운데로 온다(분 바퀴의 바로 아래 숫자 01)
  await minute.locator(".wheel-row.d1").last().click();
  await wheelIs(page, "분", "1");

  // 14:30 → [완료] → 시트의 시간 줄 → [저장] → 카드
  await setWheel(hour, 14);
  await setWheel(minute, 30);
  await timeSheet.getByRole("button", { name: "완료" }).click();
  await timeSheet.waitFor({ state: "detached" });
  assert.equal(await timeValue.innerText(), "14:30");
  await page.locator("dialog[open] #item-title").fill("바퀴 시험");
  await page.locator("dialog[open]").getByRole("button", { name: "저장" }).click();
  await card(page, "바퀴 시험").waitFor();
  assert.equal(await card(page, "바퀴 시험").locator(".tl-time").innerText(), "14:30");

  // 다시 열면 14:30에서 시작하고, [지우기]로 시간이 없어진다
  await card(page, "바퀴 시험").locator(".tl-title").click();
  await timeBtn.click();
  await timeSheet.waitFor();
  assert.equal(await hour.getAttribute("aria-valuenow"), "14");
  assert.equal(await minute.getAttribute("aria-valuenow"), "30");
  await timeSheet.getByRole("button", { name: "지우기" }).click();
  await timeSheet.waitFor({ state: "detached" });
  assert.equal(await timeValue.innerText(), "없음");
  await page.locator("dialog[open]").getByRole("button", { name: "저장" }).click();
  await page.locator("dialog[open]").waitFor({ state: "detached" });
  assert.equal(await card(page, "바퀴 시험").locator(".tl-time").count(), 0);

  // 줄 사이에 멈춘 채(아직 굴러가는 중) [완료]를 누르면 띠에 가까운 숫자
  await addButton.click();
  for (const [rows, want] of [[14.4, "14:00"], [14.6, "15:00"]]) {
    await timeBtn.click();
    await timeSheet.waitFor();
    await hour.evaluate((el, top) => {
      el.style.scrollSnapType = "none";
      el.scrollTop = top;
    }, (24 + rows) * 48);
    await timeSheet.getByRole("button", { name: "완료" }).click();
    await timeSheet.waitFor({ state: "detached" });
    assert.equal(await timeValue.innerText(), want);
  }

  // Esc로 닫으면 [취소]와 같다: 일정 시트와 적던 제목은 그대로
  await page.locator("dialog[open] #item-title").fill("메모 지키기");
  await timeBtn.click();
  await timeSheet.waitFor();
  await hour.focus();
  for (let i = 0; i < 3; i++) await hour.press("ArrowDown");
  await page.keyboard.press("Escape");
  await timeSheet.waitFor({ state: "detached" });
  assert.equal(await timeValue.innerText(), "15:00");
  assert.equal(await page.locator("dialog[open] #item-title").inputValue(), "메모 지키기");

  // 판 바깥(어두운 곳)을 누르면 [취소]와 같다. 판 안을 누르거나, 판 안에서 눌러 바깥에서 떼면 닫히지 않는다
  await timeBtn.click();
  await timeSheet.waitFor();
  await hour.focus();
  await hour.press("ArrowDown");
  const titleBox = await timeSheet.locator(".sheet-title").boundingBox();
  const inside = [titleBox.x + 12, titleBox.y + titleBox.height / 2]; // 제목 줄 왼쪽 빈 곳
  await page.touchscreen.tap(...inside);
  const sheetBox = await timeSheet.boundingBox();
  await page.mouse.move(...inside);
  await page.mouse.down();
  await page.mouse.move(sheetBox.x + sheetBox.width / 2, sheetBox.y / 2, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  assert.equal(await timeSheet.count(), 1, "판 안을 눌렀는데 닫힘");
  await tapOutside(page, timeSheet);
  await timeSheet.waitFor({ state: "detached", timeout: 2000 });
  assert.equal(await timeValue.innerText(), "15:00");
  assert.equal(await page.locator("dialog[open] #item-title").inputValue(), "메모 지키기");

  // 마우스 휠로도 움직인다(노트북)
  await timeBtn.click();
  await timeSheet.waitFor();
  const before = await minute.getAttribute("aria-valuenow");
  await minute.hover();
  await page.mouse.wheel(0, 96);
  await page.waitForFunction((b) =>
    document.querySelector('dialog.time-sheet [aria-label="분"]').getAttribute("aria-valuenow") !== b, before);

  // 세게 밀고 손을 뗀 뒤 바퀴가 구르는 동안(스크롤이 이어지는 동안)은 다른 묶음으로 옮기지 않는다.
  // 옮기면 안드로이드에서 구르던 바퀴가 바로 멈춘다. 다 멈춘 뒤에 같은 숫자 그대로 가운데 묶음으로 옮긴다
  const fling = await hour.evaluate(async (el) => {
    const { wheelScrollTop } = await import("./js/timeWheel.js");
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    el.dispatchEvent(new Event("touchstart"));
    el.scrollTop = 5 * 48; // 맨 앞 묶음의 05
    await wait(100);
    el.dispatchEvent(new Event("touchend"));
    for (let t = 0; t < 400; t += 30) {
      await wait(30);
      el.dispatchEvent(new Event("scroll")); // 손을 뗀 뒤에도 구르는 중
    }
    const rolling = el.scrollTop;
    await wait(400);
    return { rolling, settled: el.scrollTop, middle: wheelScrollTop(5, 24), value: el.getAttribute("aria-valuenow") };
  });
  assert.equal(fling.rolling, 5 * 48, "구르는 중에 바퀴를 옮김(안드로이드에서는 구르던 바퀴가 멈춘다)");
  assert.equal(fling.settled, fling.middle, "다 멈춘 뒤 가운데 묶음으로 옮기지 않음");
  assert.equal(fling.value, "5");
  await timeSheet.getByRole("button", { name: "취소" }).click();
  await timeSheet.waitFor({ state: "detached" });
  await page.locator("dialog[open]").getByRole("button", { name: "저장" }).click();
  await card(page, "메모 지키기").waitFor();
  assert.equal(await card(page, "메모 지키기").locator(".tl-time").innerText(), "15:00");
}

// ---- 같이 보기: 연결한 폰들이 켠 여행을 함께 고친다 ----
/** 연동 저장소. SYNC_DB=<주소>를 주면 그 저장소로 한다(공식 시험용 저장소나 진짜 저장소) */
async function syncStore() {
  if (process.env.SYNC_DB) return { url: process.env.SYNC_DB, db: null, close() {} };
  const db = createDb();
  return { db, ...(await serve(db)) };
}

const outsideRooms = new Set(); // SYNC_DB의 저장소에 만든 방들. 시나리오가 도중에 실패해도 끝날 때 지운다
const roomIn = (url) => /\/rooms\/([0-9a-f]{32})\b/.exec(url)?.[1];
/** 저장소를 직접 부른다. 앱과 같은 길로 가게 브라우저 안에서 한다 */
const askStore = (page, url, method = "GET") => page.evaluate(async ([to, m]) => (await fetch(to, { method: m })).json(), [url, method]);

/** 앱이 이 저장소를 쓰게 한다. 빈 주소는 연동을 끈 버전과 같다 */
async function useSync(context, url) {
  if (process.env.SYNC_DB) context.on("request", (r) => roomIn(r.url()) && outsideRooms.add(roomIn(r.url())));
  await context.route("**/js/config.js", (route) => route.fulfill({
    contentType: "text/javascript; charset=utf-8",
    body: `export const GOOGLE_MAPS_KEY = "";\nexport const SYNC_URL = ${JSON.stringify(url)};\nexport const WEATHER_URL = "";\n`,
  }));
}

/** 이틀짜리 여행 셋: 곧 떠나는 '강릉 주말'(큰 카드, days일), '제주', 끝까지 켜지 않는 '비밀 여행' */
function syncTrips(days = 2) {
  const item = (id, title, over = {}) => ({ id, time: "", title, category: "etc", memo: "", place: "", done: false, pin: null, ...over });
  const trip = (id, name, from, items, length = 2) => {
    const dates = Array.from({ length }, (_, i) => dayFromToday(from + i));
    return {
      id, name, start: dates[0], end: dates.at(-1), region: "overseas", dest: null, checklist: [],
      days: Object.fromEntries(dates.map((date, i) => [date, { notice: "", items: i ? [] : items }])),
    };
  };
  return {
    version: 2, lastTripId: null,
    trips: [
      trip("t-gang", "강릉 주말", 10, [item("a1", "커피거리", { time: "10:00" }), item("a2", "점심")], days),
      trip("t-jeju", "제주", 40, [item("b1", "성산일출봉")]),
      trip("t-secret", "비밀 여행", 70, [item("c1", "깜짝 선물")]),
    ],
  };
}

const SOON = 5000; // 상대가 앱을 보고 있으면 이 안에 바뀐다
/** 맞을 때까지 되풀이해서 본다(SOON까지). 진짜 저장소는 한 번 오가는 데 1초 넘게 걸리기도 한다 */
async function soon(check) {
  const until = Date.now() + SOON;
  for (;;) {
    try {
      return await check();
    } catch (e) {
      if (Date.now() > until) throw e;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}
const syncLine = (page, text) => page.locator(".sync-line", { hasText: text });
const tripCard = (page, name) => page.locator(".trip-card", { hasText: name });
/** 주소만 바꾼다(앱을 새로 열지 않는다) */
const goto = (page, hash) => page.evaluate((to) => { location.hash = to; }, hash);
const KEPT_NEWER = "다른 폰에서 방금 고쳐서 지우지 않았어요";
/** 이 폰에 저장된 내용(여행. key를 주면 그 칸)에 그 글자가 들어올 때까지 */
const stored = (page, ...what) => {
  const [text, key = "travel-app:v2"] = what.reverse();
  return page.waitForFunction(([k, t]) => localStorage.getItem(k)?.includes(t), [key, text], { timeout: SOON });
};
/** 이 페이지가 띄우는 묻는 창의 글을 모은다. accept면 [확인]도 누른다 */
function questions(page, { accept = false } = {}) {
  const asked = [];
  page.on("dialog", (d) => {
    asked.push(d.message());
    if (accept) d.accept();
  });
  return asked;
}

/** 여행 설정에서 [이 폰에서만]이나 [같이 보기]를 골라 저장한다 */
async function setSharing(page, id, label) {
  await goto(page, `#/trip/${id}/edit`);
  await page.locator(".share-field .seg", { hasText: label }).click();
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await page.locator(".trip-view").waitFor();
}

/** 카드를 눌러 연 일정 시트에서 고치고 저장한다 */
async function editItem(page, title, fields) {
  await card(page, title).locator(".tl-title").click();
  const sheet = page.locator("dialog[open]");
  for (const [id, value] of Object.entries(fields)) await sheet.locator(`#item-${id}`).fill(value);
  await sheet.getByRole("button", { name: "저장" }).click();
  await sheet.waitFor({ state: "detached" });
}

/** '같이 보기' 화면의 [받은 링크 넣기]에 글을 붙여 넣는다 */
async function pasteLink(page, link) {
  await goto(page, "#/sync");
  await page.getByRole("button", { name: "받은 링크 넣기", exact: true }).click();
  const sheet = page.locator("dialog[open]");
  await sheet.locator("#receive-text").fill(link);
  return { sheet, join: sheet.getByRole("button", { name: "연결하기", exact: true }), error: sheet.locator(".form-error") };
}

/** 앱을 가리거나(다른 앱으로 넘어감) 다시 보이게 한다 */
const setHidden = (page, hidden) => page.evaluate((value) => {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => value });
  document.dispatchEvent(new Event("visibilitychange"));
}, hidden);

const joinLinkOf = (secret) => `${BASE}#/j/1.${secret}`;
const newSecret = () => crypto.randomBytes(16).toString("base64url");

/** 저장된 상태에 연결을 넣는다. shared는 방금 같이 보기를 켠 여행들 */
const connected = (data, secret, phone, shared = []) => ({
  ...data, sync: { secret, phone, trips: Object.fromEntries(shared.map((id) => [id, { rev: null, base: null, from: {} }])) },
});

async function shareTrips(page, context, tag) {
  const store = await syncStore();
  try {
    await fakeShare(context);
    await useSync(context, store.url);
    await seed(context, syncTrips());
    const asked = questions(page);

    // 연결하지 않은 폰: 목록 맨 아래에 줄 하나뿐이다. 여행 설정에 칸이 없고, 저장소를 부르지 않는다
    await page.goto(`${BASE}#/`);
    const entry = page.locator("a.sync-row");
    await entry.waitFor();
    assert.equal(await entry.innerText(), "다른 폰과 같이 보기");
    assert.ok(await entry.evaluate((el) => el.nextElementSibling.matches(".bottom-actions")), "목록의 맨 아래에 있다");
    assert.equal(await page.locator(".sync-line, .hero-shared").count(), 0);
    await assertTapTargets(page, ".sync-row");
    await assertTextContrast(page, ".sync-row, .sync-row *");
    await page.screenshot({ path: path.join(SHOTS, `${tag}-sync-before.png`) });
    await goto(page, "#/trip/t-gang/edit");
    await page.locator("#trip-name").waitFor();
    assert.equal(await page.locator(".share-field").count(), 0);

    // 연결 화면: 하는 법과 [연결 링크 보내기]
    await goto(page, "#/");
    await entry.click();
    const screen = page.locator(".sync-view");
    await screen.waitFor();
    assert.equal(await screen.locator("h1").innerText(), "같이 보기");
    await screen.getByText("고른 여행을 두 폰에서 같이 보고 같이 고칠 수 있어요.").waitFor();
    assert.deepEqual(await screen.locator(".receive-steps li").allInnerTexts(), [
      "한 폰에서 [연결 링크 보내기]로 상대에게 링크를 보내요.",
      "상대는 이 화면에서 [받은 링크 넣기]를 눌러 연결해요.",
      "여행 설정에서 [같이 보기]를 켠 여행만 상대 폰에도 보여요.",
    ]);
    await screen.getByText("링크가 있으면 누구나 같이 보는 여행을 보고 고칠 수 있어요. 같이 볼 사람에게만 보내세요.").waitFor();
    await assertTapTargets(page, ".sync-view a, .sync-view button");
    await page.screenshot({ path: path.join(SHOTS, `${tag}-sync-intro.png`) });
    if (store.state) assert.equal(store.state.requests, 0, "연결하지 않은 폰이 저장소를 불렀다");

    // 누른 처리 안에서 바로 공유 창이 열린다. 보낸 뒤에는 혼자 연결된 화면이다
    await screen.getByRole("button", { name: "연결 링크 보내기", exact: true }).click();
    const lines = (await page.evaluate(() => window.__shared[0].text)).split("\n");
    assert.deepEqual(lines.slice(0, 2), [
      "[루트온] 여행을 같이 보려면 이 링크로 폰을 연결해 주세요.",
      "연결하는 법: 링크를 눌러 안내를 따라 주세요. 다른 사람에게는 보내지 마세요.",
    ]);
    const link = lines[2];
    assert.match(link, /#\/j\/1\.[A-Za-z0-9_-]{22}$/);
    assert.ok(link.startsWith(`${BASE}#/j/`), link);
    const state = (page_, text) => page_.locator(".sync-state", { hasText: text });
    await state(page, "아직 연결한 폰이 없어요").waitFor();
    await page.screenshot({ path: path.join(SHOTS, `${tag}-sync-alone.png`) });

    // 받은 사람이 링크를 누르면(홈 화면 앱이 아닌 곳): 여행 링크와 같은 안내 화면
    const b = await otherPhone(context, tag);
    const askedB = questions(b.page, { accept: true });
    await useSync(b.other, store.url);
    await b.page.goto(link);
    const guide = b.page.locator(".receive-view");
    await guide.locator(".receive-card .trip-name", { hasText: "다른 폰과 같이 보기" }).waitFor();
    assert.equal(await guide.locator(".receive-card .receive-sub").innerText(),
      "같이 보는 여행이 이 폰에도 나타나요. 이 폰에만 있는 여행은 상대에게 보이지 않아요.");
    assert.deepEqual(await guide.locator(".receive-steps li").allInnerTexts(), [
      "아래 [복사]를 누르세요.",
      "루트온 앱을 열고 '내 여행' 화면 맨 아래 [다른 폰과 같이 보기]를 누르세요. 여행이 열려 있으면 먼저 왼쪽 위 < 표시를 눌러요.",
      "[받은 링크 넣기] → [붙여넣기] → [연결하기] 순서로 누르세요. [받은 링크 넣기]가 안 보이면 루트온을 완전히 닫았다가 다시 열어 주세요.",
    ]);
    const host = BASE.replace(/^https?:\/\//, "").replace(/\/$/, "");
    assert.ok((await guide.locator(".receive-install").innerText()).includes(host), "설치 안내에 앱 주소");
    // 안내 글은 낱말 중간에서 줄을 바꾸지 않는다([연|결하기] 같은 줄바꿈 막기)
    assert.deepEqual(await guide.locator(".receive-steps, .receive-install, .receive-sub")
      .evaluateAll((els) => [...new Set(els.map((el) => getComputedStyle(el).wordBreak))]), ["keep-all"]);
    await assertTapTargets(b.page, ".receive-view .btn, .receive-view .icon-btn");
    await assertNoDoubleTapZoom(b.page, ".receive-view .btn");
    assert.equal(await guide.getByRole("button", { name: "연결하기" }).count(), 0, "홈 화면 앱이 아닌 곳에서는 연결하지 않는다");
    await b.page.screenshot({ path: path.join(SHOTS, `${tag}-sync-link.png`) });
    await guide.getByRole("button", { name: "복사", exact: true }).click();
    await b.page.locator(".toast", { hasText: "복사했어요. 이제 루트온 앱을 열어 주세요" }).waitFor();
    assert.equal(await b.page.evaluate(() => navigator.clipboard.readText()), link);

    // 안내대로: 그 폰의 루트온 [다른 폰과 같이 보기] → [받은 링크 넣기] → [붙여넣기] → [연결하기]
    await b.page.goto(`${BASE}#/`);
    await b.page.locator("a.sync-row").click();
    await b.page.getByRole("button", { name: "받은 링크 넣기", exact: true }).click();
    const sheet = b.page.locator("dialog[open]");
    assert.equal(await sheet.locator(".sheet-title").innerText(), "받은 링크 넣기");
    assert.equal(await sheet.getByRole("button", { name: "연결하기", exact: true }).isDisabled(), true, "붙여 넣기 전에는 연결할 수 없다");
    await assertInputFont(b.page, "#receive-text");
    await assertTapTargets(b.page, "dialog[open] .btn");
    await sheet.getByRole("button", { name: "붙여넣기", exact: true }).click();
    await sheet.locator(".receive-card .trip-name", { hasText: "다른 폰과 같이 보기" }).waitFor();
    await b.page.screenshot({ path: path.join(SHOTS, `${tag}-sync-join.png`) });
    await sheet.getByRole("button", { name: "연결하기", exact: true }).click();
    await sheet.waitFor({ state: "detached" });
    await b.page.waitForURL(/#\/$/); // 같이 보는 여행이 나타날 목록으로 간다
    await b.page.locator(".toast", { hasText: "다른 폰과 연결했어요" }).waitFor();
    await syncLine(b.page, "다른 폰과 연결됐어요").waitFor({ timeout: SOON });
    assert.equal(await b.page.locator(".sync-row").count(), 0);
    await state(page, "다른 폰과 연결됐어요").waitFor({ timeout: SOON }); // 보낸 폰도 저절로 안다
    assert.deepEqual(await tripNames(b.page), [], "켜지 않은 여행은 가지 않는다");

    // 여행 설정의 새 칸. 켜고 저장하면 상대 목록에 나타나고, 두 폰 모두 카드에 표시가 붙는다
    await goto(page, "#/trip/t-gang/edit");
    const field = page.locator(".share-field");
    await field.waitFor();
    assert.equal(await field.locator("legend").innerText(), "같이 보기");
    assert.deepEqual(await field.locator(".seg").allInnerTexts(), ["이 폰에서만", "같이 보기"]);
    assert.equal(await field.locator("input:checked").getAttribute("value"), "off");
    assert.equal(await field.locator(".hint").innerText(), "같이 보기를 켜면 연결한 폰에도 이 여행이 보이고, 누가 고치든 똑같이 바뀌어요.");
    await assertTapTargets(page, ".share-field .seg span");
    await setSharing(page, "t-gang", "같이 보기");
    const notice = b.page.locator(".toast", { hasText: "'강릉 주말' 여행을 같이 보게 됐어요" });
    await notice.waitFor({ timeout: SOON });
    assert.ok((await notice.boundingBox()).height < 56, "한 줄에 들어갈 알림이 두 줄로 접혔다");
    await goto(page, "#/");
    for (const p of [page, b.page]) {
      assert.equal(await tripCard(p, "강릉 주말").locator(".hero-shared").innerText(), "같이 보기");
      await assertTextContrast(p, ".trip-card.hero, .trip-card.hero *, .sync-line, .sync-line *");
    }
    await syncLine(page, "다른 폰과 연결됐어요").waitFor();
    await assertTapTargets(page, ".sync-line");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 0, `가로로 ${overflow}px 넘침`);
    await page.screenshot({ path: path.join(SHOTS, `${tag}-sync-list.png`) });
    await goto(page, "#/trip/t-gang/edit");
    assert.equal(await field.locator("input:checked").getAttribute("value"), "on");
    await field.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(SHOTS, `${tag}-sync-field.png`) });

    // 누가 고치든 앱을 다시 열지 않아도 상대 화면이 바뀐다
    for (const p of [page, b.page]) await goto(p, "#/trip/t-gang");
    await addItem(page, { title: "경포 해변" });
    await card(b.page, "경포 해변").waitFor({ timeout: SOON });
    await card(b.page, "커피거리").getByRole("checkbox", { name: "완료" }).check();
    await page.waitForFunction(() => document.querySelector("#item-a1 .item-check")?.checked, null, { timeout: SOON });

    // 인터넷이 끊긴 사이 각자 고친 것은 이어지면 합쳐진다
    await context.setOffline(true);
    await goto(page, "#/");
    await syncLine(page, "인터넷이 연결되면 맞춰요").waitFor();
    await goto(page, "#/trip/t-gang");
    await editItem(page, "점심", { memo: "순두부" });
    await editItem(b.page, "점심", { title: "점심 먹기" });
    await context.setOffline(false);
    for (const p of [page, b.page]) {
      await card(p, "점심 먹기").locator(".tl-memo", { hasText: "순두부" }).waitFor({ timeout: SOON });
    }

    // 끄기: 먼저 묻는다. 끈 폰에는 남고, 보고 있던 상대 화면에서는 없어졌다고 알린다
    await setSharing(page, "t-gang", "이 폰에서만");
    assert.equal(asked.at(-1), "'강릉 주말' 여행을 이 폰에서만 볼까요? 다른 폰에서는 이 여행이 없어져요.");
    await b.page.locator(".toast", { hasText: "같이 보던 '강릉 주말' 여행이 없어졌어요" }).waitFor({ timeout: SOON });
    await b.page.locator(".list-view").waitFor();
    assert.deepEqual(await tripNames(b.page), []);
    assert.equal(new URL(b.page.url()).hash, "#/", "없어진 여행의 주소에 머문다");
    await card(page, "경포 해변").waitFor();

    // 다시 켠 여행은 보고 있던 목록에 나타난다(그 여행 화면으로 갑자기 넘어가지 않는다)
    await setSharing(page, "t-gang", "같이 보기");
    await tripCard(b.page, "강릉 주말").waitFor({ timeout: SOON });

    // 상대가 [이 폰에서만 지우기]: 다시 열어도 돌아오지 않고, 이쪽에는 그대로 있다
    await goto(b.page, "#/trip/t-gang/edit");
    await b.page.getByRole("button", { name: "여행 삭제", exact: true }).click();
    await sheet.waitFor();
    assert.equal(await sheet.locator(".sheet-title").innerText(), "여행 삭제");
    assert.deepEqual(await sheet.locator("button").allInnerTexts(), ["이 폰에서만 지우기", "두 폰에서 모두 지우기", "취소"]);
    await sheet.getByText("다른 폰에는 남아요").waitFor();
    await assertTapTargets(b.page, "dialog[open] button");
    await b.page.screenshot({ path: path.join(SHOTS, `${tag}-sync-delete.png`) });
    await sheet.getByRole("button", { name: "이 폰에서만 지우기" }).click();
    await b.page.waitForURL(/#\/$/);
    await b.page.reload();
    await syncLine(b.page, "다른 폰과 연결됐어요").waitFor({ timeout: SOON });
    assert.deepEqual(await tripNames(b.page), []);
    await goto(page, "#/");
    await tripCard(page, "강릉 주말").locator(".hero-shared").waitFor();

    // 새 여행을 만들 때 바로 켤 수도 있다(처음 값은 '이 폰에서만')
    await goto(b.page, "#/new");
    assert.equal(await b.page.locator(".share-field input:checked").getAttribute("value"), "off");
    await b.page.locator("#trip-name").fill("속초");
    await b.page.evaluate(([start, end]) => {
      document.querySelector("#trip-start").value = start;
      document.querySelector("#trip-end").value = end;
    }, [dayFromToday(20), dayFromToday(21)]);
    await b.page.locator(".share-field .seg", { hasText: "같이 보기" }).click();
    await b.page.getByRole("button", { name: "저장", exact: true }).click();
    await b.page.locator(".trip-view").waitFor();
    await tripCard(page, "속초").waitFor({ timeout: SOON });
    await tripCard(page, "속초").click();
    await page.getByRole("link", { name: "여행 설정" }).click();
    await page.getByRole("button", { name: "여행 삭제", exact: true }).click();
    await page.locator("dialog[open]").getByRole("button", { name: "두 폰에서 모두 지우기" }).click();
    await b.page.locator(".list-view").waitFor({ timeout: SOON });

    // [두 폰에서 모두 지우기]
    await setSharing(page, "t-jeju", "같이 보기");
    await tripCard(b.page, "제주").waitFor({ timeout: SOON });
    await goto(page, "#/");
    assert.match(await tripCard(page, "제주").locator(".ticket-sub").innerText(), /\) · 같이 보기$/);
    assert.doesNotMatch(await tripCard(page, "비밀 여행").innerText(), /같이 보기/);
    await goto(page, "#/trip/t-jeju/edit");
    await page.getByRole("button", { name: "여행 삭제", exact: true }).click();
    await page.locator("dialog[open]").getByRole("button", { name: "두 폰에서 모두 지우기" }).click();
    await page.waitForURL(/#\/$/);
    await b.page.locator(".toast", { hasText: "같이 보던 '제주' 여행이 없어졌어요" }).waitFor({ timeout: SOON });
    assert.deepEqual(await tripNames(b.page), []);
    assert.deepEqual(await tripNames(page), ["강릉 주말", "비밀 여행"]);

    // 연결 화면(연결 뒤): 같이 보는 여행, 링크 다시 보내기, 끊기
    await goto(page, "#/sync");
    assert.deepEqual(await screen.locator(".sync-trips a").allInnerTexts(), ["강릉 주말"]);
    await assertTapTargets(page, ".sync-view a, .sync-view button:visible");
    await page.screenshot({ path: path.join(SHOTS, `${tag}-sync-screen.png`) });
    await screen.getByRole("button", { name: "연결 링크 보내기", exact: true }).click();
    assert.equal((await page.evaluate(() => window.__shared.at(-1).text)).split("\n").at(-1), link, "폰을 바꿔도 같은 링크로 연결한다");

    // [연결 끊기]: 묻고 끊는다. 여행은 폰에 남고, 마지막 폰이 끊으면 저장소에 아무것도 남지 않는다
    await goto(b.page, "#/sync");
    await b.page.getByRole("button", { name: "연결 끊기", exact: true }).click();
    assert.equal(askedB.at(-1), "연결을 끊을까요? 같이 보던 여행은 이 폰에 그대로 남지만, 더는 같이 바뀌지 않아요.");
    await b.page.locator(".sync-view .receive-steps").waitFor();
    await state(page, "아직 연결한 폰이 없어요").waitFor({ timeout: SOON });
    await screen.getByRole("button", { name: "연결 끊기", exact: true }).click();
    await screen.locator(".receive-steps").waitFor();
    await goto(page, "#/");
    await entry.waitFor();
    assert.deepEqual(await tripNames(page), ["강릉 주말", "비밀 여행"]);
    assert.equal(await page.locator(".hero-shared").count(), 0);
    if (store.db) {
      const room = store.db.log[0].path.split("/")[2];
      for (let i = 0; i < 50 && store.db.read(`rooms/${room}`).value; i++) await page.waitForTimeout(100);
      assert.equal(store.db.read(`rooms/${room}`).value, null);
      // 켜지 않은 여행은 번호조차 가지 않았고, 켠 여행의 글도 읽을 수 있는 모양으로는 가지 않았다
      const sent = JSON.stringify(store.db.log);
      for (const word of ["t-secret", "비밀", "깜짝", "강릉", "경포", "순두부"]) assert.ok(!sent.includes(word), `저장소에 '${word}'가 갔다`);
    }
    assert.deepEqual(b.errors.filter(notNetwork), [], "상대 폰 페이지 오류");
    await b.other.close();
  } finally {
    store.close();
  }
}

/** 연결이 안 되는 까닭들. 시트를 닫지 않고 그 자리에 적는다 */
async function joinProblems(page, context, tag) {
  const store = await syncStore();
  try {
    await fakeShare(context);
    await useSync(context, store.url);
    await seed(context, syncTrips());
    await page.goto(`${BASE}#/`);
    const says = async (p, text) => {
      await p.error.filter({ hasText: text }).waitFor();
      assert.equal(await p.sheet.count(), 1, "시트가 닫혔다");
      assert.equal(await p.join.isDisabled(), false, "다시 누를 수 있다");
    };

    // 보낸 폰이 아직 방을 만들지 않은 링크, 인터넷 없음, 저장소가 답하지 않음
    const unknown = await pasteLink(page, joinLinkOf(newSecret()));
    await unknown.join.click();
    await says(unknown, "아직 쓸 수 없는 링크예요. 보낸 사람에게 루트온을 한 번 열어 달라고 해 주세요.");
    await context.setOffline(true);
    await unknown.join.click();
    await says(unknown, "인터넷에 연결한 뒤 다시 눌러 주세요.");
    await context.setOffline(false);
    if (store.setDown) {
      store.setDown(true);
      await unknown.join.click();
      await says(unknown, "지금은 연결할 수 없어요. 잠시 뒤 다시 눌러 주세요.");
      store.setDown(false);
    }
    // 잘린 링크, 망가진 링크, 더 새 버전의 링크, 링크가 아닌 글, v8까지 여행을 담아 보내던 링크
    const input = unknown.sheet.locator("#receive-text");
    const ready = await styleOf(unknown.join, "backgroundColor");
    for (const [text, why] of [
      [`${BASE}#/j/1.abc`, "링크가 잘렸어요."],
      [`${BASE}#/j/1.${newSecret()}x`, "망가진 링크예요."],
      [`${BASE}#/j/2.${newSecret()}`, "보낸 쪽 루트온이 더 새 버전이에요."],
      ["안녕하세요", "연결 링크를 찾지 못했어요."],
      [`[루트온] '강릉' 일정을 보냈어요.\n${OLD_TRIP_LINK}`, OLD_LINK_TEXT],
    ]) {
      await input.fill(text);
      await unknown.error.filter({ hasText: why }).waitFor();
      assert.equal(await unknown.join.isDisabled(), true, why);
      assert.notEqual(await styleOf(unknown.join, "backgroundColor"), ready, "누를 수 없는 단추가 누를 수 있는 것처럼 보인다");
      assert.equal(await unknown.sheet.locator(".receive-card").count(), 0, why);
    }
    // 클립보드가 비었거나 읽기가 막힌 폰: 칸을 길게 눌러 붙여 넣게 한다
    const paste = unknown.sheet.getByRole("button", { name: "붙여넣기", exact: true });
    await page.evaluate(() => { navigator.clipboard.readText = async () => " "; });
    await paste.click();
    await unknown.error.filter({ hasText: "복사한 글이 없어요. 받은 메시지를 길게 눌러 복사해 주세요." }).waitFor();
    await page.evaluate(() => {
      navigator.clipboard.readText = () => Promise.reject(new DOMException("막힘", "NotAllowedError"));
    });
    await paste.click();
    await unknown.error.filter({ hasText: "위 칸을 길게 눌러 붙여넣기를 해 주세요." }).waitFor();
    await unknown.sheet.getByRole("button", { name: "취소", exact: true }).click();
    await goto(page, "#/");
    await page.locator("a.sync-row").waitFor(); // 아직 연결되지 않았다
    // 그 링크를 누르면(카톡에서) 빈 목록이 아니라 까닭이 나온다. 목록만 보이면 받은 여행이 없어진 줄 안다
    await page.goto(OLD_TRIP_LINK);
    await page.locator(".receive-view .form-error", { hasText: OLD_LINK_TEXT }).waitFor();
    assert.equal(await page.locator(".receive-view .btn").count(), 0);
    await page.screenshot({ path: path.join(SHOTS, `${tag}-old-link.png`) });

    // 연결한 폰의 '같이 보기' 화면
    const mine = newSecret(), theirs = newSecret();
    const b = await otherPhone(context, tag);
    await useSync(b.other, store.url);
    await seed(b.other, connected({ version: 2, lastTripId: null, trips: [] }, mine, "phone-b"));
    await b.page.goto(`${BASE}#/`);
    await syncLine(b.page, "아직 연결한 폰이 없어요").waitFor({ timeout: SOON });
    const first = await pasteLink(page, joinLinkOf(mine));
    await first.join.click();
    await first.sheet.waitFor({ state: "detached" });
    await syncLine(page, "다른 폰과 연결됐어요").waitFor({ timeout: SOON });
    await goto(page, "#/sync");
    await page.locator(".sync-state", { hasText: "다른 폰과 연결됐어요" }).waitFor();
    assert.equal(await page.getByRole("button", { name: "받은 링크 넣기" }).count(), 0, "다른 폰과 연결돼 있으면 더 넣을 것이 없다");

    // 혼자 링크만 만들어 본 폰은 묻지 않고 새 방으로 옮긴다. 홈 화면 앱 안에서 열린 링크 화면에는 [연결하기]가 바로 있다
    const c = await otherPhone(context, tag, { standalone: true });
    questions(c.page, { accept: true });
    await fakeShare(c.other);
    await useSync(c.other, store.url);
    await c.page.goto(`${BASE}#/sync`);
    await c.page.locator(".sync-view").waitFor();
    // 보내자마자 앱이 가려져도(카톡으로 넘어감) 방에 이 폰이 적혀서, 받은 쪽이 바로 연결할 수 있다
    await c.page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent === "연결 링크 보내기").click());
    await setHidden(c.page, true);
    const linkOfC = (await c.page.evaluate(() => window.__shared[0].text)).split("\n").at(-1);
    const { room } = await c.page.evaluate(async (link) => {
      const { findJoin, openRoom } = await import("./js/sync/seal.js");
      return { room: (await openRoom(findJoin(link).secret)).room };
    }, linkOfC);
    const phonesOf = async () => Object.keys(await askStore(page, `${store.url}/rooms/${room}/phones.json`) ?? {});
    for (let i = 0; i < 30 && !(await phonesOf()).length; i++) await page.waitForTimeout(100);
    assert.equal((await phonesOf()).length, 1, "보내자마자 앱을 나가면 방이 없다");
    await setHidden(c.page, false);
    await c.page.locator(".sync-state", { hasText: "아직 연결한 폰이 없어요" }).waitFor({ timeout: SOON });
    // 둘 다 [연결 링크 보내기]를 눌러 버렸을 때: 아직 혼자인 폰에는 [받은 링크 넣기]가 있다. 자기 링크로는 연결되지 않는다
    const own = await pasteLink(c.page, linkOfC);
    await own.join.click();
    await says(own, "이미 연결된 폰이에요.");
    await own.sheet.locator("#receive-text").fill(joinLinkOf(mine));
    await own.join.click();
    await own.sheet.waitFor({ state: "detached" });
    await c.page.waitForURL(/#\/$/);
    await syncLine(c.page, "다른 폰과 연결됐어요").waitFor({ timeout: SOON });
    for (let i = 0; i < 30 && (await phonesOf()).length; i++) await page.waitForTimeout(100);
    assert.deepEqual(await phonesOf(), [], "혼자 있던 방은 비운다");

    // 홈 화면 앱 안에서 링크가 열리면 [연결하기]가 바로 있다. 이미 연결된 폰: 같은 링크, 다른 폰과 이어진 링크
    const view = c.page.locator(".receive-view");
    for (const [secret, why] of [
      [mine, "이미 연결된 폰이에요."],
      [theirs, "이미 다른 폰과 연결돼 있어요. 바꾸려면 '같이 보기' 화면에서 [연결 끊기]를 먼저 해 주세요."],
    ]) {
      await goto(c.page, `#/j/1.${secret}`);
      await view.getByRole("button", { name: "연결하기", exact: true }).click();
      await view.locator(".form-error", { hasText: why }).waitFor();
    }
    await goto(c.page, "#/");
    // 방금 끊은 폰은 링크를 눌러 다시 연결할 수 있다
    await goto(c.page, "#/sync");
    await c.page.getByRole("button", { name: "연결 끊기", exact: true }).click();
    await c.page.locator(".sync-view .receive-steps").waitFor();
    await goto(c.page, `#/j/1.${mine}`);
    await view.getByRole("button", { name: "연결하기", exact: true }).click();
    await c.page.waitForURL(/#\/$/);
    await syncLine(c.page, "다른 폰과 연결됐어요").waitFor({ timeout: SOON });
    assert.deepEqual([...b.errors, ...c.errors].filter(notNetwork), []);

    // 저장소가 멈추면 목록에 알리고, 되살아나면 저절로 다시 맞춘다
    await goto(page, "#/");
    if (store.setDown) {
      store.setDown(true);
      await syncLine(page, "지금은 맞출 수 없어요. 여행은 이 폰에 그대로 있어요").waitFor({ timeout: 8000 });
      store.setDown(false);
      await syncLine(page, "다른 폰과 연결됐어요").waitFor({ timeout: 15_000 });
    }
    for (const p of [b.page, c.page, page]) { // 진짜 저장소에 시험용 방을 남기지 않는다
      if (p !== c.page) p.on("dialog", (d) => d.accept().catch(() => {}));
      await goto(p, "#/sync");
      await p.getByRole("button", { name: "연결 끊기", exact: true }).click();
      await p.locator(".sync-view .receive-steps").waitFor();
      await p.waitForTimeout(500);
    }
    await b.other.close();
    await c.other.close();
  } finally {
    store.close();
  }
}

// v8까지 '루트온 앱으로 보내기'가 만들던 링크의 모양
const OLD_TRIP_LINK = `${BASE}#/r/1.12.AAAAAAAAAAAA`;
const OLD_LINK_TEXT = "이 링크로는 이제 여행을 넣을 수 없어요. 여행을 같이 보려면 보낸 사람에게 연결 링크를 보내 달라고 해 주세요.";

/** [연결 링크 보내기]는 그 폰이 되는 대로 보낸다: 공유 창 → 복사 → 글이 든 시트 */
async function sendLink(page, context) {
  const store = await syncStore();
  try {
    await fakeShare(context);
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await useSync(context, store.url);
    await seed(context, syncTrips());
    await page.goto(`${BASE}#/sync`);
    const send = page.getByRole("button", { name: "연결 링크 보내기", exact: true });
    const shared = () => page.evaluate(() => window.__shared.map((data) => data.text));
    const toasts = page.locator(".toast");
    const sheet = page.locator("dialog[open]");
    const quiet = async (why) => {
      await page.waitForTimeout(300);
      assert.equal(await toasts.count(), 0, `${why} 알림이 떴다`);
      assert.equal(await sheet.count(), 0, `${why} 시트가 열렸다`);
    };

    // 공유 창으로 보냈으면 더 알릴 것이 없다. 사용자가 공유 창을 닫아도(취소) 그만이다
    await send.click();
    await quiet("보냈는데");
    await page.evaluate(() => { window.__shareMode = "abort"; });
    await send.click();
    await quiet("취소했는데");
    const [text, ...rest] = await shared();
    assert.match(text, /^\[루트온\] 여행을 같이 보려면 이 링크로 폰을 연결해 주세요\.\n.+\n.+#\/j\/1\.[A-Za-z0-9_-]{22}$/);
    assert.deepEqual(rest, [text], "다시 보내도 같은 링크다");

    // 공유 창이 취소가 아닌 까닭으로 열리지 않거나 없는 브라우저(노트북 등): 글을 복사하고 알린다
    const copied = async (prepare) => {
      await page.evaluate(() => navigator.clipboard.writeText(""));
      await page.evaluate(prepare);
      await send.click();
      await toasts.filter({ hasText: "복사했어요. 카톡에 붙여 넣으세요" }).waitFor();
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), text);
      await toasts.waitFor({ state: "detached" });
    };
    await copied(() => { window.__shareMode = "denied"; });
    await copied(() => { delete Navigator.prototype.share; });

    // 복사도 안 되면 '보낼 글' 시트를 열어 길게 눌러 복사하게 한다
    await page.evaluate(() => {
      navigator.clipboard.writeText = () => Promise.reject(new DOMException("막힘", "NotAllowedError"));
    });
    await send.click();
    await sheet.waitFor();
    assert.equal(await sheet.locator(".sheet-title").innerText(), "보낼 글");
    assert.equal(await sheet.locator("#share-text").inputValue(), text);
    assert.equal(await sheet.locator("#share-text").getAttribute("readonly"), "");
    await sheet.getByText("길게 눌러 복사하세요").waitFor();
    assert.equal(await toasts.count(), 0);
    await assertInputFont(page, "#share-text");
    await sheet.getByRole("button", { name: "닫기", exact: true }).click();
    await sheet.waitFor({ state: "detached" });
    await page.getByRole("button", { name: "연결 끊기", exact: true }).click(); // 진짜 저장소에 시험용 방을 남기지 않는다
    await page.locator(".sync-view .receive-steps").waitFor();
    await page.waitForTimeout(500);
  } finally {
    store.close();
  }
}

/** 가고 싶은 곳도 같이 본다: 양쪽에서 모으고, 날짜를 정하면 상대 화면에서도 그날로 간다 */
async function syncWishes(page, context, tag) {
  const store = await syncStore();
  try {
    const secret = newSecret();
    await useSync(context, store.url);
    await seed(context, connected(syncTrips(), secret, "phone-a", ["t-gang"]));
    const b = await otherPhone(context, tag);
    await useSync(b.other, store.url);
    await seed(b.other, connected({ version: 2, lastTripId: null, trips: [] }, secret, "phone-b"));
    await page.goto(`${BASE}#/`);
    await b.page.goto(`${BASE}#/`);
    await tripCard(b.page, "강릉 주말").waitFor({ timeout: SOON });
    const both = [page, b.page];
    const day2 = dayFromToday(11);
    const add = async (p, title) => {
      await p.getByRole("button", { name: "가고 싶은 곳 추가", exact: true }).click();
      await p.locator("dialog[open] #item-title").fill(title);
      await p.locator("dialog[open]").getByRole("button", { name: "저장" }).click();
      await p.locator("dialog[open]").waitFor({ state: "detached" });
    };
    const pickDate = async (p, title) => {
      await card(p, title).getByRole("button", { name: "날짜 정하기" }).click();
      return p.locator("dialog[open] .date-row", { hasText: "Day 2" });
    };
    const count = (p, text) => p.waitForFunction((t) => document.querySelector('.day-pill[data-date="wish"] .day-pill-date')?.textContent === t, text, { timeout: SOON });

    // 내가 모은 곳이 상대에게 보인다: 다른 날을 보고 있으면 Day 줄의 수가, 가고 싶은 곳을 보고 있으면 목록이 바뀐다
    await goto(page, "#/trip/t-gang?day=wish");
    await goto(b.page, "#/trip/t-gang");
    await add(page, "초당순두부");
    await count(b.page, "1곳");
    await goto(b.page, "#/trip/t-gang?day=wish");
    await card(b.page, "초당순두부").waitFor();

    // 인터넷이 없는 사이 각자 모은 것은 둘 다 남는다
    await context.setOffline(true);
    await add(page, "안목해변");
    await add(b.page, "오죽헌");
    await context.setOffline(false);
    for (const p of both) await count(p, "3곳");
    assert.deepEqual((await cardTitles(page)).sort(), ["안목해변", "오죽헌", "초당순두부"]);
    assert.deepEqual(await cardTitles(page), await cardTitles(b.page));

    // 상대가 날짜를 고르는 사이 내가 메모를 고침 → 고친 메모를 지닌 채 그날로 간다
    const row = await pickDate(b.page, "초당순두부");
    await editItem(page, "초당순두부", { memo: "10시 전에 가기" });
    await stored(b.page, "10시 전에 가기");
    await row.click();
    for (const p of both) await count(p, "2곳");
    for (const p of both) {
      await goto(p, `#/trip/t-gang?day=${day2}`);
      await card(p, "초당순두부").locator(".tl-memo", { hasText: "10시 전에 가기" }).waitFor();
      await goto(p, "#/trip/t-gang?day=wish");
      await card(p, "오죽헌").waitFor();
    }

    // 둘이 같은 곳의 날짜를 따로 정함 → 한 곳에만 있다(두 개로 늘지 않는다)
    await context.setOffline(true);
    await (await pickDate(page, "오죽헌")).click();
    await card(b.page, "오죽헌").getByRole("button", { name: "날짜 정하기" }).click();
    await b.page.locator("dialog[open] .date-row", { hasText: "Day 1" }).click();
    await context.setOffline(false);
    const places = async (p) => {
      const trip = (await storedTrips(p)).find((t) => t.id === "t-gang");
      return [...Object.entries(trip.days).map(([d, day]) => [d, day.items.map((i) => i.title)]), ["wish", trip.wishes.map((i) => i.title)]];
    };
    const mine = await soon(async () => {
      const [a, theirs] = [await places(page), await places(b.page)];
      assert.deepEqual(a, theirs, "두 폰이 다르다");
      return a;
    });
    assert.deepEqual(mine.flatMap(([, titles]) => titles).sort(), ["안목해변", "오죽헌", "점심", "초당순두부", "커피거리"]);
    assert.deepEqual(mine.at(-1), ["wish", ["안목해변"]]);
  } finally {
    await store.close();
  }
}

/** 둘이 함께 지난 체크리스트를 가져와도 같은 줄이 두 번 들어가지 않는다 */
async function syncBring(page, context, tag) {
  const store = await syncStore();
  try {
    const secret = newSecret();
    // 제주 여행은 같이 보지 않지만, 두 폰에 저마다 같은 체크리스트가 있다
    const data = (phone) => {
      const trips = syncTrips().trips.filter((t) => t.id !== "t-secret" && (phone === "a" || t.id !== "t-gang"));
      const jeju = trips.find((t) => t.id === "t-jeju");
      jeju.checklist = ["여권", "충전기", "우산"].map((text, i) => ({ id: `${phone}${i}`, text, done: false, group: "pack" }));
      return { version: 2, lastTripId: null, trips };
    };
    await useSync(context, store.url);
    await seed(context, connected(data("a"), secret, "phone-a", ["t-gang"]));
    const b = await otherPhone(context, tag);
    await useSync(b.other, store.url);
    await seed(b.other, connected(data("b"), secret, "phone-b"));
    await page.goto(`${BASE}#/`);
    await b.page.goto(`${BASE}#/`);
    await tripCard(b.page, "강릉 주말").waitFor({ timeout: SOON });
    const both = [page, b.page];
    const bring = (p) => p.getByRole("button", { name: "지난 여행에서 가져오기", exact: true });
    const go = (p) => p.locator("dialog[open] button[type=submit]");

    // 둘 다 시트를 열어 둔 채, 내가 둘을 가져온다 → 상대가 셋을 가져오면 없는 하나만 들어간다
    for (const p of both) {
      await goto(p, "#/trip/t-gang/list");
      await bring(p).click();
    }
    await page.locator("dialog[open]").getByRole("checkbox", { name: "우산" }).uncheck();
    await go(page).click();
    await b.page.waitForFunction(() => {
      const trip = JSON.parse(localStorage.getItem("travel-app:v2")).trips.find((t) => t.id === "t-gang");
      return trip.checklist.length === 2;
    }, null, { timeout: SOON });
    assert.equal(await go(b.page).innerText(), "3개 가져오기", "열어 둔 시트는 그대로다");
    await go(b.page).click();
    await b.page.locator(".toast", { hasText: "1개를 가져왔어요" }).waitFor();
    for (const p of both) {
      await checkSection(p, "pack").locator(".check-row").nth(2).waitFor({ timeout: SOON });
      assert.deepEqual(await sectionTexts(p, "pack"), ["여권", "충전기", "우산"]);
      assert.equal(await bring(p).count(), 0);
    }
  } finally {
    await store.close();
  }
}

/** 이어진 두 폰으로 run을 돌린다. '강릉 주말'(days일)을 같이 본다. 끝나면 두 폰 모두 연결을 끊어 진짜 저장소에 시험용 방을 남기지 않는다 */
async function withTwoPhones(page, context, tag, days, run) {
  const store = await syncStore();
  try {
    const secret = newSecret();
    await useSync(context, store.url);
    await seed(context, connected(syncTrips(days), secret, "phone-a", ["t-gang"]));
    const asked = questions(page);
    const b = await otherPhone(context, tag);
    b.page.on("dialog", (d) => d.accept());
    await useSync(b.other, store.url);
    await seed(b.other, connected({ version: 2, lastTripId: null, trips: [] }, secret, "phone-b"));
    await page.goto(`${BASE}#/`);
    await b.page.goto(`${BASE}#/`);
    await tripCard(b.page, "강릉 주말").waitFor({ timeout: SOON });
    const both = [page, b.page];
    await run({ b, both, asked, sheet: page.locator("dialog[open]") });
    for (const p of both) {
      await goto(p, "#/sync");
      await p.getByRole("button", { name: "연결 끊기", exact: true }).click();
      await p.locator(".sync-view .receive-steps").waitFor();
      await p.waitForTimeout(500);
    }
    assert.deepEqual(b.errors.filter(notNetwork), [], "상대 폰 페이지 오류");
    await b.other.close();
  } finally {
    store.close();
  }
}

/** 다른 폰이 고친 것이 와도 이 폰에서 하던 일은 그대로다 */
const syncWhileBusy = (page, context, tag) => withTwoPhones(page, context, tag, 8, async ({ b, both, sheet }) => {
  // 일정 시트를 열어 둔 사이 상대가 같은 일정의 메모를 고침 → 내가 제목만 고쳐 저장해도 둘 다 남는다
  for (const p of both) await goto(p, "#/trip/t-gang");
  await card(page, "점심").locator(".tl-title").click();
  await sheet.locator("#item-title").fill("점심 먹기");
  await editItem(b.page, "점심", { memo: "순두부" });
  await stored(page, "순두부");
  assert.equal(await sheet.locator("#item-title").inputValue(), "점심 먹기", "열어 둔 시트는 그대로다");
  await sheet.getByRole("button", { name: "저장" }).click();
  for (const p of both) await card(p, "점심 먹기").locator(".tl-memo", { hasText: "순두부" }).waitFor({ timeout: SOON });

  // 일정 시트를 열어 둔 사이 상대가 그 일정을 고쳤으면, 옛것을 보고 누른 [삭제]로는 지우지 않는다. 고친 것을 보고 다시 누르면 지운다
  await addItem(page, { title: "횟집" });
  await card(b.page, "횟집").waitFor({ timeout: SOON });
  for (const [memo, left] of [["12:30 예약", 1], [null, 0]]) {
    await card(page, "횟집").locator(".tl-title").click();
    if (memo) {
      await editItem(b.page, "횟집", { memo });
      await stored(page, memo);
    }
    await sheet.getByRole("button", { name: "삭제", exact: true }).click();
    await sheet.waitFor({ state: "detached" });
    if (memo) await page.locator(".toast", { hasText: KEPT_NEWER }).waitFor();
    else assert.equal(await page.locator(".toast", { hasText: KEPT_NEWER }).count(), 0, "지웠는데 안 지웠다고 알린다");
    if (memo) await page.waitForTimeout(800);
    await soon(async () => {
      for (const p of both) assert.equal(await card(p, "횟집").count(), left, memo ? "상대가 방금 적은 메모까지 지웠다" : "다시 지웠는데 남아 있다");
    });
    if (memo) await card(page, "횟집").locator(".tl-memo", { hasText: memo }).waitFor();
    await page.locator(".toast").waitFor({ state: "detached" });
  }

  // 여행 설정을 연 사이 상대가 일정을 더함
  await goto(page, "#/trip/t-gang/edit");
  await page.locator("#trip-name").fill("강릉 봄 여행");
  await page.locator("#trip-name").evaluate((el) => el.blur()); // 칸을 떠났어도 아직 저장하지 않았다
  await addItem(b.page, { title: "경포 해변" });
  await stored(page, "경포 해변");
  await page.waitForTimeout(600);
  assert.equal(await page.locator("#trip-name").inputValue(), "강릉 봄 여행", "설정 화면을 다시 그려 적던 이름이 지워졌다");
  await page.getByRole("button", { name: "저장", exact: true }).click();
  for (const p of both) {
    await p.locator("h1", { hasText: "강릉 봄 여행" }).waitFor({ timeout: SOON });
    await card(p, "경포 해변").waitFor();
  }

  // 체크리스트에 글자를 치는 중: 치던 글자와 커서가 그대로이고, 칸을 떠나면 상대가 적은 것이 보인다
  for (const p of both) await goto(p, "#/trip/t-gang/list");
  const pack = page.locator("#check-text-pack");
  await pack.click();
  await pack.pressSequentially("우산 챙");
  await b.page.locator("#check-text-buy").fill("감자");
  await b.page.locator("#check-text-buy").press("Enter");
  await stored(page, "감자");
  await page.waitForTimeout(800);
  assert.ok(await hasFocus(pack), "치던 칸에서 커서가 사라졌다");
  assert.equal(await checkSection(page, "buy").locator(".check-row").count(), 0, "글자를 치는 중에 다시 그렸다");
  await pack.pressSequentially("기");
  await pack.evaluate((el) => el.blur());
  await checkSection(page, "buy").locator(".check-row", { hasText: "감자" }).waitFor({ timeout: 2000 });
  assert.equal(await pack.inputValue(), "우산 챙기");

  // 체크리스트 고치기 시트를 열어 둔 사이 상대가 그 줄을 고쳤으면, 여기서도 지우지 않는다
  await checkSection(page, "buy").locator(".check-row", { hasText: "감자" }).locator(".check-text").click();
  await checkSection(b.page, "buy").locator(".check-row", { hasText: "감자" }).locator(".check-text").click();
  await b.page.locator("#check-edit").fill("감자 두 봉지");
  await b.page.locator("dialog[open]").getByRole("button", { name: "저장" }).click();
  await stored(page, "감자 두 봉지");
  await sheet.getByRole("button", { name: "삭제", exact: true }).click();
  await page.locator(".toast", { hasText: KEPT_NEWER }).waitFor();
  for (const p of both) await checkSection(p, "buy").locator(".check-row", { hasText: "감자 두 봉지" }).waitFor({ timeout: SOON });

  // 안드로이드는 뒤로 가기로 자판을 내려도 칸에 커서가 남는다. 자판이 떠 있는 동안은 그대로 두고, 내리면 상대가 적은 것을 보인다
  const keyboard = (up) => page.evaluate((shown) => {
    const full = document.documentElement.clientHeight;
    Object.defineProperty(visualViewport, "height", { configurable: true, get: () => (shown ? full - 280 : full) });
    visualViewport.dispatchEvent(new Event("resize"));
  }, up);
  await pack.click();
  await keyboard(true);
  await b.page.locator("#check-text-buy").fill("양파");
  await b.page.locator("#check-text-buy").press("Enter");
  await stored(page, "양파");
  await page.waitForTimeout(800);
  assert.ok(await hasFocus(pack), "자판이 떠 있는데 커서가 사라졌다");
  await keyboard(false);
  await keyboard(true); // 자판이 잠깐 깜빡인 것은 내린 것이 아니다
  await page.waitForTimeout(500);
  assert.ok(await hasFocus(pack), "자판이 깜빡였다고 커서를 뺐다");
  await keyboard(false);
  await checkSection(page, "buy").locator(".check-row", { hasText: "양파" }).waitFor({ timeout: 2000 });
  assert.equal(await pack.inputValue(), "우산 챙기");

  // 카드를 끄는 중: 끌기가 끝난 뒤 둘 다 반영된다
  for (const p of both) await goto(p, "#/trip/t-gang");
  await card(page, "커피거리").waitFor();
  const cdp = await context.newCDPSession(page);
  const from = await middle(card(page, "커피거리").locator(".tl-title"));
  const last = await card(page, "경포 해변").boundingBox();
  await touch(cdp, "touchStart", from);
  await page.waitForTimeout(600);
  await page.locator(".drag-ghost").waitFor();
  await editItem(b.page, "점심 먹기", { memo: "순두부 둘" });
  await stored(page, "순두부 둘");
  await page.waitForTimeout(800);
  assert.equal(await page.locator(".drag-active").count(), 1, "끄는 중에 다시 그렸다");
  await touchSlide(cdp, page, from, { x: from.x, y: last.y + last.height - 4 });
  await touch(cdp, "touchEnd");
  for (const p of both) {
    await p.waitForFunction(() => [...document.querySelectorAll(".tl-title")].map((el) => el.textContent).join() === "점심 먹기,경포 해변,커피거리",
      null, { timeout: SOON });
    await card(p, "점심 먹기").locator(".tl-memo", { hasText: "순두부 둘" }).waitFor();
  }

  // 누르고 있는 사이: 화면을 그 자리에서 바꾸지 않아서 누른 것이 살아 있다
  const check = card(page, "점심 먹기").locator(".item-check");
  const at = await middle(check);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await editItem(b.page, "점심 먹기", { memo: "순두부 셋" });
  await stored(page, "순두부 셋");
  await page.waitForTimeout(500);
  await page.mouse.up();
  for (const p of both) {
    await p.waitForFunction(() => document.querySelector("#item-a2 .item-check")?.checked, null, { timeout: SOON });
    await card(p, "점심 먹기").locator(".tl-memo", { hasText: "순두부 셋" }).waitFor({ timeout: 2000 });
  }

  // Day 줄을 옆으로 밀어 다른 날을 찾는 중에도 보던 자리로 튀지 않는다
  const pills = page.locator(".day-pills");
  const slid = await pills.evaluate((el) => {
    el.scrollLeft = 200;
    return el.scrollLeft;
  });
  assert.ok(slid > 100, "Day 줄이 옆으로 넘치지 않는다");
  await editItem(b.page, "경포 해변", { memo: "파라솔" });
  await card(page, "경포 해변").locator(".tl-memo", { hasText: "파라솔" }).waitFor({ timeout: SOON });
  assert.equal(await pills.evaluate((el) => el.scrollLeft), slid, "Day 줄이 튀었다");

  // 고치고 바로 다른 앱으로 넘어가도 상대에게 간다. 가려진 동안에는 듣지 않고, 다시 보이면 그 사이 바뀐 것이 온다
  await editItem(page, "점심 먹기", { memo: "순두부 넷" });
  await setHidden(page, true);
  await card(b.page, "점심 먹기").locator(".tl-memo", { hasText: "순두부 넷" }).waitFor({ timeout: SOON });
  await editItem(b.page, "점심 먹기", { memo: "순두부 다섯" });
  await page.waitForTimeout(1000);
  assert.ok(!(await page.evaluate(() => localStorage.getItem("travel-app:v2"))).includes("순두부 다섯"), "가려진 동안에도 듣고 있다");
  await setHidden(page, false);
  await card(page, "점심 먹기").locator(".tl-memo", { hasText: "순두부 다섯" }).waitFor({ timeout: SOON });
});

/** 같은 폰의 두 창, 백업 가져오기, 보고 있는 사이 상대가 끈 여행 */
const syncEdges = (page, context, tag) => withTwoPhones(page, context, tag, 2, async ({ b, asked }) => {
  // 같은 폰의 두 창(크롬 탭과 홈 화면 앱): 한 창에서 고친 것이 다른 창에 보이고, 서로 덮지 않는다
  const twin = await context.newPage();
  await twin.goto(`${BASE}#/trip/t-jeju/edit`);
  await goto(page, "#/");
  await twin.locator("#trip-name").fill("제주도"); // 같이 보지 않는 여행: 저장소를 거치지 않고 안다
  await twin.getByRole("button", { name: "저장", exact: true }).click();
  await tripCard(page, "제주도").waitFor({ timeout: 2000 });
  for (const p of [twin, page, b.page]) await goto(p, "#/trip/t-gang");
  await editItem(twin, "점심", { memo: "튜브" });
  await card(page, "점심").locator(".tl-memo", { hasText: "튜브" }).waitFor({ timeout: 2000 });
  // 올리기가 끝난 뒤에 고친다. 두 창이 5ms 안에 같이 저장하면 한쪽이 사라진다: 브라우저가 창 사이에 저장한 것을 전하는 데 그만큼 걸린다.
  // 폰에서는 창이 하나만 보이고 가려진 창은 저장하지 않아서 그대로 둔다
  await card(b.page, "점심").locator(".tl-memo", { hasText: "튜브" }).waitFor({ timeout: SOON });
  await page.waitForTimeout(500);
  await editItem(page, "점심", { title: "늦은 점심" });
  for (const p of [twin, b.page]) await card(p, "늦은 점심").locator(".tl-memo", { hasText: "튜브" }).waitFor({ timeout: SOON });
  assert.ok((await storedTrips(page)).some((t) => t.name === "제주도"), "이 창이 다른 창의 고침을 옛것으로 덮었다");

  // 두 창이 서로 다른 여행을 보고 있다: 가만히 있으면 저장하지 않는다. 화면을 그릴 때마다 '마지막에 본 여행'을 적으면 두 창이 끝없이 고쳐 쓴다
  await goto(twin, "#/trip/t-jeju");
  await twin.locator("h1", { hasText: "제주도" }).waitFor();
  for (const p of [twin, page]) {
    await p.evaluate(() => {
      window.__writes = 0;
      const real = Storage.prototype.setItem;
      Storage.prototype.setItem = function setItem(...args) {
        window.__writes += 1;
        return real.apply(this, args);
      };
    });
  }
  await page.waitForTimeout(1000);
  const writes = () => Promise.all([page, twin].map((p) => p.evaluate(() => window.__writes)));
  assert.deepEqual(await writes(), [0, 0], "두 창이 서로 고쳐 쓰기를 되풀이한다");
  await card(page, "늦은 점심").getByRole("checkbox", { name: "완료" }).check();
  await card(b.page, "늦은 점심").getByRole("checkbox", { name: "완료", checked: true }).waitFor({ timeout: SOON });
  await page.waitForTimeout(500);
  assert.ok((await writes()).every((n) => n < 10), `한 번 고쳤는데 너무 여러 번 저장했다: ${await writes()}번`);
  assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem("travel-app:v2"))).lastTripId, "t-jeju", "앱을 다시 열면 마지막에 연 여행이 보인다");

  // 새 버전을 올린 뒤에도 옛 버전(v7)이 떠 있는 창: 여행을 열기만 해도 가진 것을 통째로 저장한다. 그래도 새로 고친 것과 연결은 그대로다
  await twin.evaluate((json) => localStorage.setItem("travel-app:v1", json), JSON.stringify(syncTrips()));
  await twin.close();
  await page.reload();
  await card(page, "늦은 점심").locator(".tl-memo", { hasText: "튜브" }).waitFor();
  await goto(page, "#/");
  await syncLine(page, "다른 폰과 연결됐어요").waitFor({ timeout: SOON });

  // 백업 가져오기: 같이 보는 여행은 그대로 두고 나머지만 바뀐다
  await goto(page, "#/backup");
  await page.getByText("같이 보는 여행은 그대로 둬요").waitFor();
  const [old, jeju] = syncTrips().trips;
  const backup = { version: 2, lastTripId: null, trips: [{ ...old, name: "옛날 강릉" }, { ...jeju, id: "t-old", name: "백업한 여행" }] };
  await page.locator("#import-file").setInputFiles({ name: "b.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)) });
  await page.waitForURL(/#\/$/);
  assert.equal(asked.at(-1), "같이 보는 여행은 그대로 두고, 나머지는 모두 백업 내용으로 바뀌어요. 계속할까요?");
  await tripCard(page, "백업한 여행").waitFor();
  assert.deepEqual(await tripNames(page), ["강릉 주말", "백업한 여행"]);
  await page.waitForTimeout(800);
  assert.equal(await b.page.locator("h1").innerText(), "강릉 주말");

  // 보고 있던 여행 설정을 상대가 끈 뒤 저장: 고친 여행은 이 폰에만 있는 여행으로 남는다
  await goto(b.page, "#/trip/t-gang/edit");
  await b.page.locator("#trip-name").fill("강릉 내 것");
  await setSharing(page, "t-gang", "이 폰에서만");
  await b.page.waitForFunction(() => JSON.parse(localStorage.getItem("travel-app:v2")).trips.length === 0, null, { timeout: SOON });
  await b.page.getByRole("button", { name: "저장", exact: true }).click();
  await b.page.locator("h1", { hasText: "강릉 내 것" }).waitFor();
  await goto(b.page, "#/");
  await tripCard(b.page, "강릉 내 것").waitFor();
  assert.equal(await b.page.locator(".hero-shared").count(), 0);

  // 일정이나 체크리스트 시트를 열어 둔 사이 상대가 끄면, 그 시트의 [삭제]로 여행이 되살아나지 않는다
  await goto(page, "#/trip/t-old/list");
  await page.locator("#check-text-pack").fill("세면도구");
  await page.locator("#check-text-pack").press("Enter");
  const openSheets = { "": () => card(b.page, "성산").locator(".tl-title"), "/list": () => checkSection(b.page, "pack").locator(".check-text") };
  for (const [where, line] of Object.entries(openSheets)) {
    await setSharing(page, "t-old", "같이 보기");
    await stored(b.page, "백업한 여행");
    await goto(b.page, `#/trip/t-old${where}`);
    await line().click();
    await setSharing(page, "t-old", "이 폰에서만");
    await b.page.waitForFunction(() => !localStorage.getItem("travel-app:v2").includes("백업한 여행"), null, { timeout: SOON });
    await b.page.locator("dialog[open]").getByRole("button", { name: "삭제", exact: true }).click();
    await b.page.locator("h1", { hasText: "내 여행" }).waitFor();
    await b.page.waitForTimeout(500);
    assert.deepEqual((await storedTrips(b.page)).map((t) => t.name), ["강릉 내 것"], "상대가 끈 여행이 [삭제]를 눌러 되살아났다");
  }
});

/** 연동을 끈 버전(SYNC_URL이 빔): 연결해 둔 폰에서도 여행은 그대로이고 연동 화면만 없다 */
async function syncTurnedOff(page, context) {
  await useSync(context, "");
  const data = connected(syncTrips(), newSecret(), "phone-a", ["t-gang"]);
  data.sync.trips["t-gang"] = { rev: "phone-a.1.x", base: data.trips[0], from: { "phone-a": "phone-a.1.x" } };
  await seed(context, data);
  const outside = [];
  page.on("request", (r) => !r.url().startsWith(BASE) && !r.url().startsWith("data:") && outside.push(r.url()));
  await page.goto(`${BASE}#/`);
  await tripCard(page, "강릉 주말").waitFor();
  assert.equal(await page.locator(".sync-line, .sync-row, .hero-shared").count(), 0);
  await goto(page, "#/trip/t-gang/edit");
  await page.locator("#trip-name").waitFor();
  assert.equal(await page.locator(".share-field").count(), 0);
  await goto(page, "#/sync");
  await page.locator(".list-view").waitFor();
  await goto(page, `#/j/1.${newSecret()}`);
  await page.locator(".receive-view .form-error", { hasText: "지금은 '같이 보기'를 쓸 수 없어요." }).waitFor();

  // 이때 지운 여행은 다시 켠 버전에서 되살아나지 않게 적어 둔다. 연결은 그대로 둔다
  await page.goto(`${BASE}#/trip/t-gang/edit`);
  await page.getByRole("button", { name: "여행 삭제", exact: true }).click();
  await page.waitForURL(/#\/$/);
  const sync = await page.evaluate(() => JSON.parse(localStorage.getItem("travel-app:v2")).sync);
  assert.deepEqual(sync, { ...data.sync, trips: { "t-gang": { hidden: true } } });
  assert.deepEqual(outside, [], "다른 주소를 불렀다");
}

async function mainFlow(page, context, tag) {
  await listAndTripForm(page, tag);
  await schedule(page, tag);
  await backupRestore(page, context, tag);
}

const SCENARIOS = [
  ["기본 흐름", mainFlow],
  ["여행 목록", tripList],
  ["시간 바퀴", timeWheel],
  ["여행 기간", tripPeriod],
  ["고정한 장소", pinnedTimeline, { fakeMaps: true }],
  ["예전 국내 여행", oldDomestic, { fakeMaps: true }],
  ["가고 싶은 곳", wishList, { fakeMaps: true, slow: true }],
  ["가고 싶은 곳만 있는 여행", onlyWishes, { fakeMaps: true }],
  ["날씨", weatherLine, { fakeMaps: true }],
  ["날씨: 못 받을 때와 하던 일", weatherTrouble, { fakeMaps: true, network: true }],
  ["다른 날로 옮기기", moveToDay, { fakeMaps: true }],
  ["꾹 눌러 옮기기", longPressDrag, { fakeMaps: true, slow: true }],
  ["체크리스트", checklist, { fakeMaps: true }],
  ["체크리스트 가져오기", bringChecks, { fakeMaps: true }],
  ["지도", mapPanel, { fakeMaps: true }],
  ["지도가 없을 때", mapFallbacks, { fakeMaps: true }],
  ["장소 검색", placeSearchFlow, { fakeMaps: true }],
  ["여행지", tripDestination, { fakeMaps: true }],
  ["여행지 찾기", townSearch, { fakeMaps: true }],
  ["좁은 폰", narrowPhone, { fakeMaps: true }],
  ["오프라인", offlineApp],
  ["저장이 막힌 브라우저", blockedStorage],
  ["저장 실패 알림", saveFailureBanner],
  ["같이 보기", shareTrips, { fakeMaps: true, network: true, slow: true }],
  ["같이 보기: 링크 보내기", sendLink, { fakeMaps: true, network: true, slow: true }],
  ["같이 보기: 연결이 안 될 때", joinProblems, { fakeMaps: true, network: true, slow: true }],
  ["같이 보기: 가고 싶은 곳", syncWishes, { fakeMaps: true, network: true }],
  ["같이 보기: 체크리스트 가져오기", syncBring, { fakeMaps: true }],
  ["같이 보기: 하던 일", syncWhileBusy, { fakeMaps: true, network: true, slow: true }],
  ["같이 보기: 두 창과 백업", syncEdges, { fakeMaps: true, network: true, slow: true }],
  ["같이 보기: 끈 버전", syncTurnedOff, { fakeMaps: true }],
];

// 저장소가 거절하거나(먼저 쓴 폰이 있을 때) 인터넷이 끊기면 브라우저가 남기는 기록. 연동에서는 늘 있는 일이다
const notNetwork = (message) => !message.startsWith("Failed to load resource");

async function scenario(browser, deviceName, tag, name, fn, { fakeMaps = false, network = false } = {}) {
  const started = Date.now();
  const context = await browser.newContext({
    ...devices[deviceName], acceptDownloads: true, ...(fakeMaps && { serviceWorkers: "block" }),
  });
  context.setDefaultTimeout(WAIT);
  await fakeWeather(context);
  if (fakeMaps) await useFakeMaps(context);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("dialog", (d) => d.accept());
  const real = []; // 진짜 저장소를 부른 것. SYNC_DB로 일부러 정했을 때만 부른다
  if (!process.env.SYNC_DB) context.on("request", (r) => r.url().includes("firebasedatabase.app") && real.push(r.url()));
  try {
    await fn(page, context, tag);
    assert.deepEqual(real, [], "진짜 저장소를 불렀다");
    assert.deepEqual(network ? errors.filter(notNetwork) : errors, [], "페이지 오류");
    console.log(`PASS ${deviceName} · ${name} (${((Date.now() - started) / 1000).toFixed(1)}초)`);
    return true;
  } catch (e) {
    const where = e.stack?.split("\n").find((l) => l.includes("smoke.cjs:"))?.match(/smoke\.cjs:(\d+)/)?.[1];
    console.log(`FAIL ${deviceName} · ${name}${where ? ` (smoke.cjs:${where})` : ""}: ${e.message.split("\n").slice(0, Number(process.env.LINES ?? 6)).join(" | ")}`);
    return false;
  } finally {
    await context.close();
  }
}

(async () => {
  // ONLY의 말이 어느 시나리오의 이름 그대로면 그것만, 아니면 그 말이 든 것을 모두 돌린다
  const wanted = (name) => !ONLY || ONLY.some((part) => (SCENARIOS.some(([full]) => full === part) ? name === part : name.includes(part)));
  // 오래 걸리는 것(slow)부터 돌린다. 끝에 긴 것 하나만 남아 기다리는 일이 없다
  const jobs = SCENARIOS.filter(([name]) => wanted(name)).sort(([, , a], [, , b]) => Boolean(b?.slow) - Boolean(a?.slow))
    .flatMap(([name, fn, opts]) => DEVICES.map(([deviceName, tag]) => [deviceName, tag, name, fn, opts]));
  let ok = true;
  // 복사한 글(클립보드)은 브라우저 하나가 같이 쓰므로, 동시에 도는 것끼리는 브라우저를 따로 띄운다
  await Promise.all(Array.from({ length: Math.min(JOBS, jobs.length) }, async () => {
    const browser = await chromium.launch();
    try {
      while (jobs.length) ok = (await scenario(browser, ...jobs.shift())) && ok;
    } finally {
      await browser.close();
    }
  }));
  if (outsideRooms.size) {
    const browser = await chromium.launch();
    const page = await browser.newPage();
    await page.goto(`${BASE}icons/icon.svg`);
    const url = (room) => `${process.env.SYNC_DB}/rooms/${room}.json`;
    for (const room of outsideRooms) await askStore(page, url(room), "DELETE");
    const left = await Promise.all([...outsideRooms].map((room) => askStore(page, url(room))));
    console.log(left.every((v) => v === null) ? `시험용 방 ${left.length}개를 지웠다` : "시험용 방이 남아 있다");
    await browser.close();
  }
  console.log(ok ? "ALL PASS" : "SOME FAILED");
  process.exit(ok ? 0 : 1);
})();
