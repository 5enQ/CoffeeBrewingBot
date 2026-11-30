/**
 * Colored panels in Profile:
 *  - the tester's panel (grant «Тестировщик»; the owner has it too): what to check, report a bug, diagnostics;
 *  - the owner's checklist editor (inside the owner's panel).
 */
import { useEffect, useState, type ReactNode } from 'react';
import { RATINGS_API } from '../config';
import { useStore } from '../data/store';
import { adminCall, type AdminData } from '../data/lookup';
import { answerCheck, diagnostics, diagText, leaveTesting, loadChecks, sendReport, setDiagExtra, setReleaseNotes, shrinkImage, type CheckItem } from '../data/tester';
import { myTelegramId } from '../data/ratings';
import { Toggle } from './Share';
import { platform, serverTrouble } from '../platform';
import { requestTiltPermission } from '../platform/web';
import { gravityOf, lookOf, rollOf, tiltInfo } from '../data/tilt';
import { Button, Section } from '../ui/kit';
import { Icon } from '../ui/icons';
import { HOLIDAYS, getPreview, setPreview, type HolidayPreview as HolidayPreviewValue } from '../data/holidays';
import { playFireworks } from '../ui/Holiday';
import { copyText, toast } from '../ui/toast';
import { intlLocale, tr } from '../i18n';

const OPEN_KEY = (kind: string) => `brewbook.panel.${kind}`;

/**
 * A colored frame with a heading: who the panel is for. Folds to its heading (closed by default,
 * the choice is remembered on the device); a short summary is shown while it is folded.
 */
export function Panel({ kind, title, hint, summary, children }: { kind: 'owner' | 'tester'; title: string; hint: string; summary?: string; children: ReactNode }) {
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(OPEN_KEY(kind)) === '1'; } catch { return false; } });
  const toggle = () => {
    platform.haptic('select');
    setOpen((o) => { try { localStorage.setItem(OPEN_KEY(kind), o ? '0' : '1'); } catch { /* no storage */ } return !o; });
  };
  return (
    <div className={`role-panel role-${kind}` + (open ? ' open' : '')}>
      <button type="button" className="role-panel-head" aria-expanded={open} onClick={toggle}>
        <span className="role-dot" aria-hidden="true" />
        <span className="role-titles"><b>{title}</b><span>{open ? hint : summary || hint}</span></span>
        <Icon name="chevron" size={18} />
      </button>
      {open && <div className="role-panel-body">{children}</div>}
    </div>
  );
}

/** text + optional screenshot; used for bug reports and for «есть проблема» on a check */
function ReportForm({ id, placeholder, onSend, onCancel, sendLabel = tr('Отправить') }: {
  id: string; placeholder: string; sendLabel?: string; onCancel?: () => void;
  onSend(text: string, image?: string): Promise<boolean>;
}) {
  const [text, setText] = useState('');
  const [image, setImage] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    const ok = await onSend(text.trim(), image);
    setBusy(false);
    if (ok) { setText(''); setImage(undefined); }
  };
  return (
    <div className="report-form">
      <textarea id={id} className="notes" rows={3} aria-label={tr('Описание')} value={text} placeholder={placeholder} onChange={(e) => setText(e.target.value)} maxLength={3000} />
      <div className="report-actions">
        <label className="btn btn-secondary">
          <span>{image ? tr('Скриншот добавлен ✓') : tr('Добавить скриншот')}</span>
          <input type="file" accept="image/*" hidden onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try { setImage(await shrinkImage(f)); } catch { toast(tr('Не получилось открыть картинку')); }
          }} />
        </label>
        {image && <button type="button" className="link-btn" onClick={() => setImage(undefined)}>{tr('убрать')}</button>}
        <span className="spacer" />
        {onCancel && <button type="button" className="link-btn" onClick={onCancel}>{tr('Отмена')}</button>}
        <Button icon="check" disabled={busy || !text.trim()} onClick={send}>{busy ? tr('Отправляем…') : sendLabel}</Button>
      </div>
    </div>
  );
}

/* ---------- tester ---------- */

