# v9 작업 계획: 보내기 빼기, 국내 여행 없애기, 가고 싶은 곳, 지난 체크리스트, 날씨

> 이 세션에서 직접(inline) 한다. 시험을 먼저 쓰고, 실패하는 것을 보고, 고친다.

**목표:** 설계 `docs/superpowers/specs/2026-12-27-v9-wishes-weather-design.md`의 다섯 가지를 넣은 v9를 만든다.

**구조:** 데이터 규칙은 순수 함수(`js/items.js`, `js/store.js`, `js/sync/merge.js`, `js/weather.js`), 화면은 `js/app.js`. 날씨 화면 조각은 `js/weatherView.js`로 뺀다.

**지킬 것:** `CLAUDE.md`의 R1~R7. 화면에서 고칠 때는 `edited`+`commit`, 지울 때는 `removeLine`. 브라우저 저장소는 `js/storage.js`에서만. 진짜 구글과 진짜 저장소를 시험에서 부르지 않는다. 진짜 연결 링크를 적지 않는다.

## 빠뜨리기 쉬운 것(시험으로 잡는다)
1. v8 폰이 함께 쓰는 여행: 가고 싶은 곳이 지워지거나 두 번 나오지 않는다(T2). v8의 국내 여행이 '고친 것'으로 보여 서로 계속 올리지 않는다(T2-1).
2. 기간을 줄이거나 늘려도 가고 싶은 곳은 날짜로 밀려나지 않는다("wish"는 어느 날짜보다 뒤에 오는 글자라 '기간 밖'으로 잘못 볼 수 있다). (T2)
3. 가고 싶은 곳만 있고 여행지가 없는 여행도 지도가 보인다. (T3)
4. 날씨를 받은 순간 적던 글, 끌던 카드, 열어 둔 시트가 그대로다. (T5)
5. 예보의 마지막 날에 빈 값(null)이 오면 그날만 보이지 않는다. 0°로 보이면 안 된다. (T5)

## T1. 보내기 빼기, [받기] 옮기기
**파일:** 지움 `js/share.js`, `js/transfer.js`, `tests/share.test.js`, `tests/transfer.test.js`, `tests/store-receive.test.js`. 고침 `js/app.js`, `js/store.js`(`receiveTrip`), `js/sync/seal.js`(base64url 두 함수), `js/sync/view.js`, `js/ui.js`(안 쓰는 그림), `style.css`, `e2e/smoke.cjs`, `tests/sync-seal.test.js`.
- [x] 화면 시험을 먼저 고친다: 날 제목 줄에 [보내기]가 없다, 목록 위에는 [백업]만, `#/sync`에 [받은 링크 넣기](연결 전, 연결했지만 혼자일 때), 옛 여행 링크를 누르거나 붙여 넣으면 안내. '카톡 보내기'·'앱으로 보내기' 시나리오를 지우고 '옛 여행 링크'를 더한다.
- [x] 실패를 본다 → 고친다 → 통과를 본다 → 커밋.

## T2. 가고 싶은 곳: 데이터와 합치기
**파일:** 새로 `js/items.js`. 고침 `js/store.js`, `js/route.js`, `js/sync/merge.js`, `tests/store-items.test.js`, `tests/store-io.test.js`, `tests/store-pins.test.js`, `tests/route.test.js`, `tests/sync-merge.test.js`, `tests/sync-random.test.js`.
- `items.js`: `WISH = "wish"`, `itemsOn(trip, date) -> items | undefined`, `itemLists(trip) -> [[date | WISH, items], …]`(날짜순, 가고 싶은 곳은 끝), `allItems(trip) -> items`.
- `store.js`: `createTrip`이 `wishes: []`. 일정 함수들이 `WISH`를 받는다. `normalizeTrip`이 `wishes`를 채우고, 틀린 줄과 Day에도 있는 번호를 뺀다. `stalePins`에 가고 싶은 곳.
- `route.js`: `dayMapView(trip, WISH)`는 `{ route, line: false }`. 장소가 하나도 없는 날의 `fit`과 `searchBias`에 가고 싶은 곳도 넣는다.
- `merge.js`: `placed`에 가고 싶은 곳, `clamp(WISH)`는 `WISH`, `sameContent`에 가고 싶은 곳. 결과의 `wishes`는 번호로 합친 순서.
- [x] 단위 시험(실패) → 고침 → 통과. 무작위 시험에 '가고 싶은 곳에 넣기, 거기서 Day로, Day에서 거기로'를 더하고 씨앗을 더 많이 돌린다. 커밋.

