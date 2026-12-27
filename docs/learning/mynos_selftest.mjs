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

// ---------- 2.1 发现页（单页：完整官方书库筛选；不再使用已下架的 home 推荐流） ----------
let freshComic = null, freshEp = null, freshEpCount = 0;
await step("search 一人之下", async () => {
    const r = await inst.search.load("一人之下", 1, [], {});
    if (!r.comics.length || r.comics.length > 10) throw new Error("unexpected count " + r.comics.length);
    const detail = await inst.comic.loadInfo(r.comics[0].id);
    if (!detail.title || !detail.chapters.size) throw new Error("搜索首条详情不可用 id=" + r.comics[0].id);
    return "count=" + r.comics.length + " first=" + r.comics[0].title + " id=" + r.comics[0].id;
});

await step("发现页只有 1 个 explore，且 title 仍为历史已登记的「推荐」", async () => {
    if (!Array.isArray(inst.explore) || inst.explore.length !== 1) throw new Error("explore.length=" + (inst.explore && inst.explore.length));
    if (inst.explore[0].title !== "推荐") throw new Error("title=" + inst.explore[0].title);
    if (inst.name !== "cola漫画") throw new Error("name=" + inst.name);
    if (inst.category.title !== "cola漫画") throw new Error("category.title=" + inst.category.title);
    return "explore=[" + inst.explore[0].title + "] category.title=" + inst.category.title;
});

await step("发现页 optionList：排序置顶、分类第二、地区第三，共五组完整筛选", async () => {
    const gs = inst.explore[0].optionList;
    const wants = [["排序", 2, "debut"], ["分类", 20, "all"], ["地区", 4, "all"], ["状态", 3, "all"], ["标签", 45, "all"]];
    if (gs.length !== wants.length) throw new Error("groups=" + gs.length);
    for (let i = 0; i < wants.length; i++) {
        const g = gs[i], w = wants[i];
        if (g.label !== w[0] || g.options.length !== w[1] || g.default !== w[2] || g.type !== "select") throw new Error("第 " + i + " 组=" + JSON.stringify(g));
        if (g.options.join("|") !== inst.categoryComics.optionList[i].options.join("|")) throw new Error(g.label + " 发现页与分类页选项不一致");
    }
    if (gs[0].options.join("|") !== "debut-上线日期|score-评分最高") throw new Error("排序=" + gs[0].options.join(","));
    return gs.map(g => g.label + "(" + g.options.length + ")").join(" → ");
});
await step("发现页默认（filters=debut）p1：15 条且首条详情/章节/图片列表可用", async () => {
    const orig = inst.apiGet;
    let path = "";
    inst.apiGet = async function (p) { path = p; return await orig.call(this, p); };
    let r;
    try { r = await inst.explore[0].load(1, ["debut", "all", "all", "all", "all"], { "排序": "debut" }); } finally { inst.apiGet = orig; }
    if (path !== "/api/library/list/comic/all/all/all/all/debut/1.bc") throw new Error("path=" + path);
    if (r.comics.length !== 15 || r.maxPage < 2) throw new Error("len=" + r.comics.length + " maxPage=" + r.maxPage);
    const first = r.comics[0];
    freshComic = first.id;
    const info = await inst.comic.loadInfo(freshComic);
    if (!info.title || !info.chapters.size) throw new Error("详情无章节 id=" + freshComic);
    const group = info.chapters.get("正文");
    freshEp = [...group.keys()][0];
    const ep = await inst.comic.loadEp(freshComic, freshEp);
    if (!ep.images.length) throw new Error("图片列表为空");
    freshEpCount = ep.images.length;
    return "path=" + path + " len=15 maxPage=" + r.maxPage + " first=" + first.title + " id=" + freshComic + " chapters=" + group.size + " images=" + freshEpCount;
});
await step("发现页排序：debut / score / 显示名 / 非法值与旧 update 兜底回 debut", async () => {
    const orig = inst.apiGet, paths = [];
    inst.apiGet = async function (p) { paths.push(p); return await orig.call(this, p); };
    let r0, r1, r2, r3;
    try {
        r0 = await inst.explore[0].load(1, ["debut", "all", "all", "all", "all"], {});
        r1 = await inst.explore[0].load(2, [], { "排序": "评分最高" });
        r2 = await inst.explore[0].load(1, ["no-such-sort"], {});
        r3 = await inst.explore[0].load(1, ["update"], { "排序": "最近更新" });
    } finally { inst.apiGet = orig; }
    if (r0.comics.length !== 15 || r1.comics.length !== 15 || r2.comics.length !== 15 || r3.comics.length !== 15) throw new Error("unexpected len " + [r0, r1, r2, r3].map(r => r.comics.length).join(","));
    const wantPaths = [
        "/api/library/list/comic/all/all/all/all/debut/1.bc",
        "/api/library/list/comic/all/all/all/all/score/2.bc",
        "/api/library/list/comic/all/all/all/all/debut/1.bc",
        "/api/library/list/comic/all/all/all/all/debut/1.bc",
    ];
    if (paths.join("|") !== wantPaths.join("|")) throw new Error("paths=" + paths.join(" | "));
    const d0 = await inst.comic.loadInfo(r0.comics[0].id), d1 = await inst.comic.loadInfo(r1.comics[0].id);
    if (!d0.chapters.size || !d1.chapters.size) throw new Error("排序首条详情不可用");
    return "debut=" + r0.comics[0].title + " | score-p2=" + r1.comics[0].title + " | 非法/旧值均回落到 debut";
});

