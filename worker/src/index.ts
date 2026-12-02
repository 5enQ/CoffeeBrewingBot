/**
 * Brewbook — recipe ratings server.
 *
 * POST /rate   { initData, rid, author, stars }  — rate a recipe (Telegram only, 1 rating per person)
 * GET  /stats?author=<telegram id>                — the author's rating count, average, per recipe
 * POST /recipes { initData, code }               — save a recipe for a short link (Telegram only)
 * GET  /recipes/<id>                             — get a recipe by short link
 * POST /share { initData, title, body, url }     — prepare a formatted message for WebApp.shareMessage
 * GET  /version                                 — server version (X.Y.Z) and when it was deployed
 * GET  /lookup?url=…&code=…                       — coffee by QR or barcode: from the shared catalog or the roaster page
 * POST /catalog { initData, url, code, coffee }  — a user saved a pack: fill in or confirm the catalog lot
 *
 * The user is authenticated by the initData signature (HMAC with the bot token),
 * so a rating "on someone else's behalf" cannot be forged, and a repeated rating replaces the previous one.
 */
import { RARE_IDS } from '../../src/data/rare.ts';
import { DurableObject } from 'cloudflare:workers';
import { Accounts, sendReminder } from './accounts';
import { CoffeeCatalog, cleanCoffee, keysFor, type Coffee, type Found, type SiteStatus } from './catalog';
import { bareUrl, foreignCode, isSocialLink } from './notpack';
import { shareButton } from './sharebutton';
import { answerWidget, type CardLook } from './widget';
/** the app's look for the cold brew card; anything unknown — Telegram's own colors */
const cardLook = (v: unknown): CardLook => (v === 'light' || v === 'dark' || v === 'phosphor' ? v : 'auto');
import type { CardWish } from './accounts';
import { aiCoffee, type AiBinding } from './ai';
import { fetchPage } from './fetch';
import { PARSER_VERSION, parsePage } from './parse';
import { langOf, say, type Lang } from './lang.ts';
import type { CardView } from './cardwidget.ts';
import { readInput } from './advice.ts';
import { PAY_SUPPORT, SUPPORT_MAX, TERMS, tellUser } from './pay.ts';
import { api as tgApi, setTelegramApi } from './widget.ts';
// the release notes testers get from the bot (release.ts); bundled as text (wrangler.toml [[rules]])
import CHANGELOG from '../../CHANGELOG.md';

/** the new version is announced to testers once: the first request this worker serves checks it (and the cron) */
let announceChecked = false;
function announce(env: Env, ctx: { waitUntil(p: Promise<unknown>): void }) {
  if (announceChecked || !env.VERSION) return;
  announceChecked = true;
  ctx.waitUntil(env.ACCOUNTS.get(env.ACCOUNTS.idFromName('all')).announceRelease(env.VERSION, CHANGELOG).catch((e) => console.log('announce failed', e)));
}

export { Accounts, CoffeeCatalog };

export interface Env {
  AUTHORS: DurableObjectNamespace<AuthorRatings>;
  RECIPES: DurableObjectNamespace<RecipeStore>;
  CATALOG: DurableObjectNamespace<CoffeeCatalog>;
  ACCOUNTS: DurableObjectNamespace<Accounts>;
  BOT_TOKEN: string;
  ALLOWED_ORIGIN: string;
  /** server version "X.Y.Z" and build time — set on deploy (GitHub Actions) */
  VERSION?: string;
  BUILT_AT?: string;
  /** Telegram ids of the bot owner(s), comma-separated: they approve roaster sites */
  OWNER_IDS?: string;
  /** tests only: a stand-in for the Bot API (widget calls go there) */
  TG_API?: string;
  /** the private advice repository uploads its rules with it (POST /advice/rules) */
  ADVICE_TOKEN?: string;
  /** Workers AI (wrangler.toml [ai]); absent in local tests (wrangler dev --local) */
  AI?: AiBinding;
  /** local tests only: route crawler requests through a fixture server */
  CRAWL_PROXY?: string;
  CRAWL_STEP_MS?: string;
  /** local tests only: crawler daily budget "reads,writes" instead of 70% of the free tier */
  CRAWL_BUDGET?: string;
  /** optional: a GitHub token with Issues read/write on the repository — enables «Передать на исправление» */
  GH_ISSUES_TOKEN?: string;
  /** owner/repo for those issues */
  GH_REPO?: string;
  /** this worker's own origin, taken from the request (the webhook points here) */
  WORKER_ORIGIN?: string;
}

const enc = new TextEncoder();

async function hmac(key: ArrayBuffer | Uint8Array, data: string) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(data)));
}
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');

/** Verify initData per the Telegram docs; returns the user or null */
export async function verifyInitData(initData: string, botToken: string, maxAgeSec = 86_400) {
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return null;
  params.delete('hash');
  const check = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join('\n');
  const secret = await hmac(enc.encode('WebAppData'), botToken);
  const sign = hex(await hmac(secret, check));
  if (sign !== hash) return null;
  const authDate = Number(params.get('auth_date') ?? 0);
  if (!authDate || Date.now() / 1000 - authDate > maxAgeSec) return null;
  try {
    const user = JSON.parse(params.get('user') ?? 'null');
    if (!user || !user.id) return null;
    const name = [user.first_name, user.last_name].filter(Boolean).join(' ').slice(0, 64);
    return { id: String(user.id), username: typeof user.username === 'string' ? user.username : undefined, name: name || undefined };
  } catch { return null; }
}

