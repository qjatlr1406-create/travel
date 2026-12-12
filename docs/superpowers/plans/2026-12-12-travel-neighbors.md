# 여행 앱: 다른 앱 보관함 지키기 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 여행 앱이 새 버전을 받을 때 이름이 비슷한 다른 앱(예: `travel-diary`)의 보관함까지 지우는 문제를 고친다. 그리고 앱끼리 서로 건드리지 않게 하는 규칙 R1~R7을 여행 앱에도 문서와 검사로 넣는다.

**Architecture:**
- **고칠 곳**: `sw.js`의 옛 보관함 지우기를 이름 정확히 비교(`/^travel-v\d+$/`)로 바꾸고, `CACHE_VERSION`을 `v5`로 올린다.
- **브라우저 검사** `e2e/neighbors.cjs`: 이웃 흉내 데이터를 심은 뒤, 첫 설치와 새 버전 뒤에도 남는지 본다.
  - 서버·복사 도구는 `e2e/pages-server.cjs`로 빼서 `e2e/sw-update.cjs`와 같이 쓴다. 이름과 모양은 앱 틀의 같은 파일과 맞춘다.
- **코드 검사** `tests/rules.test.js`: 다음을 막는다.
  - `.clear(` 사용
  - 저장소를 `js/storage.js` 밖에서 쓰는 것
  - 규칙에 안 맞는 캐시 이름과 지우기
  - 서비스 워커 등록 모양
  - manifest 범위
- **저장 키**: 여행 앱은 `travel-app:`을 그대로 쓴다(폰에 저장된 일정 때문).
- **기록 지우기**: 여행 앱에는 기록 전체 지우기 기능이 없다. 그래서 R7의 '기록 지우기' 단계는 코드 검사(R4: `.clear(` 금지, 저장소는 `js/storage.js`에서만)가 맡는다.

**Tech Stack:** 바닐라 JS(ES 모듈), Service Worker, Node 22 `node --test`, Playwright(사전 설치본, `require('playwright')`).

**Spec:** `docs/superpowers/specs/2026-12-12-app-neighbors-design.md`
- 이 저장소에 복사해 두었고, Task 1에서 커밋한다.
- `e2e/pages-server.cjs`와 `tests/rules.test.js`의 도구는 앱 틀 계획(`app-template` 저장소의 `docs/superpowers/plans/2026-12-12-app-template.md`)과 같은 모양이다. 이 계획만 읽어도 되게 필요한 것은 아래에 다 적었다.

## Global Constraints
- **저장소**: `qjatlr1406-create/travel`, 작업 폴더 `/home/user/travel`, 브랜치 `ccr-f887c32d-ozyxm9`(지금 `origin/main`과 같음).
- **`main` 반영**: 사용자 허락을 받은 뒤에만 한다(실행 전에 받음). 여행 앱 주소는 `main`에서 나온다.
- **저장 키**: `travel-app:v1`, `travel-app:corrupt`는 바꾸지 않는다.
- **캐시**: 이름은 `travel-v<n>`이고, `CACHE_VERSION`은 `"v5"`다. 옛 보관함은 `/^travel-v\d+$/`이면서 지금 것(`CACHE`)이 아닌 것만 지운다.
- **서비스 워커 등록**: `navigator.serviceWorker.register("./sw.js")` 그대로 둔다.
- **규칙 R1~R7**: 설계 문서의 '규칙' 절 그대로다.
- **기존 검사**: `npm test`, `node e2e/smoke.cjs http://localhost:8123/`, `node e2e/sw-update.cjs`가 그대로 통과해야 한다.

