# 여행 앱 1차 버전 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 폰 홈 화면에 추가해 오프라인에서도 쓰는, 여러 여행의 날짜별 일정을 관리하는 웹앱(국내는 네이버 지도, 해외는 구글 지도 링크)을 만든다.

**Architecture:** 빌드 도구 없는 정적 사이트다. 순수 함수 모듈(`js/dates.js`, `js/store.js`, `js/storage.js`)이 데이터와 계산을 맡고 Node 내장 테스트로 검증한다. `js/app.js`는 해시 라우팅으로 화면 세 개(목록·여행 설정·일정)를 그린다. 서비스 워커와 매니페스트로 오프라인과 홈 화면 앱(standalone)을 지원한다.

**Tech Stack:** HTML, CSS, 바닐라 JS(ES 모듈), localStorage, Service Worker, Node 22 `node --test`, Playwright(사전 설치본, `require('playwright')`).

**Spec:** `docs/superpowers/specs/2026-12-10-travel-app-design.md`

## Global Constraints

- 외부 라이브러리·빌드 도구·서버 없음. `package.json`은 `"type": "module"`과 test 스크립트용으로만 쓰고 의존성은 0개다.
- 모든 화면 문구는 한국어다. 상태 태그 라벨: `confirmed`=확정, `planned`=예정, `candidate`=후보, `check`=확인 필요. 새 카드의 기본값은 `planned`이다.
- 사용자가 입력한 글자는 `textContent`/`value`로만 화면에 넣는다. 사용자 입력을 `innerHTML`에 넣지 않는다.
- 날짜는 `"YYYY-MM-DD"` 문자열이다. "오늘"은 폰의 현지 날짜로 계산한다(`toISOString()` 금지, UTC라서 한국 오전 9시 전에 날짜가 하루 밀린다).
- 저장 키는 `travel-app:v1`, 상태 구조는 spec의 `{ version: 1, lastTripId, trips: [...] }`를 그대로 쓴다.
- 지도 링크: 해외 `https://www.google.com/maps/search/?api=1&query=<encodeURIComponent(place)>`, 국내 `https://map.naver.com/p/search/<encodeURIComponent(place)>`. 새 탭(`target="_blank" rel="noopener"`)으로 연다.
- 누르는 요소는 최소 44×44px로 한다. 기준 폭은 375px(아이폰)과 412px(안드로이드)이다.
- 매니페스트: `name`/`short_name` "여행", `display: "standalone"`, 아이콘은 192·512px PNG를 쓴다. `index.html`에는 `apple-touch-icon`(180px), `apple-mobile-web-app-capable`, `viewport-fit=cover`를 넣고 safe-area 여백을 준다.
- 경로는 모두 상대 경로(`./`)로 쓴다. GitHub Pages는 `https://<user>.github.io/<repo>/` 아래에서 서비스된다.

## Review Focus

1. **한국 시간 이른 아침의 "오늘"**: 오전 1시 30분에 열어도 오늘 탭과 "여행 중" 표시가 맞아야 한다. → Task 1 `todayStr` 테스트를 `TZ=Asia/Seoul`로 돌린다.
2. **장소에 `&`, `#`, 공백, 한글이 들어간 경우**: 지도 링크가 잘리지 않아야 한다. → Task 4 `mapUrl` 테스트에 `"스타벅스 강남R점 & 카페 #2"`를 넣는다.
3. **저장소가 깨졌거나 저장이 실패한 경우**(사파리 사생활 보호 모드, 용량 초과): 앱이 빈 화면으로 죽지 않고 열려야 하며, 저장 실패는 화면에 알린다. 깨진 원본은 버리지 않는다. → Task 4 `load`/`save` 테스트.
4. **엉뚱한 파일을 백업으로 가져온 경우**: 오류 문구만 보여 주고 지금 데이터는 그대로 둔다. → Task 4 `importJson` 테스트와 Task 7 e2e.
5. **종료일이 시작일보다 빠르거나 이름이 빈 여행**: 저장을 막고 이유를 보여 준다. → Task 2 `validateTrip` 테스트.

---

## 파일 구조

