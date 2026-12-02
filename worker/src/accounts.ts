/**
 * Accounts: one account per person, with linked sign-in identities (Telegram now; other providers can be linked later,
 * so a standalone app can open the same account). The account owns:
 *  - a short brew log (method, water, date — no notes, beans or recipes) and the numbers counted from it;
 *  - the diamond number (1, 2, 3… in the order people reach 1000 liters);
 *  - special backgrounds the owner grants by hand (the developers' background);
 *  - the profile card. Levels on a shared card always come from this count, never from the client.
 */
import { DurableObject } from 'cloudflare:workers';
import { RARE_IDS } from '../../src/data/rare.ts';
import { EVENT_CAP, EVENT_NAMES, type MetricEvent, type Metrics } from '../../src/data/metrics.ts';
import { countStats, earnedLevels, givesBackground, levelUpTo, LITER_LEVELS, METHOD_LEVELS, type BrewStat, type Level, type Stats, type Tier } from '../../src/data/levels.ts';
import type { Env } from './index';
import { api, deleteMessage, editWidget, lookFields, probeWidget, sendWidget, setTelegramApi, widgetsRefused, withLook, type CardLook, type WidgetState } from './widget';
import { langOf, say, type Lang } from './lang.ts';
import { cardWidgetData, editProfileCard, iconOf, lookOf, sendProfileCard, type CardView } from './cardwidget.ts';
import { releaseMessage, releaseNotes } from './release.ts';
import { advise, checkRules, type AdviceInput, type Advice, type Rules } from './advice.ts';
import { invoiceLink, patronTier, readPayload, SUB_PERIOD, SUB_PRICE, TRIAL, type Payload, type PatronTier } from './pay.ts';
import { TELEGRAM_APP, TELEGRAM_BOT } from '../../src/config.ts';

/** what the app asks for with a cold brew reminder: a card in the chat (widget.ts) for this brew */
export interface CardWish { brew: string; start: number; title: string; recipe: string; bean: string; look: CardLook }

export interface AccountStats extends Stats { account: string; at: number; diamondNo?: number; grants: string[];
  /** roles offered to this person that wait for their answer (see INVITE) */
  invites?: string[];
  /** false while Telegram refuses widgets to the bot: the app hides the live cards (widget.ts widgetsRefused) */
  widgets?: boolean;
  /** paid things (paidState): advice rules are loaded; the subscription's end, ms; free advice left */
  advice?: boolean; sub?: number; trialLeft?: number }

/** roles that are offered, not given: the person agrees first (testing may collect more data from them) */
export const INVITE = ['beta'] as const;
/** what became of an offer: waiting for the answer, taken, turned down */
export type OfferState = 'pending' | 'accepted' | 'declined';
type Offers = Record<string, { state: OfferState; at: number }>;

/**
 * Grants only the owner can give, each separately:
 *  dev    — the developers' card background;
 *  beta   — the testers' card background (people who test new versions);
 *  tester — every background at every level, for testing; such accounts never take a real diamond number (they show № 0).
 * Owners (OWNER_IDS) have both automatically.
 */
export const SPECIAL = ['dev', 'beta', 'tester', 'lighthouse'] as const;

/** what Telegram tells about the person on each sign-in (kept so the owner sees who is who) */
export interface Who { username?: string; name?: string }
const TEST_NO = 0;

const KEY = /^(method:[a-z0-9_-]{1,40}|liters|ratings|patron)$/i;
const id = (n: number) => {
  const abc = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => abc[b % abc.length]).join('');
};

/** For testers: the level a chosen tier stands for (methods: bronze…volume; liters: diamond) */
function testerLevel(key: string, tier: Tier): Level | null {
  const list = key.startsWith('method:') ? METHOD_LEVELS : key === 'liters' ? LITER_LEVELS : [];
  return list.find((l) => l.tier === tier) ?? null;
}