export class AuthorRatings extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS ratings (
      rid TEXT NOT NULL, rater TEXT NOT NULL, stars INTEGER NOT NULL, ts INTEGER NOT NULL,
      PRIMARY KEY (rid, rater))`);
  }

  rate(rid: string, rater: string, stars: number) {
    this.ctx.storage.sql.exec(
      `INSERT INTO ratings (rid, rater, stars, ts) VALUES (?, ?, ?, ?)
       ON CONFLICT(rid, rater) DO UPDATE SET stars = excluded.stars, ts = excluded.ts`,
      rid, rater, stars, Date.now(),
    );
    return this.stats();
  }

  stats() {
    const rows = this.ctx.storage.sql.exec<{ rid: string; n: number; s: number }>(
      'SELECT rid, COUNT(*) AS n, SUM(stars) AS s FROM ratings GROUP BY rid',
    ).toArray();
    const recipes: Record<string, { count: number; avg: number }> = {};
    let count = 0, sum = 0;
    for (const r of rows) {
      recipes[r.rid] = { count: r.n, avg: Math.round((r.s / r.n) * 100) / 100 };
      count += r.n; sum += r.s;
    }
    return { count, avg: count ? Math.round((sum / count) * 100) / 100 : 0, recipes };
  }
}

/** Recipes for short links: a Telegram link holds only 512 chars */
export class RecipeStore extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS recipes (
      id TEXT PRIMARY KEY, code TEXT NOT NULL, author TEXT NOT NULL, ts INTEGER NOT NULL)`);
  }

  put(code: string, author: string) {
    // Same recipe from the same author — same link
    const same = this.ctx.storage.sql.exec<{ id: string }>('SELECT id FROM recipes WHERE code = ? AND author = ? LIMIT 1', code, author).toArray()[0];
    if (same) return same.id;
    const abc = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    for (let attempt = 0; attempt < 5; attempt++) {
      const id = Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => abc[b % abc.length]).join('');
      const exists = this.ctx.storage.sql.exec('SELECT 1 FROM recipes WHERE id = ?', id).toArray().length;
      if (!exists) {
        this.ctx.storage.sql.exec('INSERT INTO recipes (id, code, author, ts) VALUES (?, ?, ?, ?)', id, code, author, Date.now());
        return id;
      }
    }
    throw new Error('id collision');
  }

  get(id: string) {
    return this.ctx.storage.sql.exec<{ code: string }>('SELECT code FROM recipes WHERE id = ?', id).toArray()[0]?.code ?? null;
  }

}

function cors(env: Env, req: Request) {
  const origin = req.headers.get('Origin') ?? '';
  const allowed = env.ALLOWED_ORIGIN.split(',').map((s) => s.trim());
  return {
    'Access-Control-Allow-Origin': allowed.includes(origin) ? origin : allowed[0],
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Vary': 'Origin',
  };
}

const json = (data: unknown, status: number, headers: Record<string, string>) =>
  new Response(JSON.stringify(data), { status, headers: { ...headers, 'Content-Type': 'application/json' } });

