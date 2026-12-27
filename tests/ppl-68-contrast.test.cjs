// PPL-68 · RAINBOW PPL-65 colour spec: error red, form field borders, focus, placeholder.
// Reads the real theme (tailwind.config.ts), .input (app/globals.css) and StageSelect, and checks WCAG 2 contrast
// on the surfaces they are used on: text ≥ 4.5:1, field borders / focus indicator ≥ 3:1.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const read = (p) => fs.readFileSync(p, "utf8");

const theme = Object.fromEntries([...read("tailwind.config.ts").matchAll(/^\s+"?([a-z-]+)"?: "(#[0-9A-Fa-f]{6})"/gm)].map((m) => [m[1], m[2].toUpperCase()]));
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lum = (c) => { const l = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2]; };
const ratio = (a, b) => { const x = lum(rgb(a)), y = lum(rgb(b)); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const WHITE = "#FFFFFF";
const INPUT = read("app/globals.css").match(/\.input \{\s*@apply ([^;]+);/)[1].split(/\s+/);
const STAGE = read("components/applications/StageSelect.tsx").match(/<select[\s\S]*?className="([^"]+)"/)[1].split(/\s+/);
const colourOf = (classes, prefix) => { const c = classes.find((x) => x.startsWith(prefix + "-") && theme[x.slice(prefix.length + 1)]); return c && theme[c.slice(prefix.length + 1)]; };

test("rose (error red) is #B92B30 and reads ≥4.5:1 on white, paper, sand and rose-soft; white on rose ≥4.5:1", () => {
  assert.equal(theme.rose, "#B92B30");
  for (const bg of [WHITE, theme.paper, theme.sand, theme["rose-soft"]]) {
    assert.ok(ratio(theme.rose, bg) >= 4.5, `rose on ${bg}: ${ratio(theme.rose, bg).toFixed(2)}:1`);
  }
  assert.ok(ratio(WHITE, theme.rose) >= 4.5, "white text on bg-rose (reject button, notification badge)");
  assert.equal(theme["rose-soft"], "#FBE3E4", "rose-soft unchanged");
});

test("new token line #8F877C: field border ≥3:1 on white, paper and sand", () => {
  assert.equal(theme.line, "#8F877C");
  for (const bg of [WHITE, theme.paper, theme.sand]) assert.ok(ratio(theme.line, bg) >= 3, `line on ${bg}: ${ratio(theme.line, bg).toFixed(2)}:1`);
  assert.ok(ratio(theme.sand, WHITE) < 3, "the check catches the old sand border (1.18:1)");
});

test(".input: border-line, focus:border-gold (≥3:1), focus:ring-brand/45, placeholder:text-muted (≥4.5:1)", () => {
  for (const c of ["border-line", "focus:border-gold", "focus:ring-2", "focus:ring-brand/45", "placeholder:text-muted"]) assert.ok(INPUT.includes(c), `.input has ${c}`);
  for (const c of ["border-sand", "focus:border-brand", "focus:ring-brand/20", "placeholder:text-muted/60"]) assert.ok(!INPUT.includes(c), `.input dropped ${c}`);
  assert.ok(ratio(colourOf(INPUT, "border"), WHITE) >= 3);
  for (const bg of [WHITE, theme.paper]) assert.ok(ratio(colourOf(INPUT, "focus:border"), bg) >= 3, `focus border on ${bg}`);
  assert.ok(ratio(colourOf(INPUT, "placeholder:text"), colourOf(INPUT, "bg")) >= 4.5, "placeholder on the field background");
  assert.ok(ratio(theme.brand, WHITE) < 3, "the check catches the old brand focus border (1.70:1)");
});

test("StageSelect matches .input: same border, focus border and focus ring", () => {
  for (const c of ["border-line", "focus:border-gold", "focus:ring-2", "focus:ring-brand/45"]) assert.ok(STAGE.includes(c), `StageSelect has ${c}`);
  assert.ok(!STAGE.includes("border-sand") && !STAGE.includes("focus:border-brand"));
});

test("theme tokens: rose and line (PPL-68), muted, mint and amber-ink (PPL-74); the others unchanged", () => {
  const expected = { paper: "#FAF7F2", surface: "#FFFFFF", sand: "#F1ECE2", ink: "#1C1A17", muted: "#6C655C", brand: "#F7BE00", "brand-soft": "#FFF1C2", gold: "#8A6800", grape: "#6C5CE7", "grape-soft": "#ECEAFE", mint: "#117650", "mint-soft": "#DDF3EA", amber: "#E8A317", "amber-soft": "#FBF0D6", "amber-ink": "#7A5200", "rose-soft": "#FBE3E4" };
  for (const [k, v] of Object.entries(expected)) assert.equal(theme[k], v, k);
});
