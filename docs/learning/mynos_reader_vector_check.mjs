// 对照真实手机 200 的读者头，检查重建的桌面请求头算法是否逐字段一致。
import * as n from "file:///G:/code/cola/rea-work/mynos_crypto.mjs";
const TID = "fa5826d8a6949e6d953f8508da862cd2";
const APP_ID = "bbfdd89ea64f7ccf31960328bf176aa8";
const vec = {
  path: "/img11/9677303f80323f09c8a7b50ee60c4c30.webp",
  jct: "SkNUAQJ1BwXt_OHm4FbB_jqtgoA8QmBJy3D2RDQf4e-MpAXMr03o01L_rwRiOb0eQB0IdAE-u-NFAR1JTdm9uPf_gEhd437xXR2R8Mc5eRA2B9_pTvsBaVApSqxD-tp66cblEW4O44n6q1rvUZW8WEwDYNHv6-dR1OovxSCvYpvFMtfmuk0HCG0e3zzpJpgjO3fSMBS6f2zX6kV7PJ3ENsQRcAedmnseMBvefoOdQioaX63SmRCLGugPYxkjUjX63PULUfSuygnWCw7q5Fo8-zM",
  js: "7655de393a89986ad7f14b475b017324",
  ts: "1798191573498",
  sig: "2757d11a4bd79210abf4f36928729b3eaec921264df31c75da8331dd8c5edbaa",
};
try { console.log("phone jct plaintext", Buffer.from(n.decryptJct(vec.jct)).toString("utf8")); } catch (e) { console.log("decrypt error", e.message); }
console.log("phone js", vec.js, "recomputed", n.nativeGetSign(vec.jct));
const msg = encodeURIComponent(vec.path) + vec.js + TID + APP_ID + vec.ts;
console.log("phone sig", vec.sig, "sign2", Buffer.from(n.sign2(n.utf8(msg))).toString("utf8"), "sign1", Buffer.from(n.sign1(n.utf8(msg))).toString("utf8"));