| 파일 | 맡는 일 |
|---|---|
| `package.json` | `type: module`, `"test": "TZ=Asia/Seoul node --test tests/"` |
| `js/dates.js` | 날짜 문자열 계산(순수 함수) |
| `js/store.js` | 상태 변경·조회(순수 함수, 새 상태를 반환하고 인자를 바꾸지 않음), 지도 링크, 백업 직렬화 |
| `js/storage.js` | localStorage 읽기·쓰기(저장소 객체를 주입받음) |
| `js/app.js` | 라우팅, 화면 그리기, 이벤트 |
| `index.html`, `style.css` | 화면 틀과 스타일 |
| `sw.js`, `manifest.webmanifest`, `icons/` | 오프라인, 홈 화면 앱 |
| `tests/*.test.js` | 단위 테스트 |
| `e2e/smoke.cjs` | Playwright 폰 크기 시나리오와 스크린샷 |
| `README.md` | 배포와 홈 화면 추가 안내(한국어) |

---

### Task 1: 프로젝트 틀과 날짜 계산

**Files:**
- Create: `package.json`, `js/dates.js`, `tests/dates.test.js`, `.gitignore`(`e2e/shots/`)

**Interfaces:**
- Produces: `todayStr(now?: Date) -> string`, `tripDates(start: string, end: string) -> string[]`, `formatDayLabel(date: string) -> string`, `formatRange(start: string, end: string, today: string) -> string`

- [ ] **Step 1: 실패하는 테스트 작성** (`tests/dates.test.js`, `node:test` + `node:assert/strict`)
  - `todayStr(new Date("2026-12-19T16:30:00Z"))` → `"2026-12-20"`(TZ=Asia/Seoul이면 12/20 01:30)
  - `tripDates("2026-12-30", "2027-01-02")` → `["2026-12-30","2026-12-31","2027-01-01","2027-01-02"]`
  - `tripDates("2026-12-20", "2026-12-20")` → `["2026-12-20"]`
  - `formatDayLabel("2026-12-20")` → `"12/20 (일)"`, `formatDayLabel("2027-01-02")` → `"1/2 (토)"`
  - `formatRange("2026-12-20","2026-12-23","2026-12-10")` → `"12/20 ~ 12/23"`(올해와 같은 해면 연도 생략)
  - `formatRange("2027-02-14","2027-02-15","2026-12-10")` → `"2027/2/14 ~ 2/15"`
- [ ] **Step 2: 실행해서 실패 확인** — Run: `npm test` / Expected: FAIL (모듈 없음)
- [ ] **Step 3: `js/dates.js` 구현** — 날짜 문자열은 `Date.UTC(y, m-1, d)`로 바꿔 하루씩 더하고 UTC 부분으로 다시 문자열을 만든다. `todayStr`만 `getFullYear/getMonth/getDate`(현지 시간)를 쓴다. 요일은 `["일","월","화","수","목","금","토"]`.
- [ ] **Step 4: 통과 확인** — Run: `npm test` / Expected: PASS
- [ ] **Step 5: Commit** — `git add -A && git commit -m "날짜 계산 모듈"`

### Task 2: 여행 다루기 (store)

**Files:**
- Create: `js/store.js`, `tests/store-trips.test.js`

**Interfaces:**
- Consumes: `tripDates`(Task 1)
- Produces (모두 `js/store.js`에서 export, 인자 상태를 바꾸지 않고 새 상태를 반환):
  - `emptyState() -> {version:1, lastTripId:null, trips:[]}`
  - `validateTrip({name,start,end,region}) -> string|null`
  - `createTrip(state, {name,start,end,region}) -> {state, trip}`: `id`는 `crypto.randomUUID()`, `days`는 기간의 날짜마다 `{notice:"", items:[]}`
  - `updateTrip(state, tripId, {name,start,end,region}) -> state`: 새 기간 밖의 날은 지우고, 새로 생긴 날은 빈 날로 채운다
  - `daysLostByPeriodChange(trip, start, end) -> string[]`: 새 기간 밖에 있으면서 카드나 안내 문구가 있는 날짜
  - `deleteTrip(state, tripId) -> state`: 지운 여행이 `lastTripId`였으면 `null`로 바꾼다
  - `setLastTrip(state, tripId) -> state`, `getTrip(state, tripId) -> trip|undefined`
  - `sortTrips(trips, today) -> {upcoming: trip[], past: trip[]}`: `end >= today`는 upcoming(시작일 오름차순), 나머지는 past(시작일 내림차순)
  - `isOngoing(trip, today) -> boolean`

