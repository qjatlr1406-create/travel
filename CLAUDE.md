# 여행 앱 규칙

## 이 앱
- **여행**: 날짜별 여행 일정을 폰에서 보는 앱. 주소는 `https://qjatlr1406-create.github.io/travel/`. 홈 화면에 보이는 이름은 '루트온'이지만, 앱 이름(저장소·주소 폴더)은 `travel` 그대로다.
- **저장 키 앞머리** `travel-app:`(`travel-app:v2` 여행과 연결, `travel-app:weather` 받아 둔 날씨, `travel-app:corrupt`). 예전부터 써 온 것이라 바꾸지 않는다. 바꾸면 폰에 저장된 일정을 옮겨야 한다. `travel-app:v1`은 v7까지 쓰던 칸이다. `v2`가 비었을 때만 읽고, 쓰지 않는다.
- **캐시 이름** `travel-v<n>`.
- 여행 앱에는 기록 전체 지우기 기능이 없다. 그래서 R7의 '기록 지우기' 단계는 코드 검사(`tests/rules.test.js`의 R3·R4)가 맡는다.

## 규칙 (모든 앱)
같은 주소(`qjatlr1406-create.github.io`) 아래의 앱은 폰 안에서 저장소(localStorage·sessionStorage·IndexedDB)와 데이터 없이 열기용 보관함(Cache Storage)을 같이 쓴다. 그래서 아래 규칙을 지킨다. 원본은 `app-template` 저장소의 `CLAUDE.md`이고, 새 앱은 그 저장소로 만든다.

- **R1 앱 하나 = 저장소 하나 = 주소 폴더 하나(`/<앱 이름>/`).**
  - 다른 앱 폴더 안에 두지 않는다.
  - 맨 위 주소(`qjatlr1406-create.github.io` 저장소)에도 두지 않는다.
  - 나중에 맨 위 주소에 앱 목록 페이지를 만들더라도, 거기에는 서비스 워커를 두지 않는다.
- **R2 앱 이름 = 저장소 이름**이다.
  - 영어 소문자·숫자·하이픈만 쓴다.
  - 한 번 정하면 바꾸지 않는다.
  - `travel-app`이라는 이름은 쓰지 않는다. 여행 앱 저장 키와 겹치기 때문이다(아래 이름표).
- **R3 저장 키는 모두 `<앱 이름>:`로 시작한다.** localStorage·sessionStorage 키와 IndexedDB 이름이 모두 해당한다. 여행 앱은 `travel-app:`이다.
- **R4 지울 때는 자기 키만 지운다.** `localStorage.clear()`와 `sessionStorage.clear()`는 쓰지 않는다.
- **R5 캐시 이름은 `<앱 이름>-v<숫자>`다.**
  - 옛 캐시를 지울 때는 정확히 이 모양(`/^<앱 이름>-v\d+$/`)인 것만 지운다.
  - 이렇게 하면 이름이 비슷한 앱(`travel`과 `travel-diary`)끼리도 겹치지 않는다.
  - 보관함(Cache Storage)을 지우거나 목록을 훑는 코드(`caches.delete`, `caches.keys`)는 `sw.js`에만 둔다.
- **R6 서비스 워커는 앱 폴더의 `sw.js`로 등록하고, 범위를 넓히지 않는다.** 범위는 기본값, 곧 앱 폴더다.
- **R7 앱마다 '이웃 검사'를 둔다.**
  - 다른 앱 흉내 데이터를 넣어 둔다: `neighbor:x` 키, `neighbor-v1` 캐시, 그리고 이름이 비슷한 `<앱 이름>-x-v1` 캐시(여행 앱은 `travel-diary`).
  - 첫 설치, 새 버전 반영, 기록 지우기를 차례로 해 본다.
  - 그 뒤에도 흉내 데이터가 그대로 남아 있는지 확인한다.
  - `.clear(` 사용과 규칙에 안 맞는 캐시 이름·저장 키는 코드 검사(`node --test`)로 막는다.

### 앱 이름표
| 앱 | 주소 | 저장 키 앞머리 | 캐시 이름 |
|---|---|---|---|
| 여행 | `/travel/` | `travel-app:` (예전부터 써 온 것) | `travel-v<n>` |
| 가타카나 | `/katakana/` | `katakana:` | `katakana-v<n>` |

## 고쳐 올릴 때
- `sw.js`의 `CACHE_VERSION`을 올린다(`v10` → `v11` …). 새 파일은 `FILES`에 넣는다.
- 폰의 저장소(localStorage)는 `js/storage.js`에서만 쓴다.
- 검사 네 개를 돌린다.
  ```bash
  npm test
  python3 -m http.server 8123 & node e2e/smoke.cjs http://localhost:8123/
  node e2e/sw-update.cjs
  node e2e/neighbors.cjs
  ```

