# 여행 앱 2차 1단계(지도가 있는 일정 화면) 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 해외 여행 일정 화면에 구글 지도(번호 핀·점선 동선·거리)를 붙이고, 장소를 검색해 고정하게 한다. 후쿠오카 여행(2026-12-14) 전에 배포한다.

**Architecture:**
- 지금처럼 빌드 없는 정적 사이트다.
- 순수 계산은 `js/route.js`, 저장 구조 2는 `js/store.js`가 맡고 Node 테스트로 검증한다.
- 구글 지도와 검색은 `js/maps/google.js` 하나에 가두고 앱은 그 함수만 부른다.
  - e2e에서는 이 파일을 가짜(`e2e/fake-maps.js`)로 바꿔 시험한다.
- 지도 객체 수명(한 번 불러오기, 지도 2개 재사용, 상태 알림)은 `js/mapPanel.js`가 맡는다.
- 장소 검색 부품은 `js/placeSearch.js`가 맡는다.

**Tech Stack:** HTML, CSS, 바닐라 JS(ES 모듈), localStorage, Service Worker, Google Maps JavaScript API(`Place.searchByText`, OverlayView), Node 22 `node --test`, Playwright(사전 설치본).

**Spec:** `docs/superpowers/specs/2026-12-10-travel-app-v2-map-design.md`

## Global Constraints

- 의존성 0개다. 1차의 규칙을 유지한다: 사용자 입력은 `textContent`/`value`로만 넣는다, 누르는 요소는 44×44px 이상이다, 경로는 상대 경로다.
- 저장 키는 `travel-app:v1` 그대로다. 상태의 `version`은 2다. 1차 데이터(version 1)를 읽으면 2로 올린다.
- 문구는 spec 그대로 쓴다.
  - 지도 안내 4가지: "인터넷이 연결되면 지도가 보여요", "지도를 불러오지 못했어요"(+[다시 시도]), "지도 키에 문제가 있어요", "여행지를 정하거나 장소를 추가하면 지도가 보여요"(+[여행지 정하기]).
  - 검색 결과 없음: "찾는 장소가 없어요. 다른 이름으로 검색해 보세요."
  - 검색 실패: "검색하지 못했어요. 인터넷 연결을 확인해 주세요."
- 구글 스크립트 주소는 `https://maps.googleapis.com/maps/api/js?key=<key>&v=weekly&language=ko&loading=async&callback=<이름>`이다. 시간 제한은 10초다.
- 검색(`Place.searchByText`)
  - `fields: ["id","displayName","formattedAddress","location","types","primaryType","primaryTypeDisplayName","addressComponents"]`
  - `language: "ko"`, `maxResultCount: 5`
  - `locationBias: { center, radius }`는 bias가 있을 때만 넣는다.
- 지도 객체는 앱을 연 동안 최대 2개다(큰 지도 1, 작은 지도 1). Map ID는 쓰지 않는다. 핀은 OverlayView HTML이다. 지도 조작은 `gestureHandling: "greedy"`, `disableDefaultUI: true`, `clickableIcons: false`다.
- 분류 묶음 색: sight `#7c3aed`, food `#dc2626`, cafe `#b45309`, shop `#c026d3`, stay `#0369a1`, transit `#475569`, etc `#2f6fed`.
- 묶음 이름: 관광, 맛집, 카페, 쇼핑, 숙소, 교통, 기타.
- 거리 표시: 반올림한 m가 1000 미만이면 `"153m"`, 아니면 `(m/1000).toFixed(1)+"km"`.
- 앱 코드에는 시험용 분기를 넣지 않는다. e2e는 `page.route("**/js/maps/google.js")`로 가짜를 넣고, 그 컨텍스트는 `serviceWorkers: "block"`으로 연다.
- 키는 `js/config.js`의 `GOOGLE_MAPS_KEY`에 둔다. 사용자가 키 제한을 마쳤다고 확인하기 전에는 원격에 올리지 않는다(push 금지).
- 테스트 명령: `npm test`(= `TZ=Asia/Seoul node --test`), `node e2e/smoke.cjs http://localhost:8123/`, `node e2e/sw-update.cjs`.

## Review Focus

1. **실제 구글 객체가 가짜와 다를 때**: 칸이 없거나 이름이 다르면(`primaryTypeDisplayName` 없음, `addressComponents` 없음) 화면이 깨지지 않고 기본값을 써야 한다. → Task 3 `toResult` 테스트, Task 8 `e2e/real-maps.cjs`.
2. **아이폰에서 일정 판**: 판 안에서 스크롤되고, 맨 아래 일정이 + 버튼에 가리지 않아야 한다. → Task 5 e2e(iPhone 13): 판을 끝까지 내리면 마지막 일정의 아래 끝이 + 버튼 위쪽보다 위에 있다.
3. **긴 이름·주소**: 한국어와 일본어가 섞인 긴 제목이나 동네가 있어도 가로로 넘치지 않아야 한다. → Task 4 e2e: `document.documentElement.scrollWidth <= innerWidth`.
4. **지도 불러오기가 실패하거나 늦을 때**(오류, 키 거절, 오프라인 → 온라인): 목록은 그대로 보이고 이유별 안내가 나와야 한다. 다시 시도하면 지도가 떠야 한다. → Task 5 e2e(가짜 실패 모드).
5. **1차 데이터와 이상한 백업**: version 1 파일, 틀린 pin, 칸이 빠진 pin을 받아도 일정과 여행은 살아야 한다. → Task 2 `importJson` 테스트.

