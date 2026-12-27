// 여행 하나를 링크에 담아 다른 폰의 루트온으로 보내고(보내기), 받은 글에서 다시 꺼낸다(받기). 서버 없이 글자로만 오간다.
// 코드는 '<형식>.<길이>.<내용>'이다.
// - 형식 1: 여행 JSON을 deflate-raw로 줄인 것. 형식 0: 줄이는 기능이 없는 폰에서 줄이지 않은 것.
// - 내용은 base64url. 길이로 카톡 등이 잘랐는지 알아보고, 뒤에 붙은 글자는 길이만큼만 읽는다.
// 일정·체크리스트 번호는 빼고 보낸다(받는 폰이 새로 붙인다). 여행 번호는 보낸다: 같은 여행인지 이것으로 안다.

export const RECEIVE_ROUTE = "#/r/";
const MAX_CODE = 200_000; // 코드 글자 수
const MAX_JSON = 2 * 1024 * 1024; // 풀어낸 내용(바이트)

/** kind: cut(잘림), bad(망가짐), newer(보낸 앱이 더 새 버전), old(이 폰이 풀 줄 모름) */
export class TransferError extends Error {
  constructor(kind) {
    super(kind);
    this.name = "TransferError";
    this.kind = kind;
  }
}

export function toBase64url(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64url(text) {
  const s = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

/** 스트림을 끝까지 읽는다. limit을 넘으면 멈추고 망가진 것으로 본다(아주 크게 풀리는 코드 막기) */
async function readAll(stream, limit = Infinity) {
  const reader = stream.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      reader.cancel().catch(() => {});
      throw new TransferError("bad");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

const through = (bytes, transform) => new Blob([bytes]).stream().pipeThrough(transform);

export async function encodeTrip(trip, { compress = true } = {}) {
  const slim = structuredClone(trip);
  for (const day of Object.values(slim.days)) for (const item of day.items) delete item.id;
  for (const check of slim.checklist ?? []) delete check.id;
  const json = new TextEncoder().encode(JSON.stringify(slim));
  const pack = compress && typeof globalThis.CompressionStream === "function";
  const payload = toBase64url(pack ? await readAll(through(json, new CompressionStream("deflate-raw"))) : json);
  return `${pack ? 1 : 0}.${payload.length}.${payload}`;
}

/** 코드를 여행(검사 전의 날것)으로 푼다. 안 되면 TransferError */
export async function decodeCode(code) {
  const m = /^(\d+)\.(\d+)\.([A-Za-z0-9_-]*)$/.exec(typeof code === "string" ? code : "");
  if (!m) throw new TransferError("bad");
  const [, form, n, payload] = m;
  if (form !== "0" && form !== "1") throw new TransferError("newer");
  const length = Number(n);
  if (length > MAX_CODE) throw new TransferError("bad");
  if (payload.length < length) throw new TransferError("cut");
  if (form === "1" && typeof globalThis.DecompressionStream !== "function") throw new TransferError("old");
  let data;
  try {
    const bytes = fromBase64url(payload.slice(0, length));
    const json = form === "1" ? await readAll(through(bytes, new DecompressionStream("deflate-raw")), MAX_JSON) : bytes;
    data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(json));
  } catch (e) {
    throw e instanceof TransferError ? e : new TransferError("bad");
  }
  if (data === null || typeof data !== "object" || Array.isArray(data)) throw new TransferError("bad");
  return data;
}

/** 붙여 넣은 글(메시지 전체, 링크, 주소 줄) 어디에 있든 '#/r/' 뒤의 코드를 찾는다. 코드 안의 줄바꿈·띄어쓰기는 무시한다 */
export function findCode(text) {
  const at = typeof text === "string" ? text.indexOf(RECEIVE_ROUTE) : -1;
  if (at < 0) return null;
  const m = /^(\d+)\.(\d+)\.([A-Za-z0-9_-]*)/.exec(text.slice(at + RECEIVE_ROUTE.length).replace(/\s+/g, ""));
  if (!m) return null;
  const [, form, n, payload] = m;
  return `${form}.${n}.${payload.slice(0, Number(n))}`;
}

/** base는 앱 주소(예: https://…/travel/) */
export const transferLink = (base, code) => `${base}${RECEIVE_ROUTE}${code}`;

/** 카톡에 가는 글: 앞 두 줄은 짧게 둬서 카톡이 긴 글을 접어도 보이게 하고, 링크는 맨 끝에 둔다 */
export function transferMessage(trip, link) {
  return [
    `[루트온] '${trip.name}' 일정을 보냈어요.`,
    "받는 법: 링크를 눌러 안내를 따라 주세요. 링크가 접혀 있으면 [전체보기]를 먼저 눌러요.",
    link,
  ].join("\n");
}
