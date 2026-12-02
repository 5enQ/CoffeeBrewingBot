/**
 * «Как сделать лучше» and support of the project: the app's side. The advice itself is worked out on the server by
 * rules nobody else sees (worker/src/advice.ts); the app sends the rated brew and shows what comes back.
 * Payments are Telegram Stars: the server makes the invoice, Telegram shows it (WebApp.openInvoice), the server hears
 * of the payment from Telegram and the app reads the result from its stats.
 */
import { RATINGS_API } from '../config';
import { getLocale, tr } from '../i18n';
import { platform } from '../platform';
import { extraction } from './extraction';
import type { ServerStats } from './stats';
import type { Bean, Brew } from './store';

/** what the server reads about a brew (worker AdviceInput): numbers and a few words, no notes, no names */
export function adviceInput(b: Brew, bean: Bean | null | undefined, brews: Brew[]) {
  const roasted = bean?.roastDate ? Date.parse(bean.roastDate) : NaN;
  const history = brews.filter((x) => x.id !== b.id && x.methodId === b.methodId && x.beanId && x.beanId === b.beanId && x.rating > 0 && x.dose > 0)
    .sort((x, y) => y.date - x.date).slice(0, 20)
    .map((x) => ({ date: x.date, rating: x.rating, ratio: Math.round((x.water / x.dose) * 10) / 10, temp: x.temp, time: x.time, grindValue: x.grindValue }));
  return {
    id: b.id, method: b.methodId, rating: b.rating, taste: b.taste, descriptors: b.descriptors,
    dose: b.dose, water: b.water, temp: b.temp, time: b.time, grindValue: b.grindValue, grindUnit: b.grindUnit,
    ppm: b.ppm, tds: b.tds, ey: extraction(b) ?? undefined,
    bean: bean ? { process: bean.process || undefined, roastLevel: bean.roastLevel || undefined, country: bean.country || undefined, variety: bean.variety || undefined,
      roastedDaysAgo: Number.isFinite(roasted) ? Math.max(0, Math.floor((b.date - roasted) / 86_400_000)) : undefined } : undefined,
    history,
  };
}

export interface AdviceItem { id: string; topic?: string; text: string; why?: string }
export type AdviceAnswer =
  | { kind: 'advice'; advice: AdviceItem[]; trialLeft: number; sub?: number }
  | { kind: 'locked' }
  | { kind: 'error'; error: string };

/** the advice is offered in Telegram, when the server has its rules, for a rated brew (not a cupping session) */
export const adviceOffered = (stats: ServerStats | null | undefined, b: Brew) =>
  platform.kind === 'telegram' && !!stats?.advice && b.rating > 0 && !b.cva && !b.sample && b.methodId !== 'cupping';

export const subscribed = (stats: ServerStats | null | undefined) => !!stats?.sub && stats.sub > Date.now();

export async function getAdvice(b: Brew, bean: Bean | null | undefined, brews: Brew[]): Promise<AdviceAnswer> {
  const initData = platform.initData();
  if (!RATINGS_API || !initData) return { kind: 'error', error: tr('Работает только в Telegram') };
  try {
    const r = await fetch(`${RATINGS_API}/advice`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ initData, brew: adviceInput(b, bean, brews), lang: getLocale() }) });
    if (!r.ok) return { kind: 'error', error: r.status === 404 ? tr('Советы пока не готовы') : tr('Не получилось получить совет — попробуйте ещё раз') };
    const j = await r.json() as { advice?: AdviceItem[]; locked?: boolean; trialLeft?: number; sub?: number };
    if (j.locked) return { kind: 'locked' };
    return { kind: 'advice', advice: j.advice ?? [], trialLeft: j.trialLeft ?? 0, sub: j.sub };
  } catch { return { kind: 'error', error: tr('Нет связи с сервером') }; }
}

/** Telegram's answer to an invoice: paid, cancelled, failed, pending (Stars on the way) */
export type PayStatus = 'paid' | 'cancelled' | 'failed' | 'pending' | 'unavailable';

/** pay in Stars: the subscription, or support of the given amount */
export async function pay(what: { kind: 'sub' } | { kind: 'sup'; amount: number }): Promise<PayStatus> {
  const initData = platform.initData();
  const wa = (window as unknown as { Telegram?: { WebApp?: { openInvoice?: (url: string, cb: (s: string) => void) => void } } }).Telegram?.WebApp;
  if (!RATINGS_API || !initData || !wa?.openInvoice) return 'unavailable';
  try {
    const r = await fetch(`${RATINGS_API}/pay/invoice`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ initData, what: what.kind, amount: what.kind === 'sup' ? what.amount : undefined, lang: getLocale() }) });
    if (!r.ok) return 'failed';
    const { link } = await r.json() as { link?: string };
    if (!link) return 'failed';
    return await new Promise<PayStatus>((done) => wa.openInvoice!(link, (s) => done((['paid', 'cancelled', 'failed', 'pending'] as const).find((x) => x === s) ?? 'failed')));
  } catch { return 'failed'; }
}

/** the support amounts offered as chips, and the patron's tiers they open (by a single payment) */
export const SUPPORT_CHIPS = [100, 500, 1000, 3000, 10000];
export const SUPPORT_MAX = 10000;
export const SUB_PRICE = 100;