export default {
  /** Cron heartbeat: keeps the background crawler of the catalog running */
  async scheduled(_c: ScheduledController, env: Env) {
    await env.CATALOG.get(env.CATALOG.idFromName('all')).kick();
    if (env.VERSION) await env.ACCOUNTS.get(env.ACCOUNTS.idFromName('all')).announceRelease(env.VERSION, CHANGELOG);
    // Telegram refused widgets: once a day the server tries whether they go again
    await env.ACCOUNTS.get(env.ACCOUNTS.idFromName('all')).probeWidgets();
  },

  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const h = cors(env, req);
    env.WORKER_ORIGIN ??= new URL(req.url).origin;
    if (req.method === 'OPTIONS') return new Response(null, { headers: h });
    setTelegramApi(env.TG_API);
    announce(env, ctx);
    const url = new URL(req.url);

    if (req.method === 'GET' && url.pathname === '/version') {
      return json({ version: env.VERSION ?? 'dev', builtAt: env.BUILT_AT ?? null }, 200, { ...h, 'Cache-Control': 'max-age=60' });
    }

    if (req.method === 'GET' && url.pathname === '/stats') {
      const author = url.searchParams.get('author') ?? '';
      if (!/^\d{1,20}$/.test(author)) return json({ error: 'bad author' }, 400, h);
      const stub = env.AUTHORS.get(env.AUTHORS.idFromName(author));
      return json(await stub.stats(), 200, { ...h, 'Cache-Control': 'max-age=30' });
    }

    if (req.method === 'POST' && url.pathname === '/rate') {
      let body: { initData?: string; rid?: string; author?: string; stars?: number };
      try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400, h); }
      const { initData = '', rid = '', author = '', stars = 0 } = body;
      if (!/^[a-z0-9]{6,16}$/.test(rid) || !/^\d{1,20}$/.test(author) || !Number.isInteger(stars) || stars < 1 || stars > 5) {
        return json({ error: 'bad request' }, 400, h);
      }
      const user = await verifyInitData(initData, env.BOT_TOKEN);
      if (!user) return json({ error: 'Откройте рецепт в Telegram, чтобы оценить' }, 401, h);
      if (user.id === author) return json({ error: 'Свой рецепт оценить нельзя' }, 403, h);
      const stub = env.AUTHORS.get(env.AUTHORS.idFromName(author));
      const stats = await stub.rate(rid, user.id, stars);
      return json({ ok: true, recipe: stats.recipes[rid] }, 200, h);
    }

    if (req.method === 'POST' && url.pathname === '/recipes') {
      let body: { initData?: string; code?: string };
      try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400, h); }
      const { initData = '', code = '' } = body;
      if (!/^r[zj][A-Za-z0-9_-]{8,16000}$/.test(code)) return json({ error: 'bad recipe' }, 400, h);
      const user = await verifyInitData(initData, env.BOT_TOKEN, 7 * 86_400);
      if (!user) return json({ error: 'Поделиться короткой ссылкой можно из Telegram' }, 401, h);
      const store = env.RECIPES.get(env.RECIPES.idFromName('all'));
      return json({ id: await store.put(code, user.id) }, 200, h);
    }

    const m = url.pathname.match(/^\/recipes\/([A-Za-z0-9]{6,16})$/);
    if (req.method === 'GET' && m) {
      const store = env.RECIPES.get(env.RECIPES.idFromName('all'));
      const code = await store.get(m[1]);
      return code ? json({ code }, 200, { ...h, 'Cache-Control': 'public, max-age=86400' }) : json({ error: 'not found' }, 404, h);
    }

    if (req.method === 'GET' && url.pathname === '/lookup') {
      const pageUrl = url.searchParams.get('url');
      const code = url.searchParams.get('code');
      let keys = keysFor(pageUrl, code);
      if (!keys.length) return json({ error: 'bad request' }, 400, h);
      const catalog = env.CATALOG.get(env.CATALOG.idFromName('all'));
      const found = await catalog.find(keys);
      // a lot the model filled is not refreshed by a newer parser: the rules found little there, and the model is asked once
      const stale = found && found.source === 'page' && found.confirms === 0 && !found.coffee.ai && (found.pv ?? 0) < PARSER_VERSION && pageUrl;
      if (found && !stale) return json(publicFound(found), 200, h);
      if (!pageUrl) return json({ source: 'none' }, 200, h);
      // a payment, a document, a map or a social page is never a shop: not queued for approval, the owner never sees it
      if (foreignCode(pageUrl) || isSocialLink(pageUrl)) return json({ source: 'none' }, 200, h);
      // not in the catalog — open the roaster page, but only on approved sites
      const gate = await catalog.siteGate(pageUrl);
      if (gate === 'new') ctx.waitUntil(notifyOwners(env, pageUrl));
      if (gate !== 'approved') return json(found ? publicFound(found) : { source: 'none', pending: gate === 'new' || gate === 'pending' }, 200, h);
      const page = await fetchPage(pageUrl);
      if (!page) return json({ source: 'none' }, 200, h);
      keys = [...new Set([...keys, ...keysFor(page.url, null)])];
      const { inStock: _s, unsupported, ...parsed } = parsePage(page.html, page.url);
      void _s;
      // tea, capsules: not for the brewing diary, and not saved to the catalog
      if (unsupported) {
        if (found) await catalog.dropPage(found.id);
        return json({ source: 'none' }, 200, h);
      }
      const coffee = cleanCoffee(parsed);
      if (found) {
        // lot parsed by an old parser version and not confirmed by anyone — refresh it
        const fresh = await catalog.refreshPage(found.id, coffee, PARSER_VERSION);
        return json({ ...publicFound(fresh ?? found), source: 'page' }, 200, h);
      }
      const again = page.url !== pageUrl ? await catalog.find(keys) : null;
      if (again) return json(publicFound(again), 200, h);
      const usefulOf = (c: Record<string, unknown>) => ['country', 'region', 'variety', 'process', 'altitude', 'packNotes', 'farm'].filter((k) => c[k]).length;
      let lot: Coffee = coffee;
      if (usefulOf(coffee as Record<string, unknown>) < 2) {
        // the rules found too little: Workers AI reads the page once (approved site, daily cap), the answer is kept
        const who = await callerHash(req);
        const read = (await catalog.aiAllow(who)) ? await aiCoffee(env.AI, page.html, page.url, coffee as Record<string, unknown>) : null;
        const cleaned = read ? cleanCoffee(read) : null;
        if (!cleaned || usefulOf(cleaned as Record<string, unknown>) < 2) return json({ source: 'none', coffee }, 200, h);
        lot = { ...cleaned, ai: true };
      }
      const saved = await catalog.savePage(keys, lot, PARSER_VERSION, page.url);
      return json({ ...publicFound(saved), source: 'page' }, 200, h);
    }

    if (req.method === 'POST' && url.pathname === '/catalog') {
      let body: { initData?: string; url?: string; code?: string; coffee?: unknown };
      try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400, h); }
      const keyUrl = body.url && !foreignCode(body.url) && !isSocialLink(body.url) ? body.url : undefined;
      const keys = keysFor(keyUrl, body.code);
      if (!keys.length) return json({ error: 'bad request' }, 400, h);
      const user = await verifyInitData(body.initData ?? '', env.BOT_TOKEN, 7 * 86_400);
      if (!user) return json({ error: 'unauthorized' }, 401, h);
      const coffee = cleanCoffee(body.coffee);
      if (!Object.keys(coffee).length) return json({ error: 'empty' }, 400, h);
      const catalog = env.CATALOG.get(env.CATALOG.idFromName('all'));
      return json(publicFound(await catalog.contribute(keys, coffee, user.id)), 200, h);
    }

    // ---- accounts: verified brew counts, achievements, profile cards ----
    const accounts = () => env.ACCOUNTS.get(env.ACCOUNTS.idFromName('all'));
    if (req.method === 'POST' && (url.pathname === '/me' || url.pathname === '/brews' || url.pathname === '/cards' || url.pathname === '/cards/widget')) {
      let body: { initData?: string; brews?: unknown; removed?: unknown; card?: unknown; view?: unknown; lang?: unknown };
      try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400, h); }
      const user = await verifyInitData(body.initData ?? '', env.BOT_TOKEN, 7 * 86_400);
      if (!user) return json({ error: 'unauthorized' }, 401, h);
      if (url.pathname === '/me') return json(await accounts().me('tg', user.id, { username: user.username, name: user.name }, body.lang === undefined ? undefined : langOf(body.lang)), 200, h);
      if (url.pathname === '/brews') {
        const list = Array.isArray(body.brews) ? body.brews.slice(0, 500) : [];
        // x — rare-lot tags (known ones only)
        const tags = (v: unknown) => String(v ?? '').split(',').filter((x) => RARE_IDS.includes(x)).join(',');
        const brews = list.map((b: Record<string, unknown>) => ({ id: String(b?.id ?? '').slice(0, 40), m: String(b?.m ?? '').slice(0, 40), w: Number(b?.w) || 0, t: Number(b?.t) || 0, x: tags(b?.x) }))
          .filter((b) => /^[A-Za-z0-9_-]{1,40}$/.test(b.id) && /^[a-z0-9_-]{1,40}$/i.test(b.m) && Number.isFinite(b.t));
        const removed = (Array.isArray(body.removed) ? body.removed.slice(0, 500) : []).map(String).filter((x) => /^[A-Za-z0-9_-]{1,40}$/.test(x));
        return json(await accounts().addBrews('tg', user.id, brews, removed), 200, h);
      }
      // what the card widget shows (cardwidget.ts), written by the app in its language
      const view = body.view && typeof body.view === 'object' && JSON.stringify(body.view).length < 4000 ? body.view as CardView : null;
      if (url.pathname === '/cards/widget') {
        if (!view) return json({ error: 'bad view' }, 400, h);
        return json(await accounts().sendCardWidget('tg', user.id, view, langOf(body.lang)), 200, h);
      }
      const data = JSON.stringify(body.card ?? null);
      if (!body.card || typeof body.card !== 'object' || data.length > 6000) return json({ error: 'bad card' }, 400, h);
      const cid = await accounts().putCard('tg', user.id, data);
      if (view) ctx.waitUntil(accounts().refreshCardWidgets('tg', user.id, view));
      return json({ id: cid }, 200, h);
    }

    // ---- paid: «Как сделать лучше» by subscription, support of the project (Telegram Stars) ----
    // the rules come from the private repository (its workflow, with the upload token); nobody else can read or set them
    if (req.method === 'POST' && url.pathname === '/advice/rules') {
      const auth = req.headers.get('Authorization') ?? '';
      if (!env.ADVICE_TOKEN || auth !== `Bearer ${env.ADVICE_TOKEN}`) return json({ error: 'forbidden' }, 403, h);
      let rules: unknown;
      try { rules = await req.json(); } catch { return json({ error: 'bad json' }, 400, h); }
      const r = await accounts().setAdviceRules(rules);
      return json(r, r.ok ? 200 : 400, h);
    }
    if (req.method === 'POST' && (url.pathname === '/advice' || url.pathname === '/pay/invoice')) {
      let body: { initData?: string; brew?: unknown; what?: unknown; amount?: unknown; lang?: unknown };
      try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400, h); }
      const user = await verifyInitData(body.initData ?? '', env.BOT_TOKEN, 7 * 86_400);
      if (!user) return json({ error: 'unauthorized' }, 401, h);
      const lang = langOf(body.lang);
      if (url.pathname === '/advice') {
        const input = readInput(body.brew);
        if (!input) return json({ error: 'bad brew' }, 400, h);
        const r = await accounts().getAdvice('tg', user.id, input, lang);
        return json(r, 'error' in r ? 404 : 200, h);
      }
      const amount = Math.round(Number(body.amount));
      const what = body.what === 'sub' ? { kind: 'sub' as const } : body.what === 'sup' && amount >= 1 && amount <= SUPPORT_MAX ? { kind: 'sup' as const, amount } : null;
      if (!what) return json({ error: 'bad request' }, 400, h);
      // the payment comes back to the webhook: make sure it listens for it
      await ensureWebhook(env, url.origin);
      const link = await accounts().invoice('tg', user.id, what, lang);
      return link ? json({ link }, 200, h) : json({ error: 'telegram refused' }, 502, h);
    }

    // ---- testers: the checklist, answers on it, bug reports to the owner ----
    if (req.method === 'POST' && url.pathname === '/tester') {
      let body: { initData?: string; action?: string; item?: string; state?: string; text?: string; image?: string; context?: string; on?: boolean };
      try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400, h); }
      const user = await verifyInitData(body.initData ?? '', env.BOT_TOKEN, 7 * 86_400);
      if (!user) return json({ error: 'unauthorized' }, 401, h);
      const acc = accounts();
      const me = await acc.tester('tg', user.id);
      if (!me) return json({ error: 'forbidden' }, 403, h);
      const context = String(body.context ?? '').slice(0, 800);
      const text = String(body.text ?? '').trim().slice(0, 3000);
      if (body.action === 'answer') {
        const state = body.state === 'ok' ? 'ok' : body.state === 'bug' ? 'bug' : null;
        if (!state) return json({ error: 'bad state' }, 400, h);
        if (!(await acc.spendReport(me.account))) return json({ error: 'too many' }, 429, h);
        const item = await acc.checkAnswer(me.account, String(body.item ?? ''), state, text || undefined);
        if (!item) return json({ error: 'no such item' }, 404, h);
        const image = decodeImage(body.image);
        // a problem can be handed over for fixing, like a bug report
        const rid = state === 'bug' ? await acc.saveReport(me.account, 'check', text || '(без описания)', context, !!image, item) : null;
        await toOwners(env, `${state === 'ok' ? '✅' : '⚠️'} ${me.label}\n«${item}» — ${state === 'ok' ? 'работает' : 'есть проблема'}${text ? `\n\n${text}` : ''}${context ? `\n\n— ${context}` : ''}`, image, rid);
        return json({ checks: await acc.checks(me.account) }, 200, h);
      }
      if (body.action === 'report') {
        if (!text) return json({ error: 'empty' }, 400, h);
        if (!(await acc.spendReport(me.account))) return json({ error: 'too many' }, 429, h);
        const image = decodeImage(body.image);
        const rid = await acc.saveReport(me.account, 'bug', text, context, !!image);
        const sent = await toOwners(env, `🐞 Ошибка · ${me.label}\n\n${text}${context ? `\n\n— ${context}` : ''}`, image, rid);
        return sent ? json({ ok: true }, 200, h) : json({ error: 'telegram refused' }, 502, h);
      }
      // the bot's messages about new versions: on or off
      if (body.action === 'notes') return json({ notes: await acc.setReleaseNotes(me.account, body.on !== false) }, 200, h);
      // leaving testing: the role goes, the owner is told
      if (body.action === 'leave') {
        if (owners(env).includes(user.id)) return json({ error: 'owner' }, 400, h);
        const r = await acc.leaveTesting('tg', user.id);
        if (!r) return json({ error: 'forbidden' }, 403, h);
        ctx.waitUntil(toOwners(env, `🚪 ${r.label}\nвышел из тестирования`, null));
        return json(await acc.me('tg', user.id), 200, h);
      }
      return json({ checks: await acc.checks(me.account), notes: await acc.releaseNotesOn(me.account) }, 200, h);
    }

    // ---- bot reminder when a long timer ends ----
    if (req.method === 'POST' && url.pathname === '/reminders') {
      let body: { initData?: string; at?: unknown; title?: unknown; link?: unknown; cancel?: unknown; status?: unknown; test?: unknown; card?: unknown; look?: unknown; lang?: unknown };
      try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400, h); }
      const user = await verifyInitData(body.initData ?? '', env.BOT_TOKEN, 7 * 86_400);
      if (!user) return json({ error: 'unauthorized' }, 401, h);
      if (body.cancel) return json({ ok: await accounts().cancelReminder('tg', user.id, body.cancel === 'pause' || body.cancel === 'finish' ? body.cancel : 'stop') }, 200, h);
      if (body.status) return json({ ok: true, ...(await accounts().reminderStatus('tg', user.id)) }, 200, h);
      if (body.look !== undefined) return json({ ok: await accounts().brewCardLook('tg', user.id, cardLook(body.look)) }, 200, h);
      // "can the bot write to me?": a message right away, Telegram's answer comes back as is
      if (body.test) {
        const link = String(body.link ?? '');
        if (!/^https:\/\/t\.me\/[A-Za-z0-9_]+(\/[A-Za-z0-9_]+)?\?startapp=timer$/.test(link)) return json({ error: 'bad link' }, 400, h);
        const res = await sendReminder(env.BOT_TOKEN, user.id, '', link, say(langOf(body.lang), '☕ Проверка: так бот напишет, когда долгий таймер (колд брю) закончится.', "☕ A test: this is how the bot writes when a long timer (cold brew) ends."), langOf(body.lang));
        return json(res, 200, h);
      }
      const at = Number(body.at), now = Date.now();
      const title = String(body.title ?? '').replace(/\s+/g, ' ').trim().slice(0, 80) || say(langOf(body.lang), 'Заварка', 'Brew');
      const link = String(body.link ?? '');
      if (!Number.isFinite(at) || at < now + 30_000 || at > now + 72 * 3_600_000) return json({ error: 'bad time' }, 400, h);
      if (!/^https:\/\/t\.me\/[A-Za-z0-9_]+(\/[A-Za-z0-9_]+)?\?startapp=timer$/.test(link)) return json({ error: 'bad link' }, 400, h);
      // the cold brew card: off (null), or what to show; anything else — an older app, no card
      let card: CardWish | null | undefined;
      if (body.card === null || body.card === false) card = null;
      else if (body.card && typeof body.card === 'object') {
        const c = body.card as Record<string, unknown>;
        const start = Number(c.start);
        if (typeof c.brew === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(c.brew) && Number.isFinite(start) && start <= now + 60_000 && start > now - 7 * 86_400_000)
          card = { brew: c.brew, start: Math.round(start), title, recipe: String(c.recipe ?? '').slice(0, 60), bean: String(c.bean ?? '').slice(0, 60), look: cardLook(c.look ?? (c.phosphor === true ? 'phosphor' : 'auto')) };
        // buttons on the card come to the webhook: make sure it listens for them
        ctx.waitUntil(ensureWebhook(env, url.origin));
      }
      return json({ ok: await accounts().setReminder('tg', user.id, Math.round(at), title, link, card, langOf(body.lang)) }, 200, h);
    }

    const card = url.pathname.match(/^\/cards\/([A-Za-z0-9]{6,16})$/);
    if (req.method === 'GET' && card) {
      const data = await accounts().getCard(card[1]);
      return data ? json({ card: data }, 200, { ...h, 'Cache-Control': 'max-age=60' }) : json({ error: 'not found' }, 404, h);
    }

    if (req.method === 'POST' && url.pathname === '/tg') return telegramUpdate(req, env);

    // a role offered by the owner: the person agrees or declines in the app; the owner is told
    if (req.method === 'POST' && url.pathname === '/invite') {
      let body: { initData?: string; what?: string; answer?: string };
      try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400, h); }
      const user = await verifyInitData(body.initData ?? '', env.BOT_TOKEN, 7 * 86_400);
      if (!user) return json({ error: 'unauthorized' }, 401, h);
      const accept = body.answer === 'accept';
      if (!accept && body.answer !== 'decline') return json({ error: 'bad answer' }, 400, h);
      const acc = accounts();
      const r = await acc.answerInvite('tg', user.id, String(body.what ?? ''), accept);
      if (!r) return json({ error: 'no such invite' }, 404, h);
      ctx.waitUntil(toOwners(env, `${accept ? '✅' : '🚫'} ${r.label}\n${accept ? 'согласился стать тестировщиком' : 'отказался от роли тестировщика'}`, null));
      return json(await acc.me('tg', user.id), 200, h);
    }

    // anonymous usage counters: a signed Telegram user may send them (no scripts from outside), but who sent them is not kept
    if (req.method === 'POST' && url.pathname === '/track') {
      let body: { initData?: string; events?: Record<string, unknown> };
      try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400, h); }
      const user = await verifyInitData(body.initData ?? '', env.BOT_TOKEN, 7 * 86_400);
      if (!user) return json({ error: 'unauthorized' }, 401, h);
      if (owners(env).includes(user.id)) return json({ counted: 0 }, 200, h);
      const counted = await env.ACCOUNTS.get(env.ACCOUNTS.idFromName('all')).track(body.events && typeof body.events === 'object' ? body.events : {});
      return json({ counted }, 200, h);
    }

    if (req.method === 'POST' && url.pathname === '/admin') {
      let body: { initData?: string; action?: string; host?: string; roaster?: string; tg?: string; what?: string; note?: string; username?: string };
      try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400, h); }
      const user = await verifyInitData(body.initData ?? '', env.BOT_TOKEN, 7 * 86_400);
      if (!user) return json({ error: 'unauthorized' }, 401, h);
      if (!owners(env).includes(user.id)) return json({ error: 'forbidden' }, 403, h);
      // numbers about the app: counts only, no people in them
      if (body.action === 'metrics') return json(await env.ACCOUNTS.get(env.ACCOUNTS.idFromName('all')).metrics(), 200, h);
      // payments: the list, and a refund (Telegram returns the Stars; the payment stops counting)
      if (body.action === 'payments') return json({ payments: await env.ACCOUNTS.get(env.ACCOUNTS.idFromName('all')).payments() }, 200, h);
      if (body.action === 'refund') {
        const b = body as unknown as { charge?: string; tg?: string };
        if (!b.charge || !/^\d{1,20}$/.test(String(b.tg ?? ''))) return json({ error: 'bad request' }, 400, h);
        const r = await tgApi(env.BOT_TOKEN, 'refundStarPayment', { user_id: Number(b.tg), telegram_payment_charge_id: b.charge });
        if (!r.ok) return json({ error: r.description ?? 'telegram refused' }, 502, h);
        await env.ACCOUNTS.get(env.ACCOUNTS.idFromName('all')).refunded(b.charge);
        return json({ ok: true }, 200, h);
      }
      // the release notes of the version running now, to every tester again (the first time goes by itself)
      if (body.action === 'announce') return json(await env.ACCOUNTS.get(env.ACCOUNTS.idFromName('all')).announceRelease(env.VERSION ?? '', CHANGELOG, true), 200, h);
      // whether Telegram lets the bot send widgets, tried now rather than at the daily check
      if (body.action === 'widgets') return json(await env.ACCOUNTS.get(env.ACCOUNTS.idFromName('all')).probeWidgets(true), 200, h);
      const catalog = env.CATALOG.get(env.CATALOG.idFromName('all'));
      const host = body.host ?? '';
      const set: Record<string, SiteStatus> = { approve: 'approved', reject: 'rejected' };
      if (body.action && set[body.action]) {
        if (!(await catalog.setSite(host, set[body.action], body.roaster))) return json({ error: 'bad host' }, 400, h);
      } else if (body.action === 'recrawl') await catalog.recrawl(host);
      else if (body.action === 'grant' || body.action === 'revoke') {
        if (!(await env.ACCOUNTS.get(env.ACCOUNTS.idFromName('all')).grant(String(body.tg ?? ''), String(body.what ?? ''), body.action === 'grant'))) return json({ error: 'bad grant' }, 400, h);
      } else if (body.action === 'check_add' || body.action === 'check_remove' || body.action === 'check_clear') {
        await env.ACCOUNTS.get(env.ACCOUNTS.idFromName('all')).editChecks(body.action.slice(6) as 'add' | 'remove' | 'clear', body.note, body.what);
      } else if (body.action === 'forget') {
        if (!(await env.ACCOUNTS.get(env.ACCOUNTS.idFromName('all')).forget(String(body.tg ?? '')))) return json({ error: 'bad id' }, 400, h);
      } else if (body.action === 'note') {
        if (!(await env.ACCOUNTS.get(env.ACCOUNTS.idFromName('all')).setNote(String(body.tg ?? ''), String(body.note ?? ''), body.username ? String(body.username) : undefined))) return json({ error: 'bad note' }, 400, h);
      } else if (body.action !== 'list') return json({ error: 'bad action' }, 400, h);
      ctx.waitUntil(ensureWebhook(env, url.origin));
      const accs = env.ACCOUNTS.get(env.ACCOUNTS.idFromName('all'));
      return json({ sites: await catalog.sites(), crawl: await catalog.usage(), grants: await accs.grantList(), checks: await accs.checks() }, 200, h);
    }

    if (req.method === 'POST' && url.pathname === '/share') {
      let body: { initData?: string; title?: string; body?: string; url?: string; lang?: unknown };
      try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400, h); }
      const { initData = '', title = '', body: text = '', url: link = '' } = body;
      if (!/^https:\/\/t\.me\/[A-Za-z0-9_]+(\/[A-Za-z0-9_]+)?\?startapp=[A-Za-z0-9_-]{1,512}$/.test(link)) return json({ error: 'bad link' }, 400, h);
      const user = await verifyInitData(initData, env.BOT_TOKEN, 7 * 86_400);
      if (!user) return json({ error: 'unauthorized' }, 401, h);
      const id = await prepareMessage(env.BOT_TOKEN, user.id, title.slice(0, 200), text.slice(0, 3200), link, langOf(body.lang)).catch((e) => { console.log('prepare error', e); return null; });
      return id ? json({ id }, 200, h) : json({ error: 'telegram refused' }, 502, h);
    }

    return json({ error: 'not found' }, 404, h);
  },
};

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** savePreparedInlineMessage: link, empty line, bold title, text and a button saying what the link opens */
async function prepareMessage(token: string, userId: string, title: string, text: string, link: string, lang: Lang) {
  const html = `${esc(link)}\n\n<b>${esc(title)}</b>\n${esc(text)}`;
  const res = await fetch(`https://api.telegram.org/bot${token}/savePreparedInlineMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      user_id: Number(userId),
      result: {
        type: 'article',
        id: crypto.randomUUID().replace(/-/g, '').slice(0, 32),
        title,
        description: text.split('\n').find((l) => l.trim()) ?? '',
        input_message_content: { message_text: html, parse_mode: 'HTML', link_preview_options: { is_disabled: true } },
        reply_markup: { inline_keyboard: [[{ text: shareButton(link, lang), url: link }]] },
      },
      allow_user_chats: true, allow_bot_chats: true, allow_group_chats: true, allow_channel_chats: true,
    }),
  });
  const j = await res.json<{ ok: boolean; result?: { id: string }; description?: string }>();
  if (!j.ok) console.log('savePreparedInlineMessage failed:', j.description);
  return j.ok ? j.result!.id : null;
}

const publicFound = (f: Found) => ({ source: 'catalog', id: f.id, coffee: f.coffee, confirms: f.confirms, state: f.state, link: f.url });

/** who asks, for the daily AI cap: a hash of the address (anonymous lookups), never the address itself */
async function callerHash(req: Request): Promise<string> {
  const ip = req.headers.get('CF-Connecting-IP') ?? 'local';
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`brewbook-ai:${ip}`));
  return [...new Uint8Array(d).slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const owners = (env: Env) => (env.OWNER_IDS ?? '').split(',').map((s) => s.trim()).filter(Boolean);

/** a screenshot sent as a data URL (jpeg/png, at most ~3 MB) */
function decodeImage(data?: string): { bytes: Uint8Array; type: string } | null {
  const m = (data ?? '').match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!m || m[2].length > 4_200_000) return null;
  const bin = atob(m[2]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { bytes, type: m[1] };
}

/** A message (and a screenshot) from the bot to the owner(s). true — Telegram took it for at least one owner */
async function toOwners(env: Env, text: string, image: { bytes: Uint8Array; type: string } | null, reportId?: string | null): Promise<boolean> {
  const api = `https://api.telegram.org/bot${env.BOT_TOKEN}`;
  // «hand over for fixing»: the owner's button turns the report into a GitHub issue (only when the token is set)
  if (reportId && env.GH_ISSUES_TOKEN && env.WORKER_ORIGIN) await ensureWebhook(env, env.WORKER_ORIGIN);
  const markup = reportId && env.GH_ISSUES_TOKEN ? { reply_markup: { inline_keyboard: [[{ text: '🛠 Передать на исправление', callback_data: `fix:${reportId}` }]] } } : {};
  const res = await Promise.all(owners(env).map(async (id) => {
    try {
      if (image) {
        // one message: the screenshot with the report as its caption and the button under it
        // (a caption holds 1024 characters; a longer report goes as text first, then the photo with the button)
        const fits = text.length <= 1000;
        if (!fits) await fetch(`${api}/sendMessage`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: Number(id), text: text.slice(0, 4000), link_preview_options: { is_disabled: true } }) });
        const form = new FormData();
        form.set('chat_id', id);
        form.set('photo', new Blob([image.bytes], { type: image.type }), 'screenshot.' + image.type.split('/')[1]);
        form.set('caption', fits ? text : `${text.slice(0, 120)}… (полный текст выше)`);
        if ('reply_markup' in markup) form.set('reply_markup', JSON.stringify(markup.reply_markup));
        const sent = await fetch(`${api}/sendPhoto`, { method: 'POST', body: form }).then((x) => x.json() as Promise<{ ok: boolean; result?: { photo?: { file_id: string }[] } }>).catch(() => null);
        const fileId = sent?.result?.photo?.at(-1)?.file_id;
        if (fileId && reportId) await env.ACCOUNTS.get(env.ACCOUNTS.idFromName('all')).setReportPhoto(reportId, fileId);
        return !!sent?.ok;
      }
      const r = await fetch(`${api}/sendMessage`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: Number(id), text: text.slice(0, 4000), link_preview_options: { is_disabled: true }, ...markup }) });
      return ((await r.json()) as { ok: boolean }).ok;
    } catch { return false; }
  }));
  return res.some(Boolean);
}