## Review Focus
1. **폰에 옛 버전 보관함(`travel-v4`)이 있을 때** v5가 켜지면 그 보관함은 지워진다. 정확한 이름 비교로 바꿨다고 자기 옛 보관함까지 남기면 안 된다. → Task 1 `e2e/neighbors.cjs`의 첫 설치 단계, Task 2 vm 검사
2. **이름이 비슷한 이웃**(`travel-diary`)의 보관함 `travel-diary-v1`과 키 `travel-diary:x`가 첫 설치와 새 버전 뒤에도 남는다. → Task 1 `e2e/neighbors.cjs`
3. **폰에 저장된 일정**(`travel-app:v1`)이 새 버전 설치 뒤에도 목록에 그대로 보인다. → Task 1 `e2e/neighbors.cjs`의 "이웃 확인" 여행
4. **버전이 v6, v7로 올라가도** 두 브라우저 검사가 고치지 않고 돈다. → Task 1의 `bumpCacheVersion`(지금 숫자 + 1)
5. **같은 주소의 다른 앱 화면**(`/neighbor/`)을 여행 앱 서비스 워커가 가로채지 않는다. → Task 1 `e2e/neighbors.cjs`의 마지막 단계

---

### Task 1: 이웃 검사(브라우저)와 `sw.js` 고치기

**Files:**
- Create: `e2e/pages-server.cjs`, `e2e/neighbors.cjs`
- Modify: `e2e/sw-update.cjs`(도구를 `pages-server.cjs`에서 가져옴), `sw.js:3`, `sw.js:39`
- Commit: `docs/superpowers/specs/2026-12-12-app-neighbors-design.md`, `docs/superpowers/plans/2026-12-12-travel-neighbors.md`(이미 써 둠)

**Interfaces:**
- Consumes:
  - `sw.js`의 `const FILES = [ … ];` 모양과 `CACHE_VERSION = "v<숫자>"`
  - `js/app.js`의 `h("h1", {}, "내 여행")`
  - `js/store.js`의 `emptyState()`와 `createTrip(state, { name, start, end, region }) → { state, trip }`
- Produces(`e2e/pages-server.cjs`, CommonJS. 앱 틀의 같은 파일에서 `appName`만 뺀 것):
  - `ROOT`: 저장소 루트
  - `appFiles(): string[]`: `"sw.js"`에 FILES의 `"./…"` 경로를 더한다(`"./"`는 빼고). 지금 `sw-update.cjs`의 `SW_FILES` 방식 그대로다
  - `makeSite(appFolder: string): { dir, appDir }`
    - 임시 폴더를 만들고, 앱 파일을 `<dir>/<appFolder>/`에 복사한다
    - `<dir>/neighbor/index.html`을 만든다. 내용: `<!doctype html><meta charset="utf-8"><title>이웃</title><h1>이웃 앱</h1>`
  - `serve(dir): Promise<{ server, base }>`
    - 지금 `sw-update.cjs`의 `serve()` 그대로다(`Cache-Control: max-age=600`, `/x/`는 `/x/index.html`로, 없으면 404)
    - `base`는 `http://localhost:<port>/`
  - `edit(file, from, to)`: 지금 것 그대로다
  - `bumpCacheVersion(swFile): string`: 그 파일의 `CACHE_VERSION = "v<n>"`을 `"v<n+1>"`로 바꾸고 `"v<n+1>"`을 돌려준다
  - `waitActivated(page, { update = false } = {}): Promise<string[]>`
    - 지금 `sw-update.cjs` 70~80행의 기다리기를 함수로 뺀 것이다
    - `update`가 거짓이면 `reg.update()` 없이 `navigator.serviceWorker.ready`의 등록으로 기다린다

- [ ] **Step 1: `e2e/pages-server.cjs`를 만들고 `e2e/sw-update.cjs`가 그것을 쓰게 고치기**

`sw-update.cjs`의 흐름은 이렇게 바뀐다.
1. 앱을 `/travel/` 아래에서 연다(실제 주소와 같게): `makeSite("travel")`, `serve`, `${base}travel/`.
2. 새 버전을 올린다.
   - `<appDir>/js/app.js`의 h1 글자를 바꾸는 것은 지금과 같다.
   - 버전은 `"test-v2"` 대신 `v = bumpCacheVersion(<appDir>/sw.js)`로 올린다.
