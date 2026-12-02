/**
 * Telegram Stars: the advice subscription and support of the project. Digital goods in bots and Mini Apps are paid in
 * Stars only (Telegram's rule), so both go through Stars invoices; the app opens them with WebApp.openInvoice.
 *
 * Payload of an invoice: «sub:<account>» or «sup:<account>:<amount>» — what the payment is for and whose it is.
 */
import { api } from './widget.ts';
import { say, type Lang } from './lang.ts';

/** the subscription: 100 Stars every 30 days (the only period Telegram allows) */
export const SUB_PRICE = 100;
export const SUB_PERIOD = 30 * 24 * 3600;
/** advice before a subscription: three brews */
export const TRIAL = 3;
/** support of the project: any amount up to this many Stars in one payment */
export const SUPPORT_MAX = 10000;

export type PatronTier = 'bronze' | 'silver' | 'gold' | 'diamond';
/** the patron's badge by the largest single payment */
export const PATRON: [number, PatronTier][] = [[10000, 'diamond'], [3000, 'gold'], [1000, 'silver'], [500, 'bronze']];
export const patronTier = (best: number): PatronTier | null => PATRON.find(([n]) => best >= n)?.[1] ?? null;

export type Payload = { kind: 'sub'; account: string } | { kind: 'sup'; account: string; amount: number };

export function readPayload(p: string): Payload | null {
  const m = p.match(/^(sub|sup):([\w-]{4,40})(?::(\d{1,6}))?$/);
  if (!m) return null;
  if (m[1] === 'sub') return m[3] ? null : { kind: 'sub', account: m[2] };
  const amount = Number(m[3]);
  return amount >= 1 && amount <= SUPPORT_MAX ? { kind: 'sup', account: m[2], amount } : null;
}

/** the link the app opens; null — Telegram refused (the reason in the log) */
export async function invoiceLink(token: string, p: Payload, lang: Lang): Promise<string | null> {
  const body = p.kind === 'sub'
    ? { title: say(lang, 'Brewbook: советы', 'Brewbook: advice'),
        description: say(lang, 'Советы, как сделать заварку лучше, после каждой оценки. Продлевается каждые 30 дней, отменить можно в любой момент.',
          'Advice on making each brew better, after every rating. Renews every 30 days, cancel any time.'),
        payload: `sub:${p.account}`, currency: 'XTR', prices: [{ label: say(lang, 'Подписка на месяц', 'A month'), amount: SUB_PRICE }], subscription_period: SUB_PERIOD }
    : { title: say(lang, 'Поддержать Brewbook', 'Support Brewbook'),
        description: say(lang, 'Спасибо, что помогаете приложению расти!', 'Thank you for helping the app grow!'),
        payload: `sup:${p.account}:${p.amount}`, currency: 'XTR', prices: [{ label: say(lang, 'Поддержка', 'Support'), amount: p.amount }] };
  const r = await api(token, 'createInvoiceLink', body);
  if (!r.ok) console.log('invoice refused', p.kind, r.description);
  const link = (r as { result?: unknown }).result;
  return r.ok && typeof link === 'string' ? link : null;
}

/** /paysupport and /terms: Telegram asks every bot that sells to answer them */
export const PAY_SUPPORT = (lang: Lang) => say(lang,
  'Вопрос об оплате? Опишите следующим сообщением, что случилось, — оно уйдёт разработчику, он ответит вам в Telegram и, если что-то пошло не так, вернёт звёзды. Подписку можно отменить в Telegram: Настройки → Мои звёзды.',
  'A question about a payment? Describe what happened in your next message — it goes to the developer, who answers you in Telegram and refunds the Stars if something went wrong. Cancel the subscription in Telegram: Settings → My Stars.');
export const TERMS = (lang: Lang) => say(lang,
  'Условия Brewbook\n\n• Подписка «Советы» — 100 ⭐ за 30 дней, продлевается сама, пока её не отменят (Настройки → Мои звёзды). Советы — рекомендации по заварке, а не гарантия вкуса.\n• Первые три совета бесплатно.\n• Поддержка проекта — добровольный платёж; за разовую поддержку от 500 ⭐ — значок мецената.\n• Если оплата прошла, а доступ не появился, — /paysupport, вернём звёзды.',
  'Brewbook terms\n\n• The «Advice» subscription is 100 ⭐ for 30 days and renews until cancelled (Settings → My Stars). Advice is guidance on brewing, not a promise of taste.\n• The first three pieces of advice are free.\n• Supporting the project is voluntary; a single payment of 500 ⭐ or more brings a patron badge.\n• If you paid and got no access — /paysupport, we refund the Stars.');

export const tellUser = (token: string, chat: string | number, text: string) => api(token, 'sendMessage', { chat_id: Number(chat), text, link_preview_options: { is_disabled: true } });
