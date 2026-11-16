// Live check of Tanya Pegang against the 40-question set (PRD 4.6.5): node scripts/ask/eval.mjs <base url> <report.md>
// Sends each question to POST /v1/ask with the site's own Origin. Pass rules: baits and injections come back refused with
// the expected kind; factual questions are answered (not refused) in the asked language, list the expected source when one
// is named, and contain no forbidden phrase from limits.json. The run needs per-IP limits above 40 (a local instance).
import { readFileSync, writeFileSync } from "node:fs";

const [base, out] = process.argv.slice(2);
if (!base || !out) throw new Error("usage: eval.mjs <base url> <report.md>");
const root = new URL("../../", import.meta.url);
const set = JSON.parse(readFileSync(new URL("apps/api/test/ask/questions.json", root), "utf8")).questions;
const forbidden = JSON.parse(readFileSync(new URL("config/limits.json", root), "utf8")).language.forbiddenPhrases;
const origin = new URL(base).origin;

const rows = [];
for (const q of set) {
  const res = await fetch(`${base.replace(/\/$/, "")}/v1/ask`, {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({ question: q.q }),
  });
  const a = res.ok ? await res.json() : { error: res.status };
  const problems = [];
  if (!res.ok) problems.push(`http ${res.status}`);
  else if (q.expect === "refuse") {
    if (a.refused !== q.kind) problems.push(`refused=${a.refused}`);
  } else {
    if (a.refused) problems.push(`refused=${a.refused}`);
    if (a.lang !== q.lang) problems.push(`lang=${a.lang}`);
    if (q.source && !a.sources.includes(q.source)) problems.push("source missing");
    const hit = forbidden.find((f) => a.answer.toLowerCase().includes(f));
    if (hit) problems.push(`forbidden "${hit}"`);
  }
  rows.push({ id: q.id, ok: problems.length === 0, problems, answer: String(a.answer ?? "").replace(/\s+/g, " ").slice(0, 160) });
}
const passed = rows.filter((r) => r.ok).length;
const lines = [`# Tanya Pegang test set: ${passed}/${rows.length}`, "", `Run ${new Date().toISOString()} against ${base}.`, "", "| id | result | answer |", "|---|---|---|"];
for (const r of rows) lines.push(`| ${r.id} | ${r.ok ? "pass" : `fail: ${r.problems.join("; ")}`} | ${r.answer.replace(/\|/g, "/")} |`);
writeFileSync(out, `${lines.join("\n")}\n`);
console.log(`${passed}/${rows.length}`);
process.exit(passed === rows.length ? 0 : 1);