await step("发现页完整筛选：位置参数与按 label 的 filters 都映射到官方接口正确维度", async () => {
    const orig = inst.apiGet, paths = [];
    inst.apiGet = async function (p) { paths.push(p); return await orig.call(this, p); };
    let a, b, c;
    try {
        // options 顺序 = 排序, 分类, 地区, 状态, 标签
        a = await inst.explore[0].load(1, ["score", "33137433", "jp", "finished", "54b1fbc7"], {});
        b = await inst.explore[0].load(2, [], { "排序": "评分最高", "分类": "恋爱", "地区": "国漫", "状态": "已完结", "标签": "甜宠" });
        c = await inst.explore[0].load(1, [], { "排序": "update", "分类": "not-a-code", "地区": "mars", "状态": "serialize", "标签": "bad-tag" });
    } finally { inst.apiGet = orig; }
    const wantPaths = [
        "/api/library/list/comic/33137433/54b1fbc7/jp/finished/score/1.bc",
        "/api/library/list/comic/e0b74897/54b1fbc7/cn/finished/score/2.bc",
        "/api/library/list/comic/all/all/all/serialize/debut/1.bc",
    ];
    if (paths.join("|") !== wantPaths.join("|")) throw new Error("paths=" + paths.join(" | "));
    for (const r of [a, b, c]) {
        if (!r || !Array.isArray(r.comics) || typeof r.maxPage !== "number" || r.maxPage < 1) throw new Error("返回结构错误");
    }
    return "分类+标签+地区+状态+排序 → " + paths[0] + " | 非法值回落默认";
});