---

## 파일 구조

| 파일 | 맡는 일 |
|---|---|
| `js/route.js` (새) | 거리, 번호, 분류, 동네, 구글 링크, 검색 기준, 30일 판별, pin 만들기(순수 함수) |
| `js/dates.js` | `formatRangeDot`, `formatDayDot` 추가 |
| `js/store.js` | version 2, pin·dest, setPin/clearPin/setDest/stalePins, v1→v2 |
| `js/config.js` (새) | `GOOGLE_MAPS_KEY` |
| `js/maps/google.js` (새) | 구글 스크립트 불러오기, 지도, 핀, 검색, 상세 |
| `js/mapPanel.js` (새) | 지도 상태(idle/loading/ready/offline/error/auth), 지도 2개 재사용, 다시 시도 |
| `js/placeSearch.js` (새) | 검색 칸 + 작은 지도 + 후보 목록 부품 |
| `js/ui.js` (새) | `app.js`에서 옮긴 `h()`, `openSheet()` |
| `js/app.js` | 새 일정 화면, 일정 시트 검색, 여행 설정 여행지 |
| `style.css` | 새 화면 모양 |
| `sw.js` | `CACHE_VERSION = "v2"`, 새 파일 |
| `e2e/fake-maps.js` (새) | google.js와 같은 함수를 내보내는 가짜 |
| `e2e/smoke.cjs` | 새 화면 선택자, 지도 시나리오, 오프라인 시나리오 |
| `e2e/real-maps.cjs` (새) | 실제 키로 지도·검색을 한 번 확인 |

---

### Task 1: 순수 함수 (`route.js`, 날짜 표시)

**Files:**
- Create: `js/route.js`, `tests/route.test.js`
- Modify: `js/dates.js`, `tests/dates.test.js`

**Interfaces:**
- Produces (`js/route.js`):
  - `distanceMeters(a, b) → number`: haversine, R = 6371000.
  - `formatDistance(m) → string`
  - `numberPins(items) → (number|null)[]`
  - `GROUPS`(7개 키 배열), `GROUP_LABELS`, `GROUP_COLORS`
  - `categoryGroup(primaryType, types) → group`
  - `pickArea(components: {text, types}[]) → string`
  - `googlePlaceUrl(pin)`, `googleDirectionsUrl(a, b)`
  - `searchBias(trip, dayItems, viewport) → { center: {lat,lng}, radiusM } | null`
  - `isStale(fetchedAt, now) → boolean`
  - `pinFromPlace(place, now) → pin`
  - `destFromPlace(place, now) → dest`
  - `place`는 `{ placeId, name, address, lat, lng, category, group, area }`다(Task 3의 PlaceResult).
- Produces (`js/dates.js`): `formatRangeDot(start, end)`, `formatDayDot(date)`.

- [ ] **Step 1: 실패하는 테스트 작성** (`tests/route.test.js`, `tests/dates.test.js`에 추가)

