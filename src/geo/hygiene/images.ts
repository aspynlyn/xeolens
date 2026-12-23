// og:image 가 열리는지 확인한다. 주소는 페이지 내용에서 온 값이라 내부망으로 나가지 않게 막는다.
import { lookup } from "node:dns/promises";
import { BlockList, isIPv6 } from "node:net";
import { fetchText, type Fetched } from "../fetch";
import type { ImageProbe } from "./types";

const TIMEOUT_MS = 45_000;
const MAX_REDIRECTS = 5;

const PRIVATE = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) PRIVATE.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [["::", 128], ["::1", 128], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]] as const)
  PRIVATE.addSubnet(net, bits, "ipv6");

/** 이름을 못 찾으면 false. 이어지는 요청이 연결 실패로 남긴다 */
async function isPrivate(hostname: string): Promise<boolean> {
  const found = await lookup(hostname.replace(/^\[|\]$/g, ""), { all: true }).catch(() => []);
  return found.some((a) => PRIVATE.check(a.address, isIPv6(a.address) ? "ipv6" : "ipv4"));
}

const httpUrl = (raw: string, from?: URL): URL | null => {
  const u = URL.parse(raw, from);
  return u && /^https?:$/.test(u.protocol) ? u : null;
};

/** 내부 주소에 닿으면 null. pause 는 이어지는 요청 앞에서 쉰다 */
async function request(start: URL, base: string, method: "GET" | "HEAD", pause: () => Promise<void>): Promise<Fetched | null> {
  let url = start;
  for (let hop = 0; ; hop++) {
    if (url.origin !== base && (await isPrivate(url.hostname))) return null;
    if (hop > 0) await pause();
    const r = await fetchText(url.href, "image/*", 0, {
      redirect: "manual",
      timeoutMs: TIMEOUT_MS,
      method,
      headers: method === "GET" ? { range: "bytes=0-0" } : undefined,
    });
    const redirected = r.status !== null && r.status >= 300 && r.status < 400 && r.location;
    const next = redirected && hop < MAX_REDIRECTS ? httpUrl(r.location!, url) : null;
    if (!next) return r;
    url = next;
  }
}

export async function probeImage(url: string, base: string, pause: () => Promise<void>): Promise<ImageProbe> {
  const start = httpUrl(url);
  if (!start) return { status: null, contentType: null, judged: true };
  let r = await request(start, base, "HEAD", pause);
  // HEAD 를 받지 않는 서버가 있다.
  if (r && (r.status === null || r.status === 405 || r.status === 501)) {
    await pause();
    r = await request(start, base, "GET", pause);
  }
  if (!r) return { status: null, contentType: null, judged: false };
  return { status: r.status === 206 ? 200 : r.status, contentType: r.contentType, judged: r.status !== 429 };
}