- [ ] **Step 1: 실패하는 테스트 작성**
  - `validateTrip`: 이름이 공백뿐이면 `"여행 이름을 입력해 주세요"`. `end < start`면 `"종료일이 시작일보다 빠릅니다"`. region이 `domestic`/`overseas`가 아니면 `"국내 또는 해외를 골라 주세요"`. 정상이면 `null`.
  - `createTrip(emptyState(), {name:"오사카", start:"2026-12-20", end:"2026-12-23", region:"overseas"})` → trips 1개, `Object.keys(trip.days)` 4개. 원래 상태의 `trips.length`는 0으로 남는다.
  - `updateTrip`으로 기간을 12/21~12/24로 바꾸면 `days`에 12/20이 없고 12/24가 생긴다. 12/21의 기존 카드는 남는다.
  - `daysLostByPeriodChange`: 12/20에 카드가 있고 12/23은 비어 있을 때, 새 기간이 12/21~12/22이면 `["2026-12-20"]`.
  - `deleteTrip`이 `lastTripId`를 `null`로 바꾼다.
  - `sortTrips`(today `"2026-12-21"`): 진행 중(12/20~12/23), 다가오는(2027-02-14), 지난(2026-10-01~10-03, 2026-11-01~11-02) 여행 → upcoming 순서 [12/20, 2/14], past 순서 [11/01, 10/01].
  - `isOngoing`: 시작일과 종료일 당일 모두 true.
- [ ] **Step 2: 실패 확인** — `npm test` / FAIL
- [ ] **Step 3: 위 시그니처대로 구현** — 새 상태는 `structuredClone(state)`를 바꿔서 반환한다.
- [ ] **Step 4: 통과 확인** — `npm test` / PASS
- [ ] **Step 5: Commit** — `"여행 추가·수정·삭제·정렬"`

### Task 3: 일정 카드와 안내 박스 (store)

**Files:**
- Modify: `js/store.js`
- Create: `tests/store-items.test.js`

**Interfaces:**
- Produces:
  - `addItem(state, tripId, date, {time,title,status,memo,place}) -> {state, item}`: `id` 생성, `done:false`, 빠진 필드는 `""`, status 기본값 `"planned"`. 목록 끝에 붙인다.
  - `updateItem(state, tripId, date, itemId, fields) -> state`
  - `deleteItem(state, tripId, date, itemId) -> state`
  - `moveItem(state, tripId, date, itemId, dir: -1|1) -> state`: 맨 위/맨 아래에서 더 못 가면 그대로 둔다
  - `toggleDone(state, tripId, date, itemId) -> state`
  - `setNotice(state, tripId, date, text) -> state`: 앞뒤 공백은 잘라 저장한다
  - `defaultDay(trip, today) -> string`: 오늘이 기간 안이면 오늘, 아니면 `trip.start`
  - `STATUS_LABELS = {confirmed:"확정", planned:"예정", candidate:"후보", check:"확인 필요"}`

- [ ] **Step 1: 실패하는 테스트 작성**
  - 카드 3개 추가 → 순서 A,B,C. `moveItem(B, -1)` → B,A,C. `moveItem(첫 카드, -1)` → 변화 없음. `moveItem(C, 1)` → 변화 없음.
  - `addItem` 결과 status가 `"planned"`, `done`이 `false`. `toggleDone` 두 번 → 다시 `false`.
  - `updateItem`으로 title을 바꾸면 id와 순서가 그대로다. `deleteItem` 후 길이가 2다.
  - `setNotice(…, "  주유패스  ")` → `"주유패스"`.
  - `defaultDay`: today 12/22, 기간 12/20~12/23 → `"2026-12-22"`. today 12/10 → `"2026-12-20"`.
- [ ] **Step 2: 실패 확인** — `npm test` / FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** — `npm test` / PASS
- [ ] **Step 5: Commit** — `"일정 카드와 안내 박스"`

### Task 4: 지도 링크, 백업, 저장소

**Files:**
- Modify: `js/store.js`
- Create: `js/storage.js`, `tests/store-io.test.js`, `tests/storage.test.js`

**Interfaces:**
- Produces:
  - `mapUrl(region, place) -> string|null`: 장소가 비었으면(공백뿐 포함) `null`
  - `mapLabel(region) -> "네이버 지도"|"구글 지도"`
  - `exportJson(state) -> string`(`JSON.stringify(state, null, 2)`), `backupFileName(today) -> "travel-backup-YYYY-MM-DD.json"`
  - `importJson(text) -> state`: 형식이 틀리면 `Error("여행 앱 백업 파일이 아니에요")`를 던진다. `version === 1`, `trips`는 배열, 각 여행에 문자열 `id/name/start/end`, region은 둘 중 하나, `days`는 객체여야 한다.
  - `js/storage.js`: `STORAGE_KEY = "travel-app:v1"`, `load(storage) -> {state, warning: string|null}`, `save(storage, state) -> boolean`