```js
// 거리
assert.equal(Math.round(distanceMeters({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })), 111195);
assert.equal(distanceMeters(A, A), 0);
// 표시
for (const [m, s] of [[0, "0m"], [152.6, "153m"], [999.4, "999m"], [999.6, "1.0km"], [1500, "1.5km"], [1549, "1.5km"], [12345, "12.3km"]]) assert.equal(formatDistance(m), s);
// 번호: 장소 없는 일정은 건너뛴다
assert.deepEqual(numberPins([{ pin: P1 }, { pin: null }, { pin: P2 }]), [1, null, 2]);
// 분류: 대표 종류 먼저, coffee_shop은 카페, *_restaurant는 맛집, gift_shop은 쇼핑
assert.equal(categoryGroup("train_station", []), "transit");
assert.equal(categoryGroup("coffee_shop", []), "cafe");
assert.equal(categoryGroup("ramen_restaurant", []), "food");
assert.equal(categoryGroup("gift_shop", []), "shop");
assert.equal(categoryGroup(undefined, ["point_of_interest", "museum"]), "sight");
assert.equal(categoryGroup("hotel", []), "stay");
assert.equal(categoryGroup(undefined, []), "etc");
// 동네: sublocality_level_1 → locality → administrative_area_level_2
assert.equal(pickArea([{ text: "후쿠오카시", types: ["locality"] }, { text: "하카타구", types: ["sublocality_level_1", "sublocality"] }]), "하카타구");
assert.equal(pickArea([{ text: "다자이후시", types: ["locality", "political"] }]), "다자이후시");
assert.equal(pickArea([]), "");
// 링크: 이름은 인코딩, place_id 그대로
const a = { name: "이치란 본점 & 라멘 #1", placeId: "ChIJa" }, b = { name: "캐널시티", placeId: "ChIJb" };
assert.equal(googlePlaceUrl(a), `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(a.name)}&query_place_id=ChIJa`);
assert.equal(googleDirectionsUrl(a, b), `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(a.name)}&origin_place_id=ChIJa&destination=${encodeURIComponent(b.name)}&destination_place_id=ChIJb&travelmode=transit`);
// 검색 기준: 지도 범위 → 여행지 → 그날 핀 → 여행 전체 핀 → null, 반경 5km~50km
assert.deepEqual(searchBias(trip, [], { north: 33.61, south: 33.57, east: 130.44, west: 130.38 }), { center: { lat: 33.59, lng: 130.41 }, radiusM: 5000 });
assert.equal(searchBias(trip, [], { north: 35, south: 31, east: 133, west: 128 }).radiusM, 50000);
assert.deepEqual(searchBias({ ...trip, dest: D }, [], null), { center: { lat: D.lat, lng: D.lng }, radiusM: 20000 });
// 그날 핀 둘(하카타역·캐널시티): 평균 위치, 가장 먼 핀까지 + 5000 → 5400~5500 사이
// 그날 핀이 없고 다른 날에만 핀 → 여행 전체 핀으로 계산
assert.equal(searchBias(emptyTrip, [], null), null);
// 30일
assert.equal(isStale("2026-11-09T00:00:00.000Z", Date.parse("2026-12-10T00:00:00Z")), true);
assert.equal(isStale("2026-11-10T00:00:00.000Z", Date.parse("2026-12-10T00:00:00Z")), false); // 딱 30일은 아직 아님
assert.equal(isStale("아무거나", Date.now()), true);
// pin·dest 만들기
assert.deepEqual(pinFromPlace(place, new Date("2026-12-10T00:00:00Z")), { provider: "google", ...place, fetchedAt: "2026-12-10T00:00:00.000Z" });
assert.deepEqual(Object.keys(destFromPlace(place, now)).sort(), ["fetchedAt", "lat", "lng", "name", "placeId", "provider"]);
// 날짜
assert.equal(formatRangeDot("2026-12-14", "2026-12-16"), "2026.12.14 - 12.16");
assert.equal(formatRangeDot("2026-12-30", "2027-01-02"), "2026.12.30 - 2027.01.02");
assert.equal(formatRangeDot("2026-12-14", "2026-12-14"), "2026.12.14");
assert.equal(formatDayDot("2026-12-14"), "12.14 (월)");
```

- [ ] **Step 2: 실패 확인** — Run: `npm test` / Expected: FAIL. `route.js`가 없거나 새 함수가 없다.
- [ ] **Step 3: 구현**
  - 분류 규칙은 종류 하나마다 이 순서로 본다. `primaryType`을 먼저 보고, 맞는 게 없으면 `types`를 앞에서부터 본다.
    1. 카페: `cafe, coffee_shop, bakery, tea_house, dessert_shop, ice_cream_shop, donut_shop, juice_shop`
    2. 맛집: `restaurant, food, meal_takeaway, meal_delivery, bar, pub`, `*_restaurant`
    3. 숙소: `lodging, hotel, hostel, japanese_inn, guest_house, resort_hotel, motel, bed_and_breakfast, inn`
    4. 교통: `airport, ferry_terminal, bus_stop, taxi_stand`, `*_station`
    5. 쇼핑: `shopping_mall, department_store, supermarket, convenience_store, market, store`, `*_store`, `*_shop`
    6. 관광: `tourist_attraction, museum, park, place_of_worship, church, buddhist_temple, hindu_temple, shinto_shrine, mosque, synagogue, zoo, aquarium, amusement_park, art_gallery, historical_landmark, historical_place, monument, observation_deck, beach, garden, castle, plaza`, `*_park`
  - `searchBias`
    - 지도 범위: 가운데는 범위의 가운데, 반경은 가운데→(north, east) 거리를 5000~50000으로 자른 값.
    - 여행지: `trip.dest` 위치, 20000.
    - 그날 핀(없으면 여행 전체 핀): 평균 위치와, 가장 먼 핀까지 거리 + 5000(5000~50000으로 자름).
- [ ] **Step 4: 통과 확인** — Run: `npm test` / Expected: 모두 PASS.
- [ ] **Step 5: 커밋** — `feat: 거리·분류·구글 링크 계산과 날짜 표시`

### Task 2: 저장 구조 2

**Files:**
- Modify: `js/store.js`, `tests/store-io.test.js`, `tests/storage.test.js`, `tests/store-trips.test.js`(version 기대값)
- Create: `tests/store-pins.test.js`

