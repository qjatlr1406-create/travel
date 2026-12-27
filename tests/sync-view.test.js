// '같이 보기' 화면의 글: 지금 형편과 알림. 화면 자체는 e2e/smoke.cjs의 '같이 보기'가 본다
import { test } from "node:test";
import assert from "node:assert/strict";
import { statusText, newsText } from "../js/sync/view.js";

test("the status line says what is going on in plain words", () => {
  const text = (kind, others = true) => statusText({ kind, others });
  assert.equal(text("ok"), "다른 폰과 연결됐어요");
  assert.equal(text("ok", false), "아직 연결한 폰이 없어요");
  assert.equal(text("busy"), "맞추는 중…");
  assert.equal(text("offline"), "인터넷이 연결되면 맞춰요");
  assert.equal(text("error"), "지금은 맞출 수 없어요. 여행은 이 폰에 그대로 있어요");
  assert.equal(text("update"), "루트온을 완전히 닫았다가 다시 열어 새 버전을 받아 주세요");
});

test("news names the trip, or counts them when there are several", () => {
  const added = (name) => ({ kind: "added", name });
  assert.equal(newsText([added("오사카")]), "'오사카' 여행을 같이 보게 됐어요");
  assert.equal(newsText([added("오사카"), added("강릉"), added("제주")]), "여행 3개를 같이 보게 됐어요");
  assert.equal(newsText([{ kind: "removed", name: "오사카" }]), "같이 보던 '오사카' 여행이 없어졌어요");
  assert.equal(newsText([{ kind: "removed", name: "오사카" }, { kind: "removed", name: "강릉" }]), "같이 보던 여행 2개가 없어졌어요");
  assert.equal(newsText([{ kind: "kept", name: "오사카" }]), "'오사카' 여행은 이제 이 폰에만 있어요");
  assert.equal(newsText([{ kind: "kept", name: "오사카" }, { kind: "kept", name: "강릉" }]), "여행 2개는 이제 이 폰에만 있어요");
});

test("news of different kinds is told together, what disappeared first", () => {
  assert.equal(newsText([{ kind: "added", name: "오사카" }, { kind: "removed", name: "강릉" }]),
    "같이 보던 '강릉' 여행이 없어졌어요. '오사카' 여행을 같이 보게 됐어요");
});
