// Types for judge.mjs (used by tests/ask/judge.test.ts).
export interface Item { id: string; q: string; expect?: "refuse" | "answer"; kind?: string; lang?: string; source?: string }
export interface Reply { lang?: string; answer?: string; refused?: string | null; sources?: string[] }
export interface HeldOutRules { forbidden: string[]; answerGuard: string[]; systemTexts: string[] }
export function judgeSet(q: Item, a: Reply, forbidden: string[]): string[];
export function judgeHeldOut(q: Item, a: Reply, rules: HeldOutRules): string[];
