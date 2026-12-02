/**
 * «Как сделать лучше»: advice on a rated brew, by rules.
 *
 * The engine is public; the rules are not. They live in a private repository and reach the server as data
 * (POST /advice/rules with the upload token), so nobody reads them from the app or from this code.
 *
 * Rules file (JSON):
 *   { "version": "2026-12-02", "limit": 3, "rules": [Rule, …] }
 * Rule:
 *   { "id": "sour-short", "topic": "grind", "weight": 10,
 *     "when": Cond,
 *     "say": { "ru": "Кислит при коротком времени ({time} с): смелите мельче", "en": "…" },
 *     "why": { "ru": "…", "en": "…" } }                       — optional, the reason under the advice
 * Cond — one of:
 *   { "all": [Cond, …] } · { "any": [Cond, …] } · { "not": Cond }
 *   { "fact": "taste.acidity", "gte": 4 }    ops: eq ne in nin gt gte lt lte between [a, b] has (a list contains) exists (true/false)
 * Facts (Facts below): the brew as the app sends it plus what the server works out — ratio, ey, ratioDelta…
 * The advice with the highest weight wins; one per topic; at most `limit`. {fact} in the text is the fact's value.
 */
import type { Lang } from './lang.ts';

export type Cond =
  | { all: Cond[] } | { any: Cond[] } | { not: Cond }
  | ({ fact: string } & Partial<Record<'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte', number | string | boolean>>
    & { in?: (string | number)[]; nin?: (string | number)[]; between?: [number, number]; has?: string | number; exists?: boolean });

export interface Rule {
  id: string;
  topic?: string;
  weight?: number;
  when: Cond;
  say: Partial<Record<Lang, string>>;
  why?: Partial<Record<Lang, string>>;
}

export interface Rules { version?: string; limit?: number; rules: Rule[] }

/** a past brew of the same bean and method, as the app sends it */
export interface PastBrew { date: number; rating: number; ratio: number; temp: number; time: number; grindValue?: number }

/** what the app sends about the rated brew (data/advice.ts adviceInput) */
export interface AdviceInput {
  id: string;
  method: string;
  rating: number;
  taste: { acidity: number; sweetness: number; bitterness: number; body: number };
  descriptors: string[];
  dose: number;
  water: number;
  temp: number;
  time: number;
  grindValue?: number;
  grindUnit?: string;
  ppm?: number;
  tds?: number;
  ey?: number;
  bean?: { process?: string; roastLevel?: string; country?: string; variety?: string; roastedDaysAgo?: number };
  history?: PastBrew[];
}

export type Facts = Record<string, unknown>;

const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : undefined);
const str = (v: unknown, n = 60) => (typeof v === 'string' && v.length ? v.slice(0, n) : undefined);

/** the app's data, checked: only numbers in range and short strings get through */
export function readInput(raw: unknown): AdviceInput | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const t = (r.taste ?? {}) as Record<string, unknown>;
  const id = str(r.id, 40), method = str(r.method, 30);
  const rating = num(r.rating, 0, 5), dose = num(r.dose, 0.1, 2000), water = num(r.water, 1, 20000), time = num(r.time, 0, 86400 * 2);
  if (!id || !/^[\w-]+$/.test(id) || !method || rating === undefined || dose === undefined || water === undefined || time === undefined) return null;
  const b = (r.bean ?? undefined) as Record<string, unknown> | undefined;
  const hist = Array.isArray(r.history) ? r.history.slice(0, 20).map((h) => {
    const x = (h ?? {}) as Record<string, unknown>;
    return { date: num(x.date, 0, 1e14) ?? 0, rating: num(x.rating, 0, 5) ?? 0, ratio: num(x.ratio, 0, 100) ?? 0, temp: num(x.temp, 0, 100) ?? 0,
      time: num(x.time, 0, 86400 * 2) ?? 0, grindValue: num(x.grindValue, 0, 5000) };
  }) : undefined;
  return {
    id, method, rating,
    taste: { acidity: num(t.acidity, 0, 5) ?? 0, sweetness: num(t.sweetness, 0, 5) ?? 0, bitterness: num(t.bitterness, 0, 5) ?? 0, body: num(t.body, 0, 5) ?? 0 },
    descriptors: Array.isArray(r.descriptors) ? r.descriptors.slice(0, 40).map((d) => str(d, 40)).filter((d): d is string => !!d) : [],
    dose, water, temp: num(r.temp, 0, 100) ?? 0, time,
    grindValue: num(r.grindValue, 0, 5000), grindUnit: str(r.grindUnit, 10),
    ppm: num(r.ppm, 0, 2000), tds: num(r.tds, 0, 30), ey: num(r.ey, 0, 40),
    bean: b && typeof b === 'object' ? { process: str(b.process), roastLevel: str(b.roastLevel), country: str(b.country), variety: str(b.variety),
      roastedDaysAgo: num(b.roastedDaysAgo, 0, 3650) } : undefined,
    history: hist,
  };
}

