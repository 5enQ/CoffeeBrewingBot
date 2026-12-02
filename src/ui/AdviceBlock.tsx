/**
 * «Как сделать лучше» under a rated brew: the server's advice by rules (data/advice.ts). Three brews free, then by
 * subscription (100 ⭐ a month, Telegram Stars). Shown only in Telegram and once the server has its rules.
 */
import { useState } from 'react';
import { adviceOffered, getAdvice, pay, SUB_PRICE, subscribed, type AdviceItem } from '../data/advice';
import { fetchServerStats } from '../data/stats';
import { useStore, type Bean, type Brew } from '../data/store';
import { intlLocale, tr } from '../i18n';
import { platform } from '../platform';
import { Button, Section } from './kit';
import { Swap } from './motion';
import { toast } from './toast';

/** after Telegram says «paid» the server hears of it a moment later: ask a few times */
export async function waitForStats(done: (s: NonNullable<Awaited<ReturnType<typeof fetchServerStats>>>) => boolean) {
  for (let i = 0; i < 8; i++) {
    const s = await fetchServerStats();
    if (s && done(s)) return s;
    await new Promise((r) => setTimeout(r, 1500));
  }
  return null;
}

export function AdviceBlock({ brew, bean }: { brew: Brew; bean: Bean | null | undefined }) {
  const { brews, profile, setServerStats } = useStore();
  const stats = profile.serverStats;
  const [state, setState] = useState<'idle' | 'busy' | 'locked' | 'paying'>('idle');
  const [advice, setAdvice] = useState<AdviceItem[] | null>(null);
  if (!adviceOffered(stats, brew)) return null;
  const sub = subscribed(stats);
  const trial = stats?.trialLeft ?? 0;

  const ask = async () => {
    setState('busy');
    const r = await getAdvice(brew, bean, brews);
    if (r.kind === 'error') { setState('idle'); toast(r.error); return; }
    if (r.kind === 'locked') { setState('locked'); return; }
    setAdvice(r.advice); setState('idle');
    if (stats && (r.trialLeft !== stats.trialLeft || r.sub !== stats.sub)) setServerStats({ ...stats, trialLeft: r.trialLeft, sub: r.sub });
  };

  const subscribe = async () => {
    setState('paying');
    const status = await pay({ kind: 'sub' });
    if (status === 'paid' || status === 'pending') {
      const s = await waitForStats((x) => !!x.sub && x.sub > Date.now());
      if (s) { setServerStats(s); platform.haptic('success'); toast(tr('Подписка оформлена — спасибо!')); await ask(); return; }
      toast(tr('Оплата прошла, подписка появится через минуту'));
    } else if (status === 'failed') toast(tr('Не получилось открыть оплату — попробуйте ещё раз'));
    else if (status === 'unavailable') toast(tr('Оплата работает только в Telegram'));
    setState('locked');
  };

  const until = sub && stats?.sub ? new Date(stats.sub).toLocaleDateString(intlLocale(), { day: 'numeric', month: 'long' }) : '';
  const hint = sub ? tr('Подписка до {0}', until) : trial > 0 ? tr('Бесплатных советов: {0} из 3', String(trial)) : tr('По подписке, {0} ⭐ в месяц', String(SUB_PRICE));

  return (
    <Section title={tr('Как сделать лучше')}>
      <Swap id={advice ? 'advice' : state === 'locked' || state === 'paying' ? 'paywall' : 'ask'} className="advice-swap">
      {advice ? (
        advice.length ? (
          <ul className="advice-list">
            {advice.map((a) => <li key={a.id}><p>{a.text}</p>{a.why && <small className="muted">{a.why}</small>}</li>)}
          </ul>
        ) : <p className="muted pad">{tr('Советовать нечего: по этой заварке всё в порядке. Попробуйте повторить её.')}</p>
      ) : state === 'locked' || state === 'paying' ? (
        <div className="advice-paywall pad">
          <p><b>{tr('Бесплатные советы закончились')}</b></p>
          <p className="muted">{tr('С подпиской «Советы» под каждой оценённой заваркой — что поменять в следующий раз: помол, температуру, пропорцию, время.')}</p>
          <Button wide disabled={state === 'paying'} onClick={subscribe}>{state === 'paying' ? tr('Открываем оплату…') : tr('Оформить за {0} ⭐ в месяц', String(SUB_PRICE))}</Button>
          <small className="muted">{tr('Продлевается каждые 30 дней, отменить можно в Telegram: Настройки → Мои звёзды. Условия — команда /terms в боте.')}</small>
        </div>
      ) : (
        <div className="pad advice-ask">
          <p className="muted">{tr('Советы по этой заварке: что поменять, чтобы в следующий раз вышло вкуснее.')}</p>
          <Button kind="secondary" wide disabled={state === 'busy'} onClick={ask}>{state === 'busy' ? tr('Подбираем советы…') : tr('Показать советы')}</Button>
          <small className="muted">{hint}</small>
        </div>
      )}
      </Swap>
    </Section>
  );
}