**Interfaces:**
- Consumes: `GROUPS`, `isStale` (Task 1)
- Produces:
  - `emptyState()`는 `version: 2`를 돌려준다.
  - `createTrip(state, { name, start, end, region, dest })`와 `updateTrip(state, id, {…, dest})`: `dest`가 없거나 국내면 `null`.
  - `addItem(state, tripId, date, {…, pin})`: `pin`이 있으면 `place = pin.name`, 없으면 `pin: null`. `updateItem`은 그대로 받은 칸을 덮어쓴다.
  - `setPin(state, tripId, date, itemId, pin)`: `place = pin.name`도 맞춘다.
  - `clearPin(state, tripId, date, itemId)`: pin은 `null`, place는 `""`.
  - `setDest(state, tripId, dest|null)`
  - `stalePins(trip, now) → [{ kind: "pin", date, itemId, placeId } | { kind: "dest", placeId }]`: 날짜순, 일정 순서대로, dest를 맨 앞에 둔다.
  - `importJson(text)`: version 1·2를 받아 version 2를 돌려준다.

- [ ] **Step 1: 실패하는 테스트 작성**

```js
// store-pins.test.js
assert.equal(emptyState().version, 2);
const { state: s1, item } = addItem(s0, T, D1, { title: "하카타역", pin: PIN });
assert.equal(item.place, "하카타역"); assert.deepEqual(item.pin, PIN);
assert.equal(addItem(s0, T, D1, { title: "점심" }).item.pin, null);
const s2 = setPin(s1b, T, D1, id, PIN2); // s1b는 바뀌지 않는다
assert.equal(getTrip(s2, T).days[D1].items[0].place, PIN2.name);
const s3 = clearPin(s2, T, D1, id); // pin null, place ""
assert.equal(createTrip(s0, { ...OVERSEAS, dest: DEST }).trip.dest.name, "후쿠오카시");
assert.equal(createTrip(s0, { ...DOMESTIC, dest: DEST }).trip.dest, null);
assert.equal(getTrip(updateTrip(sOv, T, { ...OVERSEAS_VALUES, region: "domestic", dest: DEST }), T).dest, null);
assert.deepEqual(stalePins(tripWithOldAndFresh, Date.parse("2026-12-10T00:00:00Z")),
  [{ kind: "dest", placeId: "ChIJdest" }, { kind: "pin", date: "2026-12-14", itemId: "i2", placeId: "ChIJold" }]);
// store-io.test.js
const up = importJson(JSON.stringify(V1_STATE)); // version 1
assert.equal(up.version, 2); assert.equal(up.trips[0].dest, null); assert.equal(up.trips[0].days[D].items[0].pin, null);
assert.equal(up.trips[0].id, V1_STATE.trips[0].id); // id 유지
const bad = importJson(JSON.stringify(v2With({ pin: { provider: "google", placeId: "x", name: "y", lat: "33", lng: 130, fetchedAt: "2026-12-10T00:00:00Z" } })));
assert.equal(bad.trips[0].days[D].items[0].pin, null);   // 틀린 pin만 지우고
assert.equal(bad.trips[0].days[D].items[0].title, "일정"); // 일정은 살린다
assert.equal(importJson(JSON.stringify(v2With({ pin: { ...PIN, address: undefined, category: undefined, area: undefined, group: "?" } }))).trips[0].days[D].items[0].pin.group, "etc");
assert.equal(importJson(JSON.stringify({ ...V2, trips: [{ ...V2.trips[0], dest: { name: 1 } }] })).trips[0].dest, null);
assert.throws(() => importJson(JSON.stringify({ ...V2, version: 3 })), /여행 앱 백업 파일이 아니에요/);
// storage.test.js
assert.equal(load(memWith(JSON.stringify(V1_STATE))).state.version, 2);
```

- [ ] **Step 2: 실패 확인** — `npm test` → FAIL(version 1, 새 함수 없음).
- [ ] **Step 3: 구현**
  - `normalizePin`: 필수 칸은 provider `"google"`, placeId(빈 글자 아님), name, lat(-90~90), lng(-180~180), fetchedAt(`Date.parse` 가능)이다.
    - address·category·area가 없으면 `""`, group이 `GROUPS`에 없으면 `"etc"`로 채운다.
    - 필수 칸이 틀리면 `null`이다.
  - `normalizeDest`도 같은 방식이다(provider, placeId, name, lat, lng, fetchedAt).
  - 1차 일정·여행 검사는 그대로 둔다.
- [ ] **Step 4: 통과 확인** — `npm test` → 모두 PASS(기존 46개 포함).
- [ ] **Step 5: 커밋** — `feat: 저장 구조 2(장소 고정·여행지)와 1차 데이터 올리기`

### Task 3: 지도 모듈과 가짜

**Files:**
- Create: `js/config.js`, `js/maps/google.js`, `tests/google.test.js`, `e2e/fake-maps.js`

**Interfaces:**
- Consumes: `categoryGroup`, `pickArea`, `GROUP_LABELS`, `GROUP_COLORS` (Task 1)
- Produces (`google.js`와 `fake-maps.js`가 똑같이 내보낸다):
  - `loadMaps(key) → Promise<void>`: 실패하면 `Error`를 던진다. `err.reason`은 `"nokey"|"auth"|"error"|"timeout"` 중 하나다.
  - `mountMap(el, { onPinTap }) → { showRoute(points), showArea(center, zoom), focusPin(id), getViewport() }`
    - `points = [{ id, n, lat, lng, group }]`
    - `getViewport()`는 `{north,south,east,west}|null`을 돌려준다.
  - `searchPlaces(query, bias) → Promise<PlaceResult[]>`
  - `placeDetails(placeId) → Promise<PlaceResult>`
  - `toResult(place) → PlaceResult` (google.js만 내보낸다. 단위 테스트용)
  - `PlaceResult = { placeId, name, address, lat, lng, category, group, area }`
  - `category`는 `primaryTypeDisplayName`이고, 없으면 `GROUP_LABELS[group]`이다.
