// 같이 보는 여행을 암호로 잠그고 여는 일, 그리고 두 폰을 잇는 연결 링크.
// 비밀값(16바이트)은 링크와 연결한 폰에만 있다. 여기서 저장소의 방 번호와 여는 열쇠를 따로 만든다.
// 그래서 저장소에는 방 번호와 잠근 글자만 가고, 방 번호를 알아도 내용은 못 연다.
import { toBase64url, fromBase64url } from "../transfer.js";
import { normalizeTrip } from "../store.js";

const randomText = (bytes) => toBase64url(crypto.getRandomValues(new Uint8Array(bytes)));
export const newSecret = () => randomText(16);
export const newPhone = () => randomText(12);
/** 쓸 때마다 새로 붙이는 번호. 앞에 폰 번호를 둬서 어느 폰이 쓴 것인지 안다 */
export const newRev = (phone) => `${phone}.${randomText(12)}`;

// 잠근 글의 형식 번호. 여행의 모양을 옛 버전이 읽으면 안 되게 바꿀 때 올린다(옛 버전은 모르는 형식을 덮어쓰지 않는다)
const FORMAT = "1.";
const IV_BYTES = 12;
const utf8 = (text) => new TextEncoder().encode(text);

export async function openRoom(secret) {
  const source = await crypto.subtle.importKey("raw", fromBase64url(secret), "HKDF", false, ["deriveBits", "deriveKey"]);
  const derive = (use) => ({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: utf8(`routeon ${use} 1`) });
  const roomBytes = new Uint8Array(await crypto.subtle.deriveBits(derive("room"), source, 128));
  const key = await crypto.subtle.deriveKey(derive("key"), source, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  // 여행 번호를 함께 묶어서, 다른 여행 자리에 옮겨 놓은 글은 열리지 않게 한다
  const lock = (iv, tripId) => ({ name: "AES-GCM", iv, additionalData: utf8(tripId) });

  return {
    room: Array.from(roomBytes, (b) => b.toString(16).padStart(2, "0")).join(""),

    async seal(tripId, trip) {
      const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
      const locked = new Uint8Array(await crypto.subtle.encrypt(lock(iv, tripId), key, utf8(JSON.stringify(trip))));
      const all = new Uint8Array(IV_BYTES + locked.length);
      all.set(iv);
      all.set(locked, IV_BYTES);
      return FORMAT + toBase64url(all);
    },

    /** 여행을 꺼낸다. 모르는 형식이거나, 열쇠가 다르거나, 이 버전이 아는 여행 모양이 아니면 null */
    async open(tripId, body) {
      try {
        if (!body.startsWith(FORMAT)) return null;
        const all = fromBase64url(body.slice(FORMAT.length));
        const json = await crypto.subtle.decrypt(lock(all.slice(0, IV_BYTES), tripId), key, all.slice(IV_BYTES));
        const trip = normalizeTrip(JSON.parse(new TextDecoder().decode(json)));
        return trip?.id === tripId ? trip : null;
      } catch {
        return null;
      }
    },
  };
}

// ---- 연결 링크 ----
export const JOIN_ROUTE = "#/j/";
const SECRET_LENGTH = 22;

/** base는 앱 주소(예: https://…/travel/) */
export const joinLink = (base, secret) => `${base}${JOIN_ROUTE}1.${secret}`;

export function joinMessage(link) {
  return [
    "[루트온] 여행을 같이 보려면 이 링크로 폰을 연결해 주세요.",
    "연결하는 법: 링크를 눌러 안내를 따라 주세요. 다른 사람에게는 보내지 마세요.",
    link,
  ].join("\n");
}

/** 글(메시지, 링크, 주소) 어디에 있든 연결 링크의 비밀값을 찾는다: { secret } | { error: cut·bad·newer } | null(연결 링크가 아님) */
export function findJoin(text) {
  const at = typeof text === "string" ? text.indexOf(JOIN_ROUTE) : -1;
  if (at < 0) return null;
  const [, form, secret] = /^(?:(\d+)\.([A-Za-z0-9_-]*))?/.exec(text.slice(at + JOIN_ROUTE.length));
  if (form === undefined) return { error: "cut" };
  if (form !== "1") return { error: "newer" };
  if (secret.length !== SECRET_LENGTH) return { error: secret.length < SECRET_LENGTH ? "cut" : "bad" };
  return { secret };
}
