import { AsciiBar, AsciiDigits, useAscii } from '../ui/ascii';
import { useEffect, useRef, useState } from 'react';
import { Roll, Swap } from '../ui/motion';
import { track } from '../data/track';
import { methodById, fmtTime, fmtNum } from '../data/methods';
import { effectivePlan, shiftPlan, type Skip } from '../data/recipes';
import { useStore, type Brew } from '../data/store';
import { platform } from '../platform';
import { useBackGuard, useRouter } from '../router';
import { useLayout } from '../layout';
import { Button, Screen } from '../ui/kit';
import { Icon } from '../ui/icons';
import { DripFlow } from '../ui/DripFlow';
import { LONG_TIMER, clearTimer, elapsedOf, loadTimer, onTimerChange, saveTimer } from '../data/timer';
import { toast } from '../ui/toast';
import { cancelReminder, cardLook, explainRefusal, reminderStatus, remindersAvailable, scheduleReminder, type ChatCard } from '../data/remind';
import { beanTitle } from './beanUtils';
import { Toggle } from './Share';
import { intlLocale, tr } from '../i18n';

let audio: AudioContext | null = null;
function beep(freq = 880, ms = 140) {
  try {
    audio ??= new AudioContext();
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.25, audio.currentTime + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + ms / 1000);
    o.connect(g).connect(audio.destination);
    o.start(); o.stop(audio.currentTime + ms / 1000 + 0.02);
  } catch { /* no sound */ }
}

type RemindState = 'off' | 'pending' | 'on' | 'fail';