- [ ] **Step 1: 실패하는 테스트 작성**
  - `mapUrl("overseas","오사카성")` → `"https://www.google.com/maps/search/?api=1&query=%EC%98%A4%EC%82%AC%EC%B9%B4%EC%84%B1"`
  - `mapUrl("domestic","스타벅스 강남R점 & 카페 #2")` → `"https://map.naver.com/p/search/" + encodeURIComponent("스타벅스 강남R점 & 카페 #2")`이고, 결과에 `&`·`#`·공백이 그대로 들어 있지 않다.
  - `mapUrl("domestic","   ")` → `null`
  - 왕복: `importJson(exportJson(s))`가 `s`와 deepEqual이다.
  - `importJson("hello")`, `importJson('{"version":2,"trips":[]}')`, `importJson('{"version":1,"trips":[{"id":1}]}')` → 모두 위 문구로 throw.
  - storage(가짜 저장소 `{getItem,setItem}`를 Map으로 만든다): 키가 없으면 `emptyState()`와 `warning:null`. 깨진 JSON이면 `emptyState()`, warning은 `"저장된 일정을 읽지 못했어요. 원본은 따로 보관해 두었어요."`이고, 원본 문자열이 `travel-app:corrupt` 키에 복사되어 있다. `setItem`이 throw하는 저장소면 `save`가 `false`를 반환한다(예외가 밖으로 나가지 않음).
- [ ] **Step 2: 실패 확인** — `npm test` / FAIL
- [ ] **Step 3: 구현** — `load`는 `importJson`으로 검증한다(같은 형식 검사를 재사용).
- [ ] **Step 4: 통과 확인** — `npm test` / PASS
- [ ] **Step 5: Commit** — `"지도 링크, 백업, 저장소"`

### Task 5: 화면 틀, 여행 목록, 여행 설정

**Files:**
- Create: `index.html`, `style.css`, `js/app.js`, `e2e/smoke.cjs`

**Interfaces:**
- Consumes: Task 1~4의 모든 export
- Produces: 해시 경로 `#/`(목록), `#/new`(새 여행), `#/trip/<id>`(일정, Task 6), `#/trip/<id>/edit`(수정). `app.js`는 상태 하나를 갖고 `commit(newState)`로 바꾼다. `commit`은 `save` 후 실패하면 상단 빨간 배너 `"저장하지 못했어요. 브라우저 저장 공간을 확인해 주세요."`를 띄우고 다시 그린다. `load`의 warning은 노란 배너로 보여 준다.

- [ ] **Step 1: e2e 시나리오 앞부분 작성** (`e2e/smoke.cjs`, `require('playwright')`, 인자로 base URL, 기기는 `devices['iPhone 13']`과 `devices['Pixel 7']` 두 가지)
  - 빈 상태로 열면 `"아직 여행이 없어요"`와 `"새 여행"` 버튼이 보인다.
  - 새 여행에서 종료일을 시작일보다 빠르게 넣고 저장 → `"종료일이 시작일보다 빠릅니다"`가 보이고 화면이 그대로다.
  - "강릉 1박", 2027-02-14~02-15, 국내로 저장 → 일정 화면으로 이동(Task 6 전까지는 제목만 확인).
  - 목록으로 돌아가면 카드에 `"강릉 1박"`, `"국내"`, `"2027/2/14 ~ 2/15"`가 보인다.
  - 스크린샷 `e2e/shots/<기기>-list.png`.