- 가짜의 제어와 기록(`window.__fakeMaps`)
  - 시험이 미리 넣는 값: `{ fail: null|"error"|"auth" }`
  - 가짜가 남기는 기록: `created`(만든 지도 수), `searches: [{query, bias}]`, `details: [placeId]`
  - 지도 안에 `button.fake-pin[data-id][data-n][data-group]`을 그린다. `focusPin`은 `data-focused="true"`를 붙이고, `showArea`는 지도 칸에 `data-center="lat,lng"`를 쓴다.
  - 검색 데이터(종류는 실제 구글 값)
    - "하카타역" → 하카타역(33.5897,130.4207, train_station, 기차역, 하카타구), 하카타 버스터미널(33.5911,130.4196, bus_station, 버스 터미널, 하카타구), JR 하카타 시티(33.5903,130.4199, shopping_mall, 쇼핑몰, 하카타구)
    - "캐널시티" → 캐널시티 하카타(33.5898,130.4108, shopping_mall)
    - "이치란" → 이치란 본점(33.5932,130.4036, ramen_restaurant, 라멘 전문점)
    - "후쿠오카" → 후쿠오카시(33.5902,130.4017, locality, 도시)
    - "없는곳" → []
    - "오류" → 실패한다.

- [ ] **Step 1: 실패하는 테스트 작성** (`tests/google.test.js`)

```js
const place = { id: "ChIJ1", displayName: "하카타역", formattedAddress: "일본 후쿠오카현 …", location: { lat: () => 33.5897, lng: () => 130.4207 },
  primaryType: "train_station", primaryTypeDisplayName: "기차역", types: ["train_station", "transit_station"],
  addressComponents: [{ longText: "하카타구", shortText: "하카타구", types: ["sublocality_level_1", "sublocality", "political"] }] };
assert.deepEqual(toResult(place), { placeId: "ChIJ1", name: "하카타역", address: "일본 후쿠오카현 …", lat: 33.5897, lng: 130.4207, category: "기차역", group: "transit", area: "하카타구" });
assert.deepEqual(toResult({ ...place, primaryTypeDisplayName: null, addressComponents: undefined, formattedAddress: undefined }),
  { ...toResult(place), category: "교통", area: "", address: "" });
await assert.rejects(loadMaps(""), (e) => e.reason === "nokey");
```

- [ ] **Step 2: 실패 확인** — `npm test` → FAIL(모듈 없음).
- [ ] **Step 3: 구현**
  - `google.js`는 불러올 때 `window`·`document`를 건드리지 않는다. Node에서 import할 수 있어야 한다.
  - `loadMaps`
    - 같은 약속(promise)을 다시 쓴다. 실패하면 약속과 script 태그를 지워 다시 시도할 수 있게 한다.
    - `window.gm_authFailure`가 불리면 `"auth"`로 실패한다. 불러온 뒤에 불리면 등록된 알림(`onAuthFailure(cb)` export)에 알린다.
    - 콜백에서 `importLibrary("maps")`와 `importLibrary("places")`를 기다린다.
  - 핀: OverlayView 하위 클래스를 불러오기 후에 만든다.
    - 핀은 `div.map-pin`(번호 글자, 배경은 묶음 색)이다. 누를 때 지도가 움직이지 않게 `OverlayView.preventMapHitsAndGesturesFrom`을 쓴다.
    - 강조는 `.focused`다.
  - 점선: `Polyline`, `strokeOpacity: 0`, 원 기호(scale 2, fillOpacity 1)를 10px마다 반복한다.
  - `showRoute`: 핀이 2개 이상이면 모두 보이게 맞춘다(여백 48). 1개면 가운데에 두고 zoom 16이다.
  - `config.js`는 `export const GOOGLE_MAPS_KEY = "<사용자 키>";`다.
- [ ] **Step 4: 통과 확인** — `npm test` → PASS.
- [ ] **Step 5: 커밋** — `feat: 구글 지도 모듈과 시험용 가짜 지도`

### Task 4: 새 일정 목록 (지도 없이, 국내·해외 공통)

**Files:**
- Create: `js/ui.js`(`h`, `openSheet` 옮김)
- Modify: `js/app.js`, `style.css`, `e2e/smoke.cjs`

