# 여행 앱 2차 2단계 구현 계획: 새 모양, 시간 바퀴, 기간 달력, 꾹 눌러 옮기기, 체크리스트

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 승인된 시안대로 앱 전체 모양을 바꾸고, 시간 바퀴·기간 달력·일정 날짜 옮기기·꾹 눌러 끌어 옮기기·여행별 체크리스트를 더한다.

**Architecture:**
- 빌드 없는 정적 PWA(ES 모듈)에 순수 함수를 더한다. 날짜·기간 계산은 `js/dates.js`, 일정·체크리스트 상태 변경은 `js/store.js`에 둔다.
- 화면 부품 세 개를 새 파일로 만든다.
  - `js/timeWheel.js`: 시간 바퀴 판
  - `js/rangeCalendar.js`: 기간 달력 판
  - `js/dragSort.js`: 꾹 눌러 끌기
- 각 부품은 계산 부분을 순수 함수로 내보내 단위 시험한다.
- `js/app.js`는 이 부품들을 지금의 `h`/`openSheet`/`commit` 방식으로 연결한다.
- 숨은 입력칸 `#item-time`, `#trip-start`, `#trip-end`를 남긴다. 그래서 지금의 저장·검사 코드를 그대로 쓴다.

**Tech Stack:**
- 바닐라 JS ES 모듈, CSS(scroll-snap, `<dialog>`)
- 단위 시험: `node:test`
- 화면 시험: Playwright(크롬, 아이폰 13·픽셀 7 흉내, 터치는 CDP `Input.dispatchTouchEvent`)

