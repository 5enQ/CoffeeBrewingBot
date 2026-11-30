/** Profile card: the own card in the Profile tab, its settings and sharing, and a card a friend sent */
import { useEffect, useMemo, useState } from 'react';
import { track } from '../data/track';
import { BASE_THEMES, buildCard, cardIsGlass, cardText, sendCardWidget, WIDGETS_CLOSED, MAX_SETUP, SECRET_THEMES, SPECIAL_THEMES, storeCard, unlockedThemes, type CardData, type UnlockedTheme } from '../data/card';
import { useStats } from '../data/stats';
import { RARE } from '../data/rare';
import { hasPhosphor, PHOSPHOR } from '../data/phosphor';
import { setVisitStyle } from '../appearance';
import { MAX_FEATURED, useBadges } from '../data/featured';
import { GEAR_CATS } from '../data/gear';
import { TIER_LABEL, type Tier } from '../data/achievements';
import type { IconKey } from '../data/methods';
import { prepareShare } from '../data/ratings';
import { uid, useStore } from '../data/store';
import { cardLinkFor } from '../data/share';
import { platform } from '../platform';
import { Icon, MethodIcon } from '../ui/icons';
import { Button, Field, Row, Screen, Section } from '../ui/kit';
import { BadgeChip } from '../ui/Badges';
import { useRouter } from '../router';
import { ProfileCard } from '../ui/ProfileCard';
import { copyText, toast } from '../ui/toast';
import { Toggle } from './Share';
import { tr } from '../i18n';

/** The card as it would be sent now (levels from the server's numbers when known) */
/** telegram — show the @username (on the own profile always; for sharing — as the user chose) */
export function useMyCard(telegram?: boolean): { card: CardData; unlocked: UnlockedTheme[]; verified: boolean; grants: string[]; rare: typeof RARE[number][] } {
  const { profile, gear } = useStore();
  const badges = useBadges();
  const { stats, verified, diamondNo, grants } = useStats();
  const tester = grants.includes('tester');
  const unlocked = useMemo(() => unlockedThemes(stats, tester), [stats, tester]);
  return { card: buildCard(profile, badges.featured, gear, stats, diamondNo, grants, telegram ?? profile.shareTelegram), unlocked, verified, grants,
    // rare lots brewed open their pictures; the test grant opens all
    rare: RARE.filter((r) => tester || (stats.rare ?? []).includes(r.id)) };
}

const TIERS: Tier[] = ['bronze', 'silver', 'gold', 'volume', 'diamond'];
const plural = (n: number, f: [string, string, string]) => {
  const a = n % 10, b = n % 100;
  return a === 1 && b !== 11 ? f[0] : a >= 2 && a <= 4 && (b < 12 || b > 14) ? f[1] : f[2];
};

const swatchClass = (t: { tier: Tier; look?: string } | { base: string }) => ('tier' in t ? (t.look === 'glass' ? 'base-glass' : `tier tier-${t.tier}`) : `base-${t.base}`);

/** Profile tab: the card itself, with "Поделиться" and "Настроить" */
export function MyCardBlock() {
  const { push } = useRouter();
  const { profile } = useStore();
  const { card } = useMyCard(true);
  return (
    <div className="my-card">
      <div className="pcard-stage"><ProfileCard card={card} /></div>
      {!profile.name.trim() && <p className="muted pad small-note">{tr('Добавьте имя, значки и фон в «Настроить» — так вас увидят друзья в карточке и в рецептах.')}</p>}
      <div className="my-card-actions">
        {/* as everywhere: the secondary action on the left, the main one on the right, under the thumb */}
        <Button kind="secondary" icon="edit" wide onClick={() => push({ name: 'cardEdit' })}>{tr('Настроить')}</Button>
        <Button icon="share" wide onClick={() => push({ name: 'cardShare' })}>{tr('Поделиться')}</Button>
      </div>
    </div>
  );
}