## 같이 보기(두 폰 자동 연동)
설계는 `docs/superpowers/specs/2026-12-27-trip-sync-design.md`, 코드는 `js/sync/`에 있다.
- 인터넷 저장소(Firebase Realtime Database)는 `js/sync/client.js`에서만 부른다. SDK는 쓰지 않는다(`travel-app:`로 시작하지 않는 저장 키를 만들어 R3에 어긋난다).
- 저장소 규칙의 원본은 `firebase/database.rules.json`이다. 바꾸면 사용자가 Firebase 콘솔에 다시 게시해야 한다. 게시하기 전에는 새 규칙에 기대는 앱을 올리지 않는다.
- 문제가 생기면 `js/config.js`의 `SYNC_URL`을 비워 새 버전을 올린다. 연동만 꺼지고 여행은 폰에 그대로 있다.
  - v7이나 그 전 코드로 되돌리지 않는다. 옛 코드는 `travel-app:v2`를 읽지 못해서, 새 버전으로 바꾼 날의 옛 내용이 보인다.
- 화면에서 여행을 고칠 때는 `edited(trip, …)`로 고친 것을 `commit`(화면을 옮길 때는 `keep`)에 넘긴다. 그래야 보고 있는 사이 다른 폰이 고친 것이 남고, 고친 것이 다른 폰으로 간다. 일정이나 체크리스트 줄을 지울 때는 `removeLine`을 쓴다.
- 여행에 새 칸을 더할 때
  - 값 하나짜리 칸은 `merge.js`가 알아서 합친다. 목록이면 번호(id)로 합치는 코드를 `merge.js`에 더한다. 안 그러면 두 사람이 따로 더한 것 중 한쪽이 사라진다.
  - 날(`days`의 한 칸)에 더하는 칸은 `store.js`의 `normalizeTrip`이 버리므로 거기도 고친다.
  - 옛 버전이 읽으면 안 되게 모양을 바꾸면 `seal.js`의 `FORMAT`을 올린다. 옛 버전은 모르는 형식을 덮어쓰지 않고 새 버전을 받으라고 알린다.
- 합치기나 맞추기 규칙을 고치면 `tests/sync-random.test.js`의 씨앗을 더 많이 돌려 본다. 실패한 씨앗 하나만 다시: `SEED=17 TZ=Asia/Seoul node --test tests/sync-random.test.js`
- 연결 링크(`#/j/…`)는 비밀이다. 문서, 커밋, 시험에 진짜 링크를 적지 않는다.

## 가고 싶은 곳, 국내 여행, 날씨(v9)
설계는 `docs/superpowers/specs/2026-12-27-v9-wishes-weather-design.md`.
- 날짜를 아직 안 정한 곳은 `trip.wishes`에 있다. 일정을 다루는 함수(`addItem`, `moveItemToDay` …)에는 날짜 자리에 `WISH`(`js/items.js`)를 넘긴다. 여행의 모든 일정이 필요하면 `trip.days`를 직접 돌지 말고 `allItems(trip)`을 쓴다. 안 그러면 가고 싶은 곳이 빠진다.
- 국내 여행은 없앴다. 그래도 `trip.region`은 늘 `"overseas"`로 읽고 쓴다. 칸을 빼면 v8 폰이 여행을 열지 못한다.
- 날씨(Open-Meteo)는 `js/weather.js`에서만 부른다. 문제가 생기면 `js/config.js`의 `WEATHER_URL`을 비워 새 버전을 올린다. 날씨만 사라진다.
  - 예보를 보이는 화면에는 Open-Meteo.com 링크를 꼭 둔다(약관, CC BY 4.0).
  - 화면 시험은 흉내 낸 답(`e2e/smoke.cjs`의 `fakeWeather`)을 쓴다. 시험에서 진짜 주소를 부르지 않는다. 브라우저 창(context)을 새로 만드는 시험은 `fakeWeather`부터 건다.

## 여행지 찾기(v10)
설계는 `docs/superpowers/specs/2027-01-02-destination-city-design.md`.
- 여행지는 가게처럼 찾지 않는다. 도시 이름 찾기(구글 자동 완성)의 답에서 `js/towns.js`의 `pickTown`이 고르고, 모르는 이름만 장소 검색에 묻는다. '도쿄'를 장소 검색에 물으면 스기나미구 주택가(도쿄도)가 나온다.
- 고르는 규칙을 고칠 때는 `tests/town-answers.js`에 구글의 진짜 답을 더하고 시험부터 쓴다. 시험에서 구글을 부르지 않는다.
- `dest.name`은 사용자가 적은 이름이다. 좌표를 다시 받아도 구글 이름으로 덮지 않는다. `dest.box`는 발리처럼 넓은 곳에만 있고, 지도를 처음 열 때 그 네모가 다 보인다.

## 올리기
- 이 세션의 작업 브랜치에 먼저 올린다.
- 여행 앱 주소는 `main`에서 나온다. `main` 반영은 사용자 허락을 받고 한다. `main`에 올리면 1~2분 뒤 폰의 여행 앱에 새 버전이 들어간다.