export function TimerScreen({ draft: given, resume }: { draft: Brew; resume?: boolean }) {
  const ascii = useAscii();
  // a timer left running (the app was closed, or a long one in the background) picks up where it was
  const [stored] = useState(() => { const t = loadTimer(); return t && (resume || t.draft.id === given.id) ? t : null; });
  const draft = stored?.draft ?? given;
  const m = methodById(draft.methodId);
  // steps begun early move the rest of the plan up; the clock runs in real time all along
  const [skips, setSkips] = useState<Skip[]>(() => stored?.skips ?? []);
  const skipsRef = useRef(skips); skipsRef.current = skips;
  const [skipping, setSkipping] = useState(false);
  const skipAnim = useRef<ReturnType<typeof setTimeout>>(undefined);
  const basePlan = effectivePlan(draft.methodId, draft.plan);
  const long = basePlan.total >= LONG_TIMER;
  const { replace, reset: home, setTab } = useRouter();
  const { saveBrew, beans, profile, saveProfile } = useStore();
  const [elapsed, setElapsed] = useState(() => (stored ? elapsedOf(stored) : 0));
  // «Ждать»: a step goes slower than planned — the clock runs on, the next step (and all after it) waits with it
  const [hold, setHold] = useState<{ i: number; from: number } | null>(() => stored?.hold ?? null);
  const holdRef = useRef(hold); holdRef.current = hold;
  const held = hold ? Math.max(0, elapsed - hold.from) : 0;
  const plan = shiftPlan(basePlan, hold ? [...skips, { i: hold.i, by: -held }] : skips);
  const [running, setRunning] = useState(() => stored?.startedAt != null);
  const [sound, setSound] = useState(true);
  const [remind, setRemind] = useState<RemindState>(stored?.remind ? 'on' : 'off');
  const [remindNote, setRemindNote] = useState('');
  const base = useRef(stored?.base ?? 0);       // seconds accumulated before the last start
  const startedAt = useRef(stored?.startedAt ?? 0); // epoch ms of the last start
  const lastStep = useRef(stored ? plan.steps.reduce((acc, s, i) => (s.at <= elapsedOf(stored) ? i : acc), -1) : -1);
  const finished = useRef(stored ? elapsedOf(stored) >= plan.total : false);
  const closed = useRef(false);
  const live = useRef(running); // the tick may fire once more after a pause from another device

  useEffect(() => {
    if (!running) return;
    live.current = true;
    const tick = () => { if (live.current) setElapsed(base.current + (Date.now() - startedAt.current) / 1000); };
    tick();
    const t = setInterval(tick, 100);
    // the screen may have slept: catch up as soon as it is visible again
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', tick); };
  }, [running]);

  const persist = (on: boolean, rem = remind) => {
    // a quick brew does not push out a long one kept in the background
    const cur = loadTimer();
    if (!long && cur && cur.draft.id !== draft.id && cur.total >= LONG_TIMER) return;
    saveTimer({ draft, base: base.current, startedAt: on ? startedAt.current : null, total: shiftPlan(basePlan, skipsRef.current).total, remind: rem === 'on' || rem === 'pending', ...(skipsRef.current.length ? { skips: skipsRef.current } : {}), ...(holdRef.current ? { hold: holdRef.current } : {}) });
  };

  // cold brew: a card in the chat with the bot that counts down by itself (worker/src/widget.ts); on unless turned off
  const coldbrew = m.id === 'coldbrew';
  const cardOn = coldbrew && profile.chatCard !== false;
  const chatCard = (on = cardOn): ChatCard | null | undefined => {
    if (!coldbrew) return undefined;
    if (!on) return null;
    const bean = beans.find((b) => b.id === draft.beanId);
    return {
      brew: draft.id, start: startedAt.current - base.current * 1000,
      recipe: tr('{0} г → {1}', fmtNum(draft.dose, 0), draft.water >= 1000 ? tr('{0} л', fmtNum(draft.water / 1000, 1)) : tr('{0} г', fmtNum(draft.water, 0))),
      bean: bean ? beanTitle(bean) : '', look: cardLook(),
    };
  };
  // the bot writes when a long timer ends — the app may be closed by then
  const armReminder = async (card = chatCard()) => {
    const left = shiftPlan(basePlan, skipsRef.current).total - base.current;
    if (!long || left < 60 || !remindersAvailable()) return;
    setRemind('pending');
    const ok = await scheduleReminder(startedAt.current + left * 1000, draft.plan ? `${m.name} · ${draft.plan.name}` : m.name, card);
    if (closed.current) return;
    setRemind(ok ? 'on' : 'fail');
    if (loadTimer()?.draft.id === draft.id) persist(true, ok ? 'on' : 'fail');
  };
  // the reminder may have been set on another device: cancel on the server whatever this screen thinks
  const dropReminder = (why: 'pause' | 'finish' | 'stop' = 'stop') => { if (long && remindersAvailable()) void cancelReminder(why); setRemind('off'); };

  // opening a running long timer: ask the server what it holds; nothing there — set it again (self-repair)
  useEffect(() => {
    if (!long || !running || !remindersAvailable()) return;
    let gone = false;
    reminderStatus().then((st) => {
      if (gone || !st) return;
      const end = startedAt.current + (plan.total - base.current) * 1000;
      if (st.pending && Math.abs(st.pending.at - end) < 120_000) { setRemind('on'); return; }
      // «+1 час» on the card in the chat moved the end: the timer here waits as long
      if (st.pending && st.pending.at - end >= 120_000) {
        skipsRef.current = [...skipsRef.current, { i: plan.steps.length, by: -Math.round((st.pending.at - end) / 1000) }];
        setSkips(skipsRef.current); persist(true); setRemind('on'); return;
      }
      if (st.last?.state === 'failed' && Math.abs(st.last.at - end) < 120_000) { setRemind('fail'); setRemindNote(explainRefusal(st.last.detail)); return; }
      if (end - Date.now() > 60_000) void armReminder();
    });
    return () => { gone = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // the same timer changed on another device (paused, resumed, reset or finished there): follow it
  useEffect(() => onTimerChange((remote) => {
    if (!remote) return;
    const t = loadTimer();
    if (t && t.draft.id === draft.id) {
      live.current = t.startedAt !== null;
      base.current = t.base;
      skipsRef.current = t.skips ?? []; setSkips(skipsRef.current);
      holdRef.current = t.hold ?? null; setHold(holdRef.current);
      if (t.startedAt !== null) startedAt.current = t.startedAt;
      setRunning(t.startedAt !== null);
      setElapsed(elapsedOf(t));
      setRemind(t.remind ? 'on' : 'off');
      lastStep.current = plan.steps.reduce((acc, s, i) => (s.at <= elapsedOf(t) ? i : acc), -1);
      finished.current = elapsedOf(t) >= plan.total;
    } else if (!t && (base.current > 0 || running)) {
      // finished or reset elsewhere
      closed.current = true;
      live.current = false;
      setRunning(false);
      toast(tr('Таймер остановлен на другом устройстве'));
      setTab('brew');
    }
  }), [draft.id, running]); // eslint-disable-line react-hooks/exhaustive-deps

  // the screen stays on, closing requires confirmation (not for long timers: they live on without the app)
  useEffect(() => {
    platform.keepAwake(running && !long);
    platform.setClosingConfirmation(!long && (running || elapsed > 0));
  }, [running, elapsed > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => {
    platform.keepAwake(false); platform.setClosingConfirmation(false);
    // leaving the screen: a short brew is abandoned, a long one keeps going (banner on the brew tab)
    if (!long && !closed.current) clearTimer(draft.id);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useBackGuard(elapsed > 0 && !long, tr('Прервать заварку? Время не сохранится.'));

  const idx = plan.steps.reduce((acc, s, i) => (s.at <= elapsed ? i : acc), -1);
  const step = idx >= 0 ? plan.steps[idx] : plan.steps[0];
  const next = plan.steps[idx + 1];
  const done = elapsed >= plan.total;

  useEffect(() => {
    if (!running) return;
    if (idx !== lastStep.current) {
      if (lastStep.current !== -1 || idx > 0) { platform.haptic('heavy'); if (sound) beep(); }
      lastStep.current = idx;
    }
    if (done && !finished.current) {
      finished.current = true;
      platform.haptic('success');
      if (sound) { beep(660, 160); setTimeout(() => beep(990, 220), 200); }
    }
  }, [idx, done, running, sound]);

  const toggle = () => {
    platform.haptic('medium');
    if (running) {
      live.current = false;
      base.current += (Date.now() - startedAt.current) / 1000; setElapsed(base.current);
      persist(false); dropReminder('pause');
    } else {
      if (elapsed === 0) { lastStep.current = 0; if (sound) beep(); track('timer.start'); }
      startedAt.current = Date.now();
      persist(true); void armReminder();
    }
    setRunning(!running);
  };
  const reset = async () => {
    if (elapsed > 0 && !(await platform.confirm(tr('Сбросить таймер?')))) return;
    setRunning(false); base.current = 0; skipsRef.current = []; setSkips([]); holdRef.current = null; setHold(null); setElapsed(0); lastStep.current = -1; finished.current = false;
    dropReminder(); clearTimer(draft.id);
  };
  const clock = () => (running ? base.current + (Date.now() - startedAt.current) / 1000 : elapsed);
  /** a wait ends: the time it took is added to the plan for good (a skip with a negative shift) */
  const commitHold = () => {
    const h = holdRef.current;
    if (!h) return;
    const by = clock() - h.from;
    holdRef.current = null; setHold(null);
    if (by >= 0.5) { skipsRef.current = [...skipsRef.current, { i: h.i, by: -by }]; setSkips(skipsRef.current); }
  };
  const toggleHold = () => {
    platform.haptic('medium');
    if (holdRef.current) commitHold();
    else {
      const j = idx + 1;
      if (!plan.steps[j]) return;
      holdRef.current = { i: j, from: clock() }; setHold(holdRef.current);
      track('timer.hold');
    }
    persist(running);
    // a long timer ends later now (or again on time): move its reminder
    if (running && long) { if (holdRef.current) dropReminder('pause'); else void armReminder(); }
  };

  const finish = () => {
    commitHold();
    if (running) base.current += (Date.now() - startedAt.current) / 1000;
    const total = running ? base.current : elapsed;
    // the brew is written down as it went: steps begun early or held up keep their real times
    const lived = skipsRef.current.length ? { ...shiftPlan(basePlan, skipsRef.current) } : null;
    setRunning(false);
    closed.current = true;
    dropReminder('finish'); clearTimer(draft.id);
    platform.haptic('success'); track('brew.timer');
    // ✓ writes the brew down at once (stock, stats, journal); rating it on the next screen is optional — until then the journal marks it
    const brew: Brew = { ...draft, ...(lived ? { plan: lived } : {}), time: Math.round(total || plan.total), date: Date.now(), unrated: true };
    saveBrew(brew);
    replace({ name: 'brewEdit', draft: brew, isNew: true, saved: true, openCupping: m.id === 'cupping' });
  };

  // poured faster than planned: the next step starts now and the rest of the plan moves up; the clock goes on as it was
  const skip = () => {
    commitHold();
    const j = idx + 1, nxt = shiftPlan(basePlan, skipsRef.current).steps[j];
    if (!nxt) return;
    const now = clock();
    const by = nxt.at - now;
    if (by <= 0) return;
    platform.haptic('medium'); track('timer.skip');
    skipsRef.current = [...skipsRef.current, { i: j, by }];
    setSkips(skipsRef.current);
    // the fill runs on to the mark that lights, the marks move to their new places
    setSkipping(true); clearTimeout(skipAnim.current); skipAnim.current = setTimeout(() => setSkipping(false), 650);
    lastStep.current = j; // the step was asked for: no beep
    persist(running);
    // a long timer ends sooner now: move its reminder
    if (running && long) void armReminder();
  };

  // Keyboard (desktop): space — start/pause, R — reset, Enter — done
  const keys = useRef({ toggle, reset, finish, skip, toggleHold });
  keys.current = { toggle, reset, finish, skip, toggleHold };
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable]')) return;
      if (e.code === 'Space') { e.preventDefault(); keys.current.toggle(); }
      else if (e.key === 'r' || e.key === 'R' || e.key === 'к' || e.key === 'К') keys.current.reset();
      else if (e.key === 'Enter') { e.preventDefault(); keys.current.finish(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); keys.current.skip(); }
      else if (e.key === 'w' || e.key === 'W' || e.key === 'ц' || e.key === 'Ц') keys.current.toggleHold();
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);
  const layout = useLayout();

  const R = 112, C = 2 * Math.PI * R;
  const progress = Math.min(1, elapsed / plan.total);
  const target = step.to !== undefined ? draft.water * step.to : null;

  return (
    <Screen title={draft.plan ? `${m.name} · ${draft.plan.name}` : m.name} subtitle={tr('{0}{1} г · {2}', m.id === 'drip' ? '' : tr('{0} г · ', fmtNum(draft.dose, 2)), fmtNum(draft.water), draft.temp ? fmtNum(draft.temp) + '°C' : tr('холодная вода'))}
      action={
        <button type="button" className="icon-btn" onClick={() => setSound((s) => !s)} aria-pressed={sound} aria-label={tr('Звук')}
          title={sound ? tr('Звук включён') : tr('Звук выключен')}>
          <Icon name={sound ? 'sound' : 'sound-off'} />
        </button>
      }
      footer={
        <div className="footer-actions">
          <button type="button" className="round-btn" onClick={reset} aria-label={tr('Сбросить')}><Icon name="reset" /></button>
          <Button icon={running ? 'pause' : 'play'} wide onClick={toggle}>
            {running ? tr('Пауза') : elapsed > 0 ? tr('Продолжить') : tr('Старт')}
          </Button>
          <button type="button" className={'round-btn' + (done ? ' accent' : '')} onClick={finish} aria-label={tr('Готово, записать')}><Icon name="check" /></button>
        </div>
      }>
      {ascii ? (
        <div className="timer ascii-timer">
          <AsciiDigits text={fmtTime(elapsed)} />
          <div className="timer-total">{done ? tr('ВРЕМЯ ВЫШЛО, ДОЖДИТЕСЬ СЛИВА') : tr('ИЗ {0}', fmtTime(plan.total))}</div>
          <AsciiBar share={progress} after={`${Math.round(progress * 100)}%`} />
        </div>
      ) : (
      <div className={'timer' + (skipping ? ' skipping' : '')}>
        <svg viewBox="0 0 260 260" className="timer-ring" aria-hidden="true">
          {/* a drip: water runs down the circle while you pour, drops fall in the pauses */}
          {m.id === 'drip' && <DripFlow steps={plan.steps} total={plan.total} running={running}
            now={() => (live.current ? base.current + (Date.now() - startedAt.current) / 1000 : base.current)} />}
          <circle cx="130" cy="130" r={R} className="ring-track" />
          <circle cx="130" cy="130" r={R} className="ring-fill" strokeDasharray={C} strokeDashoffset={C * (1 - progress)} transform="rotate(-90 130 130)" />
          {/* the marks turn into place (a skip moves them), so they are drawn at the top and rotated; over the fill, so its end does not hide the lit one */}
          {plan.steps.map((s, i) => (
            <circle key={i} cx="130" cy={130 - R} r="4" className={'ring-tick' + (s.at <= elapsed ? ' on' : '')} style={{ transform: `rotate(${(s.at / plan.total) * 360}deg)` }} />
          ))}
        </svg>
        <div className="timer-center">
          <div className="timer-time">{fmtTime(elapsed)}</div>
          <div className="timer-total">{done ? tr('время вышло — дождитесь слива') : tr('из {0}', fmtTime(plan.total))}</div>
        </div>
      </div>
      )}

      {/* the card stays; what changed moves: the step number rolls, the title and hint slide in, the grams roll */}
      <div className={'step-now' + (running || elapsed > 0 ? ' live' : '')}>
        <span className="eyebrow">{elapsed === 0 ? tr('Первый шаг') : done ? tr('Финиш') : <>{tr('Шаг')} <Roll text={String(idx + 1)} /> {tr('из {0}', plan.steps.length)}</>}</span>
        <h2><Swap id={done ? 'done' : idx}>{done ? tr('Готово') : step.title}</Swap></h2>
        {!done && target !== null && <div className="pour-big">{tr('до')} <b><Roll text={fmtNum(target, 0)} /></b> {tr('г')}</div>}
        {!done && step.hint && <p><Swap id={idx}>{step.hint}</Swap></p>}
        {done && <p>{tr('Нажмите ✓, чтобы записать результат и оценить чашку.')}</p>}
      </div>

      {next && !done && (
        <div className="step-next">
          <span>{hold ? <>{tr('Ждём · +{0}', fmtTime(held))}</> : <>{tr('Через {0}', fmtTime(next.at - elapsed))}</>}</span>
          {/* the name and its grams (quieter); on a narrow line the grams move under the name, whole */}
          <b><Swap id={idx}><span className="step-next-title">{next.title}</span>{next.to !== undefined && <span className="step-next-g">{tr('до {0} г', fmtNum(draft.water * next.to, 0))}</span>}</Swap></b>
          {/* on the same line as what comes next, so it stays on screen above the footer while you pour */}
          {elapsed > 0 && <button type="button" className={'step-hold' + (hold ? ' on' : '')} onClick={toggleHold} aria-pressed={!!hold}
            title={tr('Шаг идёт дольше: следующий подождёт, время идёт')}>{tr('Ждать')}</button>}
          {elapsed > 0 && <button type="button" className="step-skip" onClick={skip} title={tr('Следующий шаг')}>{tr('Дальше')}<Icon name="chevron" size={16} /></button>}
        </div>
      )}
      {long && (
        <div className="timer-long">
          <p>{tr('Таймер идёт и без приложения — его можно закрыть, время не собьётся.')}</p>
          {remind === 'on' && <p className="ok">{tr('Бот пришлёт сообщение в Telegram в {0}.', new Date(startedAt.current + (plan.total - base.current) * 1000).toLocaleTimeString(intlLocale(), { hour: '2-digit', minute: '2-digit' }))}</p>}
          {remind === 'pending' && <p>{tr('Ставим напоминание…')}</p>}
          {remind === 'fail' && <p className="warn">{remindNote ? tr('Бот не смог написать: {0}.', remindNote) : tr('Не получилось поставить напоминание в Telegram{0}.', platform.kind === 'telegram' ? tr(' — разрешите боту писать вам и нажмите «Пауза» и «Продолжить»') : '')}</p>}
          {remind === 'off' && running && !remindersAvailable() && <p>{tr('Напоминание от бота работает в Telegram.')}</p>}
          {/* hidden while Telegram refuses widgets to the bot; the reminder still comes as a message */}
          {coldbrew && remindersAvailable() && profile.serverStats?.widgets !== false && (
            <div className="group timer-card-toggle">
              <Toggle id="chat-card" label={tr('Карточка в чате с ботом')} checked={cardOn}
                hint={tr('Отсчёт и кнопки «+1 час» и «Процедить» прямо в Telegram')}
                onChange={(v) => { saveProfile({ ...profile, chatCard: v }); if (running) void armReminder(chatCard(v)); }} />
            </div>
          )}
          {elapsed > 0 && <Button kind="secondary" onClick={() => { setTab('brew'); home(); }}>{tr('Свернуть')}</Button>}
        </div>
      )}
      {layout === 'desktop' && <p className="kbd-hint"><kbd>{tr('Пробел')}</kbd> {tr('старт / пауза ·')} <kbd>R</kbd> {tr('сброс ·')} <kbd>→</kbd> {tr('следующий шаг ·')} <kbd>W</kbd> {tr('ждать ·')} <kbd>Enter</kbd> {tr('записать')}</p>}
    </Screen>
  );
}
