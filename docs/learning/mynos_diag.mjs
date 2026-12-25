#!/usr/bin/env node
/**
 * mynos_diag.mjs —— 排查「详情页章节加载失败 HTTP 403」
 *
 * 用与 mynos_selftest.mjs 相同的方式加载根目录 mynos.js，只观察网络行为：
 *   A. 串行请求 details / chapters / recommend（每次 Date.now() 不同）
 *   B. 并发 Promise.all 三连（同一毫秒内 ts 相同，模拟 App 里 loadInfo）
 *   C. 用同一 ts 重放两次同一路径（看服务端是否按 ts 去重）
 * 用法：node docs\learning\mynos_diag.mjs [关键词]
 */
import https from "node:https";
import zlib from "node:zlib";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SOURCE = path.resolve(__dirname, "..", "..", "mynos.js");

const logs = [];
function fetchRaw(method, url, headers, body) {
    return new Promise((resolve, reject) => {
        const u = new URL(url);
        const t0 = Date.now();
        const r = https.request({ hostname: u.hostname, port: u.port || 443, path: u.pathname + u.search, method, headers, timeout: 30000 }, (res) => {
            const ch = [];
            res.on("data", (c) => ch.push(c));
            res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, buf: Buffer.concat(ch), ms: Date.now() - t0 }));
        });
        r.on("error", reject);
        r.on("timeout", () => r.destroy(new Error("timeout")));
        if (body !== undefined && body !== null) r.write(body);
        r.end();
    });
}
const Network = {
    sendRequest: async (method, url, headers, data) => {
        const r = await fetchRaw(method, url, headers, data);
        let buf = r.buf;
        if (String(r.headers["content-encoding"] || "").includes("gzip")) { try { buf = zlib.gunzipSync(buf); } catch (e) {} }
        const info = { url, method, ts: headers.ts, sig: String(headers.sig || "").slice(0, 12), status: r.status, ms: r.ms, xerr: r.headers["x-error-info"] || "", len: buf.length, ct: r.headers["content-type"] || "" };
        logs.push(info);
        console.log("  [net]", JSON.stringify(info));
        return { status: r.status, headers: r.headers, body: buf.toString("utf8") };
    },
};
const Convert = {
    decodeUtf8: (b) => Buffer.from(new Uint8Array(b)).toString("utf8"),
    encodeBase64: (b) => Buffer.from(new Uint8Array(b)).toString("base64"),
    decodeBase64: (s) => { const u = new Uint8Array(Buffer.from(String(s), "base64")); return u.buffer; },
    sha256: (b) => { const d = awaitCrypto.createHash("sha256").update(Buffer.from(new Uint8Array(b))).digest(); return d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength); },
    hmac: (k, d, h) => { const out = awaitCrypto.createHmac(h, Buffer.from(new Uint8Array(k))).update(Buffer.from(new Uint8Array(d))).digest(); return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength); },
    decryptAesEcb: (v, k) => { const key = Buffer.from(new Uint8Array(k)); const d = awaitCrypto.createDecipheriv("aes-" + (key.length * 8) + "-ecb", key, null); d.setAutoPadding(false); const out = Buffer.concat([d.update(Buffer.from(new Uint8Array(v))), d.final()]); return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength); },
};
import * as awaitCrypto from "node:crypto";
const randomInt = (min, max) => Math.floor(min + (max - min) * Math.random());
const src = fs.readFileSync(SOURCE, "utf8");
const factory = new Function("ComicSource", "Comic", "ComicDetails", "Convert", "Network", "randomInt", src + "\n;return MyNows;");
const MyNows = factory(class ComicSource {}, class Comic { constructor(o) { Object.assign(this, o); } }, class ComicDetails { constructor(o) { Object.assign(this, o); } }, Convert, Network, randomInt);
const inst = new MyNows();

const kw = process.argv[2] || "我在精神病院学斩神";
const s = await inst.search.load(kw);
console.log("search:", kw, "->", s.comics.length, s.comics.map(c => c.title + "|" + c.id).join(" ; "));
if (!s.comics.length) process.exit(1);
const id = s.comics[0].id;

const paths = [`/api/comic/details/${id}.bc`, `/api/comic/chapters/${id}.bc`, `/api/recommend/comic/${id}.bc`];
console.log("== A. 串行（每次调用间隔）");
for (const p of paths) {
    try { const d = await inst.apiGet(p); console.log("  OK", p, Array.isArray(d) ? "array" + d.length : typeof d); }
    catch (e) { console.log("  ERR", p, e.message); }
}
console.log("== B. 并发 Promise.all（真实 loadInfo 行为）");
logs.length = 0;
try { const info = await inst.loadInfo(id); console.log("  loadInfo OK chapters=", info.chapters ? info.chapters.get("正文")?.size : null); }
catch (e) { console.log("  loadInfo ERR:", e.message); }
console.log("  本轮 net 状态:", logs.map(l => l.status + "@" + l.ts).join(", "));
console.log("== C. 同 ts 并发两次同路径");
const ts = String(Date.now());
const headers = MyNows.apiHeaders(paths[1], ts);
const r1 = await Network.sendRequest("GET", "https://" + MyNows.HOSTS[0] + paths[1], headers, undefined);
const r2 = await Network.sendRequest("GET", "https://" + MyNows.HOSTS[0] + paths[1], headers, undefined);
console.log("  status:", r1.status, r2.status);
