# 여행 앱 3차(카테고리 · A 모양 · 체크리스트 칸 · 메모 링크 · 카톡 보내기) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 일정의 상태를 카테고리 8개로 바꾸고, 체크리스트를 네 칸·네모 체크로, 메모 속 링크를 누를 수 있게, 하루 일정을 폰 공유 창으로 보내게 하고, 앱 전체를 A(여행 다이어리) 모양으로 바꾼다.

**Architecture:** 빌드 없는 바닐라 ES 모듈 PWA. 계산은 순수 함수(`route.js`, `store.js`, 새 `share.js`, `ui.js`의 `linkParts`)에 두고 `node --test`로 시험한다. 화면은 `app.js`의 `h()` DOM 도우미로 그리고 Playwright 시험(`e2e/smoke.cjs`, 아이폰 13·픽셀 7)으로 확인한다. 저장 구조 version 2는 그대로 두고 `importJson`이 예전 데이터를 새 칸으로 채운다.

**Tech Stack:** Vanilla JS(ES modules), CSS, node:test, Playwright(Chromium, 미리 설치됨), Python http.server(로컬 확인)

**Spec:** `docs/superpowers/specs/2026-12-11-travel-app-v3-category-look-design.md`

## Global Constraints
- 저장 키 `travel-app:v1`, 저장 구조 `version: 2` 그대로. 화면 주소(#/, #/trip/:id, #/trip/:id/list, #/trip/:id/edit, #/new, #/backup) 그대로.
- 누르는 곳 44px 이상, 글자 대비 4.5:1 이상(작은 글자 포함), 아이콘·선택 표시 3:1 이상, 폰에서 옆으로 넘치지 않기.
- 입력 칸 글자 16px 이상(아이폰 확대 방지). 폰 기본 글꼴. 웹 글꼴·외부 파일 없음(오프라인 같은 모양).
- 사용자 글은 HTML로 넣지 않는다(`h()`의 글자 마디, `<a>`는 DOM으로).
- smoke는 진짜 구글을 부르지 않는다(가짜 지도). `e2e/real-maps.cjs`는 돌리지 않는다.
- 새 모듈은 `sw.js`의 `FILES`와 smoke의 `NEW_FILES`에 더한다. 마지막에 `CACHE_VERSION = "v4"`.
- 카테고리 8개(키 / 이름 / 진한 색 / 연한 색): sight 관광 #6D3FD6 #EFE9FF · food 식사 #C0390B #FFEDE3 · cafe 카페 #8B5A2B #F6ECE2 · bar 술 #C2255C #FFE6EE · shop 쇼핑 #0B7285 #E0F4F7 · stay 숙소 #1C5FD4 #E5EEFF · transit 이동 #495057 #EDEFF2 · etc 기타 #5F6B7A #F1F3F5
- A 색: 바탕 #FAF6EF, 흰 카드 그림자 `0 1px 2px rgba(60,40,20,.06), 0 6px 16px rgba(60,40,20,.06)`, 글자 #2B2A28, 흐린 글자 #6B5E52, 작은 이름표 #4A4038, 입력 칸 #F6F0E7, 보조 #F1E8DA, [지도] #F3ECE1, 주 버튼 #2B2A28, D-day #C0390B, 안내 #FFF3C4/#7A5D00, 위험 #C92A2A, 국내 #0B7A52/#EAF5EE, 해외 #1C5FD4/#E5EEFF, 시트 #FFFDF9, 모래 띠 #EFE5D3, 점선 #CDBFA9
- 체크리스트 칸: pack 챙길 것 · buy 살 것 · todo 할 일 · etc 기타(이 순서)
- 공유 글: `[여행 이름] Day N · M월 D일 (요일)` / 안내 줄마다 `※ ` / 빈 줄 / `시간 제목 - 장소 (카테고리)` (시간·장소는 있을 때만, 장소는 제목과 다를 때만). 메모·지도 링크 없음.
- 커밋은 `git -c user.name=Claude -c user.email=noreply@anthropic.com commit -q -F <msg파일>`, 메시지 끝에 Co-Authored-By·Claude-Session 두 줄.

## Review Focus
1. 공유 창이 취소가 아닌 이유(NotAllowedError 등)로 실패하면 복사로 넘어가야 한다(아무 반응 없음이면 실패) — Task 5 smoke.
2. 링크 바로 뒤에 한글이 붙은 메모('https://naver.me/abc에서 예약')는 한글 앞에서 링크가 끝나야 한다 — Task 4 단위 시험.
3. 아주 긴 여행 이름이 큰 카드·표 카드에서 옆으로 넘치지 않아야 한다 — Task 6 smoke.
4. 해외 지도 판 안(판 스크롤 속)의 [보내기]도 보이고 44px이어야 한다 — Task 5 smoke(가짜 지도).
5. 체크 항목의 칸을 바꿔도 체크 상태가 그대로이고, 다른 칸에 적다 만 글자가 남아야 한다 — Task 3 단위 시험·smoke.

---

### Task 1: 카테고리 정보와 '술' 묶음(route.js)

**Files:**
- Modify: `js/route.js:26-58`(GROUPS·이름·색·규칙), `js/route.js:136-147`(dayMapView 점 색)
- Test: `tests/route.test.js`

**Interfaces:**
- Produces: `GROUPS`(8개, 시트 순서), `GROUP_LABELS`, `GROUP_COLORS`(진한 색), `GROUP_SOFT`(연한 색, 새로), `categoryGroup(primaryType, types)`(bar 묶음 포함), `dayMapView(trip, date).route[i].group === item.category`

- [ ] **Step 1: 실패하는 시험**

```js
test("GROUPS are the 8 categories in sheet order with labels and colours", () => {
  assert.deepEqual(GROUPS, ["sight", "food", "cafe", "bar", "shop", "stay", "transit", "etc"]);
  assert.deepEqual(GROUPS.map((g) => GROUP_LABELS[g]), ["관광", "식사", "카페", "술", "쇼핑", "숙소", "이동", "기타"]);
  assert.deepEqual(GROUPS.map((g) => GROUP_COLORS[g]), ["#6D3FD6", "#C0390B", "#8B5A2B", "#C2255C", "#0B7285", "#1C5FD4", "#495057", "#5F6B7A"]);
  assert.deepEqual(GROUPS.map((g) => GROUP_SOFT[g]), ["#EFE9FF", "#FFEDE3", "#F6ECE2", "#FFE6EE", "#E0F4F7", "#E5EEFF", "#EDEFF2", "#F1F3F5"]);
});
test("categoryGroup puts bars, pubs and izakaya into bar, before food", () => {
  for (const t of ["bar", "pub", "wine_bar", "cocktail_bar", "sports_bar", "night_club", "beer_hall", "beer_garden",
    "brewpub", "japanese_izakaya_restaurant", "izakaya_restaurant"]) assert.equal(categoryGroup(t, []), "bar", t);
  assert.equal(categoryGroup(undefined, ["point_of_interest", "bar", "restaurant"]), "bar");
  assert.equal(categoryGroup("ramen_restaurant", []), "food");
  assert.equal(categoryGroup("coffee_shop", []), "cafe");
});
test("dayMapView colours each route point by the item's category, not the place group", () => {
  // 장소 묶음은 food인데 일정 카테고리는 bar → 점의 group은 bar
});
```
기존 시험 중 옛 이름(맛집·교통)·옛 색·7개 묶음을 기대하는 줄은 새 값으로 고친다.

- [ ] **Step 2: 실패 확인** — Run: `npm test 2>&1 | tail -20` / Expected: 위 세 시험 FAIL(`GROUP_SOFT` 없음, 길이 7, bar → food)
- [ ] **Step 3: 구현** — Global Constraints의 표 그대로 네 상수를 둔다. `GROUP_RULES`에 `["bar", [위 11개 이름], []]`을 cafe 다음·food 앞에 넣고 food에서 bar·pub을 뺀다. `dayMapView`의 route 점 `group`을 `item.category`로.
- [ ] **Step 4: 통과 확인** — Run: `npm test 2>&1 | tail -5` / Expected: 모두 pass(앱은 아직 STATUS를 쓰지만 route만 바뀌어 단위 시험은 통과)
- [ ] **Step 5: 커밋** — `feat: 카테고리 8개(술 묶음 포함)와 색`

### Task 2: 일정 카테고리(저장 · 일정 시트 · 카드 · 지도 색)

**Files:**
- Modify: `js/store.js:89`(STATUS_LABELS 지움), `:99-105`(addItem), `:282`(ITEM_DEFAULTS), `:309-315`(normalizeItem)
- Modify: `js/app.js`(import, `timelineItem`, `placeEditor` onPick·고정 장소 동그라미, `itemSheet` 카테고리 칸)
- Modify: `js/ui.js`(ICONS에 `cat-<키>` 8개), `style.css`(카테고리 칸·이름표·동그라미 최소 모양; 전체 모양은 Task 7)
- Test: `tests/store-items.test.js`, `tests/store-io.test.js`, `e2e/smoke.cjs`

**Interfaces:**
- Consumes: Task 1의 `GROUPS`, `GROUP_LABELS`, `GROUP_COLORS`, `GROUP_SOFT`
- Produces: 일정 `{ id, time, title, category, memo, place, done, pin }`(status 없음). `addItem(state, tripId, date, { time, title, category = "etc", memo, place, pin })`. app.js 안의 `catVars(key)`(인라인 `--cat`/`--cat-soft`), `catCircle(key, iconSize)`, `catChip(key)` — Task 5·7이 쓴다. 시트의 카테고리 칸은 `input[type=radio][name=category][value=<키>]`를 `label.cat-tile`이 감싼다.

- [ ] **Step 1: 실패하는 단위 시험**

```js
test("addItem stores a category (default etc) and no status", () => {
  // addItem(..., { title: "라멘" }).item.category === "etc", "status" in item === false
  // addItem(..., { title: "캐널시티", category: "shop" }).item.category === "shop"
});
test("updateItem changes the category", () => { /* { category: "bar" } → "bar" */ });
test("setPin (30-day refresh) keeps the category", () => { /* category "bar" 일정에 group food 핀 → category 그대로 "bar" */ });
test("importJson keeps every item whatever its status and fills the category", () => {
  // status confirmed + pin.group food → category "food"; status "maybe"(모르는 값) → 일정 유지, "etc"
  // category "bar" → "bar"; category "bogus" + pin.group "shop" → "shop"; category 5 → "etc"
  // 나온 일정 어디에도 status 칸이 없다
});
```
`store-io.test.js`의 '틀린 카드' 목록에서 `{ status: "maybe" }`를 빼고, 기본값 기대(75행)를 `{ id: "i", title: "t", time: "", category: "etc", memo: "", place: "", done: false, pin: null }`로 바꾼다. `STATUS_LABELS` 시험은 지운다.
- [ ] **Step 2: 실패 확인** — Run: `npm test 2>&1 | grep -E "^not ok|# (pass|fail)"` / Expected: 새 시험 FAIL
- [ ] **Step 3: store 구현** — `normalizeItem`은 status를 읽고 버리고(모르는 값이어도 null을 돌려주지 않는다), category는 `GROUPS.includes(item.category)` → 그대로, 아니면 정규화한 핀의 `group`, 없으면 `"etc"`.
- [ ] **Step 4: 통과 확인** — Run: `npm test 2>&1 | tail -5` / Expected: 모두 pass
- [ ] **Step 5: 실패하는 smoke** — `addItem` 도우미의 `status`를 `category`(시트에서 `.cat-tile` 이름으로 고름)로 바꾸고 다음을 더한다.
  - 기본 흐름: 새 시트를 열면 `input[name=category]:checked` 값이 `etc`; '안목해변 카페'를 카페로 저장하면 카드 `.cat-chip` 글자 '카페', 다른 일정은 '기타'.
  - 해외 일정(예전 status 데이터): 하카타역 카드 '이동'(핀 묶음), LONG_TITLE 카드 '기타', 화면 어디에도 `.tag` 없음.
  - 장소 검색: 새 일정에서 캐널시티를 고르면 `input[name=category][value=shop]`이 체크됨; 먼저 '술'을 고르고 묶음이 etc인 후보(후쿠오카시)를 고르면 '술' 그대로; 시트 안 힌트 '장소를 고르면 저절로 골라져요'가 보임(국내 시트에는 없음).
  - 지도: 가짜 지도가 받은 점(`window.__fakeMaps`가 기록한 route)의 group이 일정 category와 같다.
  - 백업: 내보낸 JSON의 일정에 `category`가 있고 `status`가 없다.
  - Run: `ONLY="기본 흐름,해외 여행 일정,장소 검색,지도" node e2e/smoke.cjs http://localhost:8123/` / Expected: FAIL(`.cat-tile` 없음)
- [ ] **Step 6: 화면 구현**
  - `itemSheet`: '상태' 칸 자리에 `fieldset.field.cat-field`(legend '카테고리', 해외 일정이고 `!searchBlocked()`이면 오른쪽에 힌트), 그 안에 `.cat-grid` 4×2 `label.cat-tile`(radio + 동그라미 아이콘 + 이름 + 고른 표시 체크). 처음 값 `item?.category ?? "etc"`. 저장할 때 `category`를 읽는다.
  - `placeEditor(trip, date, item, titleInput, onPickGroup)`: `onPick`에서 `onPickGroup(place.group)`; itemSheet는 group이 `"etc"`가 아니면 그 radio를 체크. 고정 장소 동그라미는 `catCircle(pin.group)`.
  - `timelineItem`: 카드 첫 줄 `.tl-top`(시간 `.tl-time` + `catChip(item.category)`), 제목, 둘째 줄, 메모. `.tl-chips`·`.tag` 없앰. 왼쪽 표시는 모든 일정에 `catCircle(item.category)`(고정 장소면 `button.tl-num` 안에 동그라미와 번호 `.tl-num-badge`, 아니면 `span.tl-dot` 안에 동그라미).
  - `style.css`에서 `.tag*`, `.segmented.four` 규칙을 지우고 카테고리 칸·이름표·동그라미 규칙을 더한다.
- [ ] **Step 7: 통과 확인** — Run: `npm test && node e2e/smoke.cjs http://localhost:8123/ > <ws>/t2-smoke.log 2>&1; tail -3 <ws>/t2-smoke.log` / Expected: ALL PASS
- [ ] **Step 8: 커밋** — `feat: 일정마다 카테고리(상태 대신), 장소를 고르면 저절로, 예전 데이터 받기`

### Task 3: 체크리스트 네 칸과 네모 체크

**Files:**
- Modify: `js/store.js:177-215`(addCheck·updateCheck), `:317-323`(normalizeChecklist)
- Modify: `js/app.js:904-977`(checkDraft, checklistView, checkSheet), `style.css`(체크리스트 규칙)
- Test: `tests/store-checklist.test.js`, `e2e/smoke.cjs`(체크리스트 시나리오를 새로 쓴다)

**Interfaces:**
- Produces: `CHECK_GROUPS = ["pack", "buy", "todo", "etc"]`, `CHECK_GROUP_LABELS = { pack: "챙길 것", buy: "살 것", todo: "할 일", etc: "기타" }`, `addCheck(state, tripId, text, group = "etc")`(모르는 group → etc), `updateCheck(state, tripId, checkId, { text, group })`(빈 글자 → 받은 상태; group이 바뀌면 목록 맨 끝으로, 같으면 자리 그대로; done 그대로). 체크 항목 `{ id, text, done, group }`.

- [ ] **Step 1: 실패하는 단위 시험**

```js
test("addCheck puts the item into the given group, unknown groups into etc", () => { /* "pack" → "pack", "zzz" → "etc", 생략 → "etc" */ });
test("updateCheck changes text and group; a new group moves it to the end, done stays", () => {
  // [a(pack), b(pack, done), c(buy)]에서 b를 { text: "b2", group: "buy" } → 순서 [a, c, b2], b2.done === true, b2.group === "buy"
  // a를 { text: "a2", group: "pack" } → 순서 그대로, 글자만 바뀜
  // { text: "  ", group: "buy" } → 받은 상태 그대로(===)
});
test("importJson puts checklist items without a valid group into etc", () => { /* 없음·"bogus"·5 → etc, "buy" → buy */ });
```
기존 `updateCheck(state, tripId, id, "글자")` 시험은 `{ text: "글자", group }` 꼴로 고친다.
- [ ] **Step 2: 실패 확인** — Run: `npm test 2>&1 | grep -E "^not ok|# fail"` / Expected: 새 시험 FAIL
- [ ] **Step 3: store 구현** — 위 Interfaces대로.
- [ ] **Step 4: 통과 확인** — Run: `npm test 2>&1 | tail -5` / Expected: 모두 pass(app.js의 checkSheet는 Step 6에서 고친다)
- [ ] **Step 5: 실패하는 smoke** — 체크리스트 시나리오를 새로 쓴다.
  - 씨앗: fukuokaTrip에 예전 항목 `{ id: "c-old", text: "여권", done: false }`(group 없음).
  - 칸 제목이 이 순서: 챙길 것·살 것·할 일·기타. '여권'은 기타 칸에. 빈 칸에는 수가 없다.
  - 챙길 것 칸에 '동전파스' 엔터 → 그 칸에 붙고 `#check-text-pack`에 커서·빈 칸. 살 것 칸에 '로이스 초콜릿' [추가] → 살 것 칸, `#check-text-buy`에 커서.
  - 할 일 칸에 '환전'을 적다 만 채로 다른 줄을 체크·풀기·고치기 → '환전'이 그대로.
  - 네모 체크: `.check-box`는 `border-radius` 8px 이하(네모), 체크하면 바탕 rgb(43, 42, 40); 체크한 줄은 같은 자리(칸 안 순서 그대로), `text-decoration-line`이 none, 글자색 rgb(107, 94, 82). 칸 수 '1/1'. '체크한 것' 제목 없음.
  - 글자를 누르면 '체크리스트 고치기' 시트에 칸 고르기 4개(지금 칸 체크). '동전파스'(체크한 상태)를 할 일로 바꿔 저장 → 할 일 칸 맨 아래, 체크 그대로.
  - 빈 글자 저장 안내, [삭제] 확인(취소하면 그대로) — 지금 시나리오 그대로.
  - 새로 고침해도 그대로; 저장된 JSON의 항목마다 `group`. 머리줄 '체크리스트, 남은 것 N개'.
  - 44px(체크칸 포함), 16px 입력 글자, 두 번 눌러 확대 없음, 옆으로 넘치지 않음(LONG_MEMO 항목).
  - Run: `ONLY=체크리스트 node e2e/smoke.cjs http://localhost:8123/` / Expected: FAIL
- [ ] **Step 6: 화면 구현** — `checkDrafts = { tripId, texts: { pack, buy, todo, etc } }`. 칸마다 `section.check-group` > 제목 `h2.check-group-title`(+ `.check-count` 'n/m', 항목 있을 때만) > `.check-card`(줄 목록 `ul.check-list` + `form.check-add`: `input#check-text-<칸>` placeholder `＋ <이름> 추가`, aria-label `<이름> 추가`, [추가]). 붙인 뒤 `#check-text-<칸>`에 focus. 줄: `li.check-row(.done)` > `label.check-hit` > `input.check-box[type=checkbox]`(aria-label=글자) + `button.check-text`. 시트: 내용 + `fieldset` '칸'(`input[name=check-group]` 4개) + [삭제][취소][저장] → `updateCheck(..., { text, group })`. 옛 `.empty` 문구와 '체크한 것' 묶음은 없앤다.
- [ ] **Step 7: 통과 확인** — Run: 전체 `npm test`와 smoke를 log 파일로 / Expected: ALL PASS
- [ ] **Step 8: 커밋** — `feat: 체크리스트 네 칸(챙길 것·살 것·할 일·기타)과 네모 체크`

### Task 4: 메모 속 링크

**Files:**
- Modify: `js/ui.js`(`linkParts` 더함), `js/app.js`(`timelineItem`의 `.tl-memo`), `style.css`(`.memo-link`)
- Test: `tests/ui.test.js`(새로), `e2e/smoke.cjs`(해외 여행 일정)

**Interfaces:**
- Produces: `linkParts(text: string) => Array<{ text: string } | { url: string }>` — 이웃한 글자 조각은 하나로 합친다. 링크가 없으면 `[{ text }]`, 빈 글자면 `[]`.

- [ ] **Step 1: 실패하는 단위 시험**

```js
test("linkParts splits http(s) links out of text", () => {
  assert.deepEqual(linkParts("예약 https://a.com/x 확인"), [{ text: "예약 " }, { url: "https://a.com/x" }, { text: " 확인" }]);
  assert.deepEqual(linkParts("그냥 메모"), [{ text: "그냥 메모" }]);
  assert.deepEqual(linkParts(""), []);
});
test("linkParts leaves trailing punctuation and unbalanced closers out of the link", () => {
  assert.deepEqual(linkParts("(https://a.com/b)."), [{ text: "(" }, { url: "https://a.com/b" }, { text: ")." }]);
  assert.deepEqual(linkParts("https://en.wikipedia.org/wiki/Fukuoka_(city)"), [{ url: "https://en.wikipedia.org/wiki/Fukuoka_(city)" }]);
  assert.deepEqual(linkParts("https://a.com, https://b.com!"), [{ url: "https://a.com" }, { text: ", " }, { url: "https://b.com" }, { text: "!" }]);
});
test("linkParts ends a link at Korean text glued to it", () => {
  assert.deepEqual(linkParts("https://naver.me/abc에서 예약"), [{ url: "https://naver.me/abc" }, { text: "에서 예약" }]);
});
test("linkParts never links other schemes or a bare https://", () => {
  assert.deepEqual(linkParts("javascript:alert(1)"), [{ text: "javascript:alert(1)" }]);
  assert.deepEqual(linkParts("https:// 뒤가 비었음"), [{ text: "https:// 뒤가 비었음" }]);
  assert.deepEqual(linkParts("HTTPS://A.COM"), [{ url: "HTTPS://A.COM" }]);
});
```
- [ ] **Step 2: 실패 확인** — Run: `npm test 2>&1 | grep -E "^not ok|# fail"` / Expected: FAIL(`linkParts` 없음)
- [ ] **Step 3: 구현** — 정규식 `/https?:\/\/[!-~]+/gi`(빈칸·영문 밖 글자에서 끝남, `<>"`도 끝)로 찾고, 끝에서 `.,;:!?'"…`와 짝 없는 `)]}`를 떼어 낸다. 떼고 나서 `://` 뒤가 비면 링크가 아니다.
- [ ] **Step 4: 통과 확인** — Run: `npm test 2>&1 | tail -5` / Expected: pass
- [ ] **Step 5: 실패하는 smoke**(해외 여행 일정, LONG_MEMO가 링크): `#item-a4 .tl-memo a.memo-link`의 href가 LONG_MEMO, `target=_blank`, `rel=noopener`. 그 주소는 `context.route`로 'ok'를 돌려주게 하고, 누르면 새 창(`context.waitForEvent("page")`)이 그 주소로 열리고 `dialog[open]`은 0개. 링크 밖 메모 글자를 누르면 시트가 열린다. 기본 흐름의 '<b>굵게</b>' 메모는 글자 그대로(`b` 요소 없음). 넘침 확인 그대로.
- [ ] **Step 6: 화면 구현** — `.tl-memo` 안을 `linkParts`로 그린다: 링크는 `h("a", { class: "memo-link", href, target: "_blank", rel: "noopener", onClick: (e) => e.stopPropagation() }, url)`. CSS: `.memo-link { color: #1C5FD4; text-decoration: underline; overflow-wrap: anywhere; }`
- [ ] **Step 7: 통과 확인**(전체 npm test + smoke) / Expected: ALL PASS
- [ ] **Step 8: 커밋** — `feat: 메모 속 링크를 눌러 열기`

### Task 5: 카톡 보내기

**Files:**
- Create: `js/share.js`
- Modify: `js/app.js`(tripView 날 제목 줄, `shareDay`, `shareSheet`), `js/ui.js`(ICONS `share`), `style.css`(`.day-head`, `.share-btn`), `sw.js`(FILES), `e2e/smoke.cjs`(NEW_FILES, 새 시나리오 '카톡 보내기')
- Test: `tests/share.test.js`(새로)

**Interfaces:**
- Consumes: `GROUP_LABELS`(Task 1), `formatLongDay`(dates.js), 일정 category(Task 2)
- Produces: `dayShareText(trip, date) => string`(Global Constraints의 글 모양, 줄바꿈 `\n`, 끝 줄바꿈 없음)

- [ ] **Step 1: 실패하는 단위 시험**

```js
// 여행: 이름 '후쿠오카 여행', 2026-12-14~16. Day 1 안내 '도착하면 호텔에 짐부터 맡기기'
test("dayShareText writes the day heading, the notice and one line per item", () => {
  // 일정: {12:00 이치란 라멘 본점 food, 장소 '이치란 본점'}, {14:30 캐널시티 하카타 shop, 장소 같음}, {시간 없음 '자유 시간' etc}
  assert.equal(dayShareText(trip, "2026-12-14"), [
    "[후쿠오카 여행] Day 1 · 12월 14일 (월)",
    "※ 도착하면 호텔에 짐부터 맡기기",
    "",
    "12:00 이치란 라멘 본점 - 이치란 본점 (식사)",
    "14:30 캐널시티 하카타 (쇼핑)",
    "자유 시간 (기타)",
  ].join("\n"));
});
test("dayShareText leaves out the notice line when there is none and splits a multi-line notice", () => {
  // Day 2(안내 없음): 둘째 줄이 바로 빈 줄. 안내 'a\n\nb' → '※ a', '※ b'
});
test("dayShareText never includes memos or map links", () => {
  // 메모 'https://x.com 예약번호 1234' → 글에 'x.com'·'1234'·'http'가 없다
});
```
- [ ] **Step 2: 실패 확인** — Run: `npm test 2>&1 | grep -E "^not ok|# fail"` / Expected: FAIL(모듈 없음)
- [ ] **Step 3: 구현** — `js/share.js`에 `dayShareText`.
- [ ] **Step 4: 통과 확인** — `npm test` pass
- [ ] **Step 5: 실패하는 smoke**(새 시나리오 '카톡 보내기', fakeMaps: true, fukuokaTrip)
  - `addInitScript`로 `Navigator.prototype.share`를 가짜로 바꿔 받은 글을 `window.__shared`에 둔다.
  - Day 1(지도 판 안): [보내기]가 보이고 44px, 누르면 `__shared.text`가 그날 글과 같다(씨앗에서 계산한 기대값).
  - 편집 중이면 [보내기] 없음, 일정이 없는 Day 2에도 없음.
  - 가짜 share가 `AbortError`로 거절 → 토스트·시트 없음.
  - 가짜 share가 `NotAllowedError`로 거절 → 복사로 넘어가 토스트 '복사했어요. 카톡에 붙여 넣으세요'(Review Focus 1).
  - share 없음 + 클립보드 권한 → 토스트, `navigator.clipboard.readText()`가 그날 글.
  - share 없음 + `clipboard.writeText` 거절 → '보낼 글' 시트, `#share-text` 값이 그날 글, [닫기].
  - 오프라인 시나리오의 `NEW_FILES`에 `js/share.js`.
  - Run: `ONLY="카톡,오프라인" node e2e/smoke.cjs http://localhost:8123/` / Expected: FAIL
- [ ] **Step 6: 화면 구현** — 날 제목을 `div.day-head`(h2.day-heading + 버튼)로 감싼다. 버튼은 `items.length > 0 && !editMode`일 때만: `button.share-btn`(share 아이콘 + '보내기'). `shareDay(trip, date)`는 글을 동기로 만든 뒤 `navigator.share`를 await 없이 바로 부르고(사용자 누름이 살아 있게), AbortError면 끝, 그 밖의 실패나 share 없음이면 `navigator.clipboard.writeText` → 토스트, 그것도 실패면 `shareSheet(text)`(openSheet '보낼 글', 읽기 전용 textarea `#share-text`, 힌트 '길게 눌러 복사하세요', [닫기]). `sw.js` FILES에 `./js/share.js`.
- [ ] **Step 7: 통과 확인**(전체 npm test + smoke) / Expected: ALL PASS
- [ ] **Step 8: 커밋** — `feat: 하루 일정을 카톡 등으로 보내기(공유 창, 안 되면 복사)`

### Task 6: A 모양 — 공통 색과 여행 목록

**Files:**
- Modify: `style.css`(:root 토큰, 버튼·입력·알약·안내·토스트, 여행 목록), `js/app.js:96-173`(heroArt, heroCard, tripRow, listView), `js/ui.js`(ICONS `globe`)
- Test: `e2e/smoke.cjs`(여행 목록)

**Interfaces:**
- Consumes: `formatPeriod`, `nightsLabel`, `tripCountdown`(dates.js)
- Produces: CSS 변수 `--bg #FAF6EF`, `--text #2B2A28`, `--muted #6B5E52`, `--label #4A4038`, `--field #F6F0E7`, `--soft #F1E8DA`, `--primary #2B2A28`, `--accent #C0390B`, `--danger #C92A2A`, `--shadow`(카드 그림자) — Task 7이 쓴다.

- [ ] **Step 1: 실패하는 smoke**(여행 목록 시나리오)
  - body 바탕 rgb(250, 246, 239). [백업] 바탕 rgb(241, 232, 218). [+ 새 여행] 바탕 rgb(43, 42, 40).
  - 큰 카드: `.hero-band` 바탕 rgb(239, 229, 211), 흰 동그라미 안 비행기(국내는 자동차), `.hero-badge` 글자 '해외'와 svg, `.hero-count` 색 rgb(192, 57, 11) 32px, 아래 `.hero-sub` '떠나기까지 N일'. 이름·'12.14(월) – 12.16(수) · 2박 3일'.
  - 표 카드(나머지 여행): `.ticket-stub`의 `.ticket-month` '2월'·`.ticket-day` '14', 국내면 stub 바탕 rgb(234, 245, 238)·글자 rgb(11, 122, 82); `.ticket-sub` '2027.2.14(일) – 2.15(월) · 국내'; 오른쪽 `.ticket-when` 'D-N'. 지난 여행은 stub 바탕 rgb(241, 232, 218), 오른쪽 '다녀옴'.
  - 홈 두 개(`.ticket-notch`)와 점선(`border-left-style: dashed`).
  - 아주 긴 여행 이름(60자 이상, 띄어쓰기 없음 포함)이 큰 카드·표 카드에서 넘치지 않음(Review Focus 3).
  - 대비: 표 카드·큰 카드의 모든 글자 4.5:1 이상(지금 `contrastRatio` 도우미로).
  - Run: `ONLY="여행 목록" node e2e/smoke.cjs http://localhost:8123/` / Expected: FAIL
- [ ] **Step 2: 구현** — 설계 §2 '색과 모양', '여행 목록' 그대로. `heroArt`는 모래 띠 위 물결선·점선 호·양 끝 점(시안 A-List의 SVG)과 흰 동그라미 안 탈것. `tripRow`는 표 모양: `a.trip-card.ticket(.past)` > `.ticket-stub`(월·일, `.ticket-region-<지역>`) + `.ticket-notch` 둘 + `.ticket-main`(이름 `.trip-name`, `.ticket-sub`) + `.ticket-when`. 이 화면의 다른 smoke 줄(`.trip-name` 읽기 등)은 그대로 통과해야 한다.
- [ ] **Step 3: 통과 확인**(전체 smoke) / Expected: ALL PASS. 화면 사진을 시안 A-List와 눈으로 비교.
- [ ] **Step 4: 커밋** — `style: A 다이어리 색과 여행 목록(큰 카드, 표 모양 작은 카드)`

### Task 7: A 모양 — 일정 화면, 일정 시트, 나머지 화면

**Files:**
- Modify: `style.css`(일정 화면·지도 판·시트·달력·바퀴·체크리스트·백업), `js/app.js`(tripView 머리줄·Day 알약·날 제목, timelineItem 줄)
- Test: `e2e/smoke.cjs`

**Interfaces:**
- Consumes: Task 6의 CSS 변수, Task 2의 `catCircle`·`catChip`, `formatLongDay`
- Produces: Day 알약 `a.day-pill` > `.day-pill-n`('Day 1') + `.day-pill-date`('12.14 월'); 날 제목 'Day 1' + `.day-heading-date`(formatLongDay)

- [ ] **Step 1: 실패하는 smoke**
  - 일정 화면 바탕 rgb(250, 246, 239); `.tl-card` 바탕 흰색, 테두리 0, 그림자 있음; 제목 줄임 없음(`text-overflow`가 ellipsis 아님, LONG_TITLE이 여러 줄).
  - 머리줄: 체크리스트·설정이 `.head-tile`(바탕 rgb(241, 232, 218)) 안 아이콘 + 작은 글자; '· D-n'은 rgb(192, 57, 11).
  - Day 알약: `.day-pill-date` '12.14 월'; 고른 날 바탕 rgb(43, 42, 40). 날 제목 `.day-heading-date` '12월 14일 (월)'.
  - 왼쪽 줄: 동그라미 40px(카테고리 연한 색 바탕), 점선(`border-left-style: dotted`, #CDBFA9). 번호 `.tl-num-badge` 바탕 rgb(43, 42, 40).
  - [+] 바탕 rgb(43, 42, 40) 58px. [지도] 알약 바탕 rgb(243, 236, 225). 다녀옴 동그라미 체크 바탕 rgb(43, 42, 40).
  - 지도 판 바탕 아이보리. 지도를 띄울 수 없을 때 안내 상자 바탕 rgb(241, 232, 218).
  - 일정 시트: 판 바탕 rgb(255, 253, 249), `#item-title` 바탕 rgb(246, 240, 231) 테두리 0, 날짜·시간 상자 바탕 rgb(246, 240, 231); 고른 카테고리 칸은 연한 색 바탕과 진한 색 2px 안쪽 선, 안 고른 칸 바탕 rgb(246, 240, 231), 높이 72px.
  - 달력: 시작·끝 날 바탕 rgb(43, 42, 40), 사이 띠 rgb(241, 232, 218). 시간 바퀴 띠 rgb(241, 232, 218).
  - Day 알약 글자를 읽는 줄(`innerText() === "Day 2"` 등)은 `.day-pill-n`을 읽게 바꾼다.
  - 모든 화면의 44px·대비·넘침 확인은 그대로 통과해야 한다.
  - Run: 해당 시나리오만 / Expected: FAIL
- [ ] **Step 2: 구현** — 설계 §2 '일정 화면', '일정 추가·수정 시트', '나머지 화면' 그대로. 지도 판 구조는 바꾸지 않는다.
- [ ] **Step 3: 통과 확인**(전체 smoke) / Expected: ALL PASS. 화면 사진(일정 화면·시트)을 시안 A와 눈으로 비교.
- [ ] **Step 4: 커밋** — `style: A 다이어리 일정 화면·일정 시트·나머지 화면`

### Task 8: v4, 사용법, 전체 확인

**Files:**
- Modify: `sw.js:3`(`CACHE_VERSION = "v4"`), `README.md`(상태 → 카테고리, 체크리스트 칸, 메모 링크, 보내기, 설계 문서 목록)
- Create: `<workspace>/upgrade-v4.cjs`(저장소 밖, 확인용)

- [ ] **Step 1: 버전·사용법** — `CACHE_VERSION` "v4", README 고침.
- [ ] **Step 2: 전체 시험** — Run: `npm test`, `node e2e/smoke.cjs http://localhost:8123/`(log 파일), `node e2e/sw-update.cjs` / Expected: 모두 통과, sw-update가 v4를 받는다.
- [ ] **Step 3: 업그레이드 확인** — 한 포트에서 c33f175 파일을 서빙해 상태 4가지 일정 + group 없는 체크리스트를 저장하고 오프라인 보관이 끝나게 한 뒤, 같은 폴더를 지금 파일로 바꾸고 두 번 연다. Expected: 일정·체크 항목 수와 글자가 그대로, 카테고리 채워짐(핀 → 묶음, 없으면 기타), 체크 항목은 기타 칸, 오프라인에서도 열림.
- [ ] **Step 4: 화면 사진** — 여행 목록·일정 화면·일정 시트·체크리스트를 아이폰 13 크기로 찍어 시안 A와 비교.
- [ ] **Step 5: 커밋** — `chore: 버전 v4(폰에 새 버전이 들어가게), 사용법`
