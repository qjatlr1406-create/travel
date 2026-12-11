// 꾹 눌러 끌어 옮기기: 일정 카드를 0.4초 누르면 들리고, 끌어서 원하는 자리(또는 위쪽 Day 버튼)에 놓는다.
// 놓을 자리와 저절로 스크롤할 속도는 순수 함수로 빼서 단위 시험한다.

export const HOLD_MS = 400; // 이만큼 누르고 있으면 들린다
export const MOVE_PX = 8; // 들리기 전에 이보다 많이 움직이면 끌기가 아니라 스크롤

/** 놓을 자리: 끄는 카드를 뺀 나머지 카드들의 가운데 높이 중 손가락(y)보다 위에 있는 수 */
export function dropIndex(centers, y) {
  return centers.filter((c) => c < y).length;
}

const MAX_SPEED = 16; // px/프레임

/** 목록의 위·아래 끝 가까이(edge px 안)에서 저절로 스크롤할 속도. 위는 음수, 아래는 양수, 끝에 가까울수록 빠르다 */
export function autoScrollSpeed(y, top, bottom, edge = 60) {
  const speed = (depth) => Math.max(1, Math.round(MAX_SPEED * Math.min(1, depth / edge)));
  if (y < top + edge) return -speed(top + edge - y);
  if (y > bottom - edge) return speed(y - (bottom - edge));
  return 0;
}

// 이 위에서 누르기 시작하면 끌지 않는다([지도]·완료·번호 버튼 등은 원래 하던 일을 한다)
const IGNORE = "a, button, input, label, select, textarea";

/**
 * 목록(ol.timeline)의 카드(.tl-item)를 꾹 눌러 끌어 옮기게 한다. 손가락은 touch 이벤트, 마우스는 pointer 이벤트로 받는다.
 * - scroller: 목록이 스크롤되는 판(.sheet-scroll). 없으면 창이 스크롤된다.
 * - currentDate: 지금 보는 날. 이 날의 Day 버튼 위에서는 놓아도 옮기지 않는다.
 * - onReorder(itemId, toIndex): 이 날 안에서 자리를 바꿨다
 * - onMoveDay(itemId, date): 다른 날의 Day 버튼(.day-pill[data-date]) 위에 놓았다
 * - onCancel(): 그대로 놓았거나 취소됐다(옮겨 둔 빈칸을 되돌리도록 다시 그린다)
 */