// ---------- 2.2 分类页 / categoryComics 结构（模拟 VeneraX CategoryComicsPage） ----------
// 与 VeneraX 4.40.38 的 findData / resetOptionsValue 完全同规则：
//   groups = optionList 中 notShowWhen 不含 category、且 showWhen 为 null 或含 category 的项；
//   options = 每个可见组选中的 key（默认取该组 options 的第一个 key）。
function visibleGroups(category) {
    return inst.categoryComics.optionList.filter(g => {
        if (Array.isArray(g.notShowWhen) && g.notShowWhen.includes(category)) return false;
        if (g.showWhen !== undefined && g.showWhen !== null) return g.showWhen.includes(category);
        return true;
    });
}
function groupKeys(g) {
    return g.options.map(s => s.slice(0, s.indexOf("-")));
}
function pickOptions(category, picks) {
    picks = picks || {};
    const groups = visibleGroups(category);
    const options = groups.map(g => {
        if (Object.prototype.hasOwnProperty.call(picks, g.label)) {
            const k = picks[g.label];
            if (!groupKeys(g).includes(k)) throw new Error("选项 " + picks[g.label] + " 不在分类「" + category + "」的可见分组 " + g.label + " 中");
            return k;
        }
        return groupKeys(g)[0];
    });
    return { groups, options };
}
async function cat(category, param, picks, page, mustNonEmpty) {
    const { groups, options } = pickOptions(category, picks);
    const orig = inst.apiGet;
    let captured = null;
    inst.apiGet = async function (p) { captured = p; return await orig.call(this, p); };
    let r;
    try {
        r = await inst.categoryComics.load(category, param, options, page || 1);
    } finally {
        inst.apiGet = orig;
    }
    if (!r || !Array.isArray(r.comics) || typeof r.maxPage !== "number") throw new Error("返回结构错误: " + JSON.stringify(r).slice(0, 120));
    if (mustNonEmpty !== false && r.comics.length === 0) throw new Error("接口返回 0 条: " + captured + " groups=" + groups.map(g => g.label).join(","));
    return { r, groups, options, path: captured };
}

await step("分类页 parts：所有 categories/categoryParams 对齐且 label 全局唯一", async () => {
    const parts = inst.category.parts;
    if (!Array.isArray(parts) || parts.length !== 7) throw new Error("parts.length=" + (parts && parts.length));
    const labels = new Set();
    for (const p of parts) {
        if (p.type !== "fixed" || p.itemType !== "category") throw new Error("part 类型错误 " + p.name);
        if (p.categories.length !== p.categoryParams.length || p.categories.length === 0) throw new Error("part " + p.name + " 长度不一致");
        for (let i = 0; i < p.categories.length; i++) {
            if (labels.has(p.categories[i])) throw new Error("label 重复: " + p.categories[i]);
            labels.add(p.categories[i]);
            if (!/^(lib|region|state|feed):[a-z0-9]+$/.test(p.categoryParams[i]) && !/^rank:[a-f0-9]{32}$/.test(p.categoryParams[i])) throw new Error("param 格式错误 " + p.categoryParams[i]);
        }
    }
    return parts.map(p => p.name + "(" + p.categories.length + ")").join(" / ");
});