**Interfaces:**
- Consumes: `formatRangeDot`, `formatDayDot`, `numberPins`, `distanceMeters`, `formatDistance`, `googlePlaceUrl`, `googleDirectionsUrl`, `GROUP_COLORS` (Task 1). `mapUrl` (1차).
- Produces (DOM, 이후 Task와 e2e가 씀)
  - 머리줄: `a[aria-label="여행 목록"]`, `h1`, `.trip-dates`, `a[aria-label="여행 설정"]`
  - Day 버튼: `nav.day-pills a.day-pill`(글자 "Day N", 고른 날은 `aria-current="page"`). 날 제목은 `.day-heading`("Day N" + `formatDayDot`).
  - ⇅편집: 이름 "편집", 켜지면 "완료". 모듈 변수 `editMode`가 들고, 경로가 바뀌면 끈다.
  - 일정 줄: `ol.timeline > li.tl-item#item-<id>`
    - 번호: `button.tl-num`(이름 "지도에서 N번 보기"). 장소 없는 일정은 `span.tl-dot`.
    - 글: `.tl-title`, 상태 태그, `.tl-meta`, `.tl-memo`.
    - 지도: `a.map-btn`(글자 "지도", 이름 "구글 지도에서 열기"/"네이버 지도에서 열기").
    - 완료: `input.item-check[aria-label="완료"]`(`label.check-hit` 안).
    - 편집 모드에서만 `위로`/`아래로`/`삭제` 버튼이 나오고, 지도·완료는 숨긴다.
  - 거리 배지: `li.tl-gap > a.dist-badge`
    - 글자 `"<거리> · 길찾기"`, href는 `googleDirectionsUrl(앞 핀, 이 핀)`.
    - 이름: "N번에서 M번까지 <거리>, 길찾기 열기".
  - + 버튼: `button.fab[aria-label="일정 추가"]`
  - 완료한 일정: `.tl-item.done`. 제목은 줄을 긋고 `#6b7584`로 한다.

- [ ] **Step 1: e2e 먼저 고치기** (`e2e/smoke.cjs`)
  - 1차 흐름을 새 선택자로 바꾼다.
    - 일정 추가는 `일정 추가` 버튼(+)이다.
    - 순서 바꾸기는 `편집` → `위로`다.
    - 지도 링크 이름은 "네이버 지도에서 열기"/"구글 지도에서 열기"이고, 여행 수정 링크는 "여행 설정"이다.
    - Day 글자는 `Day 1`, 날 제목은 `2.14 (일)`이다.
  - 새로 단언할 것: 아래 v2 데이터를 심은 해외 여행 `t2`를 연다(`#/trip/t2`). 이 시나리오는 가짜 지도로 연다.
    - 일정: 하카타역 pin, 점심(장소 없음), 캐널시티 하카타 pin.
    - 번호는 `["1","2"]`이고 점심은 `.tl-dot`이다.
    - 배지는 1개다. 글자가 `/^\d+m · 길찾기$/`이고, href에 두 place_id가 들어 있다.
    - [지도] href는 `query_place_id=`를 담는다.
    - 머리줄에 `2026.12.14 - 12.16`이 보인다.
    - 긴 제목("하카타 한큐 백화점 지하 식품관 博多阪急 デパ地下 …")을 넣어도 `scrollWidth <= innerWidth`다.
  - `assertTapTargets`는 `.tl-item`, `.tl-gap`, `.fab` 안의 버튼·링크·체크박스로 바꾼다.
- [ ] **Step 2: 실패 확인** — Run: `node e2e/smoke.cjs http://localhost:8123/` / Expected: FAIL(옛 화면).
- [ ] **Step 3: 구현** — `tripView`를 위 구조로 다시 쓴다. 해외 여행도 이 Task에서는 지도가 없다. `h`와 `openSheet`는 `ui.js`로 옮겨 import한다.
- [ ] **Step 4: 통과 확인** — `npm test`와 `node e2e/smoke.cjs …` → 모두 PASS(저장 막힘·저장 실패 시나리오 포함).
- [ ] **Step 5: 커밋** — `feat: 번호와 거리가 있는 새 일정 목록`

### Task 5: 지도 판 (해외)

**Files:**
- Create: `js/mapPanel.js`
- Modify: `js/app.js`, `style.css`, `e2e/smoke.cjs`(시나리오 "지도": 가짜 + `serviceWorkers: "block"`)

**Interfaces:**
- Consumes: `loadMaps`, `mountMap`, `placeDetails` (Task 3). `stalePins`, `setPin`, `setDest` (Task 2). `pinFromPlace`, `destFromPlace`, `isStale` (Task 1).
- Produces (`mapPanel.js`)
  - `mapsStatus() → "idle"|"loading"|"ready"|"offline"|"error"|"auth"`
  - `ensureMaps() → Promise<boolean>`: `navigator.onLine === false`면 불러오지 않고 `"offline"`이 된다.
  - `retryMaps()`, `onMapsChange(cb)`
  - `mainMap() → { el, handle }`, `miniMap() → { el, handle }`: 처음 부를 때 한 번 만들고 다시 쓴다.