- [ ] **Step 2: 실패 확인** — Run: `python3 -m http.server 8123 &` 후 `node e2e/smoke.cjs http://localhost:8123/` / Expected: FAIL
- [ ] **Step 3: 구현**
  - `index.html`: viewport(`width=device-width, initial-scale=1, viewport-fit=cover`), 매니페스트·아이콘 링크(파일은 Task 7), `<main id="app">`, `<script type="module" src="./js/app.js">`.
  - 첫 진입(해시 없음): `lastTripId`의 여행이 있으면 `#/trip/<id>`, 없으면 `#/`.
  - 목록: "다가오는 여행"과 "지난 여행" 두 묶음(`sortTrips`). 진행 중이면 `"여행 중"` 표시. 하단에 `+ 새 여행`과 `백업` 버튼(백업 동작은 Task 7).
  - 여행 설정 폼: 이름, 시작일·종료일(`<input type="date">`), 국내/해외 두 칸짜리 선택(라디오). 저장할 때 `validateTrip`. 수정 화면에서 기간을 줄일 때 `daysLostByPeriodChange` 결과가 있으면 `confirm("12/20 (일) 일정이 지워져요. 계속할까요?")`. 수정 화면 맨 아래에 `여행 삭제`(confirm 후 `#/`).
  - 스타일: 밝은 배경, 흰 카드, 둥근 모서리, 국내/해외 배지 색 구분, safe-area 여백.
- [ ] **Step 4: 통과 확인** — 같은 명령 / Expected: PASS, 스크린샷 2장 생성
- [ ] **Step 5: Commit** — `"여행 목록과 여행 설정 화면"`

### Task 6: 일정 화면

**Files:**
- Modify: `js/app.js`, `style.css`, `e2e/smoke.cjs`

**Interfaces:**
- Consumes: `defaultDay`, `formatDayLabel`, `STATUS_LABELS`, `addItem/updateItem/deleteItem/moveItem/toggleDone/setNotice`, `mapUrl/mapLabel`, `setLastTrip`
- Produces: 일정 화면. 선택한 날짜는 해시 뒤 쿼리 `#/trip/<id>?day=YYYY-MM-DD`로 유지해서 새로고침해도 같은 탭이 열린다.

- [ ] **Step 1: e2e 시나리오 이어서 작성**
  - "강릉 1박" 일정 화면에 탭 2개 `DAY 1 2/14 (일)`, `DAY 2 2/15 (월)`가 있다.
  - `+ 일정 추가` → 시트에 시간 10:00, 제목 `"안목해변 카페"`, 상태 확정, 장소 `"안목해변 & 카페 #1"`, 메모 `"<b>굵게</b>"`를 넣고 저장한다. 카드에 `[확정]`이 보이고, 메모가 `<b>굵게</b>` 글자 그대로 보인다(태그로 해석되지 않음).
  - 지도 버튼 글자가 `"네이버 지도"`이고, `href`가 `https://map.naver.com/p/search/`로 시작한다.
  - 장소 없이 카드 `"점심"`을 하나 더 추가하면 그 카드에는 지도 버튼이 없다.
  - `"점심"`의 ↑ 버튼 → 순서가 점심, 안목해변 카페로 바뀐다. 첫 카드의 ↑ 버튼은 비활성이다.
  - 완료 체크 → 카드에 완료 스타일 클래스가 붙는다.
  - 안내 박스 편집 → `"주차는 공영주차장"` 저장 → 노란 박스에 보인다.
  - 새로고침 → 위 내용이 모두 남아 있다.
  - 목록으로 → 해외 여행 `"오사카"` 추가 → 카드 추가(장소 `"오사카성"`) → 지도 버튼이 `"구글 지도"`이고 `href`가 `https://www.google.com/maps/search/?api=1&query=`로 시작한다.
  - 스크린샷 `<기기>-schedule.png`, `<기기>-sheet.png`.
- [ ] **Step 2: 실패 확인** — `node e2e/smoke.cjs http://localhost:8123/` / FAIL
- [ ] **Step 3: 구현**
  - 상단: `←`(목록), 여행 이름, `수정`. 날짜 탭은 가로 스크롤하고 선택한 탭이 보이게 스크롤한다. 처음 열 때는 `defaultDay`. 여행을 열면 `setLastTrip`.
  - 안내 박스: 내용이 있으면 노란 박스와 `수정` 버튼, 없으면 작은 `+ 안내 추가` 링크만 보인다.
  - 카드: 완료 체크박스, 시간, 상태 태그(4색), 제목, 메모, 지도 링크 버튼(`mapUrl`이 null이면 없음), ↑↓ 버튼. 카드 본문을 누르면 수정 시트가 열린다.
  - 카드 추가·수정 시트: `<dialog>`를 아래에서 올라오게 띄운다. 제목은 필수(비면 `"제목을 입력해 주세요"`). 수정할 때는 `삭제` 버튼(confirm)도 보인다.
