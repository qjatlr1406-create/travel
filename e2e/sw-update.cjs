// 새 버전을 올렸을 때 폰에 새 파일이 들어가는지 확인한다.
// GitHub Pages처럼 모든 파일을 "Cache-Control: max-age=600"으로 보내는 서버를 띄우고, 실제 주소처럼 /travel/ 아래에서 연다.
// 사용: node e2e/sw-update.cjs
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { makeSite, serve, edit, bumpCacheVersion, waitActivated } = require("./pages-server.cjs");

(async () => {
  const { dir, appDir } = makeSite("travel");
  const { server, base } = await serve(dir);
  const browser = await chromium.launch();
  try {
    const page = await (await browser.newContext()).newPage();
    await page.goto(`${base}travel/`);
    await page.locator("h1", { hasText: "내 여행" }).waitFor();
    await waitActivated(page);

    // 새 버전 배포: 화면 글자를 바꾸고 CACHE_VERSION을 하나 올린다 (10분 안에)
    edit(path.join(appDir, "js/app.js"), 'h("h1", {}, "내 여행")', 'h("h1", {}, "내 여행 v2")');
    const v = bumpCacheVersion(path.join(appDir, "sw.js"));

    // 폰이 새 버전을 발견하고, 그 버전이 완전히 자리 잡을 때(activated)까지 기다린 뒤 앱을 다시 연다
    const caches = await waitActivated(page, { update: true });
    assert.deepEqual(caches, [`travel-${v}`], "옛 보관함이 남아 있음");
    await page.reload();
    await page.locator("h1").first().waitFor();
    assert.equal(await page.locator("h1").first().innerText(), "내 여행 v2", "새 버전이 폰에 들어가지 않음");
    console.log("PASS 새 버전이 들어감");
  } finally {
    await browser.close();
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error("FAIL", e.message.split("\n").slice(0, 4).join(" | "));
  process.exit(1);
});