**Spec:** `docs/superpowers/specs/2026-12-11-travel-app-v2-look-pickers-design.md` (시안: https://claude.ai/artifact/KMzYLVekLaUF9kr5GDEVqy)

## Global Constraints
- 색(`style.css :root`)
  - 바탕 `#f4f6fa`, 카드 `#ffffff`, 일정 카드 `#f6f7f9`
  - 글자 `#191f28`, 보조 글자 `#5f6b7a`, 선 `#dce1e8`
  - 강조 파랑 `#3b5bfd`, 파랑 글자 `#2f4ae0`, 빨강 `#d03b3b`
  - 국내 초록 `#0b7a52`(흰 글자 바탕)·`#0e7c4a`(연한 바탕 위 글자)
- 상태 표시(글자/바탕)
  - 확정 `#0e7c4a`/`#e3f5ec`
  - 예정 `#2f4ae0`/`#eaeeff`
  - 후보 `#3d4652`/`#eef0f4`
  - 확인 필요 `#9a4a00`/`#fdecd9`
- 모서리: 큰 카드 22px, 카드 16~18px, 입력칸·버튼 14~16px, 알약 버튼은 완전히 둥글게(999px). 시트의 위 모서리는 24px.
- 글꼴은 폰 기본 글꼴만 쓴다(웹 글꼴 없음). 제목은 굵기 800, 글자 간격 -0.02em.
- 아이콘은 선 SVG만 쓰고, 그림 문자(이모지)는 쓰지 않는다. 지금 있는 `📍`도 핀 아이콘으로 바꾼다.
- 누르는 곳은 모두 44px 이상이다. 글자 대비는 4.5:1 이상이다.
- 다크 모드, 공유 버튼, 핀 끌기, 예약 사진, 체크리스트 끌기, 미리 채운 목록은 하지 않는다.
- 저장 구조는 version 2 그대로다.
  - 시간: "HH:MM" 또는 ""
  - 날짜: "YYYY-MM-DD"
  - 여행에 `checklist: [{ id, text, done }]` 칸만 더한다.
- 인터넷 없이 열려야 한다. 새 js 파일은 모두 `sw.js` FILES에 넣는다.
- 화면 시험은 진짜 구글에 접속하지 않는다(가짜 지도). `real-maps.cjs`는 마지막에 한 번만 돌린다.
- 한국어 문구는 설계 문서의 문구를 그대로 쓴다.

## Review Focus
1. **바퀴가 칸 사이에 있거나 아직 굴러가는 중에 [완료]를 누를 때**: 가운데 띠에 가장 가까운 숫자가 저장돼야 한다. 바퀴에 보이는 것과 저장된 것이 같아야 한다.
   - 시험: Task 5 `시간 바퀴` 시나리오. scrollTop을 14.4줄 위치에 둔 채 [완료]를 누르면 14가 된다.
2. **시간 판을 Esc·뒤로 가기·바깥 누르기로 닫을 때**: [취소]와 같아야 한다. 아래 일정 시트는 열린 채이고, 적어 둔 제목과 메모는 그대로여야 한다.
   - 시험: Task 5. 제목을 적고 바퀴를 연다 → 바퀴를 돌리고 Esc를 누른다 → 시간 줄은 그대로, 제목도 그대로다.
3. **올해가 아닌 여행을 고칠 때**: 달력은 그 여행의 시작 달에서 열려야 한다. 기간을 줄여 일정 있는 날이 빠지면 지금처럼 물어야 한다.
   - 시험: Task 7. 2027년 2월 여행 설정에서 달력 제목이 '2027년 2월'이다.
   - 시험: Task 7. 기간을 하루로 줄이면 확인 창이 뜨고, 거절하면 그대로다.
4. **[지도]·완료 동그라미·번호 위에서 꾹 누를 때**: 카드가 들리지 않아야 한다. 끌기를 마치거나 취소한 뒤에는 스크롤과 누르기가 정상이어야 한다(들린 카드가 남지 않는다).
   - 시험: Task 8. 완료 동그라미를 0.6초 누른다 → `.drag-ghost`가 없고 순서도 그대로다. 끌기 뒤 완료 동그라미를 누르면 체크된다.
5. **체크리스트 글자에 HTML이나 띄어쓰기 없는 긴 글자가 있을 때**: 글자 그대로 보이고 옆으로 넘치지 않아야 한다. 체크리스트가 없는 예전 저장·백업도 빈 목록으로 열려야 한다.
   - 시험: Task 9 화면 시험
   - 시험: Task 1 `importJson` 단위 시험

---

### Task 1: 순수 함수 (날짜 글자·기간 규칙·일정 옮기기·체크리스트)

**Files:**
- Modify: `js/dates.js` (함수 더하기)
- Modify: `js/store.js` (`createTrip`, `normalizeTrip`, 새 함수)
- Test: `tests/dates.test.js`, `tests/store-items.test.js`, 새 `tests/store-checklist.test.js`

**Interfaces:**
- Produces (dates.js)
  - `formatShortDay(date: string): string`: "12.14(월)". 앞자리 0은 붙이지 않는다("1.9(토)").
  - `formatPeriod(start, end, today): string`
    - "12.14(월) – 12.16(수)". 사이는 " – "(en dash)다. 하루면 "12.14(월)"만 적는다.
    - 시작일이 올해가 아니면 "2027.1.9(토) – 1.10(일)"처럼 앞에 해를 붙인다.
    - 끝 해가 시작 해와 다르면 끝에도 "2027.1.2(토)"처럼 해를 붙인다.
  - `nightsLabel(start, end): string`: "2박 3일", 하루면 "당일치기"
  - `tripCountdown(trip, today)`
    - 떠나기 전: `{kind:"before", days}`(days ≥ 1)
    - 여행 중: `{kind:"during", dayNo}`(첫날 1)
    - 끝난 뒤: `{kind:"after"}`
  - `formatLongDay(date): string`: "12월 11일 (금)"(목록 맨 위 오늘 날짜)
  - `monthCells(year, month1to12): (string|null)[]`: 앞쪽 빈칸 null(일요일 시작)과 그달 날짜 "YYYY-MM-DD"들
  - `nextRange({start, end}, date): {start, end}`(빈 값은 null)
    - 시작이 없거나 둘 다 있으면 → `{start: date, end: null}`
    - 시작만 있고 date < start면 → `{start: date, end: null}`
    - 시작만 있고 그 밖이면 → `{start, end: date}`(같은 날이면 당일치기)
- Produces (store.js)
  - `moveItemToDay(state, tripId, fromDate, itemId, toDate)`: 새 상태. toDate 맨 끝으로 옮기고 내용과 id를 지킨다. 같은 날이거나 없는 날·일정이면 **받은 state를 그대로** 돌려준다.
  - `reorderItem(state, tripId, date, itemId, toIndex)`: toIndex는 옮긴 뒤 자리이고 0..len-1로 맞춘다. 자리가 같거나 없는 일정이면 받은 state를 그대로 돌려준다.
  - 체크리스트 함수
    - `addCheck(state, tripId, text)`: 글자는 trim한다. 비면 state를 그대로 돌려준다. `{id, text, done:false}`를 맨 끝에 붙인다.
    - `toggleCheck(state, tripId, checkId)`
    - `updateCheck(state, tripId, checkId, text)`: trim한다. 비면 state를 그대로 돌려준다.
    - `deleteCheck(state, tripId, checkId)`
  - `createTrip`이 만드는 여행에 `checklist: []`를 둔다.
  - `normalizeTrip`의 `checklist`
    - 배열이 아니면 `[]`
    - text가 문자열이 아니거나 trim해서 비면 버린다.
    - done은 `=== true`일 때만 true다.
    - id가 문자열이 아니거나 비면 새로 만든다.

- [ ] **Step 1: 실패하는 시험 쓰기.** `tests/dates.test.js`에 더한다(today는 "2026-12-11").
  - `formatShortDay`
    - `formatShortDay("2026-12-14") === "12.14(월)"`
    - `formatShortDay("2027-01-09") === "1.9(토)"`
  - `formatPeriod`
    - `("2026-12-14","2026-12-16","2026-12-11")` → "12.14(월) – 12.16(수)"
    - `("2027-01-09","2027-01-10","2026-12-11")` → "2027.1.9(토) – 1.10(일)"
    - `("2026-12-30","2027-01-02","2026-12-11")` → "12.30(수) – 2027.1.2(토)"
    - `("2026-12-14","2026-12-14","2026-12-11")` → "12.14(월)"
  - `nightsLabel`
    - `("2026-12-14","2026-12-16")` → "2박 3일"
    - 같은 날 → "당일치기"
    - `("2026-12-30","2027-01-02")` → "3박 4일"
  - `tripCountdown`(trip {start:"2026-12-14", end:"2026-12-16"})
    - today "2026-12-11" → `{kind:"before",days:3}`
    - "2026-12-13" → days 1
    - "2026-12-14" → `{kind:"during",dayNo:1}`
    - "2026-12-16" → dayNo 3
    - "2026-12-17" → `{kind:"after"}`
  - `formatLongDay("2026-12-11") === "12월 11일 (금)"`
  - `monthCells`
    - `(2026,11)`: 길이 30, 첫 칸 "2026-11-01"(일요일, 빈칸 0)
    - `(2026,8)`: 앞 6칸 null, 7번째 "2026-08-01"(토요일)
    - `(2027,2)`: 빈칸 1, 날짜 28개, 끝 "2027-02-28"
    - `(2028,2)`: 날짜 29개
  - `nextRange`
    - `({start:null,end:null},"2026-12-14")` → `{start:"2026-12-14",end:null}`
    - 시작만 있을 때 뒤 날짜 → end가 정해진다.
    - 앞 날짜 → 시작이 바뀐다.
    - 같은 날 → `{start:d,end:d}`
    - 둘 다 있을 때 → `{start:date,end:null}`
- [ ] **Step 2: 실행해서 실패를 본다.** `npm test 2>&1 | tail -20` → 새 함수가 없어서 실패.
- [ ] **Step 3: dates.js에 구현한다.** 지금 있는 `parse`/`toStr`/`WEEKDAYS`/`tripDates`를 쓴다. 날짜 수 차이는 `(parse(b)-parse(a))/DAY_MS`로 구한다.
- [ ] **Step 4: store 시험을 쓴다.**
  - `tests/store-items.test.js`
    - `moveItemToDay: 다른 날 맨 끝으로 옮기고 id·핀·메모·완료를 지킨다`: Day1 [a,b], Day2 [c]에서 a를 옮기면 Day1 [b], Day2 [c,a]다. a는 깊게 같다(deepEqual).
    - `moveItemToDay: 같은 날·없는 날·없는 일정이면 같은 state`: `assert.equal(result, state)`
    - `reorderItem: 맨 뒤로, 맨 앞으로, 범위 밖은 끝으로 맞춘다`: [a,b,c]
      - a→2면 [b,c,a]
      - c→0면 [c,a,b]
      - b→99면 [a,c,b]
      - b→-5면 [b,a,c]
    - `reorderItem: 자리가 같으면 같은 state`
  - 새 `tests/store-checklist.test.js`
    - `createTrip은 빈 체크리스트를 만든다`
    - `addCheck는 글자를 다듬어 맨 끝에 붙이고, 빈 글자면 그대로`
    - `toggleCheck는 done을 뒤집는다`
    - `updateCheck는 글자를 바꾸고 빈 글자면 그대로`
    - `deleteCheck는 그것만 지운다`
    - `importJson: 체크리스트가 없는 예전 데이터(version 1)는 빈 목록`
    - `importJson: 잘못된 항목은 버리고 id가 없으면 만든다`
      - 입력: `[{id:"c1",text:"여권",done:true},{text:"  "},{id:"c3",text:5},{text:"동전파스",done:"yes"},"x"]`
      - 결과: 2개. 두 번째 항목은 text "동전파스", done false, id는 비지 않은 문자열이다.
- [ ] **Step 5: 실행해서 실패를 본다.** `npm test 2>&1 | tail -20` → 함수가 없어서 실패.
- [ ] **Step 6: store.js에 구현한다.**
  - 지금의 `clone`/`getTrip`/`newId`를 쓴다.
  - 바뀌지 않는 경우는 계산 전에 확인해서 원래 state를 돌려준다.
  - 체크리스트 함수는 `withChecklist(state, tripId, fn)` 도우미로 묶는다. trip.checklist가 없으면 `[]`로 시작한다.
- [ ] **Step 7: 실행해서 모두 통과하는지 본다.** `npm test 2>&1 | tail -5` → 기대: `# fail 0`(83 + 새 시험)
- [ ] **Step 8: 커밋한다.** `feat: 기간 글자·남은 날·달력 칸·기간 규칙, 일정 날짜 옮기기·순서 놓기, 체크리스트 상태`

### Task 2: 공통 모양 (색 변수, 아이콘, 시트 틀, 설정·백업 화면)

**Files:**
- Modify: `style.css` (`:root` 값, `.btn`, `.field`, `.seg`, `.tag-*`, `.input-sheet`, 새 시트 머리·발 클래스)
- Modify: `js/ui.js` (`ICONS`, `openSheet`)
- Modify: `js/app.js`
  - `tripForm`·`backupView`의 "←" 글자를 `icon("back")`으로 바꾼다.
  - `destEditor`·`placeEditor`의 `📍`를 `icon("pin")`으로 바꾼다.
  - `itemSheet`·`noticeSheet`의 버튼 배치를 바꾼다.
- Modify: `e2e/smoke.cjs`

**Interfaces:**
- Produces: `openSheet(title, body, buttons, { action = null, className = "" } = {}) → HTMLDialogElement`. 만드는 구조:
  ```
  dialog.input-sheet[.className] > form.form.sheet-form
    span.sheet-grip-bar(aria-hidden)
    div.sheet-head: span.sheet-head-side, h2.sheet-title, div.sheet-head-side(action)
    div.sheet-body: body
    div.sheet-buttons: buttons (sticky bottom)
  ```
  - 닫히면 dialog를 지운다(지금처럼).
  - 시트는 `.input-sheet` 자체가 스크롤한다. `.sheet-buttons`는 `position: sticky; bottom: 0`이다.
- Produces: `icon(name)`의 새 이름
  - `calendar`, `pin`, `plane`, `car`, `info`, `checklist`, `clock`, `download`, `chevronLeft`, `chevronRight`, `check`
- 일정 시트의 [삭제]는 `action` 자리에 둔다. `button.sheet-action.danger`, 글자 '삭제'다.

- [ ] **Step 1: 실패하는 화면 시험 쓰기.** smoke `기본 흐름`의 시트 부분에 넣는다.
  - 일정 시트의 `.sheet-head .sheet-action`의 글자가 "삭제"다(고칠 때).
  - `.sheet-buttons` 안의 버튼은 [취소][저장] 두 개뿐이다.
  - 새 일정 시트에는 `.sheet-action`이 없다.
  - 시트 안에 `📍` 글자가 없다(`dialog[open]` innerText에 '📍' 없음, 장소 검색 시나리오).
- [ ] **Step 2: 실행해서 실패를 본다.** `ONLY="기본 흐름,장소 검색" node e2e/smoke.cjs http://localhost:8123/` → FAIL(.sheet-action 없음)
- [ ] **Step 3: 구현한다.**
  - `:root` 색을 Global Constraints 값으로 바꾼다.
  - 시트 모양을 바꾼다: 흰 바탕, 위 모서리 24px, 가운데 제목, 같은 너비 버튼 두 개.
  - 입력칸 모서리 14px, 버튼 모서리 14~16px로 바꾼다.
  - 상태 표시 색을 바꾼다.
  - `ui.js`의 openSheet와 아이콘을 바꾼다.
  - app.js의 뒤로 아이콘, 핀 아이콘, 삭제 자리를 바꾼다.
- [ ] **Step 4: 실행해서 통과하는지 본다.** `node e2e/smoke.cjs http://localhost:8123/` → `ALL PASS`. 사진 `e2e/shots/iphone-sheet.png`도 눈으로 본다.
- [ ] **Step 5: 커밋한다.** `feat: 새 색과 시트 틀(가운데 제목, 아래 버튼, 오른쪽 위 삭제)`

### Task 3: 여행 목록 (큰 카드·작은 카드·남은 날)

**Files:**
- Modify: `js/app.js` (`listView`, `tripCard`를 `heroCard`·`tripRow`로 나눔)
- Modify: `style.css`
- Modify: `e2e/smoke.cjs` (`listAndTripForm`, `tripNames`)

**Interfaces:**
- Consumes: Task 1의 `formatPeriod`, `nightsLabel`, `tripCountdown`, `formatLongDay`
- 두 카드 모두 `a.trip-card`(href `#/trip/:id`)이고, 이름은 `.trip-name`에 둔다.
  - 큰 카드 `.trip-card.hero`
    - 띠 `.hero-band.hero-{region}`: 국내/해외 표시, 큰 글자 `.hero-count`("D-3"/"여행 중"), 작은 글자 ("떠나기까지 3일"/"2일째")
    - 본문: `.trip-name`, `.trip-period`("12.14(월) – 12.16(수) · 2박 3일"), 해외이고 여행지가 있으면 `.trip-dest`("후쿠오카시 · 일본")
  - 작은 카드 `.trip-card.row`
    - 비행기/자동차 아이콘 칸, 이름+국내/해외 표시, `.trip-period`
    - 오른쪽 `.trip-chip`: "D-29" / "여행 중" / "다녀옴"
  - 지난 여행에는 `.past` 클래스를 붙여 흐리게 보인다.
- 머리줄
  - `.today-line`: formatLongDay(today)
  - "내 여행"
  - 백업 링크: 아이콘과 글자 '백업'. 이름은 '백업' 그대로 둔다.

- [ ] **Step 1: 실패하는 화면 시험 쓰기.** `listAndTripForm`
  - "강릉 1박" 카드의 `.trip-period`가 `2027.2.14(일) – 2.15(월) · 1박 2일`이다.
  - 큰 카드 `.hero-count`가 `/^D-\d+$/`에 맞는다.
  - `.today-line`이 `/^\d{1,2}월 \d{1,2}일 \([일월화수목금토]\)$/`에 맞는다.
  - `tripNames`는 `.trip-card .trip-name`으로 읽는다.
  - 오프라인 시나리오: 후쿠오카 카드(시작 2026-12-14)가 큰 카드이고, 띠 글자에 'D-' 또는 '여행 중'이 있다.
- [ ] **Step 2: 실행해서 실패를 본다.** `ONLY="기본 흐름" node e2e/smoke.cjs …` → FAIL(.trip-period 없음)
- [ ] **Step 3: 구현한다.** 시안 ①처럼 만든다.
  - 띠는 파랑(해외)·초록(국내)이고, 점선과 비행기·자동차 선 그림을 넣는다.
  - 다가오는 여행의 첫째는 큰 카드, 나머지와 지난 여행은 작은 카드다.
  - 빈 목록 문구는 그대로 둔다.
- [ ] **Step 4: 실행해서 통과하는지 본다.** 전체 smoke → `ALL PASS`. `iphone-list.png`를 본다.
- [ ] **Step 5: 커밋한다.** `feat: 여행 목록 새 모양(가까운 여행 큰 카드, D-day, 2박 3일)`

### Task 4: 일정 화면 (머리줄, Day 버튼, 안내, 일정 카드)

**Files:**
- Modify: `js/app.js` (`tripView` 머리줄·dayBar·notice, `metaLine`, `timelineItem`)
- Modify: `style.css`
- Modify: `e2e/smoke.cjs` (`.tl-meta`·`.trip-dates` 기대값)

**Interfaces:**
- Consumes: `formatPeriod`, `tripCountdown`
- `.trip-dates`
  - 떠나기 전: `${formatPeriod} · D-${days}`
  - 여행 중: `· 여행 중`
  - 끝난 뒤: 기간만
- 머리줄 오른쪽의 설정 버튼 `a.head-btn`(aria-label "여행 설정"): 연필 아이콘 아래 작은 글자 '설정', 너비 56px
- 카드 구조
  ```
  li.tl-item#item-{id} > marker + div.tl-card
    div.tl-card > div.tl-body(누르면 시트) + 동작들
      div.tl-body > .tl-title, .tl-meta, .tl-memo, div.tl-chips
        div.tl-chips > span.tl-time(시계 아이콘+시간, 시간 있을 때만) + span.tag.tag-{status}
  ```
- `metaLine(item)`
  - 고정 장소: [category, area]
  - 그 밖: [place]
  - 시간은 넣지 않는다.

- [ ] **Step 1: 실패하는 화면 시험 쓰기.**
  - 기본 흐름
    - 카페 카드 `.tl-meta`가 "안목해변 & 카페 #1"이다.
    - `.tl-time`이 "10:00"이다.
    - `.tag`가 "확정"이다.
  - 해외 여행 일정
    - 하카타역 `.tl-meta`가 "기차역 · 하카타구", `.tl-time`이 "10:00"이다.
    - `.trip-dates`가 `/^12\.14\(월\) – 12\.16\(수\)( · (D-\d+|여행 중))?$/`에 맞는다.
    - 안내 상자 안에 svg 아이콘이 하나 있다.
- [ ] **Step 2: 실행해서 실패를 본다.** `ONLY="기본 흐름,해외 여행 일정" node e2e/smoke.cjs …` → FAIL
- [ ] **Step 3: 구현한다.** 시안 ②처럼 만든다.
  - Day 버튼: 고른 날은 파랑으로 채우고, 나머지는 흰 바탕에 테두리
  - ⇅편집: 테두리 알약
  - 안내: ⓘ 아이콘
  - 카드: 회색 `#f6f7f9`, 모서리 16px
  - [지도]: 흰 바탕 테두리 알약
  - 지도 판과 지도 없는 목록이 같은 카드를 쓴다.
  - 하는 일(번호 누르기, 거리 배지, 편집 ↑↓삭제)은 그대로 둔다.
- [ ] **Step 4: 실행해서 통과하는지 본다.** 전체 smoke → `ALL PASS`. `iphone-timeline.png`, `iphone-map.png`를 본다.
- [ ] **Step 5: 커밋한다.** `feat: 일정 화면 새 모양(회색 카드, 시간·상태 표시, D-day 머리줄)`

### Task 5: 일정 시트 순서와 시간 바퀴

**Files:**
- Create: `js/timeWheel.js`
- Modify: `js/app.js` (`itemSheet`: 순서, 시간 줄, 숨은 `#item-time`)
- Modify: `js/app.js` (`placeEditor`: 고정 장소의 '지우기' → '장소 빼기', 글자 장소 줄도 '장소 빼기')
- Modify: `style.css`
- Test: 새 `tests/timeWheel.test.js`
- Modify: `e2e/smoke.cjs` (`addItem` 도우미, 새 시나리오 `시간 바퀴`)

**Interfaces:**
- Produces (timeWheel.js, 순수)
  - `ROW = 48`
  - `wheelValue(scrollTop, count): number`: 패딩 2줄 기준. `mod(round(scrollTop/ROW), count)`
  - `wheelScrollTop(value, count): number`: 가운데 묶음. `(count + value) * ROW`
  - `stepValue(value, delta, count): number`: 끝을 잇는다.
  - `parseTime(text): {h, m}`: "" → {0,0}
  - `formatTime(h, m): "HH:MM"`
- Produces (timeWheel.js, 화면): `pickTime(current: string): Promise<string|null>`
  - [완료]: "HH:MM"
  - [지우기]: ""
  - [취소]·Esc·바깥: null
- 시간 판 구조
  - `openSheet("시간", wheels, [취소, 완료], { action: 지우기, className: "time-sheet" })`
  - 바퀴 `div.wheel[role=spinbutton][tabindex=0]`
    - aria-label "시"/"분"
    - aria-valuemin 0, aria-valuemax 23/59
    - aria-valuenow, aria-valuetext "14시"/"30분"
  - 줄 `div.wheel-row[data-v]`. 0..count-1을 세 번 이어 붙인다.
  - 위·아래 패딩은 2줄(96px)이고, 보이는 높이는 5줄(240px)이다.
  - 가운데 띠 `.wheel-band`를 둔다.
  - ↑는 값 -1(00 → 23), ↓는 +1이다. 즉시 옮긴다.
  - 보이는 줄을 누르면 그 줄이 가운데로 부드럽게 온다.
  - 멈춤(`scrollend`, 없으면 마지막 scroll 뒤 150ms) 뒤에 가운데 묶음으로 몰래 옮긴다.
  - [완료]는 그 순간의 scrollTop으로 값을 읽는다.
- 일정 시트 순서: 장소 → 제목 → 날짜·시간 상자 → 상태 → 메모
  - 장소: 해외는 placeEditor, 국내는 `placeTextField`
  - 날짜·시간 상자 `.when-box`
    - 이번 Task에서는 시간 줄만 만든다: `button#item-time-btn.when-row`
      - 왼쪽: 시계 아이콘 + '시간'
      - 오른쪽 `.when-value`: "14:30" 또는 "없음"
    - 날짜 줄은 Task 6에서 더한다.
  - `input#item-time[type=hidden]`
  - 상태 네 개는 한 줄에 둔다.

- [ ] **Step 1: 실패하는 단위 시험 쓰기.** `tests/timeWheel.test.js`
  - `wheelValue(0,24) === 0`
  - `wheelValue(48*23,24) === 23`
  - `wheelValue(48*24,24) === 0`
  - `wheelValue(48*14.4,24) === 14`
  - `wheelValue(48*14.6,24) === 15`
  - `wheelScrollTop(0,24) === 1152`
  - `stepValue(0,-1,24) === 23`
  - `stepValue(59,1,60) === 0`
  - `parseTime("") → {h:0,m:0}`
  - `parseTime("09:05") → {h:9,m:5}`
  - `formatTime(9,5) === "09:05"`
- [ ] **Step 2: 실행해서 실패를 본다.** `npm test 2>&1 | tail` → 모듈이 없어서 실패.
- [ ] **Step 3: 순수 함수를 구현한다.** timeWheel.js 위쪽에 둔다. DOM을 쓰지 않으므로 node에서 import된다.
- [ ] **Step 4: 실행해서 통과하는지 본다.** `npm test` → fail 0
- [ ] **Step 5: 실패하는 화면 시험 쓰기.** 새 시나리오 `시간 바퀴`(국내 여행을 seed)
  - 새 일정 → 시간 줄 '없음' → 누르면 두 번째 dialog가 열린다. 시·분의 aria-valuenow는 0, 0이다.
  - 시 바퀴에서 ↑ → aria-valuenow 23, aria-valuetext "23시"
  - ↓ 한 번 더 → 0
  - 키로 14:30을 맞추고 [완료] → `.when-value`가 "14:30"이다. 제목을 적고 [저장] → 카드 `.tl-time`이 "14:30"이다.
  - 그 일정을 다시 연다 → 바퀴가 14, 30에서 시작한다 → [지우기] → '없음' → 저장 → `.tl-time`이 없다.
  - Review Focus 1: 시 바퀴 scrollTop을 `wheelScrollTop(14)+0.4*48`로 두고 바로 [완료] → '14:00'
  - Review Focus 2: 제목 "메모 지키기"를 적고 바퀴를 연다 → ↓ 3번 → Esc → 시간 줄은 그대로, 일정 시트가 열려 있고 제목도 그대로다.
  - 시간 판 버튼은 44px 이상이다. 바퀴는 옆으로 넘치지 않는다.
  - `addItem` 도우미는 `pickTime(page, "10:00")`을 쓴다. 키보드로 맞춘다(↓ h번, 분 바퀴 ↓ m번).
- [ ] **Step 6: 실행해서 실패를 본다.** `ONLY="시간 바퀴" node e2e/smoke.cjs …` → FAIL(#item-time-btn 없음)
- [ ] **Step 7: 구현한다.** `pickTime`과 itemSheet의 시간 줄을 만든다.
  - '장소 빼기'로 이름을 바꾸고, smoke의 '지우기'(장소) 부분도 고친다.
  - 국내 장소 칸을 맨 위로 옮긴다.
- [ ] **Step 8: 실행해서 통과하는지 본다.** 전체 smoke → `ALL PASS`. `npm test` → fail 0. 시간 판 사진을 시안 ④와 비교한다.
- [ ] **Step 9: 커밋한다.** `feat: 시간 바퀴(24시간, 00:00 시작, 끝 잇기, 키보드)와 일정 시트 순서`

### Task 6: 일정을 다른 날로 옮기기 (일정 시트 Day 줄)

**Files:**
- Modify: `js/app.js` (`itemSheet`의 날짜 줄과 저장, 옮긴 뒤 강조)
- Modify: `style.css`
- Modify: `e2e/smoke.cjs` (새 시나리오 `다른 날로 옮기기`)

**Interfaces:**
- Consumes: Task 1의 `moveItemToDay`, 지금 있는 `formatDayDot`, `flashItem`
- 날짜 줄 `.when-row.when-day`
  - 왼쪽: 달력 아이콘 + `.when-date`(고른 날의 `formatDayDot`, "12.14 (월)")
  - 오른쪽: 옆으로 미는 `div.day-chips`
    - `label.day-chip > input[type=radio][name=item-day][value=YYYY-MM-DD] + span("Day N")`
  - 처음에는 시트를 연 날이 골라져 있다.
- 저장
  - 고른 날 === date: 지금처럼 저장한다.
  - 다르면
    - 고치는 일정: `updateItem` 뒤에 `moveItemToDay(…, date, item.id, toDate)`를 부른다.
    - 새 일정: `addItem(state, trip.id, toDate, fields)`를 부른다.
  - 그 뒤
    - 저장한다.
    - `pendingFlash = itemId`로 둔다.
    - `location.hash = #/trip/:id?day=toDate`로 바꾼다. 이미 같으면 `render()`만 부른다.
  - tripView는 다 그린 뒤 `pendingFlash`가 있으면 `flashItem`을 부르고 비운다.

- [ ] **Step 1: 실패하는 화면 시험 쓰기.** `다른 날로 옮기기`(fukuokaTrip seed, 가짜 지도)
  - 하카타역 시트에서 날짜 줄이 "12.14 (월)"이고 Day 1이 골라져 있다.
  - Day 2를 누르면 날짜 줄이 "12.15 (화)"가 된다 → 저장
  - URL이 `day=2026-12-15`가 되고, 하카타역 카드에 `.flash`가 붙는다.
  - 번호 1이 보이고, 메모·상태가 그대로다.
  - Day 1로 가면 하카타역이 없고 번호가 ["1"](캐널시티)이다.
  - Day 2에서 새 일정을 열면 Day 2가 골라져 있다.
  - 칩 줄이 옆으로 넘쳐도 시트는 넘치지 않는다(`scrollWidth <= clientWidth`).
- [ ] **Step 2: 실행해서 실패를 본다.** `ONLY="다른 날로" node e2e/smoke.cjs …` → FAIL
- [ ] **Step 3: 구현한다.**
- [ ] **Step 4: 실행해서 통과하는지 본다.** 전체 smoke → `ALL PASS`
- [ ] **Step 5: 커밋한다.** `feat: 일정 시트에서 Day를 골라 다른 날로 옮기기`

### Task 7: 여행 기간 달력

**Files:**
- Create: `js/rangeCalendar.js`
- Modify: `js/app.js` (`tripForm`: '여행 기간' 줄, 숨은 `#trip-start`/`#trip-end`)
- Modify: `style.css`
- Modify: `e2e/smoke.cjs` (`fillTrip`를 `pickPeriod` 도우미로, 여행지 시나리오, 새 시나리오 `여행 기간`)

**Interfaces:**
- Consumes: `monthCells`, `nextRange`, `formatPeriod`, `nightsLabel`, `formatShortDay`
- Produces: `pickRange({start, end}, today): Promise<{start, end}|null>`
- 달력 판
  - `openSheet("여행 기간", body, [취소, 완료], { className: "range-sheet" })`
  - 맨 위 `.range-text`
    - 다 골랐으면: "12.14(월) – 12.16(수) · 2박 3일"
    - 시작만 골랐으면: "12.14(월) – 끝 날짜를 눌러 주세요"
    - 아무것도 없으면: "시작 날짜를 눌러 주세요"
  - 달 넘기기
    - `button[aria-label="이전 달"]`
    - `h3.cal-title`("2026년 12월")
    - `button[aria-label="다음 달"]`
  - 요일 줄: 일~토
  - 날짜 버튼 `button.cal-day[data-date]`
    - 클래스: `sun`/`sat`/`today`/`is-start`/`is-end`/`in-range`
    - aria-label "12월 14일", aria-pressed는 시작·끝일 때 true
    - 높이 44px 이상
  - [완료]는 둘 다 골라야 눌린다(`disabled`).
  - 처음 보이는 달: 시작일의 달, 없으면 오늘의 달
- 여행 설정 화면
  - `button#trip-period.period-row`
    - 달력 아이콘, '여행 기간'
    - `.period-value`: 고른 기간, 없으면 `.placeholder` "날짜를 골라 주세요"
  - `input#trip-start[type=hidden]`, `input#trip-end[type=hidden]`
  - 저장 검사와 '일정이 지워져요' 확인은 그대로 둔다.

- [ ] **Step 1: 실패하는 화면 시험 쓰기.**
  - `pickPeriod(page, start, end)` 도우미
    - `#trip-period`를 누른다.
    - '다음 달'/'이전 달'로 `.cal-title`을 맞춘다.
    - `cal-day[data-date=start]`, `[data-date=end]`를 누르고 [완료]를 누른다.
  - `fillTrip`이 이 도우미를 쓴다.
  - 기본 흐름의 '종료일이 시작일보다 빠릅니다' 확인을 바꾼다.
    - 기간 없이 저장하면 "시작일과 종료일을 입력해 주세요"가 보인다.
    - 달력에서 2.15 → 2.14를 누르면 `.range-text`가 "2027.2.14(일) – 끝 날짜를 눌러 주세요"다. 시작이 바뀐다.
    - [완료]는 disabled다.
  - 새 시나리오 `여행 기간`
    - 새 여행 → 달력이 이번 달("2026년 12월" 꼴, 오늘의 해·달)로 열린다.
    - `.today`가 하나 있다.
    - 12.14, 12.16을 누르면 `.range-text`가 "12.14(월) – 12.16(수) · 2박 3일"이고, `.in-range`가 1칸이다.
    - [완료]를 누르면 `.period-value`가 같은 글자다.
    - 같은 날을 두 번 누르면 '당일치기'다.
  - Review Focus 3
    - 2027-02-14~15 여행(seed)의 설정을 연다. 달력 제목이 "2027년 2월"이다.
    - 일정이 있는 seed에서 기간을 2.14 하루로 줄이고 저장하면 확인 창이 뜬다(dialog 메시지에 '일정이 지워져요').
    - 거절하면 기간이 그대로다. 그러려면 dialog를 거절하는 처리를 시나리오 안에서 바꾼다.
  - 여행지 시나리오는 `pickPeriod`를 쓴다.
- [ ] **Step 2: 실행해서 실패를 본다.** `ONLY="기본 흐름,여행 기간" node e2e/smoke.cjs …` → FAIL
- [ ] **Step 3: 구현한다.** 시안 ⑤처럼 만든다.
  - 일요일 빨강, 토요일 파랑, 오늘은 얇은 동그라미
  - 시작·끝은 파랑 동그라미, 사이는 연파랑 띠
- [ ] **Step 4: 실행해서 통과하는지 본다.** 전체 smoke → `ALL PASS`
- [ ] **Step 5: 커밋한다.** `feat: 여행 기간을 달력에서 한 번에 고르기`

### Task 8: 꾹 눌러 끌어 옮기기

**Files:**
- Create: `js/dragSort.js`
- Modify: `js/app.js` (`timeline`/`tripView`에서 연결, Day 버튼에 `data-date`)
- Modify: `style.css`
- Test: 새 `tests/dragSort.test.js`
- Modify: `e2e/smoke.cjs` (새 시나리오 `꾹 눌러 옮기기`)

**Interfaces:**
- Produces (순수)
  - `dropIndex(centers: number[], y: number): number`: 끄는 카드를 뺀 나머지 카드 가운데 높이(위에서 아래 순서) 중 y보다 위에 있는 수
  - `HOLD_MS = 400`, `MOVE_PX = 8`
  - `autoScrollSpeed(y, top, bottom, edge = 60): number`
    - 위 끝 가까이면 음수, 아래 끝 가까이면 양수, 그 밖은 0
    - 끝에 가까울수록 크고, 최대 ±16px/프레임
- Produces (화면): `enableDragSort(list, { scroller, currentDate, onReorder(itemId, toIndex), onMoveDay(itemId, date), onCancel() })`
  - `list`: `ol.timeline`
  - `scroller`: `.sheet-scroll` 또는 `null`(창)
  - 시작
    - 손가락: `touchstart`(passive)
    - 마우스: `pointerdown`(pointerType mouse, 왼쪽 버튼)
    - `.tl-item`에서 시작하되, `a, button, input, label` 위에서 시작하면 무시한다.
  - 400ms 안에 8px 넘게 움직이거나 손을 떼면 → 끌기 아님(스크롤·누르기는 그대로)
  - 들림
    - `navigator.vibrate?.(15)`를 부른다.
    - 복제본 `.drag-ghost`(position fixed, pointer-events none)를 만든다.
    - 원래 칸은 `.drag-origin`(빈 자리)이 된다.
    - 목록에 `.drag-active`를 붙여 `.tl-gap`을 숨긴다.
    - `touchmove`는 document의 passive:false 듣개에서 `preventDefault`한다.
  - 움직임
    - 복제본은 손가락을 따라간다.
    - 손가락이 `.day-pill[data-date]` 위이고 지금 날이 아니면, 그 버튼에 `.drop-target`을 붙인다.
    - 그 밖이면 `dropIndex`로 빈 자리를 옮긴다.
    - 끝 가까이에서는 autoscroll한다.
  - 놓기
    - Day 버튼 위: `onMoveDay`
    - 자리가 바뀜: `onReorder(itemId, newIndex)`
    - 그대로: `onCancel()`
    - 놓은 직후의 click 한 번은 막는다(시트가 열리지 않게).
  - `touchcancel`·창 blur는 `onCancel()`로 처리한다.
- app 연결
  - 편집 모드가 아닐 때만 켠다.
  - `onReorder`: `commit(reorderItem(...))`
  - `onMoveDay`: `commit(moveItemToDay(...))` 뒤에 토스트 "Day 2로 옮겼어요"를 띄운다.
    - `div.toast[role=status]`, 2초
    - 화면은 지금 날에 그대로 둔다.
  - `onCancel`: `render()`
- CSS: `.tl-item { -webkit-touch-callout: none; user-select: none; }`, 끌기 중에는 `.tl-body`의 click을 막는다.

- [ ] **Step 1: 실패하는 단위 시험 쓰기.** `tests/dragSort.test.js`
  - `dropIndex([100,200,300], 50) === 0`
  - `dropIndex([100,200,300], 150) === 1`
  - `dropIndex([100,200,300], 350) === 3`
  - `dropIndex([], 10) === 0`
  - `autoScrollSpeed`
    - 가운데 → 0
    - 위 끝 → < 0
    - 아래 끝 → > 0
    - 가장자리 바깥 → ±16
- [ ] **Step 2: 실행해서 실패를 본다.** `npm test` → 모듈이 없어서 실패.
- [ ] **Step 3: 순수 함수를 구현하고, 실행해서 통과하는지 본다.** `npm test` → fail 0
- [ ] **Step 4: 실패하는 화면 시험 쓰기.** `꾹 눌러 옮기기`(LONG_DAY와 fukuokaTrip을 seed)
  - 터치 도우미: CDP `Input.dispatchTouchEvent`
    - touchStart
    - 600ms 기다림
    - touchMove 12단계
    - touchEnd
  - fukuoka Day 1 [하카타역, 점심, 캐널시티, 긴 제목]
    - 하카타역을 캐널시티 아래로 끌면 순서가 [점심, 캐널시티, 하카타역, 긴 제목]이다.
    - 번호는 캐널시티 1, 하카타역 2로 바뀐다.
    - 새로 고침해도 그대로다.
    - 시트(dialog[open])가 열리지 않는다.
  - 빠른 밀기
    - touchStart 직후 120ms 안에 40px 움직이고 touchEnd한다.
    - 순서는 그대로, `.drag-ghost`도 없다.
  - Day 버튼 위에 놓기
    - 점심을 꾹 눌러 Day 2 버튼 위에 놓는다.
    - 토스트 "Day 2로 옮겼어요"가 뜨고, URL은 그대로다.
    - Day 2에 가면 점심이 맨 끝에 있다.
  - 마우스(데스크톱 문맥): `mouse.down`, 600ms, `mouse.move` 단계, `mouse.up`으로 순서가 바뀐다.
  - Review Focus 4
    - 완료 동그라미에서 0.6초 누르고 떼면 `.drag-ghost`가 없고 순서도 그대로다.
    - 끌기 뒤에 완료를 누르면 체크된다.
  - LONG_DAY 14개(국내, 창 스크롤)
    - '일정 1'을 화면 아래 끝으로 끌고 1.5초 머문다(autoscroll).
    - 놓으면 '일정 1'의 자리가 0이 아니다(아래로 옮겨짐).
  - 편집 모드에서는 꾹 눌러도 들리지 않는다.
- [ ] **Step 5: 실행해서 실패를 본다.** `ONLY="꾹 눌러" node e2e/smoke.cjs …` → FAIL
- [ ] **Step 6: 화면 부분을 구현한다.**
- [ ] **Step 7: 실행해서 통과하는지 본다.** 전체 smoke → `ALL PASS`, `npm test` → fail 0
- [ ] **Step 8: 커밋한다.** `feat: 일정 카드를 꾹 눌러 끌어 옮기기(Day 버튼에 놓으면 그날로)`

### Task 9: 체크리스트

**Files:**
- Modify: `js/app.js` (`parseRoute`의 `list`, `checklistView`, `checkSheet`, 일정 화면 머리줄의 [체크리스트] 버튼)
- Modify: `style.css`
- Modify: `e2e/smoke.cjs` (새 시나리오 `체크리스트`, 백업 시나리오에 체크리스트 확인)

**Interfaces:**
- Consumes: Task 1의 `addCheck`, `toggleCheck`, `updateCheck`, `deleteCheck`
- 경로: `#/trip/:id/list` → `{ name: "checklist", tripId }`. 여행이 없으면 목록으로 간다.
- 일정 화면 머리줄
  - `a.head-btn`(href `#/trip/:id/list`)
  - aria-label: "체크리스트", 남은 것이 있으면 "체크리스트, 남은 것 N개"
  - 아이콘 아래 '체크리스트'
  - 남은 수가 있으면 `.head-badge`
- 화면 구조
  ```
  header.topbar
    a.icon-btn[aria-label="일정으로"]
    div: h1 "체크리스트", .trip-dates(여행 이름)
  form.check-add
    input#check-text[placeholder="살 것·챙길 것 적기…"]
    button[type=submit] "추가"
  ul.check-list(안 한 것, 저장 순서)
  h2.group "체크한 것 N"
  ul.check-list.checked(한 것)
  ```
  - 각 줄 `li.check-row`
    - `label.check-hit > input.item-check[type=checkbox][aria-label=글자]`
    - `button.check-text`(글자)
  - 비어 있으면 `p.empty` "살 것이나 챙길 것을 적어 보세요."
- 추가
  - `commit(addCheck(...))`를 부른다.
  - 다 그린 뒤 같은 처리 안에서 `#check-text.focus()`를 부른다.
  - 빈 글자는 아무것도 하지 않는다.
- 고치기 시트
  - `openSheet("체크리스트 고치기", [label "내용" + input#check-edit], [취소, 저장], { action: 삭제 })`
  - 빈 글자: form-error "내용을 입력해 주세요"
  - 삭제: `confirm("'…'을(를) 지울까요?")`

- [ ] **Step 1: 실패하는 화면 시험 쓰기.** `체크리스트`(fukuokaTrip seed)
  - 일정 화면의 [체크리스트] 링크(남은 것 없음)를 누르면 `#/trip/t2/list`이고, 빈 문구가 보인다.
  - 추가
    - "동전파스" + Enter → 칸이 비고, 초점이 `#check-text`에 남는다.
    - "로이스 초콜릿" + [추가]
    - "  " + Enter → 그대로 2개
    - "<b>굵게</b>" 추가 → 글자 그대로 보인다.
    - LONG_MEMO 같은 긴 글자 추가 → 옆으로 넘치지 않는다.
  - 체크
    - 동전파스 체크 → '체크한 것 1' 아래로 간다.
    - 풀면 첫 자리로 돌아온다.
  - 고치기
    - 로이스 초콜릿을 눌러 "로이스 생초콜릿"으로 저장한다.
    - 비우고 저장 → "내용을 입력해 주세요"
  - [삭제] → 확인 → 사라진다.
  - 새로 고침해도 그대로다.
  - ←를 누르면 일정 화면이다. 머리줄 배지에 남은 수가 보인다(aria-label "체크리스트, 남은 것 N개").
  - 버튼은 모두 44px 이상이다. 입력칸 글자는 16px 이상이다.
  - 백업 시나리오: 체크리스트가 있는 여행을 내보낸 파일 JSON에 `checklist`가 들어 있다.
- [ ] **Step 2: 실행해서 실패를 본다.** `ONLY="체크리스트" node e2e/smoke.cjs …` → FAIL
- [ ] **Step 3: 구현한다.**
- [ ] **Step 4: 실행해서 통과하는지 본다.** 전체 smoke → `ALL PASS`, `npm test` → fail 0
- [ ] **Step 5: 커밋한다.** `feat: 여행마다 체크리스트(추가·체크·고치기·삭제)`

### Task 10: 오프라인 목록·버전·사용법, 전체 확인

**Files:**
- Modify: `sw.js` (FILES에 `./js/timeWheel.js`, `./js/rangeCalendar.js`, `./js/dragSort.js`, `CACHE_VERSION` "v3")
- Modify: `e2e/smoke.cjs` (`NEW_FILES`에 세 파일)
- Modify: `README.md` (새 기능 사용법 몇 줄)

- [ ] **Step 1: 실패하는 시험 쓰기.** smoke 오프라인 시나리오의 `NEW_FILES`에 세 파일을 넣는다.
- [ ] **Step 2: 실행해서 실패를 본다.** `ONLY="오프라인" node e2e/smoke.cjs …` → FAIL(FILES에 없음)
- [ ] **Step 3: 구현한다.** sw.js FILES와 버전을 바꾸고, README를 고친다.
- [ ] **Step 4: 전체 확인을 돌린다.**
  - `npm test` → fail 0
  - `node e2e/smoke.cjs http://localhost:8123/` → `ALL PASS`
  - `node e2e/sw-update.cjs` → PASS
  - v1→새 버전 올리기 확인 스크립트(`upgrade-final.cjs`) → PASS
  - `node e2e/real-maps.cjs` 한 번 → PASS
  - 아이폰 사진을 시안 ①~⑤와 나란히 놓고 비교한다.
- [ ] **Step 5: 커밋한다.** `chore: 새 파일 오프라인 보관, 버전 v3, 사용법`
