# 여행 앱 규칙

## 이 앱
- **여행**: 날짜별 여행 일정을 폰에서 보는 앱. 주소는 `https://qjatlr1406-create.github.io/travel/`. 홈 화면에 보이는 이름은 '루트온'이지만, 앱 이름(저장소·주소 폴더)은 `travel` 그대로다.
- **저장 키 앞머리** `travel-app:`(`travel-app:v1`, `travel-app:corrupt`). 예전부터 써 온 것이라 바꾸지 않는다. 바꾸면 폰에 저장된 일정을 옮겨야 한다.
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
- `sw.js`의 `CACHE_VERSION`을 올린다(`v7` → `v8` …). 새 파일은 `FILES`에 넣는다.
- 저장소는 `js/storage.js`에서만 쓴다.
- 검사 네 개를 돌린다.
  ```bash
  npm test
  python3 -m http.server 8123 & node e2e/smoke.cjs http://localhost:8123/
  node e2e/sw-update.cjs
  node e2e/neighbors.cjs
  ```

## 올리기
- 이 세션의 작업 브랜치에 먼저 올린다.
- 여행 앱 주소는 `main`에서 나온다. `main` 반영은 사용자 허락을 받고 한다. `main`에 올리면 1~2분 뒤 폰의 여행 앱에 새 버전이 들어간다.
