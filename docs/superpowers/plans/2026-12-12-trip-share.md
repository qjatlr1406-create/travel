# 여행 전체 보내기 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** [보내기]에서 '이 날만'과 '여행 전체'를 골라 보내게 한다.

**Architecture:** `js/share.js`에 순수 함수 `tripShareText(trip, today)`를 둔다. `js/app.js`는 [보내기]가 고르는 시트(`shareChoice`)를 열고, 고른 글을 지금의 보내는 길(`sendText`)로 보낸다.

**Tech Stack:** ES 모듈, node:test, Playwright smoke

**Spec:** docs/superpowers/specs/2026-12-12-trip-share-design.md

## Global Constraints
- 일정 줄 모양은 `dayShareText`와 같아야 한다. 같은 도우미를 쓴다.
- 메모·지도 링크는 넣지 않는다.
- 시트의 버튼은 44px 이상이다. 두 번 눌러도 확대되지 않는다.
- 폰 공유 창은 누른 그 처리 안에서 부른다(기다렸다가 부르지 않는다).

## Review Focus
1. 시트 버튼에서 `navigator.share`를 부르는 것이 사용자 누름 안에서 일어나는가 → smoke의 가짜 공유 창이 글을 받는지로 확인한다.
2. 일정 없는 날에 '이 날만' 버튼이 나오지 않는가 → smoke Day 2

---

### Task 1: 여행 전체 보내기

**Files:**
- Modify: `js/share.js`, `tests/share.test.js`
- Modify: `js/app.js`(날 제목 줄의 [보내기], `shareDay` → `sendText` + `shareChoice`), `style.css`
- Modify: `e2e/smoke.cjs`('카톡 보내기'), `README.md`

**Interfaces:**
- Produces: `tripShareText(trip, today: "YYYY-MM-DD") -> string`

- [ ] **Step 1: 단위 시험을 쓴다.**
  - `tripShareText(trip, "2026-12-12")`가 위 설계의 글과 같다(Day 1·2·3, 안내 여러 줄).
  - 일정 없는 날은 빠진다(안내만 있어도).
  - 메모·http가 들어가지 않는다.
- [ ] **Step 2: 실패를 본다.**
  - `npm test`
  - Expected: FAIL. `tripShareText`가 없다.
- [ ] **Step 3: 만든다.** `tripShareText`를 쓰고, 일정 줄·안내 줄 도우미를 `dayShareText`와 같이 쓴다.
- [ ] **Step 4: 통과를 본다.**
  - `npm test`
  - Expected: 모두 pass
- [ ] **Step 5: smoke를 바꾼다.**
  - [보내기] → 시트 '보내기' → 'Day 1만 · 12월 14일 (월)' / '여행 전체 · Day 1~3'
  - 여행 전체 글을 확인하려고 seed에 Day 3 일정을 하나 더한다.
  - Day 2(빈 날)에는 [보내기]가 있고, 시트에는 '여행 전체'만 있다.
- [ ] **Step 6: 실패를 본다.**
  - `ONLY="카톡 보내기" node e2e/smoke.cjs http://localhost:8123/`
  - Expected: FAIL. 시트가 없다.
- [ ] **Step 7: 만든다.** `shareChoice`, `sendText`, [보내기]가 보이는 규칙, CSS `.share-choices`
- [ ] **Step 8: 통과를 보고 전체를 확인한다.**
  - 같은 smoke → ALL PASS
  - `npm test`
  - smoke 전체 32
- [ ] **Step 9: README를 고치고 커밋한다.**