3. `waitActivated(page, { update: true })`가 deepEqual `[\`travel-${v}\`]`인지 본다.
4. 새로고침한 뒤 h1이 "내 여행 v2"인지 본다(지금과 같음).

- [ ] **Step 2: 고친 `sw-update.cjs`가 아직 통과하는지 확인(`sw.js`는 손대기 전)**

Run: `node e2e/sw-update.cjs`
Expected: `PASS 새 버전이 들어감`

- [ ] **Step 3: 실패하는 검사 쓰기 `e2e/neighbors.cjs`**

1. **이웃 데이터 심기**: `makeSite("travel")`와 `serve`로 띄운 뒤 `${base}neighbor/`를 연다.
   - localStorage
     - `neighbor:x="1"`, `travel-diary:x="1"`
     - `travel-app:v1`에는 다음 값을 `JSON.stringify`해서 넣는다: `createTrip(emptyState(), { name: "이웃 확인", start: "2027-02-14", end: "2027-02-15", region: "domestic" }).state`
     - `js/store.js`는 `await import(pathToFileURL(path.join(ROOT, "js/store.js")).href)`로 부른다
   - 캐시 `neighbor-v1`, `travel-diary-v1`, `travel-v4`에 항목을 하나씩 넣는다(`cache.put(new Request("/neighbor/x"), new Response("x"))`)
2. **첫 설치**: `${base}travel/`를 연다. h1 "내 여행"과 글자 "이웃 확인"이 보인다. 그다음 `waitActivated`. 이 순서로 본다:
   - (a) `neighbor-v1`과 `travel-diary-v1`이 있다. 없으면 메시지는 `이웃 보관함이 지워짐: <이름>`
   - (b) `travel-${지금 CACHE_VERSION}`이 있다
   - (c) `travel-v4`가 없다
3. **새 버전**: `v = bumpCacheVersion(<appDir>/sw.js)`, 그다음 `waitActivated(page, { update: true })`.
   - (a)를 다시 본다
   - `travel-${v}`가 있고, 그 전 버전 보관함은 없다
4. **저장소 확인**
   - `neighbor:x`와 `travel-diary:x`가 그대로 `"1"`이다
   - `JSON.parse(localStorage["travel-app:v1"]).trips[0].name === "이웃 확인"`
5. **이웃 화면**: `${base}neighbor/`를 다시 연다. h1이 "이웃 앱"이고, `navigator.serviceWorker.controller === null`이다.
6. 통과하면 `PASS 이웃 앱의 기록과 보관함이 그대로임`을 찍는다. 실패하면 `FAIL …`을 찍고 exit 1.

- [ ] **Step 4: 실패 확인**

Run: `node e2e/neighbors.cjs`
Expected: `FAIL 이웃 보관함이 지워짐: travel-diary-v1` (지금 `sw.js`는 `travel-`로 시작하는 보관함을 모두 지운다)

- [ ] **Step 5: `sw.js` 고치기**
- 3행: `const CACHE_VERSION = "v5";`
- 39행의 지우기 조건: `(k) => /^travel-v\d+$/.test(k) && k !== CACHE`
- 바로 위에 주석: `// 규칙 R5: 이름이 정확히 travel-v<숫자>인 것만 지운다. travel-diary 같은 다른 앱 보관함은 건드리지 않는다.`

- [ ] **Step 6: 모든 검사 통과 확인**

Run:
```bash
node e2e/neighbors.cjs && node e2e/sw-update.cjs && npm test
python3 -m http.server 8123 >/dev/null 2>&1 &   # 백그라운드로 띄운다
node e2e/smoke.cjs http://localhost:8123/
```
Expected:
- `PASS 이웃 앱의 기록과 보관함이 그대로임`
- `PASS 새 버전이 들어감`
- `npm test`의 `fail 0`
- smoke 마지막 줄 `ALL PASS`

