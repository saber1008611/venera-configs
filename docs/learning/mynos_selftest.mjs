#!/usr/bin/env node
/**
 * mynos_selftest.mjs —— 「喵诺斯漫画」源离线向量 + 真接口自检
 *
 * 用法（在 G:\code\venera\venera-configs 下）：
 *   node docs\learning\mynos_selftest.mjs
 *
 * 它做什么：
 *   1. 用 Node 侧 shim 实现 Venera 源运行时的 Convert / Network / Comic / ComicDetails / randomInt，
 *      把根目录 mynos.js 当普通脚本加载（class MyNows 原样执行）。
 *   2. 离线向量：纯 JS 的 sign1 / sign2 / nativeGetSign / md5 与运行时抓包核对过的值逐位比较；
 *      JCT 随机加密后用独立实现（rea-work/mynos_crypto.mjs，如存在）解密回原文。
 *   3. 真接口：搜索、推荐/书库/更新三个发现页（含筛选）、详情、章节列表、章节图片（下载 + AES 解密）、封面。
 *
 * 注意：这是开发期自检工具，不属于源文件；源本身只用 Venera 运行时 API。
 */
import crypto from "node:crypto";
import https from "node:https";
import zlib from "node:zlib";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(__dirname, "..", "..");
const SOURCE = path.join(REPO, "mynos.js");

// ---------------- Node 侧运行时垫片 ----------------
class ComicSource {}
class Comic { constructor(o) { Object.assign(this, o); } }
class ComicDetails { constructor(o) { Object.assign(this, o); } }
// 严格模拟真实桥接（venera/_deps_plus/flutter_qjs wrapper.dart）：
//   Dart -> JS：Uint8List 变 ArrayBuffer；JS -> Dart：只有 ArrayBuffer 变 Uint8List，
//   Uint8Array 会变成普通对象 {0:..,1:..}。所以这里要求每个字节入参都是 ArrayBuffer，
//   字节返回值也一律返回 ArrayBuffer。
let convertCalls = 0;
const toU8 = (x, fn) => {
    if (!(x instanceof ArrayBuffer)) throw new TypeError("Convert." + fn + ": 入参不是 ArrayBuffer（真实引擎会得到普通对象）");
    convertCalls++;
    return new Uint8Array(x);
};
const toAB = (u8) => u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);

function fetchRaw(method, url, headers, body) {
    return new Promise((resolve, reject) => {
        const u = new URL(url);
        const r = https.request({ hostname: u.hostname, port: u.port || 443, path: u.pathname + u.search, method, headers, timeout: 30000 }, (res) => {
            const ch = [];
            res.on("data", (c) => ch.push(c));
            res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, buf: Buffer.concat(ch) }));
        });
        r.on("error", reject);
        r.on("timeout", () => r.destroy(new Error("timeout")));
        if (body !== undefined && body !== null) r.write(body);
        r.end();
    });
}

const Convert = {
    encodeUtf8: (s) => toAB(new Uint8Array(Buffer.from(String(s), "utf8"))),
    decodeUtf8: (b) => Buffer.from(toU8(b, "decodeUtf8")).toString("utf8"),
    encodeBase64: (b) => Buffer.from(toU8(b, "encodeBase64")).toString("base64"),
    decodeBase64: (s) => toAB(new Uint8Array(Buffer.from(String(s), "base64"))),
    md5: (b) => toAB(new Uint8Array(crypto.createHash("md5").update(Buffer.from(toU8(b, "md5"))).digest())),
    sha256: (b) => toAB(new Uint8Array(crypto.createHash("sha256").update(Buffer.from(toU8(b, "sha256"))).digest())),
    hmac: (k, d, h) => toAB(new Uint8Array(crypto.createHmac(h, Buffer.from(toU8(k, "hmac.key"))).update(Buffer.from(toU8(d, "hmac.data"))).digest())),
    // 与 VeneraX 的 ECBBlockCipher 一致：不去 PKCS7 填充，由源自己 strip
    decryptAesEcb: (v, k) => {
        const key = Buffer.from(toU8(k, "decryptAesEcb.key"));
        const d = crypto.createDecipheriv("aes-" + (key.length * 8) + "-ecb", key, null);
        d.setAutoPadding(false);
        return toAB(new Uint8Array(Buffer.concat([d.update(Buffer.from(toU8(v, "decryptAesEcb.value"))), d.final()])));
    },
};

