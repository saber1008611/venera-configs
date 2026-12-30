// DM5 7.1.x source verification (filters/sorting introduced in 7.1.0; 7.1.1 adds withdrawn-title errors).
// Evaluates the actual verified/dm5.js in a VM and sends every request through
// the source's own _postList()/explore.load()/categoryComics.load() code paths.
import https from "node:https";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const sourcePath = path.resolve(dir, "../../../verified/dm5.js");
const evidencePath = path.join(dir, "evidence", "source-verification.json");
const matrixPath = path.join(dir, "evidence", "source-option-matrix.json");

const checks = [];
const failures = [];
const requests = [];
function check(name, condition, detail) {
  const row = { name, ok: Boolean(condition), detail };
  checks.push(row);
  if (!condition) failures.push(row);
  console.log((condition ? "PASS " : "FAIL ") + name + (detail === undefined ? "" : " " + JSON.stringify(detail)));
}
function sha(text, n = 16) {
  return crypto.createHash("sha256").update(text).digest("hex").slice(0, n);
}
function postDirect(url, headers, data) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const body = String(data);
    const finalHeaders = Object.assign({}, headers, {
      "Content-Length": Buffer.byteLength(body),
    });
    const req = https.request({
      hostname: target.hostname,
      method: "POST",
      path: target.pathname + target.search,
      headers: finalHeaders,
      timeout: 20000,
    }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        resolve({
          status: res.statusCode,
          headers: res.headers,
          body: Buffer.concat(chunks).toString("utf8"),
        });
      });
    });
    req.on("timeout", () => req.destroy(new Error("timeout: " + url)));
    req.on("error", reject);
    req.end(body);
  });
}
const Network = {
  async post(url, headers, data) {
    const res = await postDirect(url, headers, data);
    const params = Object.fromEntries(new URLSearchParams(String(data)));
    requests.push({ url, params, status: res.status, bytes: Buffer.byteLength(res.body || "") });
    return res;
  },
};
const sandbox = {
  console,
  Network,
  ComicSource: class {
    loadSetting() { return null; }
  },
};
vm.runInNewContext(
  fs.readFileSync(sourcePath, "utf8") + "\n;globalThis.__DM5 = DM5;",
  sandbox,
  { filename: sourcePath },
);
const DM5 = sandbox.__DM5;
const source = new DM5();
const report = {
  started: new Date().toISOString(),
  sourcePath,
  sourceSha256: sha(fs.readFileSync(sourcePath, "utf8"), 64),
  version: source.version,
  checks: [],
  failures: [],
};