- 화면
  - 지도를 띄울 수 있으면 `.trip-view.has-map`이 된다.
    - `.map-area`가 큰 지도 칸을 품는다.
    - `.sheet`는 안에서 스크롤된다. 높이 클래스는 `sheet-low|sheet-mid|sheet-high`이고 처음은 mid다.
    - `button.sheet-handle[aria-label="일정 판 높이 바꾸기"]`: 누르면 mid→high→low→mid 순서로 바뀐다. 끌면 가까운 단계로 붙는다.
  - 띄울 수 없으면 `.map-message`에 spec 문구를 쓴다. 필요한 경우 [다시 시도] 버튼이나 [여행지 정하기] 링크(`#/trip/<id>/edit`)를 붙인다.
  - 지도에 무엇을 놓을지
    - 그날 핀이 있으면 `showRoute`.
    - 없고 여행지가 있으면 `showArea(dest, 12)`.
    - 없고 여행 전체에 핀이 있으면 그 평균 위치로 `showArea(…, 12)`. 이때 `showRoute([])`로 핀을 비운다.
  - 핀을 누르면 그 `#item-<id>`를 판 안에서 가운데로 스크롤하고 `.flash`를 2초 붙인다.
  - `.tl-num`을 누르면 `focusPin`한다. 판이 high면 mid로 내린다.
  - `online` 이벤트가 오면 다시 불러 본다.
  - 30일 갱신: 지도가 준비된 해외 여행마다 한 번, `stalePins` → `placeDetails`를 차례로 부른다. 모두 적용한 뒤 `commit`은 한 번만 한다. 실패한 것은 건너뛴다.

- [ ] **Step 1: 실패하는 e2e 작성** (가짜 지도, v2 데이터 심기: dest 후쿠오카, Day1 핀 2개+장소 없음 1개, Day2 비어 있음, 핀 하나는 fetchedAt `2026-10-01T00:00:00Z`)
  - `.fake-pin`이 2개, data-n은 1과 2다.
  - `.fake-pin[data-n="2"]`를 누르면 그 `.tl-item`에 `.flash`가 붙고 화면 안에 있다.
  - `.tl-num` "1"을 누르면 `.fake-pin[data-n="1"][data-focused="true"]`가 된다.
  - 완료를 체크하고 Day 2 → Day 1로 오가도 `__fakeMaps.created === 1`이다.
  - Day 2 지도 칸의 `data-center`가 dest 위치다.
  - 편집 → 위로를 누르면 핀 번호 순서가 바뀐다.
  - 손잡이를 누르면 sheet 클래스가 mid → high → low → mid로 바뀐다.
  - 판을 끝까지 스크롤하면 마지막 일정의 아래 끝이 `.fab`의 위쪽보다 위에 있다.
  - 30일 넘은 pin의 `fetchedAt`이 오늘로 바뀌고, `__fakeMaps.details`에 그 placeId가 있다.
  - `fail: "error"`: "지도를 불러오지 못했어요"와 목록이 보인다. `fail`을 null로 바꾸고 [다시 시도]를 누르면 `.fake-pin`이 나온다.
  - `fail: "auth"`: "지도 키에 문제가 있어요".
  - dest도 핀도 없는 해외 여행: "여행지를 정하거나 장소를 추가하면 지도가 보여요"와 [여행지 정하기]가 보인다.
- [ ] **Step 2: 실패 확인** — `node e2e/smoke.cjs …` → FAIL.
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** — `npm test`와 smoke → 모두 PASS.
- [ ] **Step 5: 커밋** — `feat: 일정 화면 위의 구글 지도와 끌어 올리는 판`

### Task 6: 일정 시트의 장소 검색

**Files:**
- Create: `js/placeSearch.js`
- Modify: `js/app.js`(`itemSheet`), `style.css`, `e2e/smoke.cjs`

**Interfaces:**
- Consumes: `searchPlaces`, `miniMap`, `ensureMaps`, `mapsStatus`, `searchBias`, `pinFromPlace`
- Produces: `placeSearch({ initialQuery, getBias, onPick }) → HTMLElement`
  - 요소: `input#place-q[type=search][enterkeyhint=search]`, 버튼 "검색", `p.search-status[role=status]`, 작은 지도 칸, `ul.place-results > li > button.place-result`, 출처 "Google 지도".
  - `initialQuery`가 있으면 바로 검색한다.
- 시트(해외, 지도 준비됨 또는 불러올 수 있음)
  - 고정 전: 검색 부품을 보여 준다.
  - 고정 후: `.pinned-place`(이름, "분류 · 동네", [바꾸기], [지우기])를 보여 준다.
  - 1차 글자 장소(pin 없음): "장소: <글자>" + [위치 고정]. 누르면 그 글자로 검색한다.
  - 제목 자동 채우기: 비어 있거나 앞서 자동으로 채운 이름 그대로면 새 이름으로 바꾼다.
  - 저장할 때 `pin`과 `place`를 함께 넘긴다.
  - 지도를 쓸 수 없으면(offline/error/auth) 1차 `#item-place` 글자 칸을 보여 준다.
  - 국내는 1차 시트 그대로다.

