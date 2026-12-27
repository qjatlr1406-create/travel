// 화면을 만드는 작은 도구들. app.js와 다른 화면 모듈이 함께 쓴다.

/** 작은 DOM 도우미: 문자열 자식은 항상 텍스트로 넣는다(사용자 입력을 HTML로 해석하지 않음) */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === "class") el.className = v;
    else if (k in el && k !== "list") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

// 주소는 빈칸·줄바꿈·영문 밖 글자(한글 등)·" < >에서 끝난다: 영문 자판의 보이는 글자 중 " < >만 뺀 범위
const URL_RE = /https?:\/\/[!#-;=?-~]+/gi;
const TRAILING = ".,;:!?'\"…";
const CLOSERS = { ")": "(", "]": "[", "}": "{" };
const OPENERS = new Set(Object.values(CLOSERS));
const countOf = (s, ch) => s.split(ch).length - 1;

/** 끝까지 닫히지 않는 첫 여는 괄호 앞에서 자른다('abc(예약)'의 '('는 주소가 아니다). 짝이 맞는 '_(city)'는 둔다 */
function cutUnclosed(url) {
  const open = [];
  for (let i = 0; i < url.length; i++) {
    const ch = url[i];
    if (OPENERS.has(ch)) open.push(i);
    else if (CLOSERS[ch] && open.length && url[open.at(-1)] === CLOSERS[ch]) open.pop();
  }
  return open.length ? url.slice(0, open[0]) : url;
}

/** 주소 끝의 문장부호와 짝 없는 괄호를 떼어 낸다(위키 주소의 '_(city)'처럼 짝이 맞으면 둔다) */
function trimUrl(whole) {
  const url = cutUnclosed(whole);
  let end = url.length;
  while (end > 0) {
    const ch = url[end - 1];
    const open = CLOSERS[ch];
    const unbalanced = open && countOf(url.slice(0, end), ch) > countOf(url.slice(0, end), open);
    if (!TRAILING.includes(ch) && !unbalanced) break;
    end -= 1;
  }
  return url.slice(0, end);
}

/** 메모 글을 글자 조각 { text }과 링크 조각 { url }으로 나눈다. http(s)만 링크가 되고, 이웃한 글자 조각은 하나로 합친다 */
export function linkParts(text) {
  const parts = [];
  const addText = (t) => {
    if (!t) return;
    const last = parts.at(-1);
    if (last && "text" in last) last.text += t;
    else parts.push({ text: t });
  };
  let at = 0;
  for (const m of text.matchAll(URL_RE)) {
    const url = trimUrl(m[0]);
    if (/^https?:\/\/$/i.test(url)) continue; // 떼고 나니 '://' 뒤가 비었다: 링크가 아니다
    addText(text.slice(at, m.index));
    parts.push({ url });
    at = m.index + url.length;
  }
  addText(text.slice(at));
  return parts;
}

const SVG_NS = "http://www.w3.org/2000/svg";
const ICONS = {
  back: ["M15 5l-7 7 7 7"],
  pencil: ["M4 20h4L19 9l-4-4L4 16v4z", "M13.5 6.5l4 4"],
  sort: ["M8 4v16M4 8l4-4 4 4M16 20V4M12 16l4 4 4-4"],
  plus: ["M12 5v14M5 12h14"],
  route: ["M4 19a2 2 0 1 0 4 0a2 2 0 1 0-4 0", "M16 5a2 2 0 1 0 4 0a2 2 0 1 0-4 0", "M8 19h6.5a3.5 3.5 0 0 0 0-7h-5a3.5 3.5 0 0 1 0-7H16"],
  up: ["M12 19V5M5 12l7-7 7 7"],
  down: ["M12 5v14M19 12l-7 7-7-7"],
  trash: ["M4 7h16", "M10 11v6M14 11v6", "M6 7l1 13h10l1-13", "M9 7V4h6v3"],
  calendar: ["M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z", "M4 10h16", "M8 3v4M16 3v4"],
  pin: ["M12 21s-6.5-5.7-6.5-11a6.5 6.5 0 0 1 13 0c0 5.3-6.5 11-6.5 11z", "M12 12.5a2.5 2.5 0 1 0 0-5a2.5 2.5 0 1 0 0 5z"],
  plane: ["M12 3c.8 0 1.5.7 1.5 1.5V9l7 4v2l-7-2v4.5l2 1.5v1.5L12 20l-3.5 1v-1.5l2-1.5V13l-7 2v-2l7-4V4.5C10.5 3.7 11.2 3 12 3z"],
  info: ["M12 21a9 9 0 1 0 0-18a9 9 0 1 0 0 18z", "M12 11v5", "M12 8h.01"],
  checklist: ["M11 6h9M11 12h9M11 18h9", "M4 6l1.5 1.5L8 5", "M4 12l1.5 1.5L8 11", "M4 18l1.5 1.5L8 17"],
  clock: ["M12 21a9 9 0 1 0 0-18a9 9 0 1 0 0 18z", "M12 7v5l3 2"],
  download: ["M12 4v11", "M7 10l5 5 5-5", "M5 20h14"],
  chevronLeft: ["M15 6l-6 6 6 6"],
  chevronRight: ["M9 6l6 6-6 6"],
  check: ["M5 12.5l4.5 4.5L19 7.5"],
  people: ["M9 11a3.5 3.5 0 1 0 0-7a3.5 3.5 0 0 0 0 7z", "M2.5 20a6.5 6.5 0 0 1 13 0", "M16 4.4a3.5 3.5 0 0 1 0 6.2", "M18 13.9a6.5 6.5 0 0 1 3.5 6.1"],
  // 하늘 상태(weather.js의 icon)
  "sky-sun": ["M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8z",
    "M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"],
  "sky-partly": ["M13.2 7.2A3.8 3.8 0 0 0 6 9.4", "M9.5 2.6v1.3M3.2 9h1.3M5 4.6l.9.9M14 4.6l-.9.9",
    "M8 20a3.9 3.9 0 1 1 .7-7.7a4.8 4.8 0 0 1 9.1 1.7a3 3 0 0 1-.6 6z"],
  "sky-cloud": ["M7 18.5a4.5 4.5 0 1 1 .8-8.9a5.5 5.5 0 0 1 10.6 1.9a3.5 3.5 0 0 1-.9 7z"],
  "sky-fog": ["M6.5 13.5a4 4 0 1 1 1-7.9a5.2 5.2 0 0 1 10 1.7a3.2 3.2 0 0 1 .5 6.2", "M4.5 17h15M7 20.5h10"],
  "sky-rain": ["M7 15a4.3 4.3 0 1 1 .8-8.5a5.4 5.4 0 0 1 10.5 1.8a3.4 3.4 0 0 1-.8 6.7z", "M8.5 18.5l-1 2.5M13 18.5l-1 2.5M17.5 18.5l-1 2.5"],
  "sky-snow": ["M7 15a4.3 4.3 0 1 1 .8-8.5a5.4 5.4 0 0 1 10.5 1.8a3.4 3.4 0 0 1-.8 6.7z", "M8 18.6h.01M12.5 18.6h.01M17 18.6h.01M10.2 21.4h.01M14.7 21.4h.01"],
  "sky-storm": ["M8.5 15H7a4.3 4.3 0 1 1 .8-8.5a5.4 5.4 0 0 1 10.5 1.8a3.4 3.4 0 0 1-.8 6.7h-1", "M13 11.5l-3 5h4l-2.5 5"],
  // 일정 카테고리(시안 A의 그림): 관광·식사·카페·술·쇼핑·숙소·이동·기타
  "cat-sight": ["M4 8h3l2-3h6l2 3h3v11H4z", "M12 9.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7z"],
  "cat-food": ["M3 11h18", "M5 11a7 7 0 0 0 14 0", "M12 18v3M9 21h6", "M8 3l3 8M15 3l-2 8"],
  "cat-cafe": ["M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z", "M16 10h1.5a2.5 2.5 0 0 1 0 5H16", "M8 3v3M12 3v3"],
  "cat-bar": ["M7 3h10l-1 6a4 4 0 0 1-8 0z", "M12 13v8M8 21h8"],
  "cat-shop": ["M5 8h14l-1 13H6z", "M9 8V6a3 3 0 0 1 6 0v2"],
  "cat-stay": ["M3 6v13", "M3 15h18v4", "M11 15v-4h7a3 3 0 0 1 3 3v1", "M5 11.5a2 2 0 1 0 4 0a2 2 0 1 0-4 0"],
  "cat-transit": ["M7 3h10a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3z", "M4 11h16", "M8 18l-2 3M16 18l2 3",
    "M8.5 14.5h.01M15.5 14.5h.01"],
  "cat-etc": ["M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z", "M12 7.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5z"],
};

/** 선 아이콘. 꾸밈이라 화면 읽기 프로그램에는 숨기고, 이름은 버튼의 aria-label이나 글자가 맡는다 */
export function icon(name, size = 20) {
  const svg = document.createElementNS(SVG_NS, "svg");
  const attrs = {
    width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 2,
    "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true", focusable: "false",
  };
  for (const [k, v] of Object.entries(attrs)) svg.setAttribute(k, String(v));
  for (const d of ICONS[name]) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

/**
 * 아래에서 올라오는 입력 시트: 손잡이 막대, 가운데 제목, 내용, 아래에 붙은 버튼 줄.
 * action(예: 일정 [삭제])은 제목 오른쪽 위에 보이지만, 시트를 열 때 먼저 눌리지 않게 순서는 내용 뒤에 둔다.
 */
/** 화면 아래에 잠깐(2초, 긴 글은 더 길게) 뜨는 알림. 화면을 다시 그려도 남도록 #app 밖(body)에 붙인다 */
export function toast(text, ms = 2000) {
  document.querySelector(".toast")?.remove();
  const el = h("div", { class: "toast", role: "status" });
  document.body.append(el);
  requestAnimationFrame(() => {
    el.textContent = text; // 붙인 뒤에 글자를 넣어야 화면 읽기 프로그램이 읽는다
  });
  setTimeout(() => el.remove(), ms);
}

export function openSheet(title, body, buttons, { action = null, className = "" } = {}) {
  const dialog = h("dialog", { class: className ? `input-sheet ${className}` : "input-sheet" },
    h("form", { method: "dialog", class: "form sheet-form", novalidate: true },
      h("span", { class: "sheet-grip-bar", "aria-hidden": "true" }),
      h("h2", { class: "sheet-title" }, title),
      h("div", { class: "sheet-body" }, body),
      action && h("div", { class: "sheet-action-slot" }, action),
      h("div", { class: "sheet-buttons" }, buttons)));
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

/**
 * 판 바깥(어두운 곳)을 누르면 onOutside를 부른다. 고르기만 하는 판(시간·기간)에 쓴다.
 * 적는 칸이 있는 시트에는 쓰지 않는다(잘못 눌러 적던 것을 잃지 않게).
 * 어두운 곳을 누르면 판(dialog) 자신이 눌린 것으로 오므로 판의 네모 밖인지 본다.
 * 판 안에서 누르기 시작해 바깥에서 뗀 것은 세지 않는다.
 */
export function closeOnOutsideTap(dialog, onOutside) {
  const outside = (e) => {
    if (e.target !== dialog) return false;
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  let pressedOutside = false;
  dialog.addEventListener("pointerdown", (e) => {
    pressedOutside = outside(e);
  });
  dialog.addEventListener("click", (e) => {
    if (pressedOutside && outside(e)) onOutside();
    pressedOutside = false;
  });
}
