// Medication recall drill: grades what the student wrote from memory against the app's own medication facts. One plain call, no tools, no web.
const { complete } = require('./ai');
const SYSTEM = `You grade a nursing student's recall of medications. For each medication you get reference facts (class, what it does, things to watch for, nursing points) and what the student wrote from memory.
Grade ONLY what they wrote against the reference facts, in plain, generous terms: wording does not need to match, and correct extra detail is fine. The key is whether they know what the medication is for (its class and purpose) and any important safety point they chose to mention.
score 2 = clearly knows the class or purpose (and nothing important is wrong). score 1 = partly right or vague. score 0 = blank, wrong, or off topic.
For each medication give a short "got" (what they got right, 1 sentence, or empty) and "missed" (the main thing they missed or got wrong, 1 sentence, or empty if score is 2). Never invent facts that are not in the reference. Do not give doses.
Reply with JSON only, no other text, in exactly this shape: {"results":[{"i":0,"score":2,"got":"...","missed":"..."}]} with one entry per medication, using the same i numbers you were given.`;
const cap = (s, n) => String(s == null ? '' : s).replace(/\r/g, '').slice(0, n);
function build(payload) {
  const items = (Array.isArray(payload && payload.items) ? payload.items : []).slice(0, 12);
  const text = items.map((x, i) => `#${i}: ${cap(x.name, 80)}\nReference: class ${cap(x.cls, 200)}. Does: ${cap(x.does, 700)}. Watch for: ${cap(x.watch, 500)}. Nursing points: ${cap(x.nsg, 500)}\nStudent wrote: ${cap(x.answer, 1200) || '(nothing)'}`).join('\n\n');
  return { system: SYSTEM, messages: [{ role: 'user', content: text }], n: items.length };
}
async function grade(payload, deps) {
  const { parseGrade } = require('../renderer/medrecalllogic.js');
  const b = build(payload);
  if (!b.n) throw new Error('Nothing to grade.');
  const out = await (deps.complete || complete)({ key: deps.key, system: b.system, messages: b.messages, maxTokens: 1500 });
  const r = parseGrade(out, b.n);
  if (!r) throw new Error('The AI reply could not be read.');
  return r;
}
module.exports = { grade, build, SYSTEM };