/** Everything shown on the card: name, @username, about, badges, background, setup */
export function CardEditScreen() {
  const { profile, gear, saveProfile } = useStore();
  const { push } = useRouter();
  const { card, unlocked, verified, grants, rare } = useMyCard(true);
  const badges = useBadges();
  const [pinMsg, setPinMsg] = useState('');
  const offered = new Set(GEAR_CATS.map((c) => c.id));
  const myGear = gear.filter((g) => offered.has(g.cat));
  const chosenIds = profile.cardGear ?? GEAR_CATS.map((c) => myGear.find((g) => g.cat === c.id)?.id).filter(Boolean) as string[];
  const current = profile.cardTheme ?? 'paper';
  // achievement backgrounds grouped by look: bronze, silver, gold, «Стакан», volume, diamond
  const groupOf = (u: UnlockedTheme) => u.look ?? u.tier;
  const GROUPS = [...TIERS.slice(0, 3), 'glass', ...TIERS.slice(3)] as const;
  const tiers = GROUPS.map((g) => [g, unlocked.filter((u) => groupOf(u) === g)] as const).filter(([, l]) => l.length);
  const found = unlocked.find((u) => u.key === current);
  const currentTier = found ? groupOf(found) : null;
  const chosenGroup = currentTier ? tiers.find(([t]) => t === currentTier)?.[1] : null;

  const toggleGear = (id: string) => {
    platform.haptic('select');
    const on = chosenIds.includes(id);
    if (!on && chosenIds.length >= MAX_SETUP) { toast(tr('На карточке до {0} предметов', MAX_SETUP)); return; }
    saveProfile({ ...profile, cardGear: on ? chosenIds.filter((x) => x !== id) : [...chosenIds, id] });
  };
  const toggleFeatured = (key: string) => {
    const cur = badges.featuredKeys;
    if (cur.includes(key)) { setPinMsg(''); saveProfile({ ...profile, featured: cur.filter((k) => k !== key) }); platform.haptic('select'); return; }
    if (cur.length >= MAX_FEATURED) { platform.haptic('error'); setPinMsg(tr('На карточке максимум {0} значка — сначала уберите один.', MAX_FEATURED)); return; }
    setPinMsg(''); platform.haptic('select');
    saveProfile({ ...profile, featured: [...cur, key] });
  };
  const addBadge = () => push({ name: 'badgeEdit', badge: { id: uid(), kind: 'sca', title: '', detail: '', year: '' }, isNew: true });
  useCardUpload();

  return (
    <Screen title={tr('Настроить профиль')} subtitle={tr('Всё, что видно на карточке')}>
      <div className="pcard-stage"><ProfileCard card={card} /></div>

      <Section title={tr('О себе')}>
        <Field label={tr('Имя')} id="profile-name" name="name" autoComplete="name" placeholder={tr('Как вас подписать')} value={profile.name} onChange={(e) => saveProfile({ ...profile, name: e.target.value })} />
        <Field label="Telegram" id="profile-tg" name="username" autoComplete="username" placeholder={tr('username без @')} value={profile.telegram} autoCapitalize="off" autoCorrect="off" spellCheck={false}
          onChange={(e) => saveProfile({ ...profile, telegram: e.target.value.replace(/^@/, '').replace(/[^A-Za-z0-9_]/g, '') })} />
        <textarea id="profile-about" className="profile-about field-area" rows={2} aria-label={tr('О себе')} placeholder={tr('Пара слов о себе')} maxLength={200}
          value={profile.about} onChange={(e) => saveProfile({ ...profile, about: e.target.value })} />
      </Section>

      <Section title={tr('Значки')} aside={<button type="button" className="icon-btn" onClick={addBadge} aria-label={tr('Добавить значок')}><Icon name="plus" /></button>} plain>
        {badges.all.length > 0 ? (
          <>
            <p className="muted pad">{tr('Отметьте до трёх — они видны на карточке и в рецептах, которыми вы делитесь. {0}/{1}', badges.featured.length, MAX_FEATURED)}</p>
            <div className="badge-pick-list">
              {badges.all.map((it) => {
                const on = badges.featuredKeys.includes(it.key);
                return (
                  <div key={it.key} className={'badge-pick' + (on ? ' on' : '')}>
                    <BadgeChip b={it.badge} onClick={it.own ? () => push({ name: 'badgeEdit', badge: it.own!, isNew: false }) : undefined} />
                    <button type="button" className="pin" aria-pressed={on} aria-label={on ? tr('Убрать с карточки') : tr('Показывать на карточке')} onClick={() => toggleFeatured(it.key)}>
                      <Icon name="star" size={20} filled={on} />
                    </button>
                  </div>
                );
              })}
            </div>
            {pinMsg && <p className="status warn pad">{pinMsg}</p>}
          </>
        ) : (
          <button type="button" className="badge-empty" onClick={addBadge}>
            <Icon name="medal" size={28} />
            <span><b>{tr('Добавьте сертификат или награду')}</b><small>{tr('SCA, Q Grader, места на чемпионатах. А за заварки значки появятся сами')}</small></span>
          </button>
        )}
      </Section>

      {!verified && platform.initData() && <p className="muted pad small-note">{tr('Сверяю заварки с сервером — фоны и значки на карточке подтверждает сервер.')}</p>}
      <Section title={tr('Фон')} plain>
        <div className="theme-picks">
          {BASE_THEMES.map((t) => (
            <button type="button" key={t.id} className={'theme-pick ' + swatchClass({ base: t.id }) + (current === t.id ? ' on' : '')} aria-pressed={current === t.id}
              onClick={() => { platform.haptic('select'); saveProfile({ ...profile, cardTheme: t.id }); }}>
              <span>{t.label}</span>
            </button>
          ))}
          {/* «Фосфор» — found with the Konami code on the profile tab; choosing it turns the whole app into the green monitor */}
          {hasPhosphor(profile) && SECRET_THEMES.map((t) => (
            <button type="button" key={t.id} className={'theme-pick base-' + t.id + (current === t.id ? ' on' : '')} aria-pressed={current === t.id}
              onClick={() => { platform.haptic('select'); saveProfile({ ...profile, cardTheme: t.id }); }}>
              <span>{t.label}</span><small>{tr('весь Brewbook')}</small>
            </button>
          ))}
          {/* special backgrounds the owner gave this person */}
          {SPECIAL_THEMES.filter((sp) => grants.includes(sp.id)).map((sp) => (
            <button type="button" key={sp.id} className={'theme-pick special-' + sp.id + (current === `special:${sp.id}` ? ' on' : '')} aria-pressed={current === `special:${sp.id}`}
              onClick={() => { platform.haptic('select'); saveProfile({ ...profile, cardTheme: `special:${sp.id}` }); }}>
              <span>{sp.label}</span><small>{sp.title}</small>
            </button>
          ))}
          {/* pictures for rare lots: Japan, eugenioides, liberica — after one brew of such a pack */}
          {rare.map((r) => (
            <button type="button" key={r.id} className={'theme-pick scene-' + r.id + (current === `rare:${r.id}` ? ' on' : '')} aria-pressed={current === `rare:${r.id}`}
              onClick={() => { platform.haptic('select'); saveProfile({ ...profile, cardTheme: `rare:${r.id}` }); }}>
              <span>{r.label}</span><small>{r.title}</small>
            </button>
          ))}
          {/* metal themes appear only once earned — like achievements, they are a surprise; one tile per tier */}
          {tiers.map(([tier, list]) => (
            <button type="button" key={tier} className={'theme-pick ' + swatchClass(list[0]) + (currentTier === tier ? ' on' : '')} aria-pressed={currentTier === tier}
              onClick={() => { platform.haptic('select'); if (currentTier !== tier) saveProfile({ ...profile, cardTheme: list[0].key }); }}>
              <span>{tier === 'glass' ? tr('Стакан') : TIER_LABEL[tier]}</span><small>{list.length > 1 ? `${list.length} ${plural(list.length, [tr('значок'), tr('значка'), tr('значков')])}` : list[0].label}</small>
            </button>
          ))}
        </div>
        {chosenGroup && chosenGroup.length > 1 && (
          <div className="icon-picks" role="radiogroup" aria-label={tr('Иконка в углу')}>
            <p className="muted small-note">{tr('Иконка в углу — какое достижение показать:')}</p>
            <div className="icon-pick-row">
              {chosenGroup.map((u) => {
                const icon = u.icon;
                return (
                  <button type="button" key={u.key} role="radio" aria-checked={current === u.key} aria-label={u.label} title={u.label}
                    className={'icon-pick ' + swatchClass(u) + (current === u.key ? ' on' : '')}
                    onClick={() => { platform.haptic('select'); saveProfile({ ...profile, cardTheme: u.key }); }}>
                    <MethodIcon icon={icon as IconKey} size={30} />
                  </button>
                );
              })}
            </div>
            <p className="muted small-note">{chosenGroup.find((u) => u.key === current)?.label}</p>
          </div>
        )}
      </Section>

      <Section title={tr('Сетап')} plain>
        {myGear.length ? (
          <div className="chips">
            {myGear.map((g) => (
              <button type="button" key={g.id} className={'chip' + (chosenIds.includes(g.id) ? ' on' : '')} aria-pressed={chosenIds.includes(g.id)} onClick={() => toggleGear(g.id)}>{g.name}</button>
            ))}
          </div>
        ) : <p className="muted pad">{tr('Добавьте оборудование в профиле — оно появится на карточке.')}</p>}
      </Section>
    </Screen>
  );
}