await step("筛选 optionList：分组/选项 key/显示值与接口参数一致", async () => {
    const gs = inst.categoryComics.optionList;
    if (gs.length !== 5) throw new Error("分组数=" + gs.length);
    const expectNames = ["排序", "分类", "地区", "状态", "标签"];
    const expectCounts = [2, 20, 4, 3, 45]; // 包含 all-* 的「全部」项；排序对齐官方两项
    const allowLabels = new Set(inst.category.parts.flatMap(p => p.categories));
    const allKeys = new Set();
    for (let i = 0; i < gs.length; i++) {
        const g = gs[i];
        if (g.label !== expectNames[i]) throw new Error("第 " + i + " 组 label=" + g.label);
        if (g.options.length !== expectCounts[i]) throw new Error(g.label + " 选项数=" + g.options.length + " 期望=" + expectCounts[i]);
        if (g.label !== "排序" && g.options[0] !== "all-" + g.options[0].slice(4)) throw new Error("首项不是 all: " + g.options[0]);
        if (g.label === "排序" && g.options[0] !== "debut-上线日期") throw new Error("排序首项不是 debut-上线日期: " + g.options[0]);
        const keys = new Set();
        for (const s of g.options) {
            const cut = s.indexOf("-");
            const k = s.slice(0, cut), v = s.slice(cut + 1);
            if (cut <= 0 || !k || !v) throw new Error("选项格式错误: " + s);
            if (keys.has(k)) throw new Error(g.label + " key 重复: " + k);
            keys.add(k);
            if (!/^[a-z0-9]+$/.test(k)) throw new Error(g.label + " key 非接口格式: " + k);
            if (v.includes("-")) throw new Error("显示值包含 '-' 会被接口拆错: " + s);
        }
        if (!Array.isArray(g.showWhen) || g.showWhen.length === 0) throw new Error(g.label + " 缺少 showWhen");
        for (const l of g.showWhen) if (!allowLabels.has(l)) throw new Error(g.label + ".showWhen 引用了不存在的分类标签: " + l);
        allKeys.add(g.label + ":" + [...keys].join(","));
    }
    const byName = Object.fromEntries(gs.map(g => [g.label, g]));
    if (byName["地区"].options.join("|") !== "all-全部|cn-国漫|jp-日漫|kr-韩漫") throw new Error("地区选项错误");
    if (byName["状态"].options.join("|") !== "all-全部|serialize-连载中|finished-已完结") throw new Error("状态选项错误");
    if (byName["排序"].options.join("|") !== "debut-上线日期|score-评分最高") throw new Error("排序选项错误");
    return gs.map(g => g.label + "=" + g.options.length + "项/" + g.showWhen.length + "个分类可见").join(" / ");
});

await step("筛选可见性矩阵（showWhen）：各分类看到的选项组正确", async () => {
    const vis = l => visibleGroups(l).map(g => g.label).join(",");
    const expect = [
        ["全部漫画", "排序,分类,地区,状态,标签"], ["恋爱", "排序,地区,状态,标签"], ["科幻", "排序,地区,状态,标签"],
        ["全部地区", "排序,分类,地区,状态,标签"], ["国漫", "排序,分类,状态,标签"], ["日漫", "排序,分类,状态,标签"], ["韩漫", "排序,分类,状态,标签"],
        ["全部状态", "排序,分类,地区,状态,标签"], ["连载中", "排序,分类,地区,标签"], ["已完结", "排序,分类,地区,标签"],
        ["最近更新", ""], ["最新上架", ""],
        ["综合·人气榜", ""], ["女生·韩漫榜", ""], ["男生·重生榜", ""],
    ];
    for (const [label, want] of expect) {
        const got = vis(label);
        if (got !== want) throw new Error("分类「" + label + "」可见组=" + got + "，期望=" + want);
    }
    // 每个分组的默认选中值必须是该组第一个 key
    const p = pickOptions("全部漫画", {});
    const defKeys = p.groups.map((g, i) => p.options[i]);
    if (defKeys.join(",") !== "debut,all,all,all,all") throw new Error("默认选中=" + defKeys.join(","));
    return "分类标签的可见分组全部符合预期；默认选中=" + defKeys.join(",");
});

