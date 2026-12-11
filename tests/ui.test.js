import { test } from "node:test";
import assert from "node:assert/strict";
import { linkParts, objectParticle } from "../js/ui.js";

test("linkParts splits http(s) links out of text", () => {
  assert.deepEqual(linkParts("예약 https://a.com/x 확인"), [{ text: "예약 " }, { url: "https://a.com/x" }, { text: " 확인" }]);
  assert.deepEqual(linkParts("그냥 메모"), [{ text: "그냥 메모" }]);
  assert.deepEqual(linkParts(""), []);
});

test("linkParts leaves trailing punctuation and unbalanced closers out of the link", () => {
  assert.deepEqual(linkParts("(https://a.com/b)."), [{ text: "(" }, { url: "https://a.com/b" }, { text: ")." }]);
  assert.deepEqual(linkParts("https://en.wikipedia.org/wiki/Fukuoka_(city)"), [{ url: "https://en.wikipedia.org/wiki/Fukuoka_(city)" }]);
  assert.deepEqual(linkParts("https://a.com, https://b.com!"), [{ url: "https://a.com" }, { text: ", " }, { url: "https://b.com" }, { text: "!" }]);
  assert.deepEqual(linkParts("[https://a.com/x?] 'https://b.com'"),
    [{ text: "[" }, { url: "https://a.com/x" }, { text: "?] '" }, { url: "https://b.com" }, { text: "'" }]);
});

test("linkParts ends a link at Korean text glued to it", () => {
  assert.deepEqual(linkParts("https://naver.me/abc에서 예약"), [{ url: "https://naver.me/abc" }, { text: "에서 예약" }]);
});

test("linkParts ends a link before an opening bracket that never closes (a note glued in brackets)", () => {
  assert.deepEqual(linkParts("https://naver.me/abc(예약)"), [{ url: "https://naver.me/abc" }, { text: "(예약)" }]);
  assert.deepEqual(linkParts("https://naver.me/abc(3시 예약)"), [{ url: "https://naver.me/abc" }, { text: "(3시 예약)" }]);
  assert.deepEqual(linkParts("https://booking.com/h/xyz(2박)"), [{ url: "https://booking.com/h/xyz" }, { text: "(2박)" }]);
  assert.deepEqual(linkParts("https://a.com/x[1번]"), [{ url: "https://a.com/x" }, { text: "[1번]" }]);
  assert.deepEqual(linkParts("https://a.com/x.(예약)"), [{ url: "https://a.com/x" }, { text: ".(예약)" }]);
  // 짝이 맞는 괄호는 주소에 남는다
  assert.deepEqual(linkParts("https://en.wikipedia.org/wiki/Fukuoka_(city)(위키)"),
    [{ url: "https://en.wikipedia.org/wiki/Fukuoka_(city)" }, { text: "(위키)" }]);
  // 떼고 나니 '://' 뒤가 비면 링크가 아니다
  assert.deepEqual(linkParts("https://(예약)"), [{ text: "https://(예약)" }]);
});

test("linkParts ends a link at quotes, angle brackets and line breaks", () => {
  assert.deepEqual(linkParts('<https://a.com/x> "https://b.com"'),
    [{ text: "<" }, { url: "https://a.com/x" }, { text: '> "' }, { url: "https://b.com" }, { text: '"' }]);
  assert.deepEqual(linkParts("호텔\nhttps://a.com\n체크인 3시"), [{ text: "호텔\n" }, { url: "https://a.com" }, { text: "\n체크인 3시" }]);
});

test("linkParts never links other schemes or a bare https://", () => {
  assert.deepEqual(linkParts("javascript:alert(1)"), [{ text: "javascript:alert(1)" }]);
  assert.deepEqual(linkParts("https:// 뒤가 비었음"), [{ text: "https:// 뒤가 비었음" }]);
  assert.deepEqual(linkParts("주소: https://."), [{ text: "주소: https://." }]);
  assert.deepEqual(linkParts("HTTPS://A.COM"), [{ url: "HTTPS://A.COM" }]);
});

test("objectParticle picks 을 after a final consonant, 를 after a vowel, and 을(를) when it cannot tell", () => {
  assert.equal(objectParticle("후쿠오카 여행"), "을");
  assert.equal(objectParticle("제주도"), "를");
  assert.equal(objectParticle("강릉 "), "을");
  assert.equal(objectParticle("Tokyo 2027"), "을(를)");
  assert.equal(objectParticle(""), "을(를)");
});