/** a UTC day, YYYY-MM-DD */
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export class Accounts extends DurableObject<Env> {
  private sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    setTelegramApi(env.TG_API);
    const sql = (this.sql = ctx.storage.sql);
    sql.exec(`CREATE TABLE IF NOT EXISTS account (id TEXT PRIMARY KEY, created INTEGER NOT NULL, stats TEXT, diamond_no INTEGER UNIQUE)`);
    sql.exec(`CREATE TABLE IF NOT EXISTS identity (provider TEXT NOT NULL, subject TEXT NOT NULL, account TEXT NOT NULL, PRIMARY KEY (provider, subject))`);
    sql.exec(`CREATE TABLE IF NOT EXISTS brew (account TEXT NOT NULL, bid TEXT NOT NULL, m TEXT NOT NULL, w INTEGER NOT NULL, t INTEGER NOT NULL, r INTEGER NOT NULL, PRIMARY KEY (account, bid))`);
    sql.exec(`CREATE TABLE IF NOT EXISTS card (id TEXT PRIMARY KEY, account TEXT NOT NULL UNIQUE, data TEXT NOT NULL, ts INTEGER NOT NULL)`);
    // one pending "your brew is ready" message per account; the alarm fires at the earliest one
    sql.exec(`CREATE TABLE IF NOT EXISTS reminder (account TEXT PRIMARY KEY, chat TEXT NOT NULL, at INTEGER NOT NULL, title TEXT NOT NULL, link TEXT NOT NULL)`);
    sql.exec('CREATE INDEX IF NOT EXISTS reminder_at ON reminder (at)');
    // the language the bot writes the reminder in (added later: older rows have none — Russian)
    try { sql.exec('ALTER TABLE reminder ADD COLUMN lang TEXT'); } catch { /* already there */ }
    // the cold brew card in the chat with the bot (widget.ts): its message, the brew it follows, its state
    // the profile card as a shared widget (cardwidget.ts): one per background it was sent with, and what it shows
    sql.exec(`CREATE TABLE IF NOT EXISTS card_widget (account TEXT NOT NULL, look TEXT NOT NULL, widget TEXT NOT NULL, PRIMARY KEY (account, look))`);
    sql.exec(`CREATE TABLE IF NOT EXISTS card_view (account TEXT PRIMARY KEY, data TEXT NOT NULL)`);
    sql.exec(`CREATE TABLE IF NOT EXISTS brew_widget (account TEXT PRIMARY KEY, chat TEXT NOT NULL, msg INTEGER, brew TEXT NOT NULL, link TEXT NOT NULL, title TEXT NOT NULL, data TEXT NOT NULL)`);
    // what happened to each person's last reminder (scheduled / cancelled / sent / failed + Telegram's answer)
    // testers: what to check in this version, each tester's answer, and a daily cap on reports
    sql.exec(`CREATE TABLE IF NOT EXISTS check_item (id TEXT PRIMARY KEY, text TEXT NOT NULL, ord INTEGER NOT NULL, created INTEGER NOT NULL)`);
    sql.exec(`CREATE TABLE IF NOT EXISTS check_result (item TEXT NOT NULL, account TEXT NOT NULL, state TEXT NOT NULL, note TEXT, ts INTEGER NOT NULL, PRIMARY KEY (item, account))`);
    // bug reports (and «есть проблема» answers), kept so the owner can hand one over for fixing (a GitHub issue)
    sql.exec(`CREATE TABLE IF NOT EXISTS report (id TEXT PRIMARY KEY, account TEXT NOT NULL, kind TEXT NOT NULL, item TEXT, text TEXT NOT NULL, context TEXT, photo INTEGER NOT NULL DEFAULT 0, ts INTEGER NOT NULL, issue TEXT)`);
    sql.exec(`CREATE TABLE IF NOT EXISTS feedback_day (account TEXT NOT NULL, day TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (account, day))`);
    sql.exec(`CREATE TABLE IF NOT EXISTS reminder_log (account TEXT PRIMARY KEY, at INTEGER NOT NULL, state TEXT NOT NULL, detail TEXT, ts INTEGER NOT NULL)`);
    // testers: whether the bot writes about new versions (on unless turned off), and the language of the app they use
    try { sql.exec('ALTER TABLE account ADD COLUMN notes_off INTEGER'); } catch { /* already there */ }
    try { sql.exec('ALTER TABLE account ADD COLUMN lang TEXT'); } catch { /* already there */ }
    // payments in Telegram Stars (pay.ts): every one, by Telegram's charge id; the subscription's end; brews advised on
    sql.exec(`CREATE TABLE IF NOT EXISTS payment (charge TEXT PRIMARY KEY, account TEXT NOT NULL, kind TEXT NOT NULL, amount INTEGER NOT NULL,
      at INTEGER NOT NULL, until INTEGER, refunded INTEGER)`);
    sql.exec('CREATE INDEX IF NOT EXISTS payment_account ON payment (account)');
    sql.exec('CREATE TABLE IF NOT EXISTS subscription (account TEXT PRIMARY KEY, until INTEGER NOT NULL, charge TEXT)');
    sql.exec('CREATE TABLE IF NOT EXISTS advice_brew (account TEXT NOT NULL, brew TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (account, brew))');
    sql.exec('CREATE TABLE IF NOT EXISTS advice_rules (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL, at INTEGER NOT NULL)');
    // one-time migrations, gated by the schema version (the object wakes up often; see CoffeeCatalog)
    sql.exec('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    if (!sql.exec("SELECT 1 FROM meta WHERE key = 'schema'").toArray().length) {
      try { sql.exec("ALTER TABLE account ADD COLUMN grants TEXT NOT NULL DEFAULT '[]'"); } catch { /* already there */ }
      sql.exec("INSERT INTO meta (key, value) VALUES ('schema', '1')");
    }
    // v2: the owner's note on a person, the Telegram username and name (for links in the owner's list)
    if (Number(sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'schema'").toArray()[0]?.value ?? 0) < 2) {
      for (const q of ['ALTER TABLE account ADD COLUMN note TEXT', 'ALTER TABLE identity ADD COLUMN username TEXT', 'ALTER TABLE identity ADD COLUMN name TEXT']) {
        try { sql.exec(q); } catch { /* already there */ }
      }
      sql.exec("UPDATE meta SET value = '2' WHERE key = 'schema'");
    }
    // v3: the Telegram file id of a report's screenshot (copied into the private bug repository on hand-over)
    if (Number(sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'schema'").toArray()[0]?.value ?? 0) < 3) {
      try { sql.exec('ALTER TABLE report ADD COLUMN photo_id TEXT'); } catch { /* already there */ }
      sql.exec("UPDATE meta SET value = '3' WHERE key = 'schema'");
    }
    // v4: brews carry rare-lot tags
    if (Number(sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'schema'").toArray()[0]?.value ?? 0) < 4) {
      try { sql.exec('ALTER TABLE brew ADD COLUMN x TEXT'); } catch { /* already there */ }
      sql.exec("UPDATE meta SET value = '4' WHERE key = 'schema'");
    }
    // v5: metrics — when a person last opened the app; per day, how many did; anonymous counters (no account in them)
    if (Number(sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'schema'").toArray()[0]?.value ?? 0) < 5) {
      try { sql.exec('ALTER TABLE account ADD COLUMN seen INTEGER'); } catch { /* already there */ }
      sql.exec("UPDATE meta SET value = '5' WHERE key = 'schema'");
    }
    // v6: roles offered to a person and their answer (testers agree before the role is theirs)
    if (Number(sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'schema'").toArray()[0]?.value ?? 0) < 6) {
      try { sql.exec("ALTER TABLE account ADD COLUMN offers TEXT NOT NULL DEFAULT '{}'"); } catch { /* already there */ }
      sql.exec("UPDATE meta SET value = '6' WHERE key = 'schema'");
    }
    // v7: people who were testers before the invitation existed are asked too: their role becomes an offer
    // (paused until they agree, gone if they decline); the owners are left as they are
    if (Number(sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'schema'").toArray()[0]?.value ?? 0) < 7) {
      const owners = (env.OWNER_IDS ?? '').split(',').map((x) => x.trim()).filter(Boolean);
      const rows = sql.exec<{ id: string; grants: string; offers: string; tg: string | null }>(
        "SELECT a.id, a.grants, a.offers, i.subject AS tg FROM account a LEFT JOIN identity i ON i.account = a.id AND i.provider = 'tg' WHERE a.grants LIKE '%\"beta\"%'").toArray();
      for (const r of rows) {
        if (r.tg && owners.includes(r.tg)) continue;
        let grants: string[] = [], offers: Offers = {};
        try { grants = JSON.parse(r.grants); offers = JSON.parse(r.offers || '{}'); } catch { continue; }
        if (offers.beta?.state === 'accepted') continue;
        offers.beta = { state: 'pending', at: Date.now() };
        sql.exec('UPDATE account SET grants = ?, offers = ? WHERE id = ?', JSON.stringify(grants.filter((g) => g !== 'beta')), JSON.stringify(offers), r.id);
      }
      sql.exec("UPDATE meta SET value = '7' WHERE key = 'schema'");
    }
    sql.exec('CREATE TABLE IF NOT EXISTS active_day (day TEXT PRIMARY KEY, n INTEGER NOT NULL)');
    sql.exec('CREATE TABLE IF NOT EXISTS usage_day (day TEXT NOT NULL, ev TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, ev))');
  }

  private grantsOf(account: string): string[] {
    const g = this.sql.exec<{ grants: string }>('SELECT grants FROM account WHERE id = ?', account).toArray()[0]?.grants;
    let list: string[] = [];
    try { list = JSON.parse(g ?? '[]'); } catch { /* broken row: no grants */ }
    const tg = this.tgOf(account);
    const owners = (this.env.OWNER_IDS ?? '').split(',').map((x) => x.trim()).filter(Boolean);
    return tg && owners.includes(tg) ? [...new Set([...list, ...SPECIAL])] : list;
  }

  /** Owner: give or take away a special background by Telegram id (the account is created if the person never opened the app) */
  grant(tg: string, what: string, on: boolean) {
    if (!(SPECIAL as readonly string[]).includes(what) || !/^\d{1,20}$/.test(tg)) return false;
    const acc = this.resolve('tg', tg);
    const cur = new Set(this.grantsOf(acc.id));
    const offers = this.offersOf(acc.id);
    if (on && (INVITE as readonly string[]).includes(what) && !cur.has(what)) {
      // offered: the role is theirs once they agree in the app
      offers[what] = { state: 'pending', at: Date.now() };
    } else if (on) cur.add(what);
    else { cur.delete(what); delete offers[what]; }
    this.sql.exec('UPDATE account SET grants = ?, offers = ? WHERE id = ?', JSON.stringify([...cur]), JSON.stringify(offers), acc.id);
    return true;
  }

  private offersOf(account: string): Offers {
    try { return JSON.parse(this.sql.exec<{ offers: string }>('SELECT offers FROM account WHERE id = ?', account).toArray()[0]?.offers ?? '{}'); } catch { return {}; }
  }
  private invitesOf(account: string) {
    return Object.entries(this.offersOf(account)).filter(([, o]) => o.state === 'pending').map(([k]) => k);
  }

  /** the person answers an offer in the app: agreeing gives the role, declining leaves it out; the owner sees which */
  answerInvite(provider: string, subject: string, what: string, accept: boolean): { label: string } | null {
    const acc = this.resolve(provider, subject);
    const offers = this.offersOf(acc.id);
    if (offers[what]?.state !== 'pending') return null;
    offers[what] = { state: accept ? 'accepted' : 'declined', at: Date.now() };
    const cur = new Set(this.grantsOf(acc.id));
    if (accept) cur.add(what); else cur.delete(what);
    this.sql.exec('UPDATE account SET grants = ?, offers = ? WHERE id = ?', JSON.stringify([...cur]), JSON.stringify(offers), acc.id);
    const r = this.sql.exec<{ note: string | null; username: string | null; name: string | null }>(
      "SELECT a.note, i.username, i.name FROM account a LEFT JOIN identity i ON i.account = a.id AND i.provider = 'tg' WHERE a.id = ?", acc.id).toArray()[0];
    return { label: [r?.note, r?.name, r?.username ? '@' + r.username : null, provider === 'tg' ? `ID ${subject}` : null].filter(Boolean).join(' · ') };
  }

  /** Owner: everyone with a special background or a note */
  grantList() {
    return this.sql.exec<{ id: string; grants: string; offers: string; note: string | null; subject: string | null; username: string | null; name: string | null }>(
      "SELECT a.id, a.grants, a.offers, a.note, i.subject, i.username, i.name FROM account a LEFT JOIN identity i ON i.account = a.id AND i.provider = 'tg' WHERE a.grants <> '[]' OR a.offers <> '{}' OR a.note IS NOT NULL").toArray()
      .map((r) => {
        let offers: Offers = {};
        try { offers = JSON.parse(r.offers || '{}'); } catch { /* broken row */ }
        // only what is still open or was turned down: an accepted offer is just the role
        const open = Object.fromEntries(Object.entries(offers).filter(([, o]) => o.state !== 'accepted').map(([k, o]) => [k, o.state]));
        return { account: r.id, tg: r.subject, grants: JSON.parse(r.grants) as string[], offers: open, note: r.note ?? undefined, username: r.username ?? undefined, name: r.name ?? undefined };
      });
  }

  /** Owner: remove a person from the list — all grants and the note go; their brews, card and numbers stay */
  forget(tg: string) {
    if (!/^\d{1,20}$/.test(tg)) return false;
    const row = this.sql.exec<{ account: string }>("SELECT account FROM identity WHERE provider = 'tg' AND subject = ?", tg).toArray()[0];
    if (row) this.sql.exec("UPDATE account SET grants = '[]', offers = '{}', note = NULL WHERE id = ?", row.account);
    return true;
  }

  /** Owner: a note on a person ("Аня, бариста из Kojo"), and their @username if they never opened the app yet */
  setNote(tg: string, note: string, username?: string) {
    if (!/^\d{1,20}$/.test(tg)) return false;
    const acc = this.resolve('tg', tg);
    const n = note.replace(/\s+/g, ' ').trim().slice(0, 80);
    this.sql.exec('UPDATE account SET note = ? WHERE id = ?', n || null, acc.id);
    const u = (username ?? '').replace(/^@/, '').trim();
    if (/^[A-Za-z0-9_]{4,32}$/.test(u)) this.sql.exec("UPDATE identity SET username = ? WHERE provider = 'tg' AND subject = ?", u, tg);
    return true;
  }

  /** The account of a sign-in identity; created on first sign-in */
  private resolve(provider: string, subject: string, who?: Who): { id: string; created: number } {
    const row = this.sql.exec<{ id: string; created: number; username: string | null; name: string | null }>(
      'SELECT a.id, a.created, i.username, i.name FROM identity i JOIN account a ON a.id = i.account WHERE i.provider = ? AND i.subject = ?', provider, subject).toArray()[0];
    if (row) {
      // the username can change in Telegram: written only when it did (no row written on an ordinary start)
      if (who && ((who.username ?? null) !== row.username || (who.name ?? null) !== row.name) && (who.username || who.name)) {
        this.sql.exec('UPDATE identity SET username = ?, name = ? WHERE provider = ? AND subject = ?', who.username ?? null, who.name ?? null, provider, subject);
      }
      return { id: row.id, created: row.created };
    }
    const acc = { id: id(12), created: Date.now() };
    this.sql.exec('INSERT INTO account (id, created) VALUES (?, ?)', acc.id, acc.created);
    this.sql.exec('INSERT INTO identity (provider, subject, account, username, name) VALUES (?, ?, ?, ?, ?)', provider, subject, acc.id, who?.username ?? null, who?.name ?? null);
    return acc;
  }

  private tgOf(account: string) {
    return this.sql.exec<{ subject: string }>("SELECT subject FROM identity WHERE account = ? AND provider = 'tg'", account).toArray()[0]?.subject ?? null;
  }

  /** Friends' ratings of this person's recipes live in AuthorRatings by Telegram id */
  private async ratings(account: string) {
    const tg = this.tgOf(account);
    if (!tg) return 0;
    try { return (await this.env.AUTHORS.get(this.env.AUTHORS.idFromName(tg)).stats()).count; } catch { return 0; }
  }

  /** Recount from the log, store the result, hand out the diamond number when 1000 liters are reached */
  private recount(acc: { id: string; created: number }, ratings: number): AccountStats {
    const rows = this.sql.exec<{ m: string; w: number; t: number; r: number; x: string | null }>('SELECT m, w, t, r, x FROM brew WHERE account = ?', acc.id).toArray() as BrewStat[];
    const s = countStats(rows, acc.created, ratings);
    const tester = this.grantsOf(acc.id).includes('tester');
    let no = tester ? TEST_NO : this.sql.exec<{ diamond_no: number | null }>('SELECT diamond_no FROM account WHERE id = ?', acc.id).one().diamond_no ?? undefined;
    if (!tester && !no && s.liters >= 1000) {
      no = (this.sql.exec<{ m: number | null }>('SELECT MAX(diamond_no) AS m FROM account').one().m ?? 0) + 1;
      this.sql.exec('UPDATE account SET diamond_no = ? WHERE id = ?', no, acc.id);
    }
    const out: AccountStats = { ...s, account: acc.id, at: Date.now(), diamondNo: no, grants: this.grantsOf(acc.id), widgets: !this.widgetsOff() };
    this.sql.exec('UPDATE account SET stats = ? WHERE id = ?', JSON.stringify(out), acc.id);
    return { ...out, ...this.paidState(acc.id), invites: this.invitesOf(acc.id) };
  }

  /**
   * Called on every app start: answer from the stored count (the brew log is read only when brews arrive —
   * the free tier limits rows read per day). Ratings and grants are cheap and always fresh.
   */
  async me(provider: string, subject: string, who?: Who, lang?: Lang): Promise<AccountStats> {
    const acc = this.resolve(provider, subject, who);
    // the app's language: the bot's messages about new versions follow it (written only when it changed)
    if (lang) this.sql.exec('UPDATE account SET lang = ? WHERE id = ? AND (lang IS NULL OR lang <> ?)', lang, acc.id, lang);
    this.touch(acc.id);
    const ratings = await this.ratings(acc.id);
    const row = this.sql.exec<{ stats: string | null }>('SELECT stats FROM account WHERE id = ?', acc.id).one();
    if (!row.stats) return this.recount(acc, ratings);
    const cached = JSON.parse(row.stats) as AccountStats;
    const tester = this.grantsOf(acc.id).includes('tester');
    return { ...cached, ...this.paidState(acc.id), ratings, at: Date.now(), grants: this.grantsOf(acc.id), invites: this.invitesOf(acc.id), widgets: !this.widgetsOff(), diamondNo: tester ? TEST_NO : cached.diamondNo === TEST_NO ? undefined : cached.diamondNo };
  }

  /** Brews changed on a device (the first call imports the whole history) and brews deleted there */
  async addBrews(provider: string, subject: string, brews: { id: string; m: string; w: number; t: number; x?: string }[], removed: string[]): Promise<AccountStats> {
    const acc = this.resolve(provider, subject);
    const now = Date.now();
    this.touch(acc.id);
    for (const b of brews) {
      // r — when the server first saw the brew; an edit keeps it, so a date moved into the past does not count again
      this.sql.exec(`INSERT INTO brew (account, bid, m, w, t, r, x) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(account, bid) DO UPDATE SET m = excluded.m, w = excluded.w, t = excluded.t, x = excluded.x`, acc.id, b.id, b.m, b.w, b.t, now, b.x || null);
    }
    for (const bid of removed) this.sql.exec('DELETE FROM brew WHERE account = ? AND bid = ?', acc.id, bid);
    return this.recount(acc, await this.ratings(acc.id));
  }

  /* ---------- metrics (owner only; counts, no one in them) ---------- */

  /** the owners' own accounts stay out of the numbers */
  private ownerAccounts(): Set<string> {
    const owners = (this.env.OWNER_IDS ?? '').split(',').map((x) => x.trim()).filter(Boolean);
    if (!owners.length) return new Set();
    const rows = this.sql.exec<{ account: string }>(`SELECT account FROM identity WHERE provider = 'tg' AND subject IN (${owners.map(() => '?').join(',')})`, ...owners).toArray();
    return new Set(rows.map((r) => r.account));
  }

  /** the app was opened: remember the time; the first time today adds one to today's count */
  private touch(account: string) {
    if (this.ownerAccounts().has(account)) return;
    const now = Date.now(), today = dayOf(now);
    const seen = this.sql.exec<{ seen: number | null }>('SELECT seen FROM account WHERE id = ?', account).toArray()[0]?.seen;
    if (!seen || dayOf(seen) !== today) this.sql.exec('INSERT INTO active_day (day, n) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET n = n + 1', today);
    this.sql.exec('UPDATE account SET seen = ? WHERE id = ?', now, account);
  }

  /** counters from the app: only known names, a sane amount, added to today's numbers without the sender */
  track(events: Record<string, unknown>) {
    const today = dayOf(Date.now());
    let n = 0;
    for (const ev of EVENT_NAMES) {
      const k = Math.floor(Number(events[ev]));
      if (!(k > 0)) continue;
      this.sql.exec('INSERT INTO usage_day (day, ev, n) VALUES (?, ?, ?) ON CONFLICT(day, ev) DO UPDATE SET n = n + excluded.n', today, ev, Math.min(EVENT_CAP, k));
      n++;
    }
    return n;
  }

  metrics(): Metrics {
    const now = Date.now(), D = 86_400_000;
    const skip = this.ownerAccounts();
    const out = [...skip];
    const not = out.length ? ` AND id NOT IN (${out.map(() => '?').join(',')})` : '';
    const notB = out.length ? ` AND account NOT IN (${out.map(() => '?').join(',')})` : '';
    const one = (q: string, ...a: unknown[]) => Number(this.sql.exec<{ n: number }>(q, ...a).toArray()[0]?.n ?? 0);
    // a person is someone who opened the app or has brews (an id the owner granted a background to before they came is not)
    const people = `(seen IS NOT NULL OR EXISTS (SELECT 1 FROM brew WHERE brew.account = account.id))`;
    const total = one(`SELECT COUNT(*) AS n FROM account WHERE ${people}${not}`, ...out);
    const created = (d: number) => one(`SELECT COUNT(*) AS n FROM account WHERE created >= ? AND ${people}${not}`, now - d * D, ...out);
    const seen = (d: number) => one(`SELECT COUNT(*) AS n FROM account WHERE seen >= ?${not}`, now - d * D, ...out);
    const brewing = (d: number) => one(`SELECT COUNT(DISTINCT account) AS n FROM brew WHERE t >= ? AND t <= ?${notB}`, now - d * D, now + D, ...out);
    const backOf = one(`SELECT COUNT(*) AS n FROM account WHERE created >= ? AND created < ? AND ${people}${not}`, now - 37 * D, now - 7 * D, ...out);
    const backN = one(`SELECT COUNT(*) AS n FROM account WHERE created >= ? AND created < ? AND seen >= ?${not}`, now - 37 * D, now - 7 * D, now - 7 * D, ...out);
    const brews = (d?: number) => one(`SELECT COUNT(*) AS n FROM brew WHERE t <= ?${d ? ' AND t >= ?' : ''}${notB}`, now + D, ...(d ? [now - d * D] : []), ...out);
    const ml30 = one(`SELECT COALESCE(SUM(MIN(w, 3000)), 0) AS n FROM brew WHERE t >= ? AND t <= ?${notB}`, now - 30 * D, now + D, ...out);
    const methods = this.sql.exec<{ m: string; all: number; d30: number }>(
      `SELECT m, COUNT(*) AS "all", SUM(CASE WHEN t >= ? THEN 1 ELSE 0 END) AS d30 FROM brew WHERE t <= ?${notB} GROUP BY m ORDER BY "all" DESC`, now - 30 * D, now + D, ...out,
    ).toArray().map((r) => ({ id: r.m, all: Number(r.all), d30: Number(r.d30) }));
    const from = dayOf(now - 29 * D);
    const act = new Map(this.sql.exec<{ day: string; n: number }>('SELECT day, n FROM active_day WHERE day >= ?', from).toArray().map((r) => [r.day, Number(r.n)]));
    const perDay = new Map<string, number>();
    for (const r of this.sql.exec<{ t: number }>(`SELECT t FROM brew WHERE t >= ? AND t <= ?${notB}`, now - 30 * D, now + D, ...out).toArray()) {
      const d = dayOf(r.t); perDay.set(d, (perDay.get(d) ?? 0) + 1);
    }
    const days = Array.from({ length: 30 }, (_, i) => { const d = dayOf(now - (29 - i) * D); return { day: d, active: act.get(d) ?? 0, brews: perDay.get(d) ?? 0 }; });
    const features: Metrics['features'] = {};
    for (const r of this.sql.exec<{ ev: string; n: number }>('SELECT ev, SUM(n) AS n FROM usage_day WHERE day >= ? GROUP BY ev', from).toArray()) {
      if ((EVENT_NAMES as string[]).includes(r.ev)) features[r.ev as MetricEvent] = Number(r.n);
    }
    const b30 = brews(30), active30 = brewing(30);
    return {
      at: now,
      users: { total, new7: created(7), new30: created(30), seen1: seen(1), seen7: seen(7), seen30: seen(30), brewing7: brewing(7), brewing30: active30, back: { of: backOf, n: backN } },
      brews: { total: brews(), d7: brews(7), d30: b30, liters30: Math.round(ml30 / 100) / 10, perActive30: active30 ? Math.round((b30 / active30) * 10) / 10 : 0, methods },
      days, features,
      extra: {
        cards: one(`SELECT COUNT(*) AS n FROM card WHERE 1${notB}`, ...out),
        reminders30: one(`SELECT COUNT(*) AS n FROM reminder_log WHERE ts >= ?${notB}`, now - 30 * D, ...out),
        rare: one(`SELECT COUNT(DISTINCT account) AS n FROM brew WHERE x IS NOT NULL AND x != ''${notB}`, ...out),
      },
    };
  }

  putCard(provider: string, subject: string, data: string) {
    const acc = this.resolve(provider, subject);
    const cur = this.sql.exec<{ id: string }>('SELECT id FROM card WHERE account = ?', acc.id).toArray()[0];
    if (cur) { this.sql.exec('UPDATE card SET data = ?, ts = ? WHERE id = ?', data, Date.now(), cur.id); return cur.id; }
    const cid = id(10);
    this.sql.exec('INSERT INTO card (id, account, data, ts) VALUES (?, ?, ?, ?)', cid, acc.id, data, Date.now());
    return cid;
  }

  /* ---------- the profile card as a widget (cardwidget.ts) ---------- */

  /** the public data of this account's card widgets: what the app wrote, with the diamond's number from here */
  private async cardWidgetData(account: string, view: CardView) {
    const row = this.sql.exec<{ id: string }>('SELECT id FROM card WHERE account = ?', account).toArray()[0];
    const card = row ? await this.getCard(row.id) : null;
    return { card, data: cardWidgetData({ ...view, no: card?.no }) };
  }

  /**
   * Send the profile card to this person's chat with the bot as a shared widget. The background comes from the card
   * the server verified; the glass of coffee (500 L) cannot be a widget. Once Telegram lets widgets be forwarded,
   * the person forwards it from there.
   */
  async sendCardWidget(provider: string, subject: string, view: CardView, lang: Lang): Promise<{ ok: boolean; reason?: string }> {
    const acc = this.resolve(provider, subject);
    const chat = provider === 'tg' ? subject : this.tgOf(acc.id);
    if (!chat) return { ok: false, reason: 'no chat' };
    const { card, data } = await this.cardWidgetData(acc.id, view);
    if (!card) return { ok: false, reason: 'no card' };
    const look = lookOf(card as never);
    if (!look) return { ok: false, reason: 'glass' };
    if (this.widgetsOff()) return { ok: false, reason: 'widgets' };
    // a metal or the night sky carries its method's icon: each icon is a widget of its own («gold:v60»)
    const icon = iconOf(card as never, look);
    const key = icon ? `${look}:${icon}` : look;
    this.sql.exec('INSERT INTO card_view (account, data) VALUES (?, ?) ON CONFLICT(account) DO UPDATE SET data = excluded.data', acc.id, JSON.stringify(view));
    const had = this.sql.exec<{ widget: string }>('SELECT widget FROM card_widget WHERE account = ? AND look = ?', acc.id, key).toArray()[0]?.widget ?? null;
    const r = await sendProfileCard(this.env.BOT_TOKEN, chat, look, icon, data, had, String(view.n ?? '').slice(0, 40), JSON.parse(data).l, lang);
    if (!r.id) {
      if (widgetsRefused(r.error)) { this.setWidgetsOff(true); return { ok: false, reason: 'widgets' }; }
      return { ok: false, reason: r.error };
    }
    this.setWidgetsOff(false);
    this.sql.exec('INSERT INTO card_widget (account, look, widget) VALUES (?, ?, ?) ON CONFLICT(account, look) DO UPDATE SET widget = excluded.widget', acc.id, key, r.id);
    return { ok: true };
  }

  /* ---------- whether Telegram lets the bot send widgets ---------- */

  /** when Telegram last refused a widget (ms), 0 while widgets go */
  private widgetsOff(): number {
    return Number(this.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'widgets_off'").toArray()[0]?.value ?? 0);
  }
  private setWidgetsOff(off: boolean) {
    if (off) this.sql.exec("INSERT INTO meta (key, value) VALUES ('widgets_off', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", String(Date.now()));
    else {
      this.sql.exec("DELETE FROM meta WHERE key = 'widgets_off'");
      this.sql.exec("INSERT INTO meta (key, value) VALUES ('widgets_ok', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", String(Date.now()));
    }
  }

  /**
   * Once a day while widgets are refused (the cron runs every 6 hours): the smallest widget to the owner's chat,
   * deleted at once. Let through — widgets are back: the app shows the live cards again, no release needed.
   */
  async probeWidgets(force = false): Promise<{ off: boolean; tried: boolean; error?: string }> {
    const off = this.widgetsOff();
    // nothing known yet (a fresh server, or one from before this check): find out now rather than on someone's tap
    const known = off || this.sql.exec("SELECT 1 FROM meta WHERE key = 'widgets_ok'").toArray().length;
    if (!force && !off && known) return { off: false, tried: false };
    if (off && !force && Date.now() - off < 24 * 3600e3) return { off: true, tried: false };
    const owner = (this.env.OWNER_IDS ?? '').split(',').map((x) => x.trim()).find(Boolean);
    if (!owner || !this.env.BOT_TOKEN) return { off: !!off, tried: false };
    const r = await probeWidget(this.env.BOT_TOKEN, owner);
    console.log('widgets probe:', r.ok ? 'let through' : r.error);
    // let through — open; refused — off, try again tomorrow; anything else (the owner never wrote to the bot…) changes nothing
    if (r.ok || widgetsRefused(r.error)) this.setWidgetsOff(!r.ok);
    else if (off) this.setWidgetsOff(true);
    return { off: !!this.widgetsOff(), tried: true, error: r.error };
  }

  /** the profile changed: every card widget this person has sent redraws (all their copies, wherever they are) */
  async refreshCardWidgets(provider: string, subject: string, view: CardView) {
    const acc = this.resolve(provider, subject);
    const widgets = this.sql.exec<{ widget: string }>('SELECT widget FROM card_widget WHERE account = ?', acc.id).toArray();
    const before = this.sql.exec<{ data: string }>('SELECT data FROM card_view WHERE account = ?', acc.id).toArray()[0]?.data;
    // the app sends its view without the link: the profile's link never changes, keep the one the card was sent with
    if (!view.l && before) view = { ...view, l: (JSON.parse(before) as CardView).l };
    if (!widgets.length || before === JSON.stringify(view)) return;
    this.sql.exec('INSERT INTO card_view (account, data) VALUES (?, ?) ON CONFLICT(account) DO UPDATE SET data = excluded.data', acc.id, JSON.stringify(view));
    const { data } = await this.cardWidgetData(acc.id, view);
    for (const w of widgets) await editProfileCard(this.env.BOT_TOKEN, w.widget, data);
  }

  /** A shared card with levels filled in from this account's count; anything not earned is dropped */
  async getCard(cid: string) {
    const row = this.sql.exec<{ data: string; account: string }>('SELECT data, account FROM card WHERE id = ?', cid).toArray()[0];
    if (!row) return null;
    const acc = this.sql.exec<{ stats: string | null; diamond_no: number | null }>('SELECT stats, diamond_no FROM account WHERE id = ?', row.account).one();
    const cached = acc.stats ? JSON.parse(acc.stats) as Stats : { methods: {}, liters: 0, ratings: 0 };
    const levels = earnedLevels({ ...cached, ratings: await this.ratings(row.account), patron: this.patronBest(row.account) });
    const card = JSON.parse(row.data) as Record<string, unknown>;
    const ach = (Array.isArray(card.ach) ? card.ach : []).filter((k): k is string => typeof k === 'string' && KEY.test(k) && !!levels[k]).slice(0, 3);
    let theme = card.theme as { ach?: string; tier?: Tier; base?: string; special?: string; rare?: string } | undefined;
    const grants = this.grantsOf(row.account);
    const tester = grants.includes('tester');
    // a tester picks any level of any background; everyone else the level they earned or a lower one
    const testLevel = tester && theme?.ach && theme.tier ? testerLevel(theme.ach, theme.tier) : null;
    const themeLevel = testLevel ?? (theme?.ach ? levelUpTo(theme.ach === 'liters' ? LITER_LEVELS : METHOD_LEVELS, levels[theme.ach], theme.tier) : undefined);
    if (theme?.ach && !(themeLevel && givesBackground(theme.ach, themeLevel.tier))) theme = { base: 'paper' };
    if (theme?.special && !grants.includes(theme.special)) theme = { base: 'paper' };
    const rare = (cached as Stats).rare ?? [];
    if (theme?.rare && !(RARE_IDS.includes(theme.rare) && (rare.includes(theme.rare) || tester))) theme = { base: 'paper' };
    const badges = (Array.isArray(card.badges) ? card.badges : []).filter((b: { kind?: string }) => b?.kind !== 'achieve');
    const earned: Record<string, Level> = Object.fromEntries(ach.map((k) => [k, levels[k]]));
    if (theme?.ach && themeLevel) earned[theme.ach] = themeLevel;
    return {
      ...card, ach, theme: theme?.ach ? { ach: theme.ach } : theme, badges, earned,
      granted: theme?.special ? [theme.special] : theme?.rare ? [theme.rare] : [],
      no: theme?.ach === 'liters' && themeLevel?.tier === 'diamond' ? (tester ? TEST_NO : acc.diamond_no ?? undefined) : undefined,
    };
  }

  /* ---------- bot reminders (a long timer ended, the app may be closed) ---------- */

  /** schedule (or move) this person's reminder; the Telegram chat with the bot is the user id */
  async setReminder(provider: string, subject: string, at: number, title: string, link: string, card?: CardWish | null, lang: Lang = 'ru') {
    const acc = this.resolve(provider, subject);
    const chat = provider === 'tg' ? subject : this.tgOf(acc.id);
    if (!chat) return false;
    this.sql.exec('INSERT INTO reminder (account, chat, at, title, link, lang) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(account) DO UPDATE SET lang = excluded.lang, chat = excluded.chat, at = excluded.at, title = excluded.title, link = excluded.link',
      acc.id, chat, at, title, link, lang);
    this.log(acc.id, at, 'scheduled');
    await this.nextAlarm();
    console.log('reminder scheduled', acc.id, new Date(at).toISOString());
    // the card: undefined — an app that knows nothing of it; null — the person turned it off
    if (card === null) await this.dropBrewCard(acc.id);
    else if (card) await this.putBrewCard(acc.id, chat, at, title, link, card, lang);
    return true;
  }

  /* ---------- the cold brew card (widget.ts) ---------- */

  private brewCard(account: string) {
    const r = this.sql.exec<{ chat: string; msg: number | null; brew: string; link: string; title: string; data: string }>('SELECT chat, msg, brew, link, title, data FROM brew_widget WHERE account = ?', account).toArray()[0];
    return r ? { ...r, w: JSON.parse(r.data) as WidgetState } : null;
  }
  private saveBrewCard(account: string, chat: string, msg: number | null, brew: string, link: string, title: string, w: WidgetState) {
    this.sql.exec('INSERT INTO brew_widget (account, chat, msg, brew, link, title, data) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(account) DO UPDATE SET chat = excluded.chat, msg = excluded.msg, brew = excluded.brew, link = excluded.link, title = excluded.title, data = excluded.data',
      account, chat, msg, brew, link, title, JSON.stringify(w));
  }
  /** a card for this brew: the same brew again (resumed, moved) — its card is updated; another brew — a new card */
  private async putBrewCard(account: string, chat: string, at: number, title: string, link: string, c: CardWish, lang: Lang) {
    if (this.widgetsOff()) return; // Telegram refuses widgets: the reminder still comes as a message
    const old = this.brewCard(account);
    const same = old && old.brew === c.brew;
    const w: WidgetState = { s: same ? old.w.s : c.start, e: at, st: 'run', t: c.title, r: c.recipe, b: c.bean, ...lookFields(c.look) };
    let msg = same ? old.msg : null;
    if (old && !same && old.msg && (old.w.st === 'run' || old.w.st === 'pause')) await editWidget(this.env.BOT_TOKEN, old.chat, old.msg, { ...old.w, st: 'stop' });
    if (msg) { if (!(await editWidget(this.env.BOT_TOKEN, chat, msg, w))) msg = null; }
    if (!msg) {
      const r = await sendWidget(this.env.BOT_TOKEN, chat, w, link, lang);
      if (widgetsRefused(r.error)) { this.setWidgetsOff(true); return; }
      msg = r.msg;
    }
    this.saveBrewCard(account, chat, msg, c.brew, link, title, w);
  }
  private async dropBrewCard(account: string) {
    const old = this.brewCard(account);
    if (!old) return;
    if (old.msg) await deleteMessage(this.env.BOT_TOKEN, old.chat, old.msg);
    this.sql.exec('DELETE FROM brew_widget WHERE account = ?', account);
  }
  /** the app paused, reset or finished the brew: the card says so */
  private async brewCardTo(account: string, st: WidgetState['st']) {
    const old = this.brewCard(account);
    if (!old || old.w.st === st || old.w.st === 'strained' || old.w.st === 'done') return;
    const w: WidgetState = { ...old.w, st, ...(st === 'pause' ? { pz: Date.now() } : {}) };
    if (st !== 'pause') delete w.pz;
    if (old.msg) await editWidget(this.env.BOT_TOKEN, old.chat, old.msg, w);
    this.saveBrewCard(account, old.chat, old.msg, old.brew, old.link, old.title, w);
  }

  /** the look changed in the app (theme or «Фосфор»): the card follows */
  async brewCardLook(provider: string, subject: string, look: CardLook) {
    const row = this.sql.exec<{ account: string }>('SELECT account FROM identity WHERE provider = ? AND subject = ?', provider, subject).toArray()[0];
    const c = row && this.brewCard(row.account);
    if (!row || !c) return false;
    const w = withLook(c.w, look);
    if (JSON.stringify(w) === JSON.stringify(c.w)) return true;
    if (c.msg) await editWidget(this.env.BOT_TOKEN, c.chat, c.msg, w);
    this.saveBrewCard(row.account, c.chat, c.msg, c.brew, c.link, c.title, w);
    return true;
  }

  /** a button on the card: «h» — an hour more, «d» — strained; what happened, for the log */
  async brewCardQuery(tgId: string, data: string): Promise<string> {
    const row = this.sql.exec<{ account: string }>("SELECT account FROM identity WHERE provider = 'tg' AND subject = ?", tgId).toArray()[0];
    const c = row && this.brewCard(row.account);
    if (!row || !c || !(c.w.st === 'run' || c.w.st === 'ready')) return 'no card';
    const now = Date.now();
    let w: WidgetState;
    if (data === 'h') {
      w = { ...c.w, st: 'run', e: Math.max(c.w.e, now) + 3_600_000 };
      this.sql.exec('INSERT INTO reminder (account, chat, at, title, link) VALUES (?, ?, ?, ?, ?) ON CONFLICT(account) DO UPDATE SET chat = excluded.chat, at = excluded.at, title = excluded.title, link = excluded.link',
        row.account, c.chat, w.e, c.title, c.link);
      this.log(row.account, w.e, 'scheduled');
    } else if (data === 'd') {
      w = { ...c.w, st: 'strained' };
      this.sql.exec('DELETE FROM reminder WHERE account = ?', row.account);
      this.log(row.account, c.w.e, 'strained');
    } else return 'unknown';
    await this.nextAlarm();
    if (c.msg) await editWidget(this.env.BOT_TOKEN, c.chat, c.msg, w);
    this.saveBrewCard(row.account, c.chat, c.msg, c.brew, c.link, c.title, w);
    return data === 'h' ? 'extended' : 'strained';
  }

  private log(account: string, at: number, state: string, detail: string | null = null) {
    this.sql.exec('INSERT INTO reminder_log (account, at, state, detail, ts) VALUES (?, ?, ?, ?, ?) ON CONFLICT(account) DO UPDATE SET at = excluded.at, state = excluded.state, detail = excluded.detail, ts = excluded.ts',
      account, at, state, detail, Date.now());
  }

  /** the pending reminder and what happened to the last one */
  reminderStatus(provider: string, subject: string) {
    const row = this.sql.exec<{ account: string }>('SELECT account FROM identity WHERE provider = ? AND subject = ?', provider, subject).toArray()[0];
    if (!row) return { pending: null, last: null };
    const pending = this.sql.exec<{ at: number; title: string }>('SELECT at, title FROM reminder WHERE account = ?', row.account).toArray()[0] ?? null;
    const last = this.sql.exec<{ at: number; state: string; detail: string | null; ts: number }>('SELECT at, state, detail, ts FROM reminder_log WHERE account = ?', row.account).toArray()[0] ?? null;
    return { pending, last };
  }

  /** why: 'pause' — the timer is paused, 'finish' — the brew was written down, 'stop' — reset (and older apps) */
  async cancelReminder(provider: string, subject: string, why: 'pause' | 'finish' | 'stop' = 'stop') {
    const row = this.sql.exec<{ account: string }>('SELECT account FROM identity WHERE provider = ? AND subject = ?', provider, subject).toArray()[0];
    if (row) {
      const had = this.sql.exec<{ at: number }>('SELECT at FROM reminder WHERE account = ?', row.account).toArray()[0];
      if (had) { this.sql.exec('DELETE FROM reminder WHERE account = ?', row.account); this.log(row.account, had.at, 'cancelled'); }
      await this.brewCardTo(row.account, why === 'finish' ? 'done' : why);
    }
    await this.nextAlarm();
    return true;
  }

  private async nextAlarm() {
    const next = this.sql.exec<{ at: number | null }>('SELECT MIN(at) AS at FROM reminder').toArray()[0]?.at ?? null;
    if (next === null) await this.ctx.storage.deleteAlarm();
    else await this.ctx.storage.setAlarm(Math.max(next, Date.now() + 1000));
  }

  /* ---------- testers ---------- */

  /** who this person is, for the owner's messages: note, name, @username, Telegram id; null — not a tester */
  tester(provider: string, subject: string): { account: string; tg: string; label: string } | null {
    const acc = this.resolve(provider, subject);
    if (!this.grantsOf(acc.id).includes('beta')) return null;
    const r = this.sql.exec<{ note: string | null; username: string | null; name: string | null }>(
      "SELECT a.note, i.username, i.name FROM account a LEFT JOIN identity i ON i.account = a.id AND i.provider = 'tg' WHERE a.id = ?", acc.id).toArray()[0];
    const parts = [r?.note || r?.name || 'Тестировщик', r?.username ? '@' + r.username : null, `ID ${subject}`].filter(Boolean);
    return { account: acc.id, tg: subject, label: parts.join(' · ') };
  }

  /* ---------- paid: advice by subscription, support of the project (Telegram Stars, pay.ts) ---------- */

  private rulesCache: { at: number; rules: Rules } | null = null;

  /** the advice rules uploaded from the private repository; null — none yet (the app hides «Как сделать лучше») */
  private adviceRules(): Rules | null {
    const row = this.sql.exec<{ data: string; at: number }>('SELECT data, at FROM advice_rules WHERE id = 1').toArray()[0];
    if (!row) return null;
    if (this.rulesCache?.at !== row.at) this.rulesCache = { at: row.at, rules: JSON.parse(row.data) as Rules };
    return this.rulesCache.rules;
  }

  /** a new rules file: checked, then it replaces the old one at once */
  setAdviceRules(raw: unknown): { ok: boolean; error?: string; rules?: number; version?: string } {
    const c = checkRules(raw);
    if (!c.ok) return { ok: false, error: c.error };
    this.sql.exec('INSERT INTO advice_rules (id, data, at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, at = excluded.at', JSON.stringify(c.rules), Date.now());
    return { ok: true, rules: c.rules.rules.length, version: c.rules.version };
  }

  /** the largest single support payment (Stars), refunds left out: the patron's badge follows it */
  private patronBest(account: string): number {
    return this.sql.exec<{ m: number | null }>("SELECT MAX(amount) AS m FROM payment WHERE account = ? AND kind = 'sup' AND refunded IS NULL", account).one().m ?? 0;
  }
  private subUntil(account: string): number {
    return this.sql.exec<{ until: number }>('SELECT until FROM subscription WHERE account = ?', account).toArray()[0]?.until ?? 0;
  }
  private trialLeft(account: string): number {
    return Math.max(0, TRIAL - this.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM advice_brew WHERE account = ?', account).one().n);
  }

  /** what the app shows about paid things: advice on or not, the subscription's end, free advice left, the patron's best */
  private paidState(account: string) {
    const patron = this.patronBest(account);
    return { advice: !!this.adviceRules(), sub: this.subUntil(account) || undefined, trialLeft: this.trialLeft(account), ...(patron ? { patron } : {}) };
  }

  /**
   * «Как сделать лучше» for a rated brew. With a subscription — always; without — three brews free (opening the same
   * brew again is free); then locked. A brew where no rule applies costs nothing.
   */
  getAdvice(provider: string, subject: string, input: AdviceInput, lang: Lang):
    { advice: Advice[]; trialLeft: number; sub?: number } | { locked: true; trialLeft: 0 } | { error: 'no rules' } {
    const rules = this.adviceRules();
    if (!rules) return { error: 'no rules' };
    const acc = this.resolve(provider, subject);
    const sub = this.subUntil(acc.id);
    const now = Date.now();
    const seen = this.sql.exec('SELECT 1 FROM advice_brew WHERE account = ? AND brew = ?', acc.id, input.id).toArray().length > 0;
    if (sub <= now && !seen && this.trialLeft(acc.id) <= 0) return { locked: true, trialLeft: 0 };
    const advice = advise(rules, input, lang);
    if (sub <= now && !seen && advice.length) this.sql.exec('INSERT INTO advice_brew (account, brew, at) VALUES (?, ?, ?)', acc.id, input.id, now);
    return { advice, trialLeft: this.trialLeft(acc.id), ...(sub > now ? { sub } : {}) };
  }

  /** the invoice to open in the app: the subscription, or support of the given amount */
  async invoice(provider: string, subject: string, what: { kind: 'sub' } | { kind: 'sup'; amount: number }, lang: Lang): Promise<string | null> {
    const acc = this.resolve(provider, subject);
    if (!this.env.BOT_TOKEN) return null;
    const p: Payload = what.kind === 'sub' ? { kind: 'sub', account: acc.id } : { kind: 'sup', account: acc.id, amount: what.amount };
    return invoiceLink(this.env.BOT_TOKEN, p, lang);
  }

  /**
   * Telegram asks before taking the Stars (pre_checkout_query, answered within 10 s): the invoice is ours, for this
   * person, at our price. null — go; otherwise why not.
   */
  preCheckout(fromTg: string, payload: string, currency: string, amount: number): string | null {
    const p = readPayload(payload);
    if (!p || currency !== 'XTR') return 'bad invoice';
    if (this.tgOf(p.account) !== fromTg) return 'not yours';
    if (p.kind === 'sub' && amount !== SUB_PRICE) return 'old price';
    if (p.kind === 'sup' && amount !== p.amount) return 'bad amount';
    return null;
  }

  /**
   * The Stars arrived (successful_payment; each renewal of the subscription comes the same way): recorded once by
   * Telegram's charge id. Answers what to thank for: the subscription's end, or the patron's new badge.
   */
  paid(fromTg: string, payload: string, amount: number, charge: string, expires?: number):
    { kind: 'sub'; until: number; renewal: boolean; lang: Lang } | { kind: 'sup'; amount: number; tier: PatronTier | null; newTier: boolean; lang: Lang } | null {
    const p = readPayload(payload);
    if (!p || this.tgOf(p.account) !== fromTg) { console.log('payment not matched', payload, charge); return null; }
    const lang = langOf(this.sql.exec<{ lang: string | null }>('SELECT lang FROM account WHERE id = ?', p.account).toArray()[0]?.lang);
    const known = this.sql.exec('SELECT 1 FROM payment WHERE charge = ?', charge).toArray().length > 0;
    const now = Date.now();
    if (p.kind === 'sub') {
      const had = this.subUntil(p.account);
      const until = expires ? expires * 1000 : Math.max(now, had) + SUB_PERIOD * 1000;
      if (!known) this.sql.exec("INSERT INTO payment (charge, account, kind, amount, at, until) VALUES (?, ?, 'sub', ?, ?, ?)", charge, p.account, amount, now, until);
      this.sql.exec('INSERT INTO subscription (account, until, charge) VALUES (?, ?, ?) ON CONFLICT(account) DO UPDATE SET until = MAX(subscription.until, excluded.until), charge = excluded.charge', p.account, until, charge);
      return { kind: 'sub', until: this.subUntil(p.account), renewal: had > now - 3 * 86400_000, lang };
    }
    const before = patronTier(this.patronBest(p.account));
    if (!known) this.sql.exec("INSERT INTO payment (charge, account, kind, amount, at) VALUES (?, ?, 'sup', ?, ?)", charge, p.account, amount, now);
    const tier = patronTier(this.patronBest(p.account));
    return { kind: 'sup', amount, tier, newTier: tier !== before, lang };
  }

  /** Telegram returned the Stars (refundStarPayment, or on its own): the payment stops counting */
  refunded(charge: string): boolean {
    const row = this.sql.exec<{ account: string; kind: string }>('SELECT account, kind FROM payment WHERE charge = ?', charge).toArray()[0];
    if (!row) return false;
    this.sql.exec('UPDATE payment SET refunded = ? WHERE charge = ?', Date.now(), charge);
    if (row.kind === 'sub') {
      // the period it paid for is gone; what other payments paid for still counts
      const left = this.sql.exec<{ u: number | null }>("SELECT MAX(until) AS u FROM payment WHERE account = ? AND kind = 'sub' AND refunded IS NULL", row.account).one().u ?? 0;
      this.sql.exec('UPDATE subscription SET until = ? WHERE account = ?', left || Date.now(), row.account);
    }
    return true;
  }

  /** /paysupport: the person's next message within an hour goes to the owner */
  supportWait(tg: string) {
    this.sql.exec("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", `paysupport:${tg}`, String(Date.now()));
  }
  /** true once: this message is the one after /paysupport */
  supportTaken(tg: string): boolean {
    const at = Number(this.sql.exec<{ value: string }>('SELECT value FROM meta WHERE key = ?', `paysupport:${tg}`).toArray()[0]?.value ?? 0);
    if (!at) return false;
    this.sql.exec('DELETE FROM meta WHERE key = ?', `paysupport:${tg}`);
    return Date.now() - at < 3600_000;
  }

  /** the owner: who paid what (for /paysupport and refunds) */
  payments(limit = 50) {
    return this.sql.exec<{ charge: string; account: string; kind: string; amount: number; at: number; until: number | null; refunded: number | null }>(
      'SELECT charge, account, kind, amount, at, until, refunded FROM payment ORDER BY at DESC LIMIT ?', limit).toArray()
      .map((p) => ({ ...p, tg: this.tgOf(p.account) }));
  }

  /* ---------- testers: news of a new version, leaving ---------- */

  /** whether the bot writes this tester about new versions */
  releaseNotesOn(account: string): boolean {
    return !this.sql.exec<{ notes_off: number | null }>('SELECT notes_off FROM account WHERE id = ?', account).toArray()[0]?.notes_off;
  }
  setReleaseNotes(account: string, on: boolean) {
    this.sql.exec('UPDATE account SET notes_off = ? WHERE id = ?', on ? null : Date.now(), account);
    return on;
  }
  /** «Не присылать» under the bot's message: by the Telegram id that pressed it; false — not a tester */
  releaseNotesOffByTg(tg: string): boolean {
    const t = this.tester('tg', tg);
    if (!t) return false;
    this.setReleaseNotes(t.account, false);
    return true;
  }

  /**
   * A new version is out (the worker deployed with it, env.VERSION): every tester who took the invitation and has not
   * turned it off gets the bot's message with what changed. Once per version (meta 'announced'); force — again (owner).
   */
  async announceRelease(version: string, changelog: string, force = false): Promise<{ version: string; sent: number; failed: number; skipped?: string }> {
    const was = this.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'announced'").toArray()[0]?.value;
    if (!force && was === version) return { version, sent: 0, failed: 0, skipped: 'already' };
    // marked first: the object may get the same call from several requests at once
    this.sql.exec("INSERT INTO meta (key, value) VALUES ('announced', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", version);
    if (!this.env.BOT_TOKEN) return { version, sent: 0, failed: 0, skipped: 'no bot' };
    const rows = this.sql.exec<{ id: string; grants: string; lang: string | null; tg: string }>(
      "SELECT a.id, a.grants, a.lang, i.subject AS tg FROM account a JOIN identity i ON i.account = a.id AND i.provider = 'tg' WHERE a.notes_off IS NULL AND a.grants LIKE '%\"beta\"%'").toArray();
    const link = `https://t.me/${TELEGRAM_BOT}${TELEGRAM_APP ? `/${TELEGRAM_APP}` : ''}?startapp=`;
    let sent = 0, failed = 0;
    for (const r of rows) {
      const lang = langOf(r.lang);
      const notes = releaseNotes(changelog, version, lang);
      if (!notes) return { version, sent, failed, skipped: 'no notes' };
      const res = await api(this.env.BOT_TOKEN, 'sendMessage', {
        chat_id: Number(r.tg), text: releaseMessage(notes, lang), parse_mode: 'HTML', link_preview_options: { is_disabled: true },
        reply_markup: { inline_keyboard: [[{ text: say(lang, 'Открыть Brewbook', 'Open Brewbook'), url: link }],
          [{ text: say(lang, '🔕 Не присылать о новых версиях', '🔕 No more news of versions'), callback_data: 'notes:off' }]] },
      });
      if (res.ok) sent++; else { failed++; console.log('release note not sent', r.id, res.description); }
    }
    console.log('release', version, 'announced to', sent, 'testers', failed ? `(${failed} failed)` : '');
    return { version, sent, failed };
  }

  /**
   * The tester leaves testing: the role and the testers' things go (beta, tester), the owner sees them among those
   * who declined and may invite them again. Owners stay testers.
   */
  leaveTesting(provider: string, subject: string): { label: string } | null {
    const t = this.tester(provider, subject);
    if (!t) return null;
    const acc = this.resolve(provider, subject);
    const g = this.sql.exec<{ grants: string }>('SELECT grants FROM account WHERE id = ?', acc.id).toArray()[0]?.grants;
    let list: string[] = [];
    try { list = JSON.parse(g ?? '[]'); } catch { /* broken row */ }
    const offers = this.offersOf(acc.id);
    offers.beta = { state: 'declined', at: Date.now() };
    this.sql.exec('UPDATE account SET grants = ?, offers = ? WHERE id = ?', JSON.stringify(list.filter((x) => x !== 'beta' && x !== 'tester')), JSON.stringify(offers), acc.id);
    return { label: t.label };
  }

  /** a report counts toward a daily cap (a stuck button must not flood the owner's chat) */
  spendReport(account: string, cap = 30): boolean {
    const day = new Date().toISOString().slice(0, 10);
    const n = this.sql.exec<{ n: number }>('SELECT n FROM feedback_day WHERE account = ? AND day = ?', account, day).toArray()[0]?.n ?? 0;
    if (n >= cap) return false;
    this.sql.exec('INSERT INTO feedback_day (account, day, n) VALUES (?, ?, 1) ON CONFLICT(account, day) DO UPDATE SET n = n + 1', account, day);
    return true;
  }

  /** the checklist; with `account` — this tester's answers; for the owner — counts and who answered */
  checks(account?: string) {
    const items = this.sql.exec<{ id: string; text: string }>('SELECT id, text FROM check_item ORDER BY ord, created').toArray();
    const results = this.sql.exec<{ item: string; account: string; state: string; note: string | null; ts: number; who: string | null }>(
      "SELECT r.item, r.account, r.state, r.note, r.ts, COALESCE(a.note, i.name, i.username) AS who FROM check_result r LEFT JOIN account a ON a.id = r.account LEFT JOIN identity i ON i.account = r.account AND i.provider = 'tg'").toArray();
    return items.map((it) => {
      const rs = results.filter((r) => r.item === it.id);
      return {
        id: it.id, text: it.text,
        ok: rs.filter((r) => r.state === 'ok').length, bug: rs.filter((r) => r.state === 'bug').length,
        mine: account ? rs.find((r) => r.account === account)?.state : undefined,
        answers: account ? undefined : rs.map((r) => ({ who: r.who ?? '—', state: r.state, note: r.note ?? undefined, ts: r.ts })),
      };
    });
  }

  /** a tester's answer on one item; returns the item text (for the owner's message) or null */
  checkAnswer(account: string, item: string, state: 'ok' | 'bug', note?: string) {
    const it = this.sql.exec<{ text: string }>('SELECT text FROM check_item WHERE id = ?', item).toArray()[0];
    if (!it) return null;
    this.sql.exec('INSERT INTO check_result (item, account, state, note, ts) VALUES (?, ?, ?, ?, ?) ON CONFLICT(item, account) DO UPDATE SET state = excluded.state, note = excluded.note, ts = excluded.ts',
      item, account, state, note ?? null, Date.now());
    return it.text;
  }

  /** keep a report; returns its id (the button in the owner's message refers to it) */
  saveReport(account: string, kind: 'bug' | 'check', text: string, context: string, photo: boolean, item?: string) {
    const rid = id(10);
    this.sql.exec('INSERT INTO report (id, account, kind, item, text, context, photo, ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', rid, account, kind, item ?? null, text, context, photo ? 1 : 0, Date.now());
    return rid;
  }

  /** a report for the issue (the bug repository is private: the tester is named by the owner's note, name and @username) */
  report(rid: string) {
    const r = this.sql.exec<{ account: string; kind: string; item: string | null; text: string; context: string | null; photo: number; photo_id: string | null; ts: number; issue: string | null; note: string | null; username: string | null; name: string | null; tg: string | null }>(
      `SELECT r.account, r.kind, r.item, r.text, r.context, r.photo, r.photo_id, r.ts, r.issue, a.note, i.username, i.name, i.subject AS tg
       FROM report r LEFT JOIN account a ON a.id = r.account LEFT JOIN identity i ON i.account = r.account AND i.provider = 'tg' WHERE r.id = ?`, rid).toArray()[0];
    if (!r) return null;
    const tester = [r.note || r.name || 'Тестировщик', r.username ? `@${r.username}` : null, r.tg ? `ID ${r.tg}` : null].filter(Boolean).join(' · ');
    return { ...r, tester };
  }

  setReportPhoto(rid: string, fileId: string) { this.sql.exec('UPDATE report SET photo_id = ? WHERE id = ?', fileId, rid); }

  setReportIssue(rid: string, url: string) { this.sql.exec('UPDATE report SET issue = ? WHERE id = ?', url, rid); }

  /** owner: add an item, remove one (with its answers), or clear the list for a new version */
  editChecks(action: 'add' | 'remove' | 'clear', text?: string, id?: string) {
    if (action === 'add') {
      const t = (text ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
      if (!t) return false;
      const ord = (this.sql.exec<{ m: number | null }>('SELECT MAX(ord) AS m FROM check_item').one().m ?? 0) + 1;
      this.sql.exec('INSERT INTO check_item (id, text, ord, created) VALUES (?, ?, ?, ?)', crypto.randomUUID().slice(0, 8), t, ord, Date.now());
    } else if (action === 'remove') {
      this.sql.exec('DELETE FROM check_item WHERE id = ?', id ?? '');
      this.sql.exec('DELETE FROM check_result WHERE item = ?', id ?? '');
    } else {
      this.sql.exec('DELETE FROM check_item');
      this.sql.exec('DELETE FROM check_result');
    }
    return true;
  }

  async alarm() {
    const due = this.sql.exec<{ account: string; chat: string; title: string; link: string; at: number; lang: string | null }>(
      'SELECT account, chat, title, link, at, lang FROM reminder WHERE at <= ? ORDER BY at LIMIT 50', Date.now() + 5000).toArray();
    for (const r of due) {
      this.sql.exec('DELETE FROM reminder WHERE account = ? AND at = ?', r.account, r.at);
      const res = await sendReminder(this.env.BOT_TOKEN, r.chat, r.title, r.link, undefined, langOf(r.lang));
      this.log(r.account, r.at, res.ok ? 'sent' : 'failed', res.error ?? null);
      // the card turns to «Пора процедить» (it does by itself on screen; this keeps its saved state true too)
      await this.brewCardTo(r.account, 'ready');
    }
    await this.nextAlarm();
  }
}

/** the bot's message with a button back into the timer */
export async function sendReminder(token: string, chat: string, title: string, link: string, text?: string, lang: Lang = 'ru'): Promise<{ ok: boolean; error?: string }> {
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: Number(chat), text: text ?? say(lang, `☕ ${title}: время вышло!\nПора процедить и записать заварку.`, `☕ ${title}: time's up!\nStrain it and save the brew.`),
        reply_markup: { inline_keyboard: [[{ text: say(lang, 'Открыть таймер', 'Open the timer'), url: link }]] } }),
    });
    const j = await r.json<{ ok: boolean; description?: string }>();
    if (!j.ok) console.log('reminder not sent:', j.description);
    else console.log('reminder sent');
    return { ok: j.ok, error: j.ok ? undefined : j.description ?? `HTTP ${r.status}` };
  } catch (e) { console.log('reminder error', e); return { ok: false, error: String(e) }; }
}