## T2-1. 국내 여행 없애기 (작업 중에 사용자가 정함)
**파일:** `js/store.js`(`region`은 늘 `"overseas"`, `mapUrl(place)`, `mapLabel` 없앰), `js/sync/merge.js`, `js/app.js`, `js/sync/view.js`, `js/ui.js`, `style.css`, `README.md`, 시험들.
- [x] 단위 시험(옛 국내 여행·백업·v8 폰이 올린 것도 다른 여행처럼 읽는다) → 화면 시험('예전 국내 여행', 고르는 칸 없음) → 실패를 본다 → 고친다 → 커밋.

## T3. 가고 싶은 곳: 화면
**파일:** `js/app.js`, `style.css`, `js/dragSort.js`(필요하면), `e2e/smoke.cjs`.
- [x] 화면 시험 '가고 싶은 곳': 칸과 수, [+]로 넣기, 카드의 [날짜]로 옮기기, 일정 시트의 [미정], 끌어서 두 방향, 편집(위·아래·삭제), 지도(점선 없음), 새로 고침 뒤에도 그대로, 좁은 화면(320px), 누르는 칸 44px, 글자 대비.
- [x] '같이 보기: 하던 일'에 두 폰이 가고 싶은 곳을 함께 고치는 것을 더한다.
- [x] [편집]을 날 제목 줄로 옮긴다. 커밋.

## T4. 지난 체크리스트
**파일:** `js/store.js`(`checkSources(state, tripId) -> [{ trip, checks }]`, `missingChecks(trip, checks) -> checks`, `addChecks(state, tripId, checks) -> state`), `js/dates.js`(`formatMonth`), `js/app.js`, `style.css`, `tests/store-checklist.test.js`, `e2e/smoke.cjs`.
- [x] 단위 시험 → 화면 시험('체크리스트 가져오기') → 고침 → 커밋.

## T5. 날씨
**파일:** 새로 `js/weather.js`(주소 만들기, 읽기, 보관, 다시 받기), `js/weatherView.js`(날 제목 아래 한 줄, 시트, 출처), `tests/weather.test.js`. 고침 `js/storage.js`(`loadWeather`, `saveWeather`), `js/config.js`(`WEATHER_URL`), `js/ui.js`(날씨 그림), `js/app.js`, `style.css`, `sw.js`, `e2e/smoke.cjs`.
- [x] 단위 시험 → 고침.
- [x] 화면 시험 '날씨', '날씨: 못 받을 때와 하던 일': 여행지가 있는 여행과 없는 여행, 멀리 남은 여행, 오프라인, 받다가 실패, 빈 값, 적는 중에 도착.
- [x] 진짜 주소가 보낸 답을 앱 코드로 읽고 화면에 띄워 본다(네트워크 허용 카드). 그 답을 보고 비 올 확률을 적는 규칙을 고쳤다(`chanceOf`). 커밋.
- [x] 브라우저에서 진짜 주소를 바로 불러 본다. 12월 27일에는 이 작업 환경의 공용 인터넷 주소가 하루 횟수를 다 써서 거의 429만 왔다. 12월 28일에 크롬과 WebKit(아이폰 브라우저와 같은 엔진)에서 불러 예보가 화면에 나오는 것을 확인했다.

## T6. 마무리
- [x] `sw.js` v9와 `FILES`, `README.md`, `CLAUDE.md`(저장 칸, `WISH`, `WEATHER_URL`, 같이 보기 규칙).
- [x] 검사 네 개, WebKit, v8 폰과 v9 폰 함께, 규칙을 일부러 망가뜨려 시험이 잡는지, 좁은 화면.
- [x] 화면 사진을 보내고 허락을 받는다 → `main`에 fast-forward → Pages 확인.