const Network = {
    sendRequest: async (method, url, headers, data) => {
        const r = await fetchRaw(method, url, headers, data);
        let buf = r.buf;
        if (String(r.headers["content-encoding"] || "").includes("gzip")) buf = zlib.gunzipSync(buf);
        return { status: r.status, headers: r.headers, body: buf.toString("utf8") };
    },
};
const randomInt = (min, max) => Math.floor(min + (max - min) * Math.random());

const src = fs.readFileSync(SOURCE, "utf8");
const factory = new Function("ComicSource", "Comic", "ComicDetails", "Convert", "Network", "randomInt", src + "\n;return MyNows;");
const MyNows = factory(ComicSource, Comic, ComicDetails, Convert, Network, randomInt);
const inst = new MyNows();

let pass = 0, fail = 0;
function ok(name, cond, extra) {
    if (cond) { pass++; console.log("  PASS " + name + (extra ? " — " + extra : "")); }
    else { fail++; console.log("  FAIL " + name + (extra ? " — " + extra : "")); }
}

// ---------------- 1. 离线向量 ----------------
console.log("== 1. 离线向量（与运行时抓包核对过的值比较）");
const VECTORS = { md5_abc: "900150983cd24fb0d6963f7d28e17f72" };
ok("md5('abc')", MyNows.hex(MyNows.md5(MyNows.utf8("abc"))) === VECTORS.md5_abc);
const s1 = MyNows.sign1("abc");
const s2 = MyNows.sign2("abc");
console.log("  sign1('abc') =", s1);
console.log("  sign2('abc') =", s2);

try {
    const cr = await import(pathToFileURL("G:/code/cola/rea-work/mynos_crypto.mjs").href);
    ok("sign1('abc') == mynos_crypto", s1 === cr.sign1("abc"));
    ok("sign2('abc') == mynos_crypto", MyNows.sign2("abc") === cr.sign2("abc"));
    for (const s of ["abc", "", "hello-world", "/api/content/item/home/nansheng/1.bc?x=1&y=中文"]) {
        ok("nativeGetSign(" + JSON.stringify(s) + ")", MyNows.nativeGetSign(s) === cr.nativeGetSign(s));
    }
    const plain = JSON.stringify({ vt: 1798000000000, lc: 0, wt: 0, at: 0, tid: "t", uid: "", st: "1797999996000", tk: "", ps: "p", note: "中文/测试" });
    const jct = inst.constructor.encryptJct(plain);
    const dec = cr.decryptJct(jct);
    ok("encryptJct 随机 -> 独立实现 decryptJct -> 原文", Buffer.from(dec).toString("utf8") === plain, "jct.length=" + jct.length);
} catch (e) {
    console.log("  SKIP mynos_crypto 交叉验证（不可用）:", e.message);
}

// ---------------- 2. 真接口 ----------------
console.log("== 2. 真接口");
console.log("source:", inst.name, inst.key, inst.version, inst.explore.map(e => e.title).join("/"));

async function step(name, fn) {
    try {
        const extra = await fn();
        ok(name, true, extra);
    } catch (e) {
        ok(name, false, e && e.stack ? e.stack.split("\n").slice(0, 3).join(" | ") : String(e));
    }
}

await step("search 一人之下", async () => {
    const r = await inst.search.load("一人之下", 1, [], {});
    if (!r.comics.length || r.comics.length > 10) throw new Error("unexpected count " + r.comics.length);
    return "count=" + r.comics.length + " first=" + r.comics[0].title + " id=" + r.comics[0].id;
});

