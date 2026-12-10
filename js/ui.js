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

/** 아래에서 올라오는 입력 시트 */
export function openSheet(title, body, buttons) {
  const dialog = h("dialog", { class: "input-sheet" },
    h("form", { method: "dialog", class: "form", novalidate: true },
      h("h2", { class: "sheet-title" }, title),
      body,
      h("div", { class: "sheet-buttons" }, buttons)));
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}
