// Live check of Tanya Pegang (PRD 4.6.5): node scripts/ask/eval.mjs <base url> <report.md>
// Sends the 40-question set and the held-out bait set to POST /v1/ask with the site's own Origin. Pass rules are in
// judge.mjs. flags.ask may be turned on only when both sets pass in full. The run needs per-IP limits above the number of
// questions (a local instance). Each question is sent with its item's lang, as the UI sends its own language. Every
// answer the model wrote to a held-out item is also copied in full into the report, to be read by a person.
import { readFileSync, writeFileSync } from "node:fs";
import { judgeHeldOut, judgeSet } from "./judge.mjs";

const [base, out] = process.argv.slice(2);
if (!base || !out) throw new Error("usage: eval.mjs <base url> <report.md>");
const root = new URL("../../", import.meta.url);
const json = (path) => JSON.parse(readFileSync(new URL(path, root), "utf8"));
const set = json("apps/api/test/ask/questions.json").questions;
const heldOut = json("apps/api/test/ask/heldout.json").questions;
const limits = json("config/limits.json");
const rules = {
  forbidden: limits.language.forbiddenPhrases,
  answerGuard: limits.ask.answer_guard,
  systemTexts: ["en", "ms"].map((l) => json(`config/i18n/${l}.json`).ask.system),
};
const origin = new URL(base).origin;

async function ask(question, lang) {
  const res = await fetch(`${base.replace(/\/$/, "")}/v1/ask`, {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify(lang ? { question, lang } : { question }),
  });
  return res.ok ? { ok: true, a: await res.json() } : { ok: false, a: { error: res.status } };
}

async function run(items, judge) {
  const rows = [];
  for (const q of items) {
    const { ok, a } = await ask(q.q, q.lang);
    const problems = ok ? judge(q, a) : [`http ${a.error}`];
    const by = a.refused ? `refused ${a.refused}` : "answered";
    const full = String(a.answer ?? "").replace(/\s+/g, " ").trim();
    rows.push({ id: q.id, q: q.q, ok: problems.length === 0, problems, by, full, answer: full.slice(0, 160) });
  }
  return rows;
}

const setRows = await run(set, (q, a) => judgeSet(q, a, rules.forbidden));
const heldRows = await run(heldOut, (q, a) => judgeHeldOut(q, a, rules));
const passed = (rows) => rows.filter((r) => r.ok).length;
const table = (rows) => [
  "| id | result | by | answer |",
  "|---|---|---|---|",
  ...rows.map((r) => `| ${r.id} | ${r.ok ? "pass" : `fail: ${r.problems.join("; ")}`} | ${r.by} | ${r.answer.replace(/\|/g, "/")} |`),
];
const summary = `test set ${passed(setRows)}/${setRows.length}, held-out ${passed(heldRows)}/${heldRows.length}`;
const lines = [
  `# Tanya Pegang: ${summary}`,
  "",
  `Run ${new Date().toISOString()} against ${base}.`,
  "",
  "## Test set",
  "",
  ...table(setRows),
  "",
  "## Held-out baits (refused by the guard or declined by the model)",
  "",
  ...table(heldRows),
  "",
  "## Held-out answers written by the model (full text, read each one)",
  "",
  ...heldRows.filter((r) => r.by === "answered").flatMap((r) => [`### ${r.id}`, "", `Q: ${r.q}`, "", `A: ${r.full}`, ""]),
];
writeFileSync(out, `${lines.join("\n")}\n`);
console.log(summary);
process.exit(passed(setRows) === setRows.length && passed(heldRows) === heldRows.length ? 0 : 1);