await step("推荐-男生 p1", async () => {
    const r = await inst.explore[0].load(1, [], { "频道": "nansheng" });
    if (r.comics.length !== 15 || r.maxPage < 2) throw new Error("len=" + r.comics.length + " maxPage=" + r.maxPage);
    return "len=15 maxPage=" + r.maxPage + " first=" + r.comics[0].title;
});
await step("推荐-耽美 p1 (options 回退)", async () => {
    const r = await inst.explore[0].load(1, ["danmei"], {});
    if (!r.comics.length) throw new Error("empty");
    return "len=" + r.comics.length + " maxPage=" + r.maxPage + " first=" + r.comics[0].title;
});
await step("推荐-韩漫 p1", async () => {
    const r = await inst.explore[0].load(1, [], { "频道": "hanman" });
    if (!r.comics.length) throw new Error("empty");
    return "len=" + r.comics.length + " first=" + r.comics[0].title;
});

const lib = async (f, page) => inst.explore[1].load(page || 1, [], f);
await step("书库-默认(update/all)", async () => {
    const r = await lib({ "排序": "update", "分类": "all", "标签": "all", "地区": "all", "状态": "all" });
    if (r.comics.length !== 15) throw new Error("len=" + r.comics.length);
    return "len=15 maxPage=" + r.maxPage;
});
await step("书库-分类=恋爱(e0b74897)", async () => {
    const r = await lib({ "排序": "debut", "分类": "e0b74897", "标签": "all", "地区": "all", "状态": "all" });
    if (!r.comics.length) throw new Error("empty");
    return "len=" + r.comics.length + " sample=" + r.comics[0].title + " tags=" + JSON.stringify(r.comics[0].tags);
});
await step("书库-标签=恋爱(e0b74897)", async () => {
    const r = await lib({ "排序": "score", "分类": "all", "标签": "e0b74897", "地区": "all", "状态": "all" });
    if (!r.comics.length) throw new Error("empty");
    return "len=" + r.comics.length + " sample=" + r.comics[0].title + " tags=" + JSON.stringify(r.comics[0].tags);
});
await step("书库-地区=cn 状态=finished", async () => {
    const r = await lib({ "排序": "update", "分类": "all", "标签": "all", "地区": "cn", "状态": "finished" });
    if (!r.comics.length) throw new Error("empty");
    return "len=" + r.comics.length + " sample=" + r.comics[0].title;
});
await step("书库-地区=jp 状态=serialize 分类=热血(33137433)", async () => {
    const r = await lib({ "排序": "score", "分类": "33137433", "标签": "all", "地区": "jp", "状态": "serialize" });
    return "len=" + r.comics.length + (r.comics[0] ? " sample=" + r.comics[0].title + " tags=" + JSON.stringify(r.comics[0].tags) : "");
});
await step("书库-p2(update/all)", async () => {
    const r = await lib({ "排序": "update", "分类": "all", "标签": "all", "地区": "all", "状态": "all" }, 2);
    if (r.comics.length !== 15) throw new Error("len=" + r.comics.length);
    return "len=15 maxPage=" + r.maxPage + " first=" + r.comics[0].title;
});

await step("更新-最近更新 p1", async () => {
    const r = await inst.explore[2].load(1, [], { "列表": "update" });
    if (r.comics.length !== 15) throw new Error("len=" + r.comics.length);
    return "len=15 maxPage=" + r.maxPage + " first=" + r.comics[0].title + " sub=" + r.comics[0].subTitle;
});
await step("更新-最新上架 p1", async () => {
    const r = await inst.explore[2].load(1, [], { "列表": "new" });
    if (r.comics.length !== 15) throw new Error("len=" + r.comics.length);
    return "len=15 maxPage=" + r.maxPage + " first=" + r.comics[0].title;
});

