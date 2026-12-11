# 루트온 아이콘·이름 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 홈 화면 아이콘을 시안 A '루트'로 바꾸고, 앱 이름을 '루트온'으로, 버전을 v5로 올린다.

**Architecture:** 그림은 `icons/icon.svg` 하나다. PNG 3개는 이미 있는 `scripts/make-icons.cjs`로 찍는다. 이름은 manifest와 index.html의 메타에 있다. 버전은 `sw.js`가 폰에 새 파일을 받게 한다.

**Tech Stack:** SVG, Playwright(아이콘 찍기·smoke), 서비스 워커

**Spec:** docs/superpowers/specs/2026-12-12-routeon-icon-name-design.md

## Global Constraints
- 앱 이름은 정확히 "루트온"이다(`name`, `short_name`, `<title>`, `apple-mobile-web-app-title`).
- 저장 키 `travel-app:v1`과 백업 파일 이름은 바꾸지 않는다.
- 바탕 `#F1E8DA`, 그림 `#2B2A28`, 빨강 `#C0390B` 한 곳, 비행기 동그라미 `#FFFFFF`
- 그림은 가운데 지름 80% 동그라미 안에 둔다(maskable).

## Review Focus
1. 안드로이드가 아이콘을 둥글게 자를 때 점이나 빨간 점이 잘리지 않는가 → smoke가 가운데 80% 밖의 픽셀이 모두 바탕색인지 본다.
2. 예전 파란 PNG가 폰 캐시에 남는가 → v5로 올리고 sw-update로 확인한다.

---

### Task 1: 아이콘·이름·v5

**Files:**
- Modify: `e2e/smoke.cjs`('오프라인' 시나리오, 매니페스트·아이콘 확인)
- Modify: `icons/icon.svg`
- Regenerate: `icons/icon-180.png`, `icons/icon-192.png`, `icons/icon-512.png`
- Modify: `manifest.webmanifest`, `index.html`, `sw.js`, `README.md`

- [ ] **Step 1: 시험을 먼저 바꾼다.** `e2e/smoke.cjs`의 '오프라인'에서 확인한다.
  - `manifest.name`과 `manifest.short_name`이 "루트온"이다.
  - `await page.title()`이 "루트온"이다.
  - `meta[name="apple-mobile-web-app-title"]`의 content가 "루트온"이다.
  - 아이콘마다(180·192·512) 페이지에서 `Image`로 읽어 확인한다.
    - `naturalWidth`와 `naturalHeight`가 이름의 크기와 같다.
    - (2,2) 픽셀이 rgb(241, 232, 218)이다(허용 오차 ±2).
    - 가운데 지름 80% 동그라미 밖의 모든 픽셀이 바탕색(±2)이다.
- [ ] **Step 2: 실패를 본다.**
  - Run: `ONLY="오프라인" node e2e/smoke.cjs http://localhost:8123/`
  - Expected: FAIL. 메시지는 `'여행' !== '루트온'`.
- [ ] **Step 3: 고친다.**
  - `icons/icon.svg`를 시안 A로 바꾸고 `node scripts/make-icons.cjs`를 돌린다.
  - `manifest.webmanifest`, `index.html`의 이름을 "루트온"으로 바꾼다.
  - `sw.js`의 `CACHE_VERSION`을 "v5"로 올린다.
  - README의 앱 이름과 버전 예시(`"v5"` → `"v6"`)를 고친다.
- [ ] **Step 4: 통과를 본다.**
  - Run: `ONLY="오프라인" node e2e/smoke.cjs http://localhost:8123/`
  - Expected: ALL PASS
- [ ] **Step 5: 전체를 확인한다.**
  - `npm test`: 146 pass
  - smoke 전체: ALL PASS 32
  - `node e2e/sw-update.cjs`: "PASS 새 버전이 들어감"
  - PNG 3개를 눈으로 본다.
- [ ] **Step 6: 커밋한다.**
  ```bash
  git add e2e/smoke.cjs icons manifest.webmanifest index.html sw.js README.md
  git commit -m "feat: 홈 화면 아이콘 새로(루트), 앱 이름 루트온, 버전 v5"
  ```
