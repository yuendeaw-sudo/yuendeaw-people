// PPL-117 — โหลด lib/email.ts ของจริง (ไม่ใช้เน็ต) เพื่อเป็น dependency "@/lib/email" ให้ไฟล์ที่เรียก siteUrl
// env = ค่า process.env ปลอมของเทสต์นั้น · ไม่ใช่ไฟล์เทสต์ (ไม่ลงท้าย .test.cjs)
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

function loadEmail(env = {}) {
  const file = path.join(__dirname, "..", "lib", "email.ts");
  const js = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(js, {
    exports, URL, String, Number, Array, Map, Set, Object, JSON, Error, Date, Math, Promise,
    process: { env },
    fetch: () => { throw Error("network is not allowed in tests"); },
    require: (n) => { throw Error("Unexpected dependency: " + n); },
  });
  return exports;
}
module.exports = { loadEmail };