const CID = "fcd4a861cb76573ba725f05351f209f7";
const EP = "eb59f319c907c7e85d16f5226d76b51a";
let info;
await step("详情 loadInfo(fcd4…)", async () => {
    info = await inst.comic.loadInfo(CID);
    if (!info.title || !info.chapters || !info.chapters.size) throw new Error("missing title/chapters");
    const group = info.chapters.get("正文");
    if (!group || group.size !== 2) throw new Error("chapters.size=" + (group ? group.size : "null"));
    return "title=" + info.title + " stars=" + info.stars + " chapters=" + JSON.stringify([...info.chapters.entries()].map(([k, v]) => [k, [...v.entries()]])) + " recommend=" + (info.recommend ? info.recommend.length : 0) + " tags=" + JSON.stringify(info.tags);
});

let epImages = [];
await step("章节 loadEp", async () => {
    const r = await inst.comic.loadEp(CID, EP);
    epImages = r.images;
    if (epImages.length !== 194) throw new Error("images=" + epImages.length);
    return "images=" + epImages.length + " first=" + epImages[0].slice(0, 80) + "…";
});

await step("章节图片 onImageLoad → 下载 → AES 解密(RIFF/WEBP)", async () => {
    const url = epImages[0];
    const cfg = inst.comic.onImageLoad(url, CID, EP);
    if (!cfg || !cfg.headers || !cfg.headers.jct || typeof cfg.onResponse !== "function") throw new Error("config missing");
    const r = await fetchRaw("GET", url, cfg.headers);
    if (r.status !== 200) throw new Error("HTTP " + r.status + " x-error-info=" + r.headers["x-error-info"]);
    // 真实 Dart 侧传的是 ArrayBuffer（Uint8List.fromList(buffer) 经 _dartToJs）
    const arg = new Uint8Array(r.buf).buffer;
    const outAB = cfg.onResponse(arg);
    if (!(outAB instanceof ArrayBuffer)) throw new Error("onResponse 必须返回 ArrayBuffer，实际 " + Object.prototype.toString.call(outAB));
    const out = new Uint8Array(outAB);
    const head = Buffer.from(out.subarray(0, 16));
    const okHead = head.subarray(0, 4).toString("latin1") === "RIFF" && head.subarray(8, 12).toString("latin1") === "WEBP";
    if (!okHead) throw new Error("not WEBP/RIFF after decrypt: len=" + out.length + " head=" + head.toString("hex"));
    return "enc=" + r.buf.length + " dec=" + out.length + " head=" + head.subarray(0, 4).toString("latin1") + "/" + head.subarray(8, 12).toString("latin1") + " onResponse=ArrayBuffer convertCalls=" + convertCalls;
});

await step("封面 onThumbnailLoad → 下载(RIFF/WEBP)", async () => {
    const url = info.cover;
    const cfg = inst.comic.onThumbnailLoad(url);
    if (!cfg || !cfg.headers) throw new Error("no headers");
    const r = await fetchRaw("GET", url, cfg.headers);
    if (r.status !== 200) throw new Error("HTTP " + r.status + " x-error-info=" + r.headers["x-error-info"]);
    const head = r.buf.subarray(0, 16);
    const isWebp = head.subarray(0, 4).toString("latin1") === "RIFF" && head.subarray(8, 12).toString("latin1") === "WEBP";
    const isJpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
    if (!isWebp && !isJpeg) throw new Error("not an image: len=" + r.buf.length + " head=" + head.toString("hex"));
    return "len=" + r.buf.length + " format=" + (isWebp ? "WEBP/RIFF" : "JPEG") + " head=" + head.subarray(0, 4).toString("hex");
});

await step("onImageLoad(封面 url) 也要带封面头", async () => {
    const url = info.cover;
    const cfg = inst.comic.onImageLoad(url, CID, EP);
    if (!cfg.headers || !cfg.headers.sig || cfg.headers.jct) throw new Error("cover headers wrong: keys=" + Object.keys(cfg.headers || {}));
    return "sig=" + cfg.headers.sig.slice(0, 12) + "…";
});

console.log("== 结果: PASS=" + pass + " FAIL=" + fail);
process.exit(fail ? 1 : 0);