검사가 끝나면 띄운 서버를 끈다.

- [ ] **Step 7: 커밋**

```bash
git add sw.js e2e docs && git commit -m "fix: 새 버전이 이름 비슷한 다른 앱 보관함까지 지우던 것 고침(v5), 이웃 검사"
```

---

### Task 2: 규칙 코드 검사, `CLAUDE.md`, 사용법, 올리기

**Files:**
- Create: `tests/rules.test.js`, `CLAUDE.md`
- Modify: `README.md`(67행 예시, 개발 명령, 설계 목록 88행, 새 절 하나)

**Interfaces:**
- Consumes:
  - `sw.js`의 `CACHE`와 `CACHE_VERSION`
  - `js/storage.js`의 `*_KEY` 상수(`STORAGE_KEY`, `CORRUPT_KEY`)
  - `manifest.webmanifest`

- [ ] **Step 1: 테스트 쓰기 `tests/rules.test.js`**

**서비스 워커 정리 단계를 Node에서 돌려 보는 도구**(앱 틀과 같은 코드). 테스트 파일 안에 둔다:
```js
import vm from "node:vm";
async function runActivate(root, makeKeys) {
  const handlers = {}, deleted = [];
  let keys = [];
  const g = {
    caches: { keys: async () => keys, delete: async (k) => { deleted.push(k); return true; } },
    clients: { claim: async () => {} },
    addEventListener: (type, fn) => { handlers[type] = fn; },
    skipWaiting: () => {},
  };
  g.self = g;
  const ctx = vm.createContext(g);
  g.importScripts = (...ps) => ps.forEach((p) => vm.runInContext(readFileSync(join(root, p), "utf8"), ctx));
  vm.runInContext(readFileSync(join(root, "sw.js"), "utf8"), ctx);
  const cache = vm.runInContext("CACHE", ctx);
  keys = makeKeys(cache);
  let done;
  handlers.activate({ waitUntil: (p) => { done = p; } });
  await done;
  return { cache, deleted };
}
```

**검사 식**(앱 틀과 같음):
```js
const STORAGE_CLEAR = /\b\w*[sS]torage\s*(?:\.\s*clear|\[\s*["']clear["']\s*\])\s*\(/;
const BROWSER_STORAGE = /\b(?:localStorage|sessionStorage|indexedDB)\b/;
```

**앱 코드 파일**은 `sw.js`, 그리고 `js/` 아래의 모든 `.js`다(`readdirSync(…, { recursive: true })`).

테스트:
- `the storage-clear check catches clear() on storages but not on maps`
  - 다음은 걸린다: `localStorage.clear()`, `sessionStorage["clear"]()`, `storage.clear()`
  - 다음은 안 걸린다: `pins.clear()`
- `app code never clears a whole storage (R4)`
  - `js/maps/google.js`의 `pins.clear()`는 Map이라 걸리지 않아야 한다.
- `only js/storage.js touches browser storage (R3)`
- `storage keys start with travel-app: (R3)`: `js/storage.js`의 `/const \w+_KEY = "([^"]+)"/g` 결과가 2개 이상이고, 모두 `travel-app:`로 시작한다.
- `sw.js deletes only its own older travel-v<number> caches (R5)`
  - `runActivate(ROOT, (cache) => ["travel-v4", cache, "travel-diary-v1", "neighbor-v1", "travel-v5x"])`를 돌린다
  - `cache === "travel-" + CACHE_VERSION 값`
  - `deleted`가 deepEqual `["travel-v4"]`
- `CACHE_VERSION looks like v<number> (R5)`
- `the service worker is registered as ./sw.js with no scope option (R6)`
- `the manifest keeps start_url and scope inside the app folder (R1)`

- [ ] **Step 2: 통과 확인**

Run: `npm test`
Expected: `fail 0`(새 검사 8개 포함). Task 1에서 이미 고쳤으므로 처음부터 통과한다.