export function TesterPanel() {
  const { sync, setServerStats } = useStore();
  const [checks, setChecks] = useState<CheckItem[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [server, setServer] = useState('…');
  // the bot's message about each new version (null — not known yet)
  const [notes, setNotes] = useState<boolean | null>(null);
  const [leaving, setLeaving] = useState(false);
  // the owner tests always (the role is theirs by the server's list): no way out to offer
  const owner = (() => { try { const id = myTelegramId(); return !!id && localStorage.getItem('brewbook.owner') === id; } catch { return false; } })();

  useEffect(() => { loadChecks().then((r) => { setChecks(r.ok ? r.data.checks : []); if (r.ok) setNotes(r.data.notes !== false); }); }, []);
  const toggleNotes = async (on: boolean) => {
    setNotes(on);
    const r = await setReleaseNotes(on);
    if (!r.ok) { setNotes(!on); toast(r.error); return; }
    platform.haptic('select');
  };
  const leave = async () => {
    if (!(await platform.confirm(tr('Выйти из тестирования? Панель тестировщика и фон «Тестировщик» пропадут, сообщения о новых версиях больше не придут. Вернуться можно, если разработчик пригласит снова.')))) return;
    setLeaving(true);
    const r = await leaveTesting();
    setLeaving(false);
    if (!r.ok) { toast(r.error); return; }
    platform.haptic('success');
    toast(tr('Вы вышли из тестирования. Спасибо за помощь!'));
    setServerStats(r.data); // without the role: the panel goes
  };
  useEffect(() => {
    if (!RATINGS_API) return;
    fetch(`${RATINGS_API}/version`).then((r) => (r.ok ? r.json() : null)).then((j) => setServer(j?.version ?? tr('нет связи'))).catch(() => setServer(tr('нет связи')));
  }, []);
  const syncText = sync.state === 'off' ? tr('выключена') : sync.state === 'error' ? tr('ошибка: {0}', sync.error ?? '') : sync.at ? `${sync.state === 'syncing' ? tr('идёт') : tr('ок')} · ${new Date(sync.at).toLocaleString(intlLocale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : sync.state;
  useEffect(() => { setDiagExtra({ server, sync: syncText }); }, [server, syncText]);

  const answer = async (c: CheckItem, state: 'ok' | 'bug', text?: string, image?: string) => {
    const r = await answerCheck(c.id, state, text, image);
    if (!r.ok) { toast(r.error); return false; }
    setChecks(r.data.checks); setProblem(null);
    platform.haptic('success');
    toast(state === 'ok' ? tr('Спасибо! Отметили, что работает') : tr('Спасибо! Проблема отправлена разработчику'));
    return true;
  };

  return (
    <Panel kind="tester" title={tr('Панель тестировщика')} hint={tr('Всё, что вы отправите, придёт разработчику в Telegram вместе с версией и устройством.')}
      summary={checks?.length ? tr('Проверить: {0} из {1}', checks.filter((c) => !c.mine).length, checks.length) : tr('Сообщить об ошибке, диагностика')}>
      <Section title={tr('Что проверить')}>
        {checks === null && <p className="muted pad">{tr('Загружаем…')}</p>}
        {checks?.length === 0 && <p className="muted pad">{tr('Сейчас проверять нечего — когда появится новая версия, здесь будет список.')}</p>}
        {checks?.map((c) => (
          <div key={c.id} className={'check-row' + (c.mine ? ` done-${c.mine}` : '')}>
            <div className="check-text">{c.text}</div>
            <div className="check-actions">
              <button type="button" className={'chip' + (c.mine === 'ok' ? ' on' : '')} aria-pressed={c.mine === 'ok'} onClick={() => answer(c, 'ok')}>{tr('✓ Работает')}</button>
              <button type="button" className={'chip warn' + (c.mine === 'bug' ? ' on' : '')} aria-pressed={c.mine === 'bug'} onClick={() => setProblem(problem === c.id ? null : c.id)}>{tr('⚠ Есть проблема')}</button>
            </div>
            {problem === c.id && (
              <ReportForm id={`check-${c.id}`} placeholder={tr('Что пошло не так? Что вы делали перед этим?')} sendLabel={tr('Отправить проблему')}
                onCancel={() => setProblem(null)} onSend={(t, img) => answer(c, 'bug', t, img)} />
            )}
          </div>
        ))}
      </Section>

      <Section title={tr('Сообщить об ошибке')}>
        <ReportForm id="bug-report" placeholder={tr('Опишите, что случилось и как это повторить. Можно приложить скриншот.')}
          onSend={async (t, img) => {
            const r = await sendReport(t, img);
            if (!r.ok) { toast(r.error); return false; }
            platform.haptic('success'); toast(tr('Спасибо! Отправили разработчику'));
            return true;
          }} />
      </Section>

      <Section title={tr('Новые версии')}>
        <div className="group">
          <Toggle id="release-notes" label={tr('Сообщения о новых версиях')} checked={notes ?? true} disabled={notes === null}
            hint={tr('Когда выйдет обновление, бот напишет в Telegram, что в нём нового')} onChange={toggleNotes} />
        </div>
      </Section>

      <HolidayPreview />

      <TiltCheck />

      <Section title={tr('Диагностика')}>
        <dl className="diag">
          {diagnostics({ server, sync: syncText }).map((d) => <div key={d.label}><dt>{d.label}</dt><dd>{d.value}</dd></div>)}
        </dl>
        <div className="pad">
          <Button kind="secondary" icon="copy" onClick={async () => { if (await copyText(diagText())) toast(tr('Отчёт скопирован')); }}>{tr('Скопировать отчёт')}</Button>
        </div>
      </Section>

      {!owner && (
        <Section title={tr('Выйти из тестирования')}>
          <p className="muted pad small-note">{tr('Панель тестировщика и фон «Тестировщик» пропадут, бот перестанет писать о новых версиях. Ваши заварки и карточка останутся.')}</p>
          <div className="pad">
            <Button kind="secondary" disabled={leaving} onClick={leave}>{leaving ? tr('Выходим…') : tr('Выйти из тестирования')}</Button>
          </div>
        </Section>
      )}
    </Panel>
  );
}

/**
 * The motion sensor live: what the app reads (source, units, raw angles) and what it makes of them (turn, face-up).
 * Testers tilt the phone and see whether the numbers follow; it helps when a card reacts to tilts the wrong way.
 */
function TiltCheck() {
  const [on, setOn] = useState(false);
  const [r, setR] = useState<{ beta: number; gamma: number } | null>(null);
  useEffect(() => {
    if (!on) return;
    setR(null);
    const off = platform.onTilt((beta, gamma) => setR({ beta, gamma }));
    const t = setTimeout(() => setOn(false), 30_000);
    return () => { off(); clearTimeout(t); };
  }, [on]);
  const g = r && gravityOf(r.beta, r.gamma);
  const deg = (v: number) => `${Math.round((v * 180) / Math.PI)}°`;
  return (
    <Section title={tr('Датчик наклона')}>
      <p className="muted pad small-note">{tr('Включите и покрутите телефон: «Поворот» — как телефон повёрнут, как руль (0° — прямо, вправо — плюс), «К небу» — насколько экран смотрит вверх (0% — телефон стоит вертикально, 100% — лежит на столе).')}</p>
      {on && (
        <dl className="diag">
          <div><dt>{tr('Источник')}</dt><dd>{r ? `${tiltInfo.source === 'telegram' ? 'Telegram' : tr('браузер')}${tiltInfo.units ? `, ${tiltInfo.units}` : ''}` : tr('ждём данных…')}</dd></div>
          {r && g && <>
            <div><dt>{tr('Углы')}</dt><dd>β {Math.round(r.beta)}°, γ {Math.round(r.gamma)}°</dd></div>
            <div><dt>{tr('Поворот')}</dt><dd>{deg(rollOf(g))}</dd></div>
            <div><dt>{tr('К небу')}</dt><dd>{Math.round(lookOf(g) * 100)}%</dd></div>
          </>}
        </dl>
      )}
      <div className="pad">
        <Button kind="secondary" onClick={() => { void requestTiltPermission(); setOn((v) => !v); }}>{on ? tr('Остановить') : tr('Проверить наклон')}</Button>
      </div>
    </Section>
  );
}

/** holiday looks: see any of them now (on this device only) */
function HolidayPreview() {
  const [v, setV] = useState<HolidayPreviewValue>(getPreview);
  const pick = (x: HolidayPreviewValue) => { platform.haptic('select'); setPreview(x); setV(x); };
  return (
    <Section title={tr('Праздничное оформление')}>
      <p className="muted pad small-note">{tr('Само включается за пару дней до праздника и держится пару дней после. Здесь можно посмотреть любое заранее — только на этом устройстве.')}</p>
      <div className="chips pad holiday-picks">
        {([['auto', tr('По дате')], ...HOLIDAYS.map((h) => [h.id, h.label]), ['off', tr('Выключить')]] as [HolidayPreviewValue, string][]).map(([id, label]) => (
          <button key={id} type="button" className={'chip' + (v === id ? ' on' : '')} aria-pressed={v === id} onClick={() => pick(id)}>{label}</button>
        ))}
      </div>
      {v === 'newyear' && <div className="pad"><Button kind="secondary" onClick={playFireworks}>{tr('Запустить салют')}</Button></div>}
    </Section>
  );
}

/* ---------- owner: the checklist ---------- */

export function OwnerChecks({ checks, onChange }: { checks: AdminData['checks']; onChange(d: AdminData): void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const act = async (action: 'check_add' | 'check_remove' | 'check_clear', id?: string) => {
    if (action === 'check_clear' && !(await platform.confirm(tr('Очистить весь список вместе с ответами тестировщиков?')))) return;
    if (action === 'check_remove' && !(await platform.confirm(tr('Убрать этот пункт и ответы на него?')))) return;
    setBusy(true);
    const next = await adminCall({ action, note: action === 'check_add' ? text : undefined, what: id });
    setBusy(false);
    if (next) { onChange(next); if (action === 'check_add') setText(''); platform.haptic('success'); }
    else toast(tr('Не получилось — {0}', serverTrouble()));
  };
  const list = checks ?? [];
  return (
    <Section title={tr('Что проверить тестировщикам')} aside={list.length ? <span className="tag">{list.length}</span> : undefined}>
      <p className="muted pad small-note">{tr('Тестировщики видят этот список и отвечают «работает» или «есть проблема». Каждый ответ приходит вам сообщением от бота.')}</p>
      {list.map((c) => (
        <div key={c.id} className="check-row owner">
          <button type="button" className="check-text as-btn" onClick={() => setOpen(open === c.id ? null : c.id)}>
            {c.text}
            <span className="check-count"><span className="ok">✓ {c.ok}</span> <span className="bad">⚠ {c.bug}</span></span>
          </button>
          {open === c.id && (
            <div className="check-answers">
              {(c.answers ?? []).length === 0 && <p className="muted small-note">{tr('Пока никто не ответил.')}</p>}
              {(c.answers ?? []).map((a, i) => (
                <p key={i} className="small-note"><b>{a.state === 'ok' ? '✓' : '⚠'} {a.who}</b>{a.note ? ` — ${a.note}` : ''}</p>
              ))}
              <button type="button" className="link-btn danger" disabled={busy} onClick={() => act('check_remove', c.id)}>{tr('Убрать пункт')}</button>
            </div>
          )}
        </div>
      ))}
      <textarea id="check-new" className="notes" rows={2} aria-label={tr('Новая проверка')} placeholder={tr('Например: колд брю — сообщение от бота приходит, когда время вышло')} value={text} maxLength={200} onChange={(e) => setText(e.target.value)} />
      <div className="site-actions">
        <Button icon="plus" disabled={busy || !text.trim()} onClick={() => act('check_add')}>{tr('Добавить пункт')}</Button>
        {list.length > 0 && <Button kind="secondary" disabled={busy} onClick={() => act('check_clear')}>{tr('Очистить список')}</Button>}
      </div>
    </Section>
  );
}