- [ ] **Step 1: 실패하는 e2e 작성** (가짜)
  - + → "하카타역" 검색 → `.place-result` 3개, 작은 지도 핀 3개가 나온다. `__fakeMaps.searches[0].bias.center`는 dest다.
  - 첫 후보를 누르면 `.pinned-place`에 "하카타역", "기차역 · 하카타구"가 보이고, 제목 칸이 "하카타역"이 된다. 저장하면 번호가 붙은 줄이 생기고 meta에 "기차역 · 하카타구"가 있다.
  - "없는곳" → "찾는 장소가 없어요. 다른 이름으로 검색해 보세요." / "오류" → "검색하지 못했어요. 인터넷 연결을 확인해 주세요."
  - 그 일정을 열고 [바꾸기] → "캐널시티"를 고르면 제목도 "캐널시티 하카타"가 된다(자동 제목이었으므로). 손으로 고친 제목은 그대로 둔다.
  - [지우기] → 저장하면 `.tl-dot`이 되고 [지도]가 없다.
  - pin 없이 place "캐널시티"인 1차 일정: "장소: 캐널시티"와 [위치 고정]이 보인다. 누르면 `searches`의 마지막 query가 "캐널시티"다.
  - `fail: "error"`면 시트에 `#item-place`가 보인다.
  - 작은 지도까지 열어도 `__fakeMaps.created === 2`다.
- [ ] **Step 2: 실패 확인** → FAIL.
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** → 모두 PASS.
- [ ] **Step 5: 커밋** — `feat: 일정에 장소 검색과 고정`

### Task 7: 여행 설정의 여행지

**Files:**
- Modify: `js/app.js`(`tripForm`), `style.css`, `e2e/smoke.cjs`

**Interfaces:**
- Consumes: `placeSearch`(Task 6), `destFromPlace`, `createTrip`/`updateTrip`의 `dest`.
- 화면
  - `fieldset.dest-field`(legend "여행지 (선택)")는 해외를 골랐을 때만 보인다. 라디오를 바꾸면 바로 보이고 숨는다.
  - 고정 후 줄은 `.pinned-place`이고, 안내는 "지도를 처음 열 위치예요. 장소를 검색할 때도 이 근처부터 찾아요."다.
  - 지도를 쓸 수 없으면 "인터넷이 연결되면 여행지를 고를 수 있어요."를 보여 준다.
  - 국내로 저장하면 dest는 `null`이다.

- [ ] **Step 1: 실패하는 e2e 작성** (가짜)
  - 새 해외 여행에서 "후쿠오카"를 검색해 고르고 저장한다. 일정 화면 지도의 `data-center`가 33.5902,130.4017이다.
  - 그 여행에서 장소 검색의 bias 중심이 같은 위치다(지도 범위가 없을 때).
  - 국내로 바꾸면 여행지 칸이 숨는다. 저장한 뒤 localStorage의 dest는 `null`이다.
- [ ] **Step 2: 실패 확인** → FAIL.
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** → PASS.
- [ ] **Step 5: 커밋** — `feat: 여행지로 지도 처음 위치와 검색 기준 정하기`

### Task 8: 오프라인, 배포 준비, 실제 지도 확인

**Files:**
- Modify: `sw.js`, `README.md`, `e2e/smoke.cjs`
- Create: `e2e/real-maps.cjs`

**Interfaces:**
- Consumes: 모든 새 파일 경로.

- [ ] **Step 1: 실패하는 e2e 작성** — 시나리오 "오프라인"(서비스 워커 켬, `maps.googleapis.com` 요청은 `context.route`로 abort)
  - 해외 여행 v2 데이터를 심고 `#/`을 연다.
  - `serviceWorker.ready`를 기다리고 새로 고친 뒤 `setOffline(true)`로 `#/trip/t2`를 연다.
  - "인터넷이 연결되면 지도가 보여요"와 일정 줄, 번호가 보인다.
  - sw.js의 FILES 경로가 모두 200이다. 새 파일 6개(`js/route.js`, `js/config.js`, `js/ui.js`, `js/mapPanel.js`, `js/placeSearch.js`, `js/maps/google.js`)가 FILES에 있다.
  - 1차의 매니페스트·아이콘·목록 오프라인 확인도 이 시나리오로 옮긴다.
- [ ] **Step 2: 실패 확인** → FAIL(새 파일이 캐시에 없음).
- [ ] **Step 3: 구현**
  - `CACHE_VERSION = "v2"`로 올리고 FILES에 새 파일을 넣는다.
  - README에 쓸 것: 2차 기능, 구글 키 제한·하루 할당량 설정 자리, `node e2e/real-maps.cjs` 쓰는 법.
  - `real-maps.cjs`는 실제 `google.js`로 시험한다.
    - v2 데이터를 심고 `http://localhost:8123/#/trip/t2`를 연다.
    - `.gm-style`과 `.map-pin` 2개가 나올 때까지 기다린다.
    - + → "하카타역"을 검색해 `.place-result`가 1개 이상인지 본다.
    - PASS나 FAIL을 출력한다. 돌릴 때마다 지도 1건·검색 1건 요금 단위를 쓴다.
- [ ] **Step 4: 통과 확인** — `npm test`, `node e2e/smoke.cjs http://localhost:8123/`, `node e2e/sw-update.cjs` → 모두 PASS. `node e2e/real-maps.cjs`는 키 제한(localhost 허용)과 네트워크가 되면 돌리고 결과를 기록한다.
- [ ] **Step 5: 커밋** — `feat: 2차 파일 오프라인 보관과 배포 준비`