- [ ] **Step 4: 통과 확인** — 같은 명령 / PASS
- [ ] **Step 5: Commit** — `"일정 화면, 카드 편집, 지도 버튼"`

### Task 7: 홈 화면 앱, 오프라인, 백업 화면

**Files:**
- Create: `manifest.webmanifest`, `sw.js`, `icons/icon.svg`, `icons/icon-180.png`, `icons/icon-192.png`, `icons/icon-512.png`, `scripts/make-icons.cjs`
- Modify: `index.html`, `js/app.js`, `e2e/smoke.cjs`

**Interfaces:**
- Produces: `sw.js`의 `CACHE_VERSION = "v1"` 상수. 배포할 때마다 이 값을 올린다(README에 적는다).

- [ ] **Step 1: e2e 시나리오 이어서 작성**
  - `/manifest.webmanifest`의 `display`가 `"standalone"`, `name`이 `"여행"`이다.
  - 서비스 워커 등록을 기다린 뒤(`navigator.serviceWorker.ready`) `context.setOffline(true)`로 새로고침 → 목록에 `"강릉 1박"`이 보인다.
  - 백업 화면: `내보내기`를 누르면 다운로드 파일 이름이 `travel-backup-`로 시작한다. 가져오기에 `"hello"` 내용의 파일을 넣으면 `"여행 앱 백업 파일이 아니에요"`가 보이고 여행 목록은 그대로다. 내보낸 파일을 가져오면(confirm 수락) 목록이 같다.
- [ ] **Step 2: 실패 확인** — FAIL
- [ ] **Step 3: 구현**
  - 아이콘: `icons/icon.svg`(밝은 바탕 + 비행기/핀 모양)를 `scripts/make-icons.cjs`가 Playwright로 180·192·512px PNG로 찍어 낸다.
  - 매니페스트: `start_url: "./"`, `scope: "./"`, `display: "standalone"`, `background_color`·`theme_color`는 화면 배경색과 같게 한다.
  - `index.html`: `<link rel="manifest">`, `apple-touch-icon`, `<meta name="apple-mobile-web-app-capable" content="yes">`, `apple-mobile-web-app-title` "여행", `theme-color`.
  - `sw.js`: install 때 앱 파일 목록 전체를 `travel-<CACHE_VERSION>` 캐시에 넣는다. fetch는 같은 출처 GET 요청이면 캐시를 먼저 쓰고 없으면 네트워크로 간다. activate 때 이전 버전 캐시를 지운다. `app.js`에서 등록한다.
  - 백업 화면(`#/backup`): 내보내기(Blob 다운로드, `backupFileName`), 가져오기(`<input type="file" accept=".json,application/json">` → `importJson` → confirm `"지금 있는 여행이 모두 백업 내용으로 바뀌어요. 계속할까요?"` → commit). 안내 문구: `"아이폰은 오래 열지 않으면 저장된 내용이 지워질 수 있어요. 홈 화면에 추가해서 쓰고, 여행 전에 한 번 내보내 두세요."`
- [ ] **Step 4: 통과 확인** — `npm test`와 e2e 둘 다 PASS
- [ ] **Step 5: Commit** — `"홈 화면 앱, 오프라인, 백업"`

### Task 8: 배포 안내

**Files:**
- Create: `README.md`

- [ ] **Step 1: README 작성(한국어)**: ① GitHub 계정 만들기 ② 저장소 만들기(Public, 이름 예: `travel`) ③ Claude 세션에 저장소 연결 후 push(이 부분은 Claude가 한다) ④ Settings → Pages → Branch `main` / `/(root)` 저장 → 1~2분 뒤 주소 확인 ⑤ 아이폰: Safari로 주소 열기 → 공유 버튼 → "홈 화면에 추가" ⑥ 안드로이드: Chrome으로 열기 → 메뉴(⋮) → "홈 화면에 추가" 또는 "앱 설치" ⑦ 비행기 모드에서 아이콘으로 열어 보기 ⑧ 고친 뒤 다시 올릴 때는 `sw.js`의 `CACHE_VERSION`을 올리고, 앱을 한 번 닫았다가 다시 연다.
- [ ] **Step 2: 확인** — Run: `npm test && node e2e/smoke.cjs http://localhost:8123/` / Expected: 모두 PASS. 아이폰·안드로이드 크기 스크린샷을 사용자에게 보여 준다.
- [ ] **Step 3: Commit** — `"배포와 홈 화면 추가 안내"`