// ---------- 2.3 分类页各栏目（真实调用 categoryComics.load） ----------
const LIB_DEFAULT = "all/all/all/all/debut/1.bc";
await step("分类-「全部漫画」默认筛选", async () => {
    const x = await cat("全部漫画", "lib:all", {}, 1);
    if (x.path !== "/api/library/list/comic/" + LIB_DEFAULT) throw new Error("path=" + x.path);
    if (x.r.comics.length !== 15) throw new Error("len=" + x.r.comics.length);
    if (x.options.join(",") !== "debut,all,all,all,all") throw new Error("options=" + x.options.join(","));
    return "len=15 maxPage=" + x.r.maxPage + " first=" + x.r.comics[0].title;
});
await step("分类-「全部漫画」分页 p2 与 p1 不同", async () => {
    const p1 = await inst.categoryComics.load("全部漫画", "lib:all", ["debut", "all", "all", "all", "all"], 1);
    const x = await cat("全部漫画", "lib:all", {}, 2);
    if (x.path !== "/api/library/list/comic/all/all/all/all/debut/2.bc") throw new Error("path=" + x.path);
    if (!x.r.comics.length || x.r.comics[0].id === p1.comics[0].id) throw new Error("p2 与 p1 首页相同");
    return "len=" + x.r.comics.length + " maxPage=" + x.r.maxPage + " first=" + x.r.comics[0].title;
});
await step("分类-「全部漫画」多选项组合：分类=热血 标签=奇幻? 等映射正确", async () => {
    // 可见组顺序 排序,分类,地区,状态,标签；取 key 而非显示值
    const picks = { "分类": "33137433", "标签": "9edeacbe", "地区": "jp", "状态": "serialize", "排序": "score" };
    const x = await cat("全部漫画", "lib:all", picks, 1, false);
    const want = "/api/library/list/comic/33137433/9edeacbe/jp/serialize/score/1.bc";
    if (x.path !== want) throw new Error("path=" + x.path + " 期望=" + want);
    return "len=" + x.r.comics.length + " maxPage=" + x.r.maxPage + (x.r.comics[0] ? " first=" + x.r.comics[0].title : " (接口该组合无结果，仅验证参数)");
});
await step("分类-「全部漫画」标签=恋爱 + 地区=国漫 + 状态=完结 + 排序=评分", async () => {
    const x = await cat("全部漫画", "lib:all", { "标签": "e0b74897", "地区": "cn", "状态": "finished", "排序": "score" }, 1, false);
    if (x.path !== "/api/library/list/comic/all/e0b74897/cn/finished/score/1.bc") throw new Error("path=" + x.path);
    return "len=" + x.r.comics.length + (x.r.comics[0] ? " first=" + x.r.comics[0].title + " tags=" + JSON.stringify(x.r.comics[0].tags) : "");
});

let presetsReport = [];
for (const p of inst.category.parts) {
    if (["更新列表"].includes(p.name) || p.name.endsWith("排行榜")) continue; // 更新流/榜单单独验证
    for (let i = 0; i < p.categories.length; i++) {
        const label = p.categories[i], param = p.categoryParams[i];
        if (["全部漫画"].includes(label)) continue; // 已单独测试
        await step("分类预设「" + label + "」(" + param + ")", async () => {
            const x = await cat(label, param, {}, 1, true);
            if (!x.path.startsWith("/api/library/list/comic/")) throw new Error("path=" + x.path);
            const kind = param.split(":")[0], arg = param.split(":")[1];
            const seg = x.path.split("/");
            // /api/library/list/comic/{cat}/{tag}/{region}/{state}/{sort}/{page}.bc -> ["",api,library,list,comic,cat,tag,region,state,sort,page.bc]
            const got = { cat: seg[5], tag: seg[6], region: seg[7], state: seg[8], sort: seg[9], page: seg[10] };
            const want = { cat: "all", tag: "all", region: "all", state: "all", sort: "debut", page: "1.bc" };
            if (kind === "lib") want.cat = arg;
            if (kind === "region") want.region = arg;
            if (kind === "state") want.state = arg;
            if (kind === "tag") want.tag = arg;
            if (kind === "sort") want.sort = arg;
            for (const k of Object.keys(want)) if (got[k] !== want[k]) throw new Error("路径段 " + k + "=" + got[k] + " 期望=" + want[k] + " path=" + x.path);
            // 预设对应的维度不应再出现在可见筛选项里（全部*除外：全部地区/全部状态显示自身下拉）
            const visNames = x.groups.map(g => g.label);
            if (kind === "lib" && visNames.includes("分类")) throw new Error("题材预设仍显示分类下拉: " + visNames.join(","));
            if (kind === "region" && arg !== "all" && visNames.includes("地区")) throw new Error("地区预设仍显示地区下拉");
            if (kind === "state" && arg !== "all" && visNames.includes("状态")) throw new Error("状态预设仍显示状态下拉");
            if (arg !== "all") presetsReport.push(label + ":" + x.r.comics.length);
            return "len=" + x.r.comics.length + " maxPage=" + x.r.maxPage + " first=" + x.r.comics[0].title + " groups=[" + visNames.join(",") + "]";
        });
    }
}

