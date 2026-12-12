# 루트온 앱으로 보내기 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 여행 하나를 링크에 담아 카톡으로 보내고, 받는 사람이 자기 루트온 앱의 [받기]에 붙여 넣어 넣게 한다(안드로이드↔아이폰).

**Architecture:** 순수 모듈 `js/transfer.js`가 여행 ↔ 코드 ↔ 링크·글을 맡는다. 받은 여행의 검사와 넣기는 `store.receiveTrip`이 맡는다. `js/app.js`는 '보내기' 시트의 세 번째 버튼, 링크 화면 `#/r/<코드>`, 목록 [받기] 시트를 그린다.

**Tech Stack:** ES 모듈, CompressionStream/DecompressionStream("deflate-raw"), node:test, Playwright smoke

**Spec:** docs/superpowers/specs/2026-12-12-app-transfer-design.md

## Global Constraints
- 저장 키 `travel-app:v1`과 백업 파일 이름은 바꾸지 않는다.
- 받은 내용은 `normalizeTrip` 검사를 거치고, 화면에는 h()로 글자만 넣는다.
- 코드는 200,000자, 풀어낸 내용은 2MB까지만 읽는다.
- 공유 창(`navigator.share`)은 누른 처리 안에서 바로 부른다. 코드는 시트를 열 때 미리 만든다.
- 버튼 44px 이상, 입력 칸 글자 16px 이상, 두 번 눌러도 확대하지 않는다.
- `sw.js` FILES에 `./js/transfer.js`, CACHE_VERSION "v6"

## Review Focus
1. 카톡이 링크를 잘랐을 때 → 받기 시트와 링크 화면 모두 "잘렸어요"와 [전체보기] 안내가 나온다(smoke).
2. 같은 번호 여행을 다시 받을 때 → 자리와 다른 여행은 그대로, 그 여행만 바뀐다(단위 + smoke).
3. 이상한 글을 붙여 넣었을 때 → 앱이 멈추지 않고 "찾지 못했어요"가 나온다(단위 findCode/decode + smoke).
4. 일정에 장소 핀이 없는 여행, 체크리스트가 없는 여행 → 그대로 오간다(단위).
5. 클립보드 읽기가 막힌 폰 → [붙여넣기]가 "길게 눌러 붙여넣기" 안내로 바뀐다(smoke).

---

### Task 1: 코드 담기·풀기와 받기 (순수 함수)

**Files:**
- Create: `js/transfer.js`, `tests/transfer.test.js`
- Modify: `js/store.js`(`receiveTrip`), `tests/store.test.js`

**Interfaces:**
- Produces:
  - `encodeTrip(trip, { compress = true } = {}) -> Promise<string>`: 코드 `"1.<길이>.<base64url>"` 또는 `"0.<길이>.<base64url>"`(일정·체크리스트 id는 뺀다)
  - `decodeCode(code) -> Promise<object>`: 여행 날것. 실패하면 `TransferError`(`kind`: "cut" | "bad" | "newer" | "old")
  - `findCode(text) -> string | null`: 글 속 `#/r/` 뒤의 코드(공백·줄바꿈 무시, 길이만큼)
  - `transferLink(base, code) -> string`, `transferMessage(trip, link) -> string`(세 줄)
  - `store.receiveTrip(state, raw) -> { state, trip, replaced } | null`

- [ ] **Step 1: 단위 시험을 쓴다.**
  - 담기 → `findCode(transferMessage(...))` → 풀기 = 원래 여행(일정·체크리스트 id 빼고)
  - 형식 0(`compress: false`)도 풀린다.
  - 뒤 10자를 자르면 `kind: "cut"`, 가운데를 망가뜨리면 `"bad"`, `"2.5.abcde"`는 `"newer"`
  - findCode: 앞뒤 글, 코드 중간 줄바꿈·띄어쓰기, 뒤에 붙은 ASCII 글자, 코드 없음 → null
  - receiveTrip: 새로 더하기(replaced false), 같은 id는 그 자리에서 바꾸기(true), id 없는 일정에 id 붙이기, 틀린 여행 → null
  - 메시지: 첫 줄 `[루트온] '이름' 일정을 보냈어요.`, 셋째 줄이 링크
- [ ] **Step 2: 실패를 본다.** `npm test` → FAIL(모듈 없음)
- [ ] **Step 3: 만든다.**
- [ ] **Step 4: 통과를 본다.** `npm test` → 모두 pass
- [ ] **Step 5: 커밋**

### Task 2: 보내기 버튼, 링크 화면, [받기] 시트

**Files:**
- Modify: `js/app.js`, `js/ui.js`(아이콘 inbox), `style.css`, `sw.js`, `e2e/smoke.cjs`, `README.md`

**Interfaces:**
- Consumes: Task 1 전부

- [ ] **Step 1: smoke '앱으로 보내기'를 쓴다**(설계의 '확인 · smoke' 전부, 받는 쪽은 새 context로 다른 폰을 흉내 낸다).
- [ ] **Step 2: 실패를 본다.** `ONLY="앱으로 보내기" node e2e/smoke.cjs http://localhost:8123/` → FAIL(버튼 없음)
- [ ] **Step 3: 만든다.**
  - '보내기' 시트: 묶음 글 두 줄과 세 번째 버튼(코드를 미리 만들고, 다 될 때까지 disabled)
  - `parseRoute`: `#/r/<코드>` → `{ name: "receive", code }`
  - 링크 화면, 목록 [받기], 받기 시트(미리보기·[넣기]/[바꾸기]·안내 글)
  - `sw.js` FILES·v6, smoke NEW_FILES, README
- [ ] **Step 4: 통과를 보고 전체를 확인한다.** 같은 smoke → ALL PASS, `npm test`, smoke 전체, `node e2e/sw-update.cjs`
- [ ] **Step 5: 커밋, 푸시, 배포(사용자 승인됨)**