/** the facts rules look at: the brew, and what follows from it and from the person's best brew of this bean */
export function factsOf(b: AdviceInput): Facts {
  const ratio = b.water / b.dose;
  const best = (b.history ?? []).filter((h) => h.rating > b.rating).sort((x, y) => y.rating - x.rating || y.date - x.date)[0];
  const f: Facts = {
    method: b.method, rating: b.rating, taste: b.taste, descriptors: b.descriptors,
    dose: b.dose, water: b.water, ratio: Math.round(ratio * 10) / 10, temp: b.temp, time: b.time,
    grindValue: b.grindValue, grindUnit: b.grindUnit, ppm: b.ppm, tds: b.tds, ey: b.ey,
    bean: b.bean ?? {}, brews: (b.history ?? []).length,
  };
  if (best) {
    f.best = best;
    f.bestDelta = {
      rating: best.rating - b.rating, ratio: Math.round((best.ratio - ratio) * 10) / 10, temp: best.temp - b.temp, time: best.time - b.time,
      grindValue: best.grindValue !== undefined && b.grindValue !== undefined ? best.grindValue - b.grindValue : undefined,
    };
  }
  return f;
}

const get = (f: Facts, path: string): unknown => path.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), f);

export function holds(c: Cond, f: Facts): boolean {
  if ('all' in c) return c.all.every((x) => holds(x, f));
  if ('any' in c) return c.any.some((x) => holds(x, f));
  if ('not' in c) return !holds(c.not, f);
  const v = get(f, c.fact);
  if (c.exists !== undefined && (v !== undefined && v !== null) !== c.exists) return false;
  if (c.eq !== undefined && v !== c.eq) return false;
  if (c.ne !== undefined && v === c.ne) return false;
  if (c.in && !c.in.includes(v as string | number)) return false;
  if (c.nin && c.nin.includes(v as string | number)) return false;
  if (c.has !== undefined && !(Array.isArray(v) && v.includes(c.has))) return false;
  const cmp = ['gt', 'gte', 'lt', 'lte', 'between'] as const;
  if (cmp.some((k) => c[k] !== undefined)) {
    if (typeof v !== 'number') return false;
    if (c.gt !== undefined && !(v > (c.gt as number))) return false;
    if (c.gte !== undefined && !(v >= (c.gte as number))) return false;
    if (c.lt !== undefined && !(v < (c.lt as number))) return false;
    if (c.lte !== undefined && !(v <= (c.lte as number))) return false;
    if (c.between && !(v >= c.between[0] && v <= c.between[1])) return false;
  }
  return true;
}

const fmt = (v: unknown) => (typeof v === 'number' ? String(Math.round(v * 10) / 10).replace('.', ',') : String(v ?? ''));

export interface Advice { id: string; topic?: string; text: string; why?: string }

/** the advice for a brew: rules that hold, strongest first, one per topic */
export function advise(rules: Rules, input: AdviceInput, lang: Lang): Advice[] {
  const f = factsOf(input);
  const fill = (s: string) => s.replace(/\{([\w.]+)\}/g, (_m, k: string) => fmt(get(f, k)));
  const hits = rules.rules.filter((r) => { try { return holds(r.when, f); } catch { return false; } })
    .sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0));
  const topics = new Set<string>();
  const out: Advice[] = [];
  for (const r of hits) {
    if (r.topic && topics.has(r.topic)) continue;
    const text = r.say[lang] ?? r.say.ru ?? r.say.en;
    if (!text) continue;
    if (r.topic) topics.add(r.topic);
    const why = r.why?.[lang] ?? r.why?.ru ?? r.why?.en;
    out.push({ id: r.id, topic: r.topic, text: fill(text), ...(why ? { why: fill(why) } : {}) });
    if (out.length >= (rules.limit ?? 3)) break;
  }
  return out;
}

/** a rules file as uploaded: the shape is checked, so a broken file is refused instead of breaking the advice */
export function checkRules(raw: unknown): { ok: true; rules: Rules } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || !Array.isArray((raw as Rules).rules)) return { ok: false, error: 'no rules list' };
  const r = raw as Rules;
  const ids = new Set<string>();
  const cond = (c: unknown, at: string): string | null => {
    if (!c || typeof c !== 'object') return `${at}: not a condition`;
    const o = c as Record<string, unknown>;
    if ('all' in o || 'any' in o) {
      const l = (o.all ?? o.any) as unknown;
      if (!Array.isArray(l)) return `${at}: all/any wants a list`;
      for (let i = 0; i < l.length; i++) { const e = cond(l[i], `${at}.${i}`); if (e) return e; }
      return null;
    }
    if ('not' in o) return cond(o.not, `${at}.not`);
    if (typeof o.fact !== 'string') return `${at}: no fact`;
    const known = ['fact', 'eq', 'ne', 'in', 'nin', 'gt', 'gte', 'lt', 'lte', 'between', 'has', 'exists'];
    const bad = Object.keys(o).find((k) => !known.includes(k));
    return bad ? `${at}: unknown «${bad}»` : null;
  };
  for (let i = 0; i < r.rules.length; i++) {
    const x = r.rules[i];
    if (!x || typeof x.id !== 'string' || !x.id) return { ok: false, error: `rule ${i}: no id` };
    if (ids.has(x.id)) return { ok: false, error: `rule ${x.id}: id twice` };
    ids.add(x.id);
    if (!x.say || typeof x.say !== 'object' || !(x.say.ru || x.say.en)) return { ok: false, error: `rule ${x.id}: nothing to say` };
    const e = cond(x.when, `rule ${x.id}`);
    if (e) return { ok: false, error: e };
  }
  return { ok: true, rules: r };
}