try {
  // ---------- Structure parsed by VeneraX ----------
  check("source version 7.1.1", source.version === "7.1.1", source.version);
  const groups = DM5.dm5FilterGroups;
  const exploreOptions = source.explore[0].optionList;
  const categoryOptions = source.categoryComics.optionList;
  check("7 filter groups in fixed order", groups.map((g) => g.label).join("/") === "排序/题材/地区/受众/状态/付费/首字母", groups.map((g) => g.label));
  check("explore is multiPageComicList", source.explore[0].type === "multiPageComicList");
  check("explore exposes 7 select groups", exploreOptions.length === 7 && exploreOptions.every((g) => g.type === "select" && g.label && Array.isArray(g.options)));
  check("category exposes 7 string option groups", categoryOptions.length === 7 && categoryOptions.every((g) => typeof g.label === "string" && Array.isArray(g.options) && g.options.every((o) => typeof o === "string" && o.includes("-"))));
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    const ex = exploreOptions[i];
    const cat = categoryOptions[i];
    const parsed = new Map(cat.options.map((o) => { const s = o.split("-"); return [s[0], s.slice(1).join("-")]; }));
    check(`option keys/default round-trip: ${g.label}`,
      ex.label === g.label && cat.label === g.label && ex.default === g.fallback && parsed.has(g.fallback) && parsed.size === g.options.length &&
      g.options.every((o) => ex.options.includes(o[0] + "-" + o[1]) && parsed.get(o[0]) === o[1]) &&
      [...parsed.keys()][0] === g.fallback,
      { count: g.options.length, fallback: g.fallback, first: [...parsed.keys()][0] });
  }
  const expectedSizes = [3, 19, 5, 4, 3, 4, 37];
  check("all official filter choices present", groups.every((g, i) => g.options.length === expectedSizes[i]), groups.map((g) => g.options.length));

  // ---------- showWhen / category compatibility ----------
  const partByLabel = { "题材": 0, "地区": 1, "受众": 2, "状态": 3 };
  const categoryRows = [];
  for (const part of source.category.parts) {
    for (let ci = 0; ci < part.categories.length; ci++) {
      const name = part.categories[ci];
      const param = part.categoryParams[ci];
      for (const g of groups) {
        const visible = categoryOptions.find((o) => o.label === g.label).showWhen.includes(name);
        const shouldBeVisible = !(g.label in partByLabel && part.name === g.label && name !== "全部");
        check(`showWhen ${name} / ${g.label}`, visible === shouldBeVisible, { param });
      }
      categoryRows.push({ part: part.name, name, param });
    }
  }
  // 19 题材（含“全部”）+ 5 地区 + 4 受众 + 3 状态 = 31 个栏目入口。
  check("category entries enumerated", categoryRows.length === 31, categoryRows.length);

  // ---------- Normalization / request mapping (no network) ----------
  const picked = source.resolveFilters();
  check("default filters resolve", JSON.stringify(picked) === JSON.stringify({ "排序": "10", "题材": "0", "地区": "0", "受众": "0", "状态": "0", "付费": "all", "首字母": "all" }), picked);
  const byName = source.resolveFilters(undefined, { "排序": "18", "题材": "31", "地区": "36", "受众": "1", "状态": "2", "付费": "0", "首字母": "H" });
  check("filters object accepted by label", JSON.stringify(byName) === JSON.stringify({ "排序": "18", "题材": "31", "地区": "36", "受众": "1", "状态": "2", "付费": "0", "首字母": "H" }), byName);
  const byPos = source.resolveFilters(["2", "26", "52", "3", "1", "2", "Z"]);
  check("positional options accepted", JSON.stringify(byPos) === JSON.stringify({ "排序": "2", "题材": "26", "地区": "52", "受众": "3", "状态": "1", "付费": "2", "首字母": "Z" }), byPos);
  const legacy = source.resolveFilters(["s18-最新上架", "tag31-热血", "area36-日韩", "group1-少年向", "st2-已完结", "pay0-免费", "x-全部"]);
  check("legacy saved keys normalize", JSON.stringify(legacy) === JSON.stringify({ "排序": "18", "题材": "31", "地区": "36", "受众": "1", "状态": "2", "付费": "0", "首字母": "all" }), legacy);
  const oldPay = source.resolveFilters(["s10", "tag36", "x", "group2", "st1", "payx"]);
  check("old s10/x/tag/pay keys normalize", JSON.stringify(oldPay) === JSON.stringify({ "排序": "10", "题材": "36", "地区": "0", "受众": "2", "状态": "1", "付费": "all", "首字母": "all" }), oldPay);
  const invalid = source.resolveFilters(["drop table", "999", "-1", "bad", "x", "pay999", "??"]);
  check("unknown values fall back to defaults", JSON.stringify(invalid) === JSON.stringify(picked), invalid);
  const wire = source._buildListParams(byName, 3);
  check("wire mapping uses real API names", JSON.stringify(wire) === JSON.stringify({ action: "getclasscomics", pagesize: 200, pageindex: 3, tagid: 31, areaid: 36, status: 2, usergroup: 1, pay: 0, char: "H", sort: 18, iscopyright: 0 }), wire);
  const allWire = source._buildListParams(picked, 1);
  check("all sentinels map to pay=-1 and empty char", allWire.pay === -1 && allWire.char === "" && allWire.sort === 10 && allWire.pagesize === 200, allWire);

  // ---------- Real API: every declared option through _postList ----------
  const baselinePayload = await source._postList(allWire);
  const signature = (payload) => ({
    count: Number(payload.Count),
    len: Array.isArray(payload.UpdateComicItems) ? payload.UpdateComicItems.length : 0,
    topIds: (payload.UpdateComicItems || []).slice(0, 10).map((x) => x.ID),
  });
  const baseline = signature(baselinePayload);
  check("baseline API payload", baseline.count > 0 && baseline.len === 200 && baseline.topIds.length === 10, baseline);
  const matrixRows = [];
  const jobs = [];
  for (const g of groups) {
    for (const [key, label] of g.options) {
      jobs.push({ label: g.label, key, text: label });
    }
  }
  let cursor = 0;
  async function worker() {
    while (cursor < jobs.length) {
      const job = jobs[cursor++];
      const selection = Object.assign({}, picked);
      selection[job.label] = job.key;
      const params = source._buildListParams(selection, 1);
      try {
        const payload = await source._postList(params);
        const sig = signature(payload);
        const first = payload.UpdateComicItems && payload.UpdateComicItems[0];
        const isDefault = job.key === groups.find((g) => g.label === job.label).fallback;
        const changesResult = sig.count !== baseline.count || JSON.stringify(sig.topIds) !== JSON.stringify(baseline.topIds);
        // Count 封顶为 10000 时，广泛筛选可能拥有相同的前 10 条热门漫画。
        // 这类选项仍必须返回合法满页；其实际筛选效果由下方真实总数测试证明。
        const broadCap = !isDefault && job.label !== "排序" && sig.count >= 10000 && sig.len === 200;
        const row = {
          group: job.label, key: job.key, label: job.text, count: sig.count, len: sig.len,
          topIds: sig.topIds.slice(0, 3), firstHasCover: Boolean(first && first.ShowPicUrlB),
          changedFromBaseline: changesResult,
        };
        matrixRows.push(row);
        check(`API option ${job.label}=${job.key} (${job.text})`,
          sig.count > 0 && sig.len > 0 && sig.len <= 200 && Boolean(first && first.ShowPicUrlB && first.UrlKey) &&
          (job.label === "排序" ? (isDefault ? !changesResult : changesResult) : (isDefault ? !changesResult : (changesResult || broadCap))),
          { count: sig.count, len: sig.len, changed: changesResult });
      } catch (e) {
        matrixRows.push({ group: job.label, key: job.key, error: String(e) });
        check(`API option ${job.label}=${job.key} (${job.text})`, false, String(e));
      }
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  matrixRows.sort((a, b) => jobs.findIndex((j) => j.label === a.group && j.key === a.key) - jobs.findIndex((j) => j.label === b.group && j.key === b.key));
  fs.writeFileSync(matrixPath, JSON.stringify({ generatedAt: new Date().toISOString(), baseline, rows: matrixRows }, null, 2));
  check("all 75 declared options exercised against real API", matrixRows.length === 75 && matrixRows.every((r) => !r.error), matrixRows.length);

  // ---------- Real API: actual explore.load / categoryComics.load code paths ----------
  const defaultResult = await source.explore[0].load(1);
  const defaultIds = defaultResult.comics.slice(0, 10).map((c) => c.id);
  check("explore default returns full first page", defaultResult.comics.length === 200 && defaultResult.maxPage > 50, { len: defaultResult.comics.length, maxPage: defaultResult.maxPage });
  check("mapped comics have valid id/title/cover", defaultResult.comics.every((c) => /^manhua-/.test(c.id) && c.title.length > 0 && /^https?:\/\//.test(c.cover)), defaultResult.comics[0]);
  check("mapped comic ids unique", new Set(defaultResult.comics.map((c) => c.id)).size === defaultResult.comics.length);

  const sort2 = await source.explore[0].load(1, ["2", "0", "0", "0", "0", "all", "all"]);
  const sort18 = await source.explore[0].load(1, undefined, { "排序": "18", "题材": "0", "地区": "0", "受众": "0", "状态": "0", "付费": "all", "首字母": "all" });
  const ids2 = sort2.comics.slice(0, 10).map((c) => c.id);
  const ids18 = sort18.comics.slice(0, 10).map((c) => c.id);
  check("sort=2 positional options changes ordering and reuses total", sort2.comics.length === 200 && sort2.maxPage === defaultResult.maxPage && JSON.stringify(ids2) !== JSON.stringify(defaultIds), { maxPage: sort2.maxPage, top: ids2.slice(0, 3) });
  check("sort=18 filters map changes ordering and reuses total", sort18.comics.length === 200 && sort18.maxPage === defaultResult.maxPage && JSON.stringify(ids18) !== JSON.stringify(defaultIds) && JSON.stringify(ids18) !== JSON.stringify(ids2), { maxPage: sort18.maxPage, top: ids18.slice(0, 3) });

  const cappedCases = [
    { name: "areaid=36", patch: { "地区": "36" }, knownMax: 180 },
    { name: "usergroup=1", patch: { "受众": "1" }, knownMax: 90 },
    { name: "status=1", patch: { "状态": "1" }, knownMax: 92 },
    { name: "pay=0", patch: { "付费": "0" }, knownMax: 209 },
  ];
  for (const tc of cappedCases) {
    const selection = Object.assign({}, picked, tc.patch);
    const before = requests.length;
    const result = await source.loadFilteredList(selection, 1);
    const cache = source._dm5TotalCache[source._totalCacheKey(source._buildListParams(selection, 1))];
    check(`capped ${tc.name}: real total and maxPage`, result.comics.length === 200 && cache && cache.total > 10000 && result.maxPage === Math.ceil(cache.total / 200) && result.maxPage === tc.knownMax,
      { total: cache && cache.total, maxPage: result.maxPage, requests: requests.length - before });
  }

  const comboSelection = Object.assign({}, picked, { "排序": "2", "题材": "31", "地区": "36", "受众": "1", "状态": "1", "付费": "0", "首字母": "H" });
  const comboResult = await source.loadFilteredList(comboSelection, 1);
  const comboPayload = await source._postList(source._buildListParams(comboSelection, 1));
  check("combined filters reach API and result", comboResult.comics.length === comboPayload.Count && comboResult.maxPage === Math.ceil(comboPayload.Count / 200), { count: comboPayload.Count, len: comboResult.comics.length, maxPage: comboResult.maxPage });

  const lastResult = await source.loadFilteredList(picked, defaultResult.maxPage);
  const beyondResult = await source.loadFilteredList(picked, defaultResult.maxPage + 1);
  check("true last page is reachable and non-empty", lastResult.comics.length > 0 && lastResult.comics.length <= 200 && lastResult.maxPage === defaultResult.maxPage, { len: lastResult.comics.length, maxPage: lastResult.maxPage });
  check("page after true last page is empty and stays clamped", beyondResult.comics.length === 0 && beyondResult.maxPage === defaultResult.maxPage, { len: beyondResult.comics.length, maxPage: beyondResult.maxPage });
  const totalFromLast = (defaultResult.maxPage - 1) * 200 + lastResult.comics.length;
  const cachedDefaultTotal = source._dm5TotalCache[source._totalCacheKey(allWire)].total;
  check("maxPage agrees with final-page count", totalFromLast === cachedDefaultTotal, { totalFromLast, cachedDefaultTotal });

  const categoryCases = [
    { category: "全部", param: "", visible: ["排序", "题材", "地区", "受众", "状态", "付费", "首字母"], fixed: {} },
    { category: "热血", param: "tag31", visible: ["排序", "地区", "受众", "状态", "付费", "首字母"], fixed: { tagid: "31" } },
    { category: "日韩", param: "area36", visible: ["排序", "题材", "受众", "状态", "付费", "首字母"], fixed: { areaid: "36" } },
    { category: "少年向", param: "group1", visible: ["排序", "题材", "地区", "状态", "付费", "首字母"], fixed: { usergroup: "1" } },
    { category: "连载中", param: "st1", visible: ["排序", "题材", "地区", "受众", "付费", "首字母"], fixed: { status: "1" } },
  ];
  for (const tc of categoryCases) {
    const visibleGroups = source._categoryGroups(tc.category);
    const visibleNames = visibleGroups.map((g) => g.label);
    check(`category visible groups: ${tc.category}`, JSON.stringify(visibleNames) === JSON.stringify(tc.visible), visibleNames);
    const values = visibleGroups.map((g) => g.fallback);
    const before = requests.length;
    const result = await source.categoryComics.load(tc.category, tc.param, values, 1);
    const sent = requests[requests.length - 1].params;
    const wireExpected = Object.assign({ action: "getclasscomics", pagesize: "200", pageindex: "1", tagid: "0", areaid: "0", status: "0", usergroup: "0", pay: "-1", char: "", sort: "10", iscopyright: "0" }, tc.fixed);
    check(`category load: ${tc.category} / ${tc.param}`, result.comics.length === 200 && result.maxPage >= 1 && JSON.stringify(sent) === JSON.stringify(wireExpected), { maxPage: result.maxPage, requests: requests.length - before, sent });
  }
  const hot = await source.categoryComics.load("热血", "tag31", ["18", "0", "0", "0", "0", "all"], 1);
  check("category accepts non-default sort option", hot.comics.length > 0 && requests[requests.length - 1].params.sort === "18" && requests[requests.length - 1].params.tagid === "31", { len: hot.comics.length, maxPage: hot.maxPage });

  report.requests = requests.length;
  report.defaultResult = { len: defaultResult.comics.length, maxPage: defaultResult.maxPage, total: cachedDefaultTotal, lastLen: lastResult.comics.length };
  report.sortTopIds = { "10": defaultIds.slice(0, 3), "2": ids2.slice(0, 3), "18": ids18.slice(0, 3) };
  report.capped = Object.fromEntries(cappedCases.map((tc) => {
    const params = source._buildListParams(Object.assign({}, picked, tc.patch), 1);
    return [tc.name, source._dm5TotalCache[source._totalCacheKey(params)]];
  }));
  report.combo = { count: comboPayload.Count, len: comboResult.comics.length, maxPage: comboResult.maxPage };
} catch (e) {
  check("verification harness completed", false, { error: String(e), stack: e && e.stack });
} finally {
  report.finished = new Date().toISOString();
  report.checks = checks;
  report.failures = failures;
  report.totalRequests = requests.length;
  fs.writeFileSync(evidencePath, JSON.stringify(report, null, 2));
  console.log(`RESULT checks=${checks.length} failures=${failures.length} requests=${requests.length} evidence=${evidencePath}`);
  if (failures.length > 0) process.exitCode = 1;
}