- [ ] **Step 3: 검사가 실제로 잡는지 확인**

1. `sw.js`의 지우기 조건을 잠깐 `k.startsWith("travel-")`로 되돌린다.
2. `npm test`를 돌린다. Expected: `sw.js deletes only its own older …` FAIL(`travel-diary-v1`, `travel-v5x`가 지워짐).
3. 원래대로 되돌린다.

- [ ] **Step 4: `CLAUDE.md`(한국어) 쓰기**

1. **이 앱**: 여행. 주소 `/travel/`, 저장 키 앞머리 `travel-app:`(예전부터 써 온 것이라 바꾸지 않음), 캐시 `travel-v<n>`.
2. **규칙 R1~R7**: 설계 문서의 '규칙' 절 그대로. 원본은 `app-template` 저장소의 `CLAUDE.md`이고, 새 앱은 그 저장소로 만든다는 한 줄을 덧붙인다.
3. **앱 이름표**: 설계 문서의 표 그대로.
4. **고쳐 올릴 때**
   - `CACHE_VERSION`을 올린다.
   - 새 파일은 `FILES`에 넣는다.
   - 검사 네 개(`npm test`, smoke, `sw-update`, `neighbors`)를 돌린다.
5. **올리기**: 작업 브랜치에 먼저 올린다. `main` 반영은 사용자 허락을 받고 한다.

- [ ] **Step 5: `README.md` 고치기**
- **67행**: 예시 `"v4"` → `"v5"`를 `"v5"` → `"v6"`으로 바꾼다(글자 모양은 그 줄 그대로).
- **'## 일정이 지워지지 않게' 절 뒤**에 새 절을 넣는다:
  ```
  ## 다른 앱과 같이 쓸 때

  같은 주소(`qjatlr1406-create.github.io`) 아래에 다른 앱을 더 만들어도 서로의 기록과 보관함을 건드리지 않게 규칙을 정해 두었습니다. 규칙은 `CLAUDE.md`에 있고, 새 앱은 `app-template` 저장소에서 만듭니다.
  ```
- **개발 명령 블록**: `sw-update` 줄 아래에 한 줄을 더한다.
  ```
  node e2e/neighbors.cjs                     # 같은 주소의 다른 앱 기록·보관함을 건드리지 않는지 (서버를 직접 띄움)
  ```
- **설계 목록(88행) 끝**에 더한다: `, docs/superpowers/specs/2026-12-12-app-neighbors-design.md(앱끼리 서로 건드리지 않게)`

- [ ] **Step 6: 전체 확인**

Run: Task 1 Step 6과 같다.
Expected: Task 1 Step 6과 같다.

- [ ] **Step 7: 커밋하고 작업 브랜치에 올리기**

```bash
git add tests/rules.test.js CLAUDE.md README.md && git commit -m "test·docs: 앱끼리 서로 건드리지 않게 하는 규칙 검사와 CLAUDE.md"
git push -u origin ccr-f887c32d-ozyxm9
```
Expected: `ccr-f887c32d-ozyxm9 -> ccr-f887c32d-ozyxm9`

- [ ] **Step 8: `main` 반영(실행 전에 사용자 허락을 받은 경우에만)**

```bash
git fetch origin main && git merge-base --is-ancestor origin/main HEAD && git push origin HEAD:main
```
Expected: `<옛 커밋>..<새 커밋>  HEAD -> main`(앞으로 감기만, 강제 push 없음).
`merge-base`가 실패하면 멈추고 사용자에게 알린다.

- [ ] **Step 9: 배포 확인**

Run: `gh api repos/qjatlr1406-create/travel/pages/builds/latest --jq '.status + " " + .commit'`
Expected: 1~2분 뒤 `built <새 커밋>`

그다음 사용자에게 안내한다: 폰에서 여행 앱을 완전히 닫았다가 다시 열면 된다. 한 번에 안 바뀌면 한 번 더 한다. 일정은 그대로다.
