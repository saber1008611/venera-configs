// DM5 7.1.1 targeted verification for officially withdrawn comics.
// Loads the real source in a VM; Network.get performs live HTTPS GETs.
// HtmlDocument is a tiny stub exposing only what loadInfo reads for title.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import https from "node:https";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const sourcePath = path.resolve(dir, "../../../verified/dm5.js");
const requests = [];
const checks = [];
function check(name, ok, detail) {
  checks.push({ name, ok: Boolean(ok), detail });
  console.log((ok ? "PASS " : "FAIL ") + name + (detail === undefined ? "" : " " + JSON.stringify(detail)));
}
function get(url, depth = 0) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36",
        "Referer": "https://m.dm5.com/",
      },
      timeout: 20000,
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && depth < 5) {
        res.resume();
        return resolve(get(new URL(res.headers.location, url).href, depth + 1));
      }
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("timeout", () => req.destroy(new Error("timeout: " + url)));
    req.on("error", reject);
  });
}
class HtmlDocument {
  constructor(html) {
    this.html = String(html);
  }
  querySelector(selector) {
    if (selector === ".detail-main-info-title") {
      const m = this.html.match(/class="detail-main-info-title"[^>]*>([^<]+)/);
      return m ? { text: m[1].trim() } : null;
    }
    return null;
  }
  querySelectorAll() { return []; }
}
class ComicDetails { constructor(data) { Object.assign(this, data); } }
const Network = {
  async get(url, headers) {
    const res = await get(url);
    requests.push({ url, status: res.status, bytes: Buffer.byteLength(res.body) });
    return res;
  },
};
const sandbox = { console, Network, HtmlDocument, ComicDetails, ComicSource: class { loadSetting() { return null; } } };
vm.runInNewContext(fs.readFileSync(sourcePath, "utf8") + "\n;globalThis.__DM5 = DM5;", sandbox, { filename: sourcePath });
const DM5 = sandbox.__DM5;
const source = new DM5();
const report = {
  started: new Date().toISOString(), sourcePath, sourceVersion: source.version,
  sourceSha256: crypto.createHash("sha256").update(fs.readFileSync(sourcePath)).digest("hex"),
  requests, checks, failures: checks.filter((c) => !c.ok),
};
try {
  check("source version is 7.1.1", source.version === "7.1.1", source.version);
  for (const [slug, title] of [["manhua-haizeiwang-onepiece", "海贼王"], ["manhua-yiquanchaoren", "一拳超人"]]) {
    let error = "";
    try { await source.comic.loadInfo(slug); } catch (e) { error = String(e); }
    check(`${title} reports official withdrawal`, error === `动漫屋已不再提供《${title}》的在线阅读（官方下架）`, error);
  }
  for (const [epId, title] of [["m1874082", "海贼王最后一章"], ["m1873338", "一拳超人最后一卷"]]) {
    let error = "";
    try { await source.comic.loadEp("", epId); } catch (e) { error = String(e); }
    check(`${title} chapter reports official withdrawal`, error === "动漫屋已不再提供该章节的在线阅读（官方下架）", error);
  }
  let control = null;
  let controlError = "";
  try { control = await source.comic.loadInfo("manhua-banben-days"); } catch (e) { controlError = String(e); }
  check("available control still loads details", !controlError && control && control.title === "坂本 DAYS", controlError || control?.title);
  check("warning detector rejects normal mobile HTML", source.isUnavailable(fs.readFileSync(path.join(dir, "evidence", "control-m.html"), "utf8")) === false);
  check("warning detector accepts desktop withdrawn HTML", source.isUnavailable(fs.readFileSync(path.join(dir, "evidence", "onepiece-www.html"), "utf8")) === true);
  check("warning detector accepts mobile commented withdrawn HTML", source.isUnavailable(fs.readFileSync(path.join(dir, "evidence", "onepiece-m.html"), "utf8")) === true);
} catch (e) {
  check("verification completed without unexpected exception", false, String(e));
}
report.finished = new Date().toISOString();
fs.writeFileSync(path.join(dir, "verification-7.1.1.json"), JSON.stringify(report, null, 2));
console.log(`SUMMARY ${checks.length - report.failures.length}/${checks.length} passed; ${requests.length} live requests`);
process.exitCode = report.failures.length ? 1 : 0;