export function enableDragSort(list, { scroller = null, currentDate, onReorder, onMoveDay, onCancel }) {
  let press = null; // 누르는 중(아직 들리기 전): { row, x, y, scroll, timer }
  let drag = null; // 들린 뒤: { row, id, from, ghost, x0, y0, x, y, pill, raf }

  const scrollPos = () => (scroller ? scroller.scrollTop : window.scrollY);
  // 저절로 스크롤할 때의 위·아래 끝. 창이 스크롤되면 위에 붙어 있는 머리줄(.topbar) 아래부터 센다
  const bounds = () => {
    if (scroller) {
      const r = scroller.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom };
    }
    const bar = document.querySelector(".topbar");
    return { top: bar ? Math.max(0, bar.getBoundingClientRect().bottom) : 0, bottom: window.innerHeight };
  };
  const rows = () => [...list.querySelectorAll(".tl-item")];

  function startPress(target, x, y) {
    if (press || drag || !(target instanceof Element)) return false;
    const row = target.closest(".tl-item");
    if (!row || !list.contains(row) || target.closest(IGNORE)) return false;
    press = { row, x, y, scroll: scrollPos(), timer: setTimeout(lift, HOLD_MS) };
    return true;
  }
  function endPress() {
    if (!press) return;
    clearTimeout(press.timer);
    press = null;
  }
  // 들리기 전에 많이 움직이면 스크롤이다
  function pressMove(x, y) {
    if (press && Math.hypot(x - press.x, y - press.y) > MOVE_PX) endPress();
  }

  function lift() {
    const { row, x, y, scroll } = press;
    press = null;
    // 그 사이에 화면이 다시 그려졌거나 목록이 스크롤됐으면 들지 않는다
    if (!row.isConnected || Math.abs(scrollPos() - scroll) > 2) return;
    const rect = row.getBoundingClientRect();
    const ghost = row.cloneNode(true);
    ghost.removeAttribute("id");
    ghost.classList.remove("flash");
    ghost.classList.add("drag-ghost");
    ghost.setAttribute("aria-hidden", "true");
    ghost.inert = true;
    Object.assign(ghost.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px` });
    document.body.append(ghost);
    row.classList.add("drag-origin");
    list.classList.add("drag-active");
    navigator.vibrate?.(15);
    drag = { row, id: row.dataset.item, from: rows().indexOf(row), ghost, x0: x, y0: y, x, y, pill: null, raf: 0 };
    window.addEventListener("blur", cancel);
    window.addEventListener("keydown", onKey);
    drag.raf = requestAnimationFrame(tick);
  }

  function moveTo(x, y) {
    drag.x = x;
    drag.y = y;
    drag.ghost.style.transform = `translate(${x - drag.x0}px, ${y - drag.y0}px) scale(1.03)`;
    place();
  }

  /** 손가락 아래가 다른 날의 Day 버튼이면 그 버튼을 강조하고, 아니면 빈칸을 놓을 자리로 옮긴다 */
  function place() {
    const { x, y, row } = drag;
    const pill = document.elementFromPoint(x, y)?.closest(".day-pill[data-date]");
    const target = pill && pill.dataset.date !== currentDate ? pill : null;
    if (target !== drag.pill) {
      drag.pill?.classList.remove("drop-target");
      target?.classList.add("drop-target");
      drag.pill = target;
    }
    if (target) return;
    const others = rows().filter((el) => el !== row);
    const centers = others.map((el) => {
      const r = el.getBoundingClientRect();
      return (r.top + r.bottom) / 2;
    });
    const to = dropIndex(centers, y);
    if (rows().indexOf(row) !== to) list.insertBefore(row, others[to] ?? null);
  }

  /** 끄는 동안 매 프레임: 위·아래 끝 가까이면 저절로 스크롤한다(Day 버튼 위에서는 멈춘다) */
  function tick() {
    if (!drag) return;
    const { top, bottom } = bounds();
    const speed = drag.pill ? 0 : autoScrollSpeed(drag.y, top, bottom);
    if (speed) {
      const before = scrollPos();
      if (scroller) scroller.scrollTop += speed;
      else window.scrollBy(0, speed);
      if (scrollPos() !== before) place();
    }
    drag.raf = requestAnimationFrame(tick);
  }

  /** 들린 상태를 걷는다 */
  function finish() {
    cancelAnimationFrame(drag.raf);
    drag.ghost.remove();
    drag.pill?.classList.remove("drop-target");
    drag.row.classList.remove("drag-origin");
    list.classList.remove("drag-active");
    window.removeEventListener("blur", cancel);
    window.removeEventListener("keydown", onKey);
    drag = null;
  }

  function drop() {
    const { row, id, from, pill } = drag;
    finish();
    if (!list.isConnected) return; // 끄는 사이에 화면이 다시 그려졌다
    if (pill) onMoveDay(id, pill.dataset.date);
    else if (rows().indexOf(row) !== from) onReorder(id, rows().indexOf(row));
    else onCancel();
  }

  function cancel() {
    if (!drag) return;
    finish();
    onCancel();
  }

  function onKey(e) {
    if (e.key === "Escape") cancel();
  }

  // ---- 손가락 ----
  list.addEventListener("touchstart", (e) => {
    if (e.touches.length !== 1) {
      endPress();
      return;
    }
    startPress(e.target, e.touches[0].clientX, e.touches[0].clientY);
  }, { passive: true });
  // 들린 뒤에는 목록이 같이 스크롤되지 않게 막는다(그래서 passive가 아니다)
  list.addEventListener("touchmove", (e) => {
    const t = e.touches[0];
    if (!drag) {
      pressMove(t.clientX, t.clientY);
      return;
    }
    if (!e.cancelable) {
      cancel(); // 브라우저가 이미 스크롤을 시작했다
      return;
    }
    e.preventDefault();
    moveTo(t.clientX, t.clientY);
  }, { passive: false });
  list.addEventListener("touchend", (e) => {
    if (!drag) {
      endPress();
      return;
    }
    e.preventDefault(); // 놓은 손가락이 click(일정 시트 열기)이 되지 않게
    drop();
  });
  list.addEventListener("touchcancel", () => (drag ? cancel() : endPress()));
  // 안드로이드에서 오래 누르면 뜨는 메뉴를 막는다
  list.addEventListener("contextmenu", (e) => {
    if (press || drag) e.preventDefault();
  });

  // ---- 마우스 ----
  const onPointerMove = (e) => {
    if (drag) moveTo(e.clientX, e.clientY);
    else pressMove(e.clientX, e.clientY);
  };
  const onPointerUp = () => {
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    if (!drag) {
      endPress();
      return;
    }
    // 마우스를 놓으면 같은 순간에 click이 온다: 그 한 번만 막는다(일정 시트가 열리지 않게)
    const stop = (e) => {
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("click", stop, { capture: true, once: true });
    setTimeout(() => window.removeEventListener("click", stop, { capture: true }), 0);
    drop();
  };
  list.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    if (!startPress(e.target, e.clientX, e.clientY)) return;
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
  });
}
