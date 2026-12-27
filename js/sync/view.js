// '같이 보기' 화면의 글과 조각들. 누르면 무엇을 할지(연결, 끊기, 지우기)는 app.js가 정해서 넘긴다.
import { h, icon, openSheet } from "../ui.js";

// ---- 글 ----
const STATUS = {
  busy: "맞추는 중…",
  offline: "인터넷이 연결되면 맞춰요",
  error: "지금은 맞출 수 없어요. 여행은 이 폰에 그대로 있어요",
  update: "루트온을 완전히 닫았다가 다시 열어 새 버전을 받아 주세요",
};

/** 지금 형편(client.js의 status) */
export const statusText = ({ kind, others }) => STATUS[kind] ?? (others ? "다른 폰과 연결됐어요" : "아직 연결한 폰이 없어요");

// 종류마다 [하나일 때, 여럿일 때]. 없어진 것을 먼저 알린다
const NEWS = {
  removed: [(name) => `같이 보던 '${name}' 여행이 없어졌어요`, (n) => `같이 보던 여행 ${n}개가 없어졌어요`],
  kept: [(name) => `'${name}' 여행은 이제 이 폰에만 있어요`, (n) => `여행 ${n}개는 이제 이 폰에만 있어요`],
  added: [(name) => `'${name}' 여행을 같이 보게 됐어요`, (n) => `여행 ${n}개를 같이 보게 됐어요`],
};

/** 다른 폰이 켜거나 끈 여행을 알리는 글 */
export function newsText(list) {
  return Object.entries(NEWS).flatMap(([kind, [one, many]]) => {
    const names = list.filter((n) => n.kind === kind).map((n) => n.name);
    return names.length ? [names.length === 1 ? one(names[0]) : many(names.length)] : [];
  }).join(". ");
}

// ---- 목록 ----
/** 연결 전, 목록 맨 아래: 연결 화면으로 가는 줄 */
export const syncRow = () => h("a", { class: "sync-row", href: "#/sync" },
  icon("people", 20), h("span", { class: "sync-row-text" }, "다른 폰과 같이 보기"), icon("chevronRight", 18));

const status = (now) => [icon("people", 16), h("span", { class: "sync-text" }, statusText(now))];

/** 연결 뒤, 제목 바로 아래: 지금 형편. 누르면 연결 화면 */
export const syncLine = (now) => h("a", { class: "sync-line", href: "#/sync" }, status(now), icon("chevronRight", 16));

/** 화면을 다시 그리지 않고 형편만 바꿔 적는다 */
export function showStatusIn(root, now) {
  for (const el of root.querySelectorAll(".sync-text")) el.textContent = statusText(now);
  for (const el of root.querySelectorAll(".sync-paste")) el.hidden = !alone(now);
}

/** 큰 카드 띠의 오른쪽 위 알약 */
export const sharedBadge = () => h("span", { class: "hero-badge hero-shared" }, icon("people", 14), "같이 보기");

// ---- 연결 화면 ----
const sendButton = (onSend, kind) => h("button", { class: `btn ${kind}`, type: "button", onClick: onSend }, "연결 링크 보내기");
const pasteButton = (onPaste) => h("button", { class: "btn btn-secondary", type: "button", onClick: onPaste }, "받은 링크 넣기");
/** 방에 이 폰뿐인 것을 알고 있다: 둘 다 링크를 만들어 버렸으면 아직 상대의 링크로 옮겨 갈 수 있다 */
const alone = ({ kind, others }) => kind === "ok" && !others;

export const introParts = ({ onSend, onPaste }) => [
  h("p", { class: "sync-lead" }, "고른 여행을 두 폰에서 같이 보고 같이 고칠 수 있어요."),
  h("ol", { class: "receive-steps" },
    h("li", {}, "한 폰에서 [연결 링크 보내기]로 상대에게 링크를 보내요."),
    h("li", {}, "상대는 이 화면에서 [받은 링크 넣기]를 눌러 연결해요."),
    h("li", {}, "여행 설정에서 [같이 보기]를 켠 여행만 상대 폰에도 보여요.")),
  sendButton(onSend, "btn-primary"),
  pasteButton(onPaste),
  h("p", { class: "hint" }, "링크가 있으면 누구나 같이 보는 여행을 보고 고칠 수 있어요. 같이 볼 사람에게만 보내세요."),
];

export const connectedParts = ({ now, trips, onSend, onPaste, onLeave }) => [
  h("p", { class: "sync-state" }, status(now)),
  h("h2", { class: "receive-title" }, "같이 보는 여행"),
  trips.length > 0
    ? h("ul", { class: "sync-trips" }, trips.map((t) => h("li", {},
      h("a", { href: `#/trip/${t.id}` }, h("span", { class: "trip-name" }, t.name), icon("chevronRight", 18)))))
    : h("p", { class: "sync-none" }, "아직 없어요. 여행을 열고 오른쪽 위 [설정]에서 [같이 보기]를 고르면 상대 폰에도 보여요."),
  sendButton(onSend, "btn-secondary"),
  h("p", { class: "hint" },
    "상대가 이 링크를 누르고 안내를 따라 하면 연결돼요. 폰을 바꿨거나 더 연결할 때도 이 링크를 보내면 돼요. 같이 볼 사람에게만 보내세요."),
  h("div", { class: "sync-paste", hidden: !alone(now) }, pasteButton(onPaste)),
  h("button", { class: "btn btn-danger", type: "button", onClick: onLeave }, "연결 끊기"),
];

/** 연결 링크를 붙여 넣거나 눌렀을 때 보이는 카드 */
export const joinCard = () => h("div", { class: "receive-card" },
  h("span", { class: "trip-name" }, "다른 폰과 같이 보기"),
  h("span", { class: "receive-sub" }, "같이 보는 여행이 이 폰에도 나타나요. 이 폰에만 있는 여행은 상대에게 보이지 않아요."));

// ---- 여행 설정 ----
/** 새 여행·여행 설정의 칸(input[name=share]의 값은 on이나 off) */
export function shareField(on) {
  const choice = (value, label) => h("label", { class: "seg" },
    h("input", { type: "radio", name: "share", value, checked: (value === "on") === on }), h("span", {}, label));
  return h("fieldset", { class: "field share-field" }, h("legend", {}, "같이 보기"),
    h("div", { class: "segmented" }, choice("off", "이 폰에서만"), choice("on", "같이 보기")),
    h("p", { class: "hint" }, "같이 보기를 켜면 연결한 폰에도 이 여행이 보이고, 누가 고치든 똑같이 바뀌어요."));
}

/** 같이 보는 여행을 지울 때: 이 폰에서만 지울지, 연결된 폰 모두에서 지울지 고른다 */
export function deleteChoice(name, { onHide, onEnd }) {
  const choice = (label, className, act) => h("button", {
    class: `btn btn-secondary ${className}`, type: "button",
    onClick: () => {
      dialog.close();
      act();
    },
  }, label);
  const dialog = openSheet("여행 삭제", [
    h("p", { class: "sync-lead" }, `'${name}' 여행을 지울까요? 일정도 모두 지워져요.`),
    h("div", { class: "delete-choices" },
      choice("이 폰에서만 지우기", "", onHide),
      h("p", { class: "hint" }, "다른 폰에는 남아요"),
      choice("두 폰에서 모두 지우기", "danger", onEnd)),
  ], [
    h("button", { class: "btn btn-secondary", type: "button", onClick: () => dialog.close() }, "취소"),
  ]);
}