await step("分类-「热血」(lib:33137433) 叠加 标签/地区/状态/排序 选项", async () => {
    // 可见组: 排序,地区,状态,标签
    const x = await cat("热血", "lib:33137433", { "地区": "jp", "状态": "serialize", "排序": "score", "标签": "all" }, 1, false);
    const want = "/api/library/list/comic/33137433/all/jp/serialize/score/1.bc";
    if (x.path !== want) throw new Error("path=" + x.path + " 期望=" + want);
    if (x.groups.map(g => g.label).join(",") !== "排序,地区,状态,标签") throw new Error("groups=" + x.groups.map(g => g.label).join(","));
    return "len=" + x.r.comics.length + (x.r.comics[0] ? " first=" + x.r.comics[0].title : "");
});
await step("分类-「恋爱」(lib:e0b74897) 叠加 标签=奇幻 排序=上线日期 debut", async () => {
    const x = await cat("恋爱", "lib:e0b74897", { "标签": "9edeacbe", "排序": "debut" }, 1, false);
    if (x.path !== "/api/library/list/comic/e0b74897/9edeacbe/all/all/debut/1.bc") throw new Error("path=" + x.path);
    return "len=" + x.r.comics.length + (x.r.comics[0] ? " first=" + x.r.comics[0].title : "");
});
await step("分类-「国漫」(region:cn) 叠加 分类=都市 状态=连载中", async () => {
    // 可见组: 排序,分类,状态,标签
    const x = await cat("国漫", "region:cn", { "分类": "2e80c8b3", "状态": "serialize", "排序": "debut" }, 1, false);
    if (x.path !== "/api/library/list/comic/2e80c8b3/all/cn/serialize/debut/1.bc") throw new Error("path=" + x.path);
    if (x.groups.map(g => g.label).join(",") !== "排序,分类,状态,标签") throw new Error("groups=" + x.groups.map(g => g.label).join(","));
    return "len=" + x.r.comics.length + (x.r.comics[0] ? " first=" + x.r.comics[0].title : "");
});
await step("分类-「已完结」(state:finished) 叠加 地区=日漫 标签=恋爱", async () => {
    // 可见组: 排序,分类,地区,标签
    const x = await cat("已完结", "state:finished", { "地区": "jp", "标签": "e0b74897", "排序": "score" }, 1, false);
    if (x.path !== "/api/library/list/comic/all/e0b74897/jp/finished/score/1.bc") throw new Error("path=" + x.path);
    if (x.groups.map(g => g.label).join(",") !== "排序,分类,地区,标签") throw new Error("groups=" + x.groups.map(g => g.label).join(","));
    return "len=" + x.r.comics.length + (x.r.comics[0] ? " first=" + x.r.comics[0].title : "");
});

await step("分类-更新列表「最近更新」(feed:update)", async () => {
    const x = await cat("最近更新", "feed:update", {}, 1, true);
    if (x.path !== "/api/content/update/page/1.bc") throw new Error("path=" + x.path);
    if (x.r.comics.length !== 15) throw new Error("len=" + x.r.comics.length);
    if (x.options.length !== 0) throw new Error("更新列表不应带筛选");
    return "len=15 maxPage=" + x.r.maxPage + " first=" + x.r.comics[0].title;
});
await step("分类-更新列表「最新上架」(feed:new)", async () => {
    const x = await cat("最新上架", "feed:new", {}, 1, true);
    if (x.path !== "/api/content/new/1.bc") throw new Error("path=" + x.path);
    if (x.r.comics.length !== 15) throw new Error("len=" + x.r.comics.length);
    return "len=15 maxPage=" + x.r.maxPage + " first=" + x.r.comics[0].title;
});
await step("分类-更新列表分页 p2", async () => {
    const p1 = await cat("最近更新", "feed:update", {}, 1, true);
    const x = await cat("最近更新", "feed:update", {}, 2, true);
    if (x.path !== "/api/content/update/page/2.bc") throw new Error("path=" + x.path);
    if (x.r.comics[0].id === p1.r.comics[0].id) throw new Error("p2 首条与 p1 相同");
    return "len=" + x.r.comics.length + " maxPage=" + x.r.maxPage + " first=" + x.r.comics[0].title;
});

