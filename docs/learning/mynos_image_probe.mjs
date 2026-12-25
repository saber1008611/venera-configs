#!/usr/bin/env node
// 诊断：取一话实时章节图片，按 mynos.js 同一算法生成读者请求头并直连 CDN。
// 仅开发期使用；产物写到 evidence/rankings_0104/windows/image_request_probe.json。
import fs from "node:fs";
import path from "node:path";
import https from "node:https";
import { fileURLToPath } from "node:url";
import { pathToFileURL } from "node:url";
import crypto from "node:crypto";
import zlib from "node:zlib";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, "evidence", "rankings_0104", "windows", "image_request_probe.json");
const client = await import(pathToFileURL("G:/code/cola/rea-work/mynos_client.mjs").href);
const nc = await import(pathToFileURL("G:/code/cola/rea-work/mynos_crypto.mjs").href);
const TID = "fa5826d8a6949e6d953f8508da862cd2";
const APP_ID = "bbfdd89ea64f7ccf31960328bf176aa8";
// 与 mynos.js 的 MyNows.PS 一致：真实手机 200 请求经解密得到的指纹值。
const PS = "319878e4fd6c1871ac48d08f419b2a5d";
let ep = process.argv[2];
let feed = null;
if (ep && /^https?:/i.test(ep)) {
  feed = { directUrl: ep, data: { its: [], images: [], imageBaseUrl: "" } };
} else if (!ep) {
  feed = await client.call("GET", "/api/content/update/page/1.bc");
  const fresh = feed.data.its.find(x => x.lastChapterId);
  if (!fresh) throw new Error("no fresh chapter in update feed");
  ep = fresh.lastChapterId;
  console.error("fresh comic:", fresh.id, fresh.name, "chapter:", ep);
}
let first = null, base = "", rel = "";
let url = feed.directUrl;
if (!url) {
  const response = await client.call("GET", `/api/comic/chapters/image/${ep}.bc`);
  if (response.s !== 1) throw new Error("chapter API failed s=" + response.s);
  const d = response.data;
  first = d.images.slice().sort((a, b) => Number(a.sort) - Number(b.sort))[0];
  base = String(d.imageBaseUrl || "").replace(/\/+$/, "");
  rel = String(first.accessUrl || "");
  url = /^https?:/i.test(rel) ? rel : base + "/" + rel.replace(/^\/+/, "");
}
const pathname = url.replace(/^[a-z]+:\/\/[^/]+/i, "");
const tsNum = Date.now();
const ts = String(tsNum);
const jct = nc.encryptJct(JSON.stringify({ vt: tsNum, lc: 0, wt: 0, at: 0, tid: TID, uid: "", st: String(tsNum - 4000), tk: "", ps: PS }));
const js = nc.nativeGetSign(jct);
const sig = nc.sign2(nc.utf8(encodeURIComponent(pathname) + js + TID + APP_ID + ts));
const headers = {
  jct, js, referer: APP_ID, ts, tid: TID, v: client.VER, vc: client.VC, sig,
  "User-Agent": "okhttp/4.10.0", "Accept-Encoding": "gzip", "Connection": "Keep-Alive", "Cache-Control": "public,max-age=3600",
};
await new Promise((resolve, reject) => {
  const r = https.request(url, { headers, timeout: 30000 }, (res) => {
    const parts = [];
    res.on("data", c => parts.push(c));
    res.on("end", () => {
      const raw = Buffer.concat(parts);
      const body = res.headers["content-encoding"] === "gzip" ? zlib.gunzipSync(raw) : raw;
      const rec = { episode: ep, url, tsNum, headers, nodeStatus: res.statusCode, nodeBytes: body.length, nodeError: res.headers["x-error-info"] || null, nodeMagic: body.subarray(0, 4).toString("hex"), nodeHeaders: res.headers, feedItem: feed?.data?.its?.find(x => x.lastChapterId === ep) };
      fs.writeFileSync(out, JSON.stringify(rec, null, 2), "utf8");
      console.log(JSON.stringify({ out, url, nodeStatus: res.statusCode, nodeBytes: body.length, nodeError: rec.nodeError, nodeMagic: rec.nodeMagic }));
      resolve();
    });
  });
  r.on("timeout", () => r.destroy(new Error("timeout")));
  r.on("error", reject);
  r.end();
});