/**
 * Keep the shared card on the server up to date: the link never changes, so friends who already have it
 * see the new version after edits. Only in Telegram (the server needs a signed user).
 */
function useCardUpload() {
  const { card } = useMyCard(false);
  const key = JSON.stringify(card);
  useEffect(() => {
    if (!platform.initData()) return;
    const t = setTimeout(() => { storeCard(card); }, 1500);
    return () => clearTimeout(t);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Share the card: the only choice here is whether the Telegram link goes with it */
export function CardShareScreen() {
  const { profile, saveProfile } = useStore();
  const { card, grants } = useMyCard(false);
  // the card as a Telegram widget: for now only in the chat with the bot (Telegram does not forward widgets yet),
  // so it is offered to the people who test things; hidden while Telegram refuses widgets to the bot (the server
  // tries again once a day, and the row comes back by itself)
  const [refused, setRefused] = useState(false);
  const widgetOk = platform.kind === 'telegram' && grants.some((g) => g === 'beta' || g === 'tester' || g === 'dev')
    && profile.serverStats?.widgets !== false && !refused;
  const [widgetBusy, setWidgetBusy] = useState(false);
  const sendWidget = async () => {
    setWidgetBusy(true);
    const err = await sendCardWidget(card, link);
    setWidgetBusy(false);
    if (err === WIDGETS_CLOSED) { setRefused(true); toast(tr('Telegram пока не пускает живые карточки от ботов. Отправьте профиль ссылкой — кнопка внизу.')); return; }
    if (err) { toast(tr('Не получилось отправить карточку: {0}', err)); return; }
    platform.haptic('success'); track('share.card');
    toast(tr('Карточка в чате с ботом'));
  };
  const [link, setLink] = useState('');
  const [prepared, setPrepared] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const key = JSON.stringify(card);
  const tg = profile.telegram.trim();

  // the link is prepared in advance, so sending happens right on tap (Telegram needs the message ready)
  useEffect(() => {
    let alive = true;
    setLink(''); setPrepared(null);
    const t = setTimeout(async () => {
      const id = await storeCard(card);
      if (!alive || !id) return;
      const l = cardLinkFor(id);
      setLink(l);
      if (platform.shareMessage && l.startsWith('https://t.me/')) {
        const [title, ...rest] = cardText(card).split('\n');
        const pid = await prepareShare(title, rest.join('\n'), l);
        if (alive) setPrepared(pid);
      }
    }, 400);
    return () => { alive = false; clearTimeout(t); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = async () => {
    if (!link) return;
    setBusy(true);
    try {
      if (prepared && platform.shareMessage) {
        const sent = await platform.shareMessage(prepared);
        if (sent) { platform.haptic('success'); track('share.card'); return; }
        if (sent === false) return;
      }
      const res = await platform.share(cardText(card), link);
      if (res !== 'failed') track('share.card');
      if (res === 'copied') toast(tr('Ссылка на профиль скопирована'));
      if (res === 'failed') toast(tr('Не получилось отправить'));
    } finally { setBusy(false); }
  };
  const copy = async () => { const ok = await copyText(`${cardText(card)}\n\n${link}`); toast(ok ? tr('Скопировано') : tr('Не получилось скопировать')); };

  return (
    <Screen title={tr('Поделиться профилем')} subtitle={tr('Так карточку увидят друзья')}
      footer={<div className="footer-actions">
        <button type="button" className="round-btn" onClick={copy} disabled={!link} aria-label={tr('Скопировать ссылку')}><Icon name="copy" /></button>
        <Button icon="share" wide onClick={send} disabled={!link || busy}>{link ? (platform.kind === 'telegram' ? tr('Отправить в Telegram') : tr('Поделиться')) : platform.initData() ? tr('Готовлю ссылку…') : tr('Поделиться можно из Telegram')}</Button>
      </div>}>
      <div className="pcard-stage"><ProfileCard card={card} /></div>
      <div className="group">
        <Toggle id="card-tg" label={tr('Ссылка на мой Telegram')} checked={profile.shareTelegram && !!tg} disabled={!tg}
          hint={tg ? tr('Друг сможет написать @{0}', tg) : tr('Укажите username в «Настроить»')} onChange={(v) => saveProfile({ ...profile, shareTelegram: v })} />
      </div>
      <p className="muted pad">{tr('Друг получит ссылку: карточка откроется в приложении. Ссылка не меняется — после правок друзья увидят новую версию.')}</p>
      {widgetOk && (
        <div className="group">
          <Row label={tr('Живая карточка в чате с ботом')} chevron={!cardIsGlass(card)} onClick={link && !widgetBusy && !cardIsGlass(card) ? sendWidget : undefined}
            hint={cardIsGlass(card) ? tr('Фон «Стакан» карточкой не отправить — выберите другой')
              : tr('Бот пришлёт карточку сообщением: она покачивается и наклоняется за пальцем. Переслать её друзьям можно будет, когда Telegram это разрешит.')} />
        </div>
      )}
    </Screen>
  );
}

export function CardViewScreen({ card }: { card: CardData }) {
  // a friend in the green-monitor style: their profile opens in it, and the app turns back on leaving
  const style = 'base' in card.theme && card.theme.base === PHOSPHOR ? PHOSPHOR : null;
  useEffect(() => {
    if (!style) return;
    setVisitStyle(style);
    return () => setVisitStyle(null);
  }, [style]);
  return (
    <Screen title={card.name} subtitle={tr('Профиль в Brewbook')}>
      <div className="pcard-stage"><ProfileCard card={card} /></div>
      {/* in a row of its own: a «wide» button grows along its row, and in the screen's column that was 250 px of height */}
      {card.username && <div className="card-view-actions"><Button kind="secondary" wide onClick={() => platform.openLink(`https://t.me/${card.username}`)}>{tr('Написать @{0}', card.username)}</Button></div>}
    </Screen>
  );
}