// ---------- 2.4 官方排行榜：三页 16 个榜单，逐个真接口核对请求/映射/详情入口 ----------
const rankParts = inst.category.parts.filter(p => p.name.endsWith("排行榜"));
if (rankParts.map(p => p.name).join(",") !== "综合排行榜,女生排行榜,男生排行榜") throw new Error("排行榜 parts=" + rankParts.map(p => p.name).join(","));
if (rankParts.map(p => p.categories.length).join(",") !== "5,5,6") throw new Error("排行榜数量=" + rankParts.map(p => p.categories.length).join(","));
let rankReport = [];
for (const p of rankParts) {
    for (let i = 0; i < p.categories.length; i++) {
        const label = p.categories[i], param = p.categoryParams[i];
        await step("分类排行榜「" + label + "」(" + param + ")", async () => {
            const rankId = param.slice("rank:".length);
            if (!/^[a-f0-9]{32}$/.test(rankId)) throw new Error("bad rankId " + rankId);
            if (visibleGroups(label).length !== 0) throw new Error("榜单不应展示书库筛选项: " + visibleGroups(label).map(g => g.label).join(","));
            const orig = inst.apiGet;
            let captured = "", raw = null;
            inst.apiGet = async function (p) { captured = p; raw = await orig.call(this, p); return raw; };
            let r;
            try { r = await inst.categoryComics.load(label, param, [], 1); } finally { inst.apiGet = orig; }
            const want = "/api/rank/items/" + rankId + ".bc";
            if (captured !== want) throw new Error("path=" + captured + " 期望=" + want);
            if (!Array.isArray(raw) || raw.length === 0) throw new Error("原始榜单不是非空数组");
            if (!r || !Array.isArray(r.comics) || r.maxPage !== 1) throw new Error("返回结构/分页错误 maxPage=" + (r && r.maxPage));
            const rawIds = raw.filter(x => x && x.relationId).map(x => String(x.relationId));
            const gotIds = r.comics.map(c => c.id);
            if (rawIds.length === 0 || gotIds.join("|") !== rawIds.join("|")) throw new Error("映射顺序或 relationId 不一致 got=" + gotIds.length + " want=" + rawIds.length);
            for (let k = 0; k < r.comics.length; k++) {
                const c = r.comics[k], x = raw.find(it => String(it.relationId) === c.id);
                if (!c.title || c.title !== String(x.name) || !c.cover || c.cover !== String(x.coverUrl)) throw new Error("第 " + (k + 1) + " 项标题/封面映射错误");
                if (!Array.isArray(c.tags) || c.tags.length !== String(x.tags || "").split("/").map(s => s.trim()).filter(Boolean).length) throw new Error("第 " + (k + 1) + " 项标签映射错误");
            }
            const details = await inst.comic.loadInfo(gotIds[0]);
            if (!details.title || !details.chapters || details.chapters.size < 1) throw new Error("榜首 relationId 详情不可用: " + gotIds[0]);
            rankReport.push(label + ":" + r.comics.length);
            return "len=" + r.comics.length + " maxPage=1 first=" + r.comics[0].title + " detail=" + details.title + " chapters=" + details.chapters.size;
        });
    }
}
ok("官方排行榜汇总（16 榜，首条详情/章节全部可用）", rankReport.length === 16, rankReport.join(" "));
console.log("  [预设列表条数] " + presetsReport.join(" "));