/* ---------- bug reports → GitHub issues ---------- */

/** the secret Telegram sends with every webhook call: derived from the bot token, so nothing extra to configure */
async function webhookSecret(env: Env) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode('brewbook-webhook:' + env.BOT_TOKEN)));
  return hex(d).slice(0, 48);
}

/** point the bot's webhook at this worker (button presses come here); called when the owner opens their panel */
async function ensureWebhook(env: Env, origin: string) {
  if (!env.BOT_TOKEN || /localhost|127\.0\.0\.1/.test(origin)) return;
  const api = `https://api.telegram.org/bot${env.BOT_TOKEN}`;
  // messages: payments (successful_payment, refunded_payment) and /paysupport, /terms; pre_checkout_query: the check before paying
  const want = ['callback_query', 'widget_query', 'pre_checkout_query', 'message'];
  try {
    const info = await (await fetch(`${api}/getWebhookInfo`)).json() as { result?: { url?: string; allowed_updates?: string[] } };
    const url = `${origin}/tg`;
    if (info.result?.url === url && want.every((u) => info.result?.allowed_updates?.includes(u))) return;
    const res = await (await fetch(`${api}/setWebhook`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, secret_token: await webhookSecret(env), allowed_updates: want }) })).json() as { ok: boolean; description?: string };
    console.log('webhook', res.ok ? 'set' : `not set: ${res.description}`, url);
  } catch (e) { console.log('webhook setup failed', e); }
}

