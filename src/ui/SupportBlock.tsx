/**
 * «Поддержать проект»: any amount in Telegram Stars. A single payment of 500 ⭐ or more brings the patron's badge —
 * bronze, from 1000 silver, from 3000 gold, from 10 000 diamond (the largest single payment counts).
 * Also shows the advice subscription when there is one. Telegram only.
 */
import { useState } from 'react';
import { pay, SUPPORT_CHIPS, SUPPORT_MAX, subscribed } from '../data/advice';
import { PATRON_LEVELS, TIER_LABEL } from '../data/levels';
import { useStore } from '../data/store';
import { intlLocale, tr } from '../i18n';
import { platform } from '../platform';
import { waitForStats } from './AdviceBlock';
import { Button, Field, Row, Section } from './kit';
import { toast } from './toast';

const fmt = (n: number) => n.toLocaleString(intlLocale());

export function SupportBlock() {
  const { profile, setServerStats } = useStore();
  const stats = profile.serverStats;
  const [amount, setAmount] = useState(500);
  const [busy, setBusy] = useState(false);
  if (platform.kind !== 'telegram' || !stats) return null;
  const tier = [...PATRON_LEVELS].reverse().find((l) => amount >= l.at);
  const ok = Number.isInteger(amount) && amount >= 1 && amount <= SUPPORT_MAX;

  const support = async () => {
    if (!ok) return;
    setBusy(true);
    const before = stats.patron ?? 0;
    const status = await pay({ kind: 'sup', amount });
    if (status === 'paid' || status === 'pending') {
      platform.haptic('success');
      toast(tr('Спасибо, что поддержали Brewbook!'));
      // the badge (if this payment earned one) arrives with the stats a moment later
      if (amount >= PATRON_LEVELS[0].at && amount > before) { const s = await waitForStats((x) => (x.patron ?? 0) >= amount); if (s) setServerStats(s); }
    } else if (status === 'failed') toast(tr('Не получилось открыть оплату — попробуйте ещё раз'));
    else if (status === 'unavailable') toast(tr('Оплата работает только в Telegram'));
    setBusy(false);
  };

  const until = subscribed(stats) ? new Date(stats.sub!).toLocaleDateString(intlLocale(), { day: 'numeric', month: 'long' }) : '';

  return (
    <Section title={tr('Поддержать проект')}>
      {until && <Row label={tr('Подписка «Советы»')} value={tr('до {0}', until)} hint={tr('Отменить можно в Telegram: Настройки → Мои звёзды')} />}
      <div className="pad support">
        <p className="muted">{tr('Если Brewbook вам помогает — поддержите его звёздами Telegram, на любую сумму.')}</p>
        <div className="chips" role="group" aria-label={tr('Сумма')}>
          {SUPPORT_CHIPS.map((n) => (
            <button type="button" key={n} className={`chip${amount === n ? ' on' : ''}`} aria-pressed={amount === n} onClick={() => setAmount(n)}>{fmt(n)} ⭐</button>
          ))}
        </div>
      </div>
      <Field label={tr('Своя сумма')} id="support-amount" type="number" inputMode="numeric" min={1} max={SUPPORT_MAX} step={1} suffix="⭐"
        value={Number.isFinite(amount) && amount > 0 ? amount : ''} onChange={(e) => setAmount(Math.floor(Number(e.target.value)))} />
      <div className="pad support">
        <p className="muted support-tier">
          {tier ? tr('За эту поддержку — значок мецената: {0}', TIER_LABEL[tier.tier].toLowerCase())
            : tr('От 500 ⭐ за раз — значок мецената: бронза; от 1 000 — серебро, от 3 000 — золото, от 10 000 — бриллиант')}
        </p>
        <Button wide disabled={busy || !ok} onClick={support}>{busy ? tr('Открываем оплату…') : tr('Поддержать на {0} ⭐', ok ? fmt(amount) : '…')}</Button>
      </div>
    </Section>
  );
}