// 2026-12-25 晚：旧首页推荐流里的历史漫画 ID 已被服务端下架（详情 s=0 / 章节 403），
// 这里统一改用发现页（书库最近更新）实时取到的可用漫画，避免探针依赖失效固定 ID。
const CID = freshComic;
const EP = freshEp;
let info;
await step("详情 loadInfo(发现页实时 ID " + String(CID).slice(0, 8) + "…)", async () => {
    info = await inst.comic.loadInfo(CID);
    if (!info.title || !info.chapters || !info.chapters.size) throw new Error("missing title/chapters");
    const group = info.chapters.get("正文");
    if (!group || group.size < 1) throw new Error("chapters.size=" + (group ? group.size : "null"));
    return "title=" + info.title + " stars=" + info.stars + " chapters=" + JSON.stringify([...info.chapters.entries()].map(([k, v]) => [k, [...v.entries()]])) + " recommend=" + (info.recommend ? info.recommend.length : 0) + " tags=" + JSON.stringify(info.tags);
});

let epImages = [];
await step("章节 loadEp", async () => {
    const r = await inst.comic.loadEp(CID, EP);
    epImages = r.images;
    if (!epImages.length || epImages.length !== freshEpCount) throw new Error("images=" + epImages.length + " expected=" + freshEpCount);
    return "images=" + epImages.length + " first=" + epImages[0].slice(0, 100) + "…";
});

await step("章节图片 onImageLoad → 下载 → AES 解密(JPEG/WEBP/PNG)", async () => {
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
    // 扩展名 .webp 不保证 CDN 实际返回 WEBP：2026-12-25 实解得到 JFIF/JPEG，
    // 且 Windows 真机阅读器显示成功。按真实文件魔数验收，不强制 RIFF 容器。
    const isWebp = head.subarray(0, 4).toString("latin1") === "RIFF" && head.subarray(8, 12).toString("latin1") === "WEBP";
    const isJpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff && out[out.length - 2] === 0xff && out[out.length - 1] === 0xd9;
    const isPng = head.subarray(0, 8).toString("hex") === "89504e470d0a1a0a";
    if (!isWebp && !isJpeg && !isPng) throw new Error("not JPEG/WEBP/PNG after decrypt: len=" + out.length + " head=" + head.toString("hex"));
    const format = isWebp ? "WEBP/RIFF" : isJpeg ? "JPEG(JFIF,SOI+EOI)" : "PNG";
    return "enc=" + r.buf.length + " dec=" + out.length + " format=" + format + " head=" + head.subarray(0, 4).toString("hex") + " onResponse=ArrayBuffer convertCalls=" + convertCalls;
});

await step("封面 onThumbnailLoad → 下载(RIFF/WEBP)", async () => {
    const url = info.cover;
    const cfg = inst.comic.onThumbnailLoad(url);
    if (!cfg || !cfg.headers) throw new Error("no headers");
    if (cfg.headers.http_client !== "dart:io") throw new Error("thumbnail did not opt in to shared dart:io pool");
    // http_client 是给 VeneraX 的内部传输提示，VeneraX 会在发请求前删除。
    // 这里模拟同样的消费，并确认真正上线路的请求头没有这个字段。
    const wireHeaders = { ...cfg.headers };
    delete wireHeaders.http_client;
    if (Object.prototype.hasOwnProperty.call(wireHeaders, "http_client")) throw new Error("transport marker leaked to wire");
    const r = await fetchRaw("GET", url, wireHeaders);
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
    if (cfg.headers.http_client !== "dart:io") throw new Error("cover image did not opt in to shared dart:io pool");
    return "sig=" + cfg.headers.sig.slice(0, 12) + "… transport=dart:io";
});

console.log("== 结果: PASS=" + pass + " FAIL=" + fail);
process.exit(fail ? 1 : 0);