/** the screenshot from Telegram, saved as a file in the private bug repository; returns its link for the issue */
async function saveScreenshot(env: Env, rid: string, fileId: string): Promise<string | null> {
  try {
    const f = await (await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/getFile?file_id=${encodeURIComponent(fileId)}`)).json() as { result?: { file_path?: string } };
    if (!f.result?.file_path) return null;
    const bytes = new Uint8Array(await (await fetch(`https://api.telegram.org/file/bot${env.BOT_TOKEN}/${f.result.file_path}`)).arrayBuffer());
    let bin = '';
    for (let k = 0; k < bytes.length; k += 0x8000) bin += String.fromCharCode(...bytes.subarray(k, k + 0x8000));
    const path = `screenshots/${new Date().toISOString().slice(0, 10)}-${rid}.jpg`;
    const res = await fetch(`https://api.github.com/repos/${env.GH_REPO}/contents/${path}`, {
      method: 'PUT', headers: gh(env),
      body: JSON.stringify({ message: `Screenshot for report ${rid}`, content: btoa(bin) }),
    });
    if (!res.ok) { console.log('screenshot not saved', res.status, await res.text()); return null; }
    return `https://github.com/${env.GH_REPO}/blob/HEAD/${path}?raw=true`;
  } catch (e) { console.log('screenshot error', e); return null; }
}

const gh = (env: Env) => ({ Authorization: `Bearer ${env.GH_ISSUES_TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'brewbook-worker', 'Content-Type': 'application/json' });

/** the owner pressed «Передать на исправление»: open an issue in the private bug repository */
async function handOver(env: Env, rid: string): Promise<{ url?: string; error?: string }> {
  if (!env.GH_ISSUES_TOKEN || !env.GH_REPO) return { error: 'не настроен GitHub-токен' };
  const acc = env.ACCOUNTS.get(env.ACCOUNTS.idFromName('all'));
  const r = await acc.report(rid);
  if (!r) return { error: 'отчёт не найден' };
  if (r.issue) return { url: r.issue };
  const shot = r.photo_id ? await saveScreenshot(env, rid, r.photo_id) : null;
  const first = r.text.split('\n')[0].slice(0, 70);
  const title = r.kind === 'check' ? `Проверка «${(r.item ?? '').slice(0, 50)}»: ${first}` : `Ошибка: ${first}`;
  const body = [
    r.kind === 'check' ? `**Пункт проверки:** ${r.item}\n\n**Что не так:**` : '**Что случилось:**',
    r.text,
    '',
    `**Диагностика:** ${r.context || '—'}`,
    `**Тестировщик:** ${r.tester} · ${new Date(r.ts).toISOString().slice(0, 16).replace('T', ' ')} UTC`,
    shot ? `\n**Скриншот:**\n\n![скриншот](${shot})` : r.photo ? '**Скриншот:** был приложен, но не сохранился — он есть у владельца в Telegram.' : '',
    '',
    '_Передано владельцем из Telegram. Исправление собирается в ветке `dev` репозитория CoffeeBrewingBot._',
  ].filter((x) => x !== '').join('\n');
  const res = await fetch(`https://api.github.com/repos/${env.GH_REPO}/issues`, { method: 'POST', headers: gh(env), body: JSON.stringify({ title, body, labels: ['tester-bug'] }) });
  const j = await res.json() as { html_url?: string; message?: string };
  if (!res.ok || !j.html_url) { console.log('issue failed', res.status, j.message); return { error: j.message ?? `GitHub ${res.status}` }; }
  await acc.setReportIssue(rid, j.html_url);
  return { url: j.html_url };
}

/** Telegram webhook: only button presses of the owner are handled */
async function telegramUpdate(req: Request, env: Env): Promise<Response> {
  if (req.headers.get('X-Telegram-Bot-Api-Secret-Token') !== await webhookSecret(env)) return new Response('forbidden', { status: 403 });
  const u = await req.json().catch(() => null) as { callback_query?: { id: string; data?: string; from: { id: number }; message?: { chat: { id: number }; message_id: number } };
    widget_query?: { id: string; data?: string; from: { id: number } };
    pre_checkout_query?: { id: string; from: { id: number; language_code?: string }; currency: string; total_amount: number; invoice_payload: string };
    message?: { message_id: number; chat: { id: number; type: string }; from?: { id: number; language_code?: string; username?: string; first_name?: string }; text?: string;
      successful_payment?: { currency: string; total_amount: number; invoice_payload: string; telegram_payment_charge_id: string; subscription_expiration_date?: number; is_recurring?: boolean };
      refunded_payment?: { telegram_payment_charge_id: string } } } | null;
  const accs = env.ACCOUNTS.get(env.ACCOUNTS.idFromName('all'));
  // Stars: the check before paying — at once (Telegram waits 10 s), from our own records only
  const pc = u?.pre_checkout_query;
  if (pc) {
    const err = await accs.preCheckout(String(pc.from.id), pc.invoice_payload, pc.currency, pc.total_amount);
    const lang = langOf(pc.from.language_code);
    await tgApi(env.BOT_TOKEN, 'answerPreCheckoutQuery', err ? { pre_checkout_query_id: pc.id, ok: false,
      error_message: err === 'old price' ? say(lang, 'Цена изменилась — откройте оплату ещё раз', 'The price changed — open the payment again') : say(lang, 'Этот счёт не подходит — откройте оплату в приложении ещё раз', 'This invoice does not fit — open the payment in the app again') }
      : { pre_checkout_query_id: pc.id, ok: true });
    return new Response('ok');
  }
  const msg = u?.message;
  if (msg?.successful_payment && msg.from) {
    const sp = msg.successful_payment;
    const r = await accs.paid(String(msg.from.id), sp.invoice_payload, sp.total_amount, sp.telegram_payment_charge_id, sp.subscription_expiration_date);
    if (r?.kind === 'sub' && !r.renewal) {
      const d = new Date(r.until).toLocaleDateString(r.lang === 'en' ? 'en-GB' : 'ru-RU', { day: 'numeric', month: 'long' });
      await tellUser(env.BOT_TOKEN, msg.chat.id, say(r.lang, `Подписка «Советы» оформлена до ${d}. Советы появятся под каждой оценённой заваркой — «Как сделать лучше».`,
        `The «Advice» subscription is on until ${d}. Advice appears under every rated brew — «How to make it better».`));
    } else if (r?.kind === 'sup') {
      const names = { bronze: ['бронзовый', 'bronze'], silver: ['серебряный', 'silver'], gold: ['золотой', 'gold'], diamond: ['бриллиантовый', 'diamond'] } as const;
      await tellUser(env.BOT_TOKEN, msg.chat.id, say(r.lang, 'Спасибо, что поддержали Brewbook! ☕', 'Thank you for supporting Brewbook! ☕')
        + (r.tier && r.newTier ? '\n\n' + say(r.lang, `Ваш значок мецената теперь ${names[r.tier][0]} — он уже в профиле.`, `Your patron badge is now ${names[r.tier][1]} — it is in your profile.`) : ''));
    }
    if (!r) await toOwners(env, `⚠️ Оплата не сопоставлена: ${sp.total_amount} ⭐, ${sp.invoice_payload}, charge ${sp.telegram_payment_charge_id}`, null);
    return new Response('ok');
  }
  if (msg?.refunded_payment) { await accs.refunded(msg.refunded_payment.telegram_payment_charge_id); return new Response('ok'); }
  // the commands Telegram asks every selling bot to answer
  const cmd = msg?.chat.type === 'private' ? msg.text?.trim().split(/[\s@]/)[0] : undefined;
  if (msg && (cmd === '/paysupport' || cmd === '/terms')) {
    const lang = langOf(msg.from?.language_code);
    await tellUser(env.BOT_TOKEN, msg.chat.id, cmd === '/terms' ? TERMS(lang) : PAY_SUPPORT(lang));
    if (cmd === '/paysupport' && msg.from) await accs.supportWait(String(msg.from.id));
    return new Response('ok');
  }
  // the message after /paysupport (within an hour) goes to the owner, with who wrote it
  if (msg?.chat.type === 'private' && msg.from && msg.text && !msg.text.startsWith('/') && await accs.supportTaken(String(msg.from.id))) {
    const who = msg.from.username ? `@${msg.from.username}` : `${msg.from.first_name ?? ''} (tg://user?id=${msg.from.id})`;
    await toOwners(env, `💬 Вопрос об оплате от ${who}, id ${msg.from.id}:\n\n${msg.text.slice(0, 3000)}\n\nПлатежи и возврат — запрос /admin payments / refund.`, null);
    await tellUser(env.BOT_TOKEN, msg.chat.id, say(langOf(msg.from.language_code), 'Передал разработчику. Он ответит вам в Telegram.', 'Passed on to the developer. They will answer you in Telegram.'));
    return new Response('ok');
  }
  // a button on the cold brew card: answer at once (the card waits 15 s at most), then do it
  const wq = u?.widget_query;
  if (wq) {
    await answerWidget(env.BOT_TOKEN, wq.id);
    const done = await env.ACCOUNTS.get(env.ACCOUNTS.idFromName('all')).brewCardQuery(String(wq.from.id), String(wq.data ?? ''));
    console.log('card button', wq.data, done);
    return new Response('ok');
  }
  const q = u?.callback_query;
  if (!q) return new Response('ok');
  const api = `https://api.telegram.org/bot${env.BOT_TOKEN}`;
  const answer = (text: string) => fetch(`${api}/answerCallbackQuery`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ callback_query_id: q.id, text, show_alert: false }) }).catch(() => null);
  // «Не присылать о новых версиях» under the bot's release message: any tester
  if (q.data === 'notes:off') {
    const ok = await env.ACCOUNTS.get(env.ACCOUNTS.idFromName('all')).releaseNotesOffByTg(String(q.from.id));
    if (ok && q.message) {
      await fetch(`${api}/editMessageReplyMarkup`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: q.message.chat.id, message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } }) }).catch(() => null);
    }
    await answer(ok ? 'Больше не пришлю. Включить снова — в панели тестировщика' : 'Недоступно');
    return new Response('ok');
  }
  if (!owners(env).includes(String(q.from.id)) || !q.data?.startsWith('fix:')) { await answer('Недоступно'); return new Response('ok'); }
  const r = await handOver(env, q.data.slice(4));
  if (r.url && q.message) {
    const n = r.url.split('/').pop();
    await fetch(`${api}/editMessageReplyMarkup`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: q.message.chat.id, message_id: q.message.message_id, reply_markup: { inline_keyboard: [[{ text: `✅ Передано · задача #${n}`, url: r.url }]] } }) }).catch(() => null);
  }
  await answer(r.url ? 'Передано: задача создана' : `Не получилось: ${r.error}`);
  return new Response('ok');
}

/** Tell the owner that a scan hit a site that is not connected yet */
async function notifyOwners(env: Env, url: string) {
  const host = new URL(url).hostname;
  const text = `Новый сайт обжарщика: ${host}\n${bareUrl(url)}\n\nОдобрить или отклонить: Профиль → Сайты обжарщиков.`;
  await Promise.all(owners(env).map((id) => fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendMessage`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: Number(id), text, link_preview_options: { is_disabled: true } }),
  }).catch(() => null)));
}
