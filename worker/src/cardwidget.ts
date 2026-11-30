/**
 * The profile card as a Telegram widget (Bot API 10.4, a shared widget): a message that draws the card itself.
 *
 * One HTML per background, holding only that background, so each fits Telegram's 4 KB compressed. The backgrounds
 * are simplified copies of the app's (src/index.css, ProfileCard.tsx): widgets have no 3D transforms, masks or blend
 * modes, and no gyroscope. So the «tilt» is flat: the shine and the background's layers follow a finger (or the mouse),
 * and when nothing touches the card they sway slowly by themselves. The glass of coffee (500 L) is a 3D scene drawn
 * every frame and is not sent as a widget: that card goes as the usual text message.
 *
 * What the card says (name, about, badges, setup) is the widget's public data, ≤ 1 KB, written by the app in its
 * language; the background is decided by the server from the card it verified (accounts.getCard). A shared widget is
 * one object for every message showing it, so an edit of the profile reaches every copy (editSharedWidgetData).
 */
import type { Tier } from '../../src/data/levels.ts';
import { say, type Lang } from './lang.ts';
import { api } from './widget.ts';

export type ProfileLook =
  | 'paper' | 'latte' | 'citrus' | 'matcha' | 'berry' | 'jasmine' | 'espresso' | 'cascara' | 'ristretto' | 'phosphor'
  | 'bronze' | 'silver' | 'gold' | 'volume' | 'diamond' | 'dev' | 'beta' | 'lighthouse' | 'japan' | 'eugenioides' | 'liberica';

const BASES = ['paper', 'latte', 'citrus', 'matcha', 'berry', 'jasmine', 'espresso', 'cascara', 'ristretto', 'phosphor'];

/** The background of a verified card (accounts.getCard), or null when it cannot be sent as a widget (the glass) */
export function lookOf(card: { theme?: Record<string, string | undefined>; earned?: Record<string, { tier: Tier }> }): ProfileLook | null {
  const th = card.theme ?? {};
  if (th.special && ['dev', 'beta', 'lighthouse'].includes(th.special)) return th.special as ProfileLook;
  if (th.rare && ['japan', 'eugenioides', 'liberica'].includes(th.rare)) return th.rare as ProfileLook;
  if (th.ach) {
    const tier = card.earned?.[th.ach]?.tier;
    if (!tier) return 'paper';
    if (th.ach === 'liters' && tier === 'gold') return null; // the glass of coffee: a 3D scene
    return tier;
  }
  return th.base && BASES.includes(th.base) ? (th.base as ProfileLook) : 'paper';
}

/** What the card shows, as the app sends it (already in the viewer's language) */
export interface CardView {
  /** name, @username, the background's title line, about */
  n: string; u?: string; t?: string; a?: string;
  /** badges: title, detail, kind (b s g v d — a metal, o — the person's own) */
  b?: [string, string, string][];
  /** setup: category, name */
  s?: [string, string][];
  /** the diamond's number; the link that opens the profile in the app */
  no?: number; l?: string;
}

const cut = (s: unknown, n: number) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** The public data: ≤ 1024 bytes of UTF-8, so the setup, the about and the badges give way in that order */
export function cardWidgetData(v: CardView): string {
  const kinds = ['b', 's', 'g', 'v', 'd', 'o'];
  let d: CardView = {
    n: cut(v.n, 40), u: cut(v.u, 32).replace(/[^A-Za-z0-9_]/g, '') || undefined, t: cut(v.t, 40) || undefined, a: cut(v.a, 140) || undefined,
    b: (Array.isArray(v.b) ? v.b : []).slice(0, 3).map((x) => [cut(x?.[0], 36), cut(x?.[1], 30), kinds.includes(x?.[2]) ? x[2] : 'o'] as [string, string, string]),
    s: (Array.isArray(v.s) ? v.s : []).slice(0, 6).map((x) => [cut(x?.[0], 16), cut(x?.[1], 32)] as [string, string]),
    no: Number.isInteger(v.no) && (v.no as number) >= 0 ? v.no : undefined,
    l: typeof v.l === 'string' && /^https:\/\/t\.me\/[\w/?=-]{1,200}$/.test(v.l) ? v.l : undefined,
  };
  const size = () => new TextEncoder().encode(JSON.stringify(d)).length;
  while (size() > 1024 && d.s?.length) d = { ...d, s: d.s.slice(0, -1) };
  while (size() > 1024 && d.a) d = { ...d, a: d.a.length > 20 ? d.a.slice(0, d.a.length - 20) + '…' : undefined };
  while (size() > 1024 && d.b?.length) d = { ...d, b: d.b.slice(0, -1) };
  return JSON.stringify(d);
}

/* ---------- the card ---------- */

const BASE_CSS = `html,body{margin:0;background:transparent}
.c{--x:0;--y:0;--f:#2f2a23;--m:#7b7163;--l:rgba(47,42,35,.12);--p:rgba(47,42,35,.06);position:relative;overflow:hidden;border-radius:18px;padding:16px 16px 12px;color:var(--f);font:14px/1.35 -apple-system,system-ui,sans-serif;user-select:none;-webkit-user-select:none;cursor:pointer}
.bg{position:absolute;inset:-10px;transform:translate(calc(var(--x)*-7px),calc(var(--y)*-5px))}
.bg svg{width:100%;height:100%}
.sh{position:absolute;inset:-60%;pointer-events:none;background:linear-gradient(105deg,transparent 43%,rgba(255,255,255,.26) 49%,rgba(255,255,255,.08) 52%,transparent 57%);transform:translate(calc(var(--x)*28%),calc(var(--y)*14%))}
.b{position:relative;display:flex;flex-direction:column;gap:8px}
.h{display:flex;align-items:center;gap:10px}
.av{width:46px;height:46px;flex:none;border-radius:50%;display:grid;place-items:center;font-weight:700;font-size:17px;background:rgba(255,255,255,.6);box-shadow:0 0 0 2px rgba(255,255,255,.7),0 2px 6px rgba(0,0,0,.12)}
.nm{display:flex;flex-direction:column;min-width:0}.nm b{font-size:18px;line-height:1.2;overflow-wrap:anywhere}.nm span{opacity:.75;font-size:13px}
.t{font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;opacity:.85}
.a{margin:0;opacity:.9}
.bd{display:flex;flex-direction:column;align-items:flex-start;gap:5px}
.bd div{display:flex;align-items:center;gap:6px;padding:3px 9px 3px 3px;border-radius:99px;background:var(--p);box-shadow:0 0 0 1px var(--l);font-size:12px;font-weight:600;line-height:1.15}
.bd small{display:block;font-weight:400;font-size:10px;color:var(--m)}
.bd i{width:20px;height:20px;flex:none;border-radius:50%;background:linear-gradient(135deg,#9db7c9,#4f6b80)}
.k-b{background:linear-gradient(135deg,#f2c193,#7a4825)!important}.k-s{background:linear-gradient(135deg,#fff,#7f8a95)!important}.k-g{background:linear-gradient(135deg,#fff3c4,#a87b1c)!important}.k-v{background:radial-gradient(#c9d4ff,#1c2350)!important}.k-d{background:conic-gradient(#ff9ac4,#ffe08a,#9affc0,#8ad8ff,#c4a6ff,#ff9ac4)!important}
.s{list-style:none;margin:0;padding:8px 0 0;border-top:1px solid var(--l);display:grid;grid-template-columns:1fr 1fr;gap:4px 12px}
.s li{min-width:0}.s span{display:block;font-size:9px;text-transform:uppercase;letter-spacing:.05em;color:var(--m)}
.s b{display:block;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.br{align-self:flex-end;font-size:9px;font-weight:800;letter-spacing:.22em;opacity:.45}
#t:empty,#a:empty,#bd:empty,#s:empty,#u:empty{display:none}
.lt{--f:#fff6ee;--m:rgba(255,246,238,.68);--l:rgba(255,255,255,.18);--p:rgba(255,255,255,.12)}
.lt .b{text-shadow:0 1px 3px rgba(0,0,0,.45)}.lt .av{background:rgba(255,255,255,.2);box-shadow:0 0 0 2px rgba(255,255,255,.4)}`;

/** each background: its CSS, the layers behind the text, and (rarely) a few lines of script */
interface Look { css: string; bg?: string; js?: string; dark?: boolean }

const svg = (body: string) => `<svg viewBox="0 0 360 300" preserveAspectRatio="xMidYMid slice">${body}</svg>`;

const LOOKS: Record<ProfileLook, Look> = {
  paper: { css: `.paper{background:repeating-linear-gradient(115deg,rgba(120,100,70,.035) 0 2px,transparent 2px 7px),radial-gradient(110% 90% at 0 0,#fffdf8,transparent 65%),linear-gradient(160deg,#f7f1e6,#ece3d3)}` },
  latte: { css: `.latte{--f:#3b2a1e;--m:#7b6250;--l:rgba(59,42,30,.15);background:linear-gradient(140deg,#f1e4d1,#d8bf9e)}` },
  citrus: { css: `.citrus{--f:#3d2a12;--m:#8a6a3e;--l:rgba(61,42,18,.14);--p:rgba(61,42,18,.07);background:radial-gradient(90% 80% at 100% 0,rgba(255,255,255,.7),transparent 60%),linear-gradient(145deg,#fff1bf,#ffc99a)}` },
  jasmine: { css: `.jasmine{--f:#33284a;--m:#7a6c93;--l:rgba(51,40,74,.13);background:radial-gradient(70% 60% at 15% 10%,rgba(255,255,255,.85),transparent 65%),linear-gradient(150deg,#fbf8ff,#dccdf0)}` },
  matcha: { dark: true, css: `.matcha{background:linear-gradient(145deg,#4d6942,#86a26a)}` },
  berry: { dark: true, css: `.berry{background:linear-gradient(145deg,#5e1b39,#a83c62)}` },
  espresso: { dark: true, css: `.espresso{background:radial-gradient(90% 70% at 100% 0,#6b4836,transparent 60%),linear-gradient(150deg,#2a1d17,#46302a)}` },
  cascara: { dark: true, css: `.cascara{background:radial-gradient(80% 70% at 100% 0,rgba(180,70,40,.45),transparent 60%),linear-gradient(150deg,#2c0c10,#64231c)}` },
  ristretto: { dark: true, css: `.ristretto{background:radial-gradient(70% 55% at 85% 0,rgba(206,146,62,.42),transparent 62%),linear-gradient(165deg,#1c120c,#0d0806 70%)}` },
  // the green monitor: monospace, scan lines, a blinking prompt, the fish in its glass instead of the avatar
  phosphor: {
    css: `.phosphor{--f:#8be39b;--m:#4f8f5c;--l:#2f5a38;--p:transparent;background:#050806;border-radius:4px;box-shadow:inset 0 0 0 1px #2f5a38;font-family:ui-monospace,Menlo,Consolas,monospace;text-shadow:0 0 6px rgba(139,227,155,.45)}
.phosphor .sh{background:repeating-linear-gradient(transparent 0 2px,rgba(0,0,0,.25) 2px 3px);inset:0;transform:none}
.phosphor .av{border-radius:0;background:none;box-shadow:inset 0 0 0 1px #2f5a38;font-size:10px;width:58px;color:#c9ffd3}
.phosphor .nm b{text-transform:uppercase;color:#c9ffd3}.phosphor .bd div{border-radius:0;box-shadow:inset 0 0 0 1px #2f5a38}.phosphor .bd i{border-radius:0;background:#2f5a38!important}
.phosphor .pr{position:absolute;right:22px;top:18px;font-size:12px;color:#64a872}.phosphor .pr i{font-style:normal;animation:k 1.1s steps(1) infinite}
@keyframes k{50%{opacity:0}}`,
    bg: `<div class=pr>C:\\&gt;<i>█</i></div>`,
  },
  // metals: a brushed gradient larger than the card; its bright band follows the finger
  bronze: { dark: true, css: `.bronze{background:repeating-linear-gradient(100deg,rgba(255,255,255,.05) 0 1px,transparent 1px 3px),linear-gradient(120deg,#4e2c14,#7a4825 20%,#b97a47 38%,#f2c193 50%,#b97a47 62%,#7a4825 80%,#4e2c14);background-size:100%,260% 260%;background-position:0 0,calc(50% - var(--x)*45%) calc(50% - var(--y)*35%)}` },
  silver: { css: `.silver{--f:#18202a;--m:#4b5866;--l:rgba(0,0,0,.14);--p:rgba(255,255,255,.4);background:repeating-linear-gradient(100deg,rgba(255,255,255,.08) 0 1px,transparent 1px 3px),linear-gradient(120deg,#6f7a85,#9aa5b0 20%,#cfd6dd 38%,#fff 50%,#cfd6dd 62%,#9aa5b0 80%,#6f7a85);background-size:100%,260% 260%;background-position:0 0,calc(50% - var(--x)*45%) calc(50% - var(--y)*35%)}` },
  gold: { css: `.gold{--f:#2b1c02;--m:#6e5212;--l:rgba(60,40,0,.18);--p:rgba(255,255,255,.35);background:repeating-linear-gradient(100deg,rgba(255,255,255,.08) 0 1px,transparent 1px 3px),linear-gradient(120deg,#6e4a0c,#a87b1c 20%,#dcb04a 38%,#fff3c4 50%,#dcb04a 62%,#a87b1c 80%,#6e4a0c);background-size:100%,260% 260%;background-position:0 0,calc(50% - var(--x)*45%) calc(50% - var(--y)*35%)}` },
  // the night sky: stars that twinkle and a constellation, drawn by a few lines of script
  volume: {
    dark: true,
    css: `.volume{--f:#eef2ff;--m:#a9b4d6;--l:rgba(190,205,255,.16);--p:rgba(255,255,255,.09);background:linear-gradient(118deg,transparent 30%,rgba(150,170,255,.1) 45%,transparent 66%),radial-gradient(120% 60% at 50% 120%,rgba(90,60,140,.45),transparent 60%),linear-gradient(170deg,#0b1230,#060914 70%)}
.volume .t{color:#c9d4ff;text-shadow:0 0 8px rgba(150,170,255,.5)}.volume circle{fill:#fff}.tw{animation:w 3s ease-in-out infinite}@keyframes w{50%{opacity:.15}}`,
    bg: svg('<g id=st></g><polyline points="262,40 300,58 330,46 318,90 286,104 262,40" fill=none stroke="#c9d4ff" stroke-opacity=".35" stroke-width=".8"/>'),
    js: `var g=document.getElementById("st"),q=7,h="";function r(){q=q*16807%2147483647;return q/2147483647}for(var i=0;i<70;i++)h+='<circle cx="'+(r()*360).toFixed(0)+'" cy="'+(r()*300).toFixed(0)+'" r="'+(r()*1.1+.3).toFixed(1)+'" opacity="'+(r()*.6+.3).toFixed(2)+'"'+(i%5?"":' class=tw style="animation-delay:-'+(r()*3).toFixed(1)+'s"')+"/>";[[262,40],[300,58],[330,46],[318,90],[286,104]].forEach(function(p){h+='<circle cx="'+p[0]+'" cy="'+p[1]+'" r="2.2" class=tw/>'});g.innerHTML=h;`,
  },
  // diamond: pastel facets, a rainbow that slides with the finger, a frosted plate under the text, the holder's number
  diamond: {
    css: `.diamond{--f:#0c1630;--m:#3c4a6e;--l:rgba(12,22,48,.16);--p:rgba(255,255,255,.55);background:linear-gradient(135deg,#9fc4f2,#dcd2ff 30%,#a9eadb 55%,#c9b8ff 80%,#9fc4f2);box-shadow:inset 0 0 0 2px rgba(255,255,255,.9);padding-bottom:18px}
.diamond .bg:after{content:"";position:absolute;inset:-30%;opacity:.35;filter:blur(16px);background:conic-gradient(#ff6b9a,#ffd36b,#8bff9a,#6bd6ff,#b18bff,#ff6b9a);transform:translate(calc(var(--x)*14%),calc(var(--y)*10%))}
.diamond .b:before{content:"";position:absolute;inset:-6px -8px;border-radius:14px;background:rgba(255,255,255,.45);z-index:-1}
.diamond .b{text-shadow:0 1px 0 rgba(255,255,255,.6)}.diamond .br{padding-left:60px}
#no{position:absolute;left:16px;bottom:9px;font-weight:800;font-size:24px;line-height:1;text-shadow:0 0 10px #fff}`,
    bg: svg('<g fill=none stroke="#fff" stroke-opacity=".55" stroke-width=".8"><path d="M0 90 120 0 210 120 360 40M0 220 120 130 210 300M120 130 210 120 300 230 360 170M210 120 250 0M300 230 210 300M120 0 120 130"/></g>'),
  },
  // the developer: dark, two glows that drift with the finger, a terminal title with a blinking cursor, faint code
  dev: {
    dark: true,
    css: `.dev{--f:#e6edf3;--m:#8b98a9;--l:rgba(88,166,255,.22);--p:rgba(255,255,255,.07);background:radial-gradient(70% 60% at calc(80% + var(--x)*30%) calc(10% + var(--y)*30%),rgba(56,189,248,.28),transparent 70%),radial-gradient(60% 60% at calc(10% - var(--x)*20%) calc(100% - var(--y)*20%),rgba(168,85,247,.25),transparent 70%),#0d1117;box-shadow:inset 0 0 0 1px rgba(88,166,255,.35)}
.dev .nm b,.dev .t,.dev pre{font-family:ui-monospace,Menlo,Consolas,monospace}.dev .t{color:#7ee787;text-transform:none}.dev .t:before{content:"> ";color:#58a6ff}.dev .t:after{content:"▍";color:#7ee787;animation:k 1.1s steps(1) infinite}@keyframes k{50%{opacity:0}}
.dev pre{position:absolute;left:14px;bottom:44px;margin:0;font-size:10px;line-height:1.6;color:#58a6ff;opacity:.12;white-space:pre}`,
    bg: `<pre>const cup = brew({ dose: 15, water: 250 });
while (cup.hot) sip();
if (beans.left &lt; 15) shelf.add(new Pack());
export default coffee;</pre>`,
  },
  // the beta tester: dark teal, a faint grid, a gold β title and a ribbon in the corner
  beta: {
    dark: true,
    css: `.beta{--f:#e9f6f3;--m:#93b3ad;--l:rgba(255,196,84,.22);--p:rgba(255,255,255,.07);background:repeating-linear-gradient(0deg,rgba(127,224,207,.06) 0 1px,transparent 1px 22px),repeating-linear-gradient(90deg,rgba(127,224,207,.06) 0 1px,transparent 1px 22px),radial-gradient(80% 70% at 85% 0,rgba(255,186,73,.2),transparent 70%),linear-gradient(160deg,#0f2b2b,#0b1d26 60%,#10162b);box-shadow:inset 0 0 0 1px rgba(255,196,84,.35)}
.beta .t{color:#ffc454}.beta .t:before{content:"β ";color:#7fe0cf}
.rb{position:absolute;left:-24px;bottom:18px;transform:rotate(45deg);background:#ffc454;color:#10162b;font:800 9px sans-serif;letter-spacing:.2em;padding:3px 32px}`,
    bg: `<div class=rb>BETA</div>`,
  },
  // the lighthouse: night sea, a striped tower, a beam that sweeps around and lights the crests as it passes
  lighthouse: {
    dark: true,
    css: `.lighthouse{background:#1b2238}.lighthouse .t{color:#ffd98a}
#bm{transform-origin:304px 118px;animation:sw 14s linear infinite}@keyframes sw{0%,100%{transform:scaleX(1)}50%{transform:scaleX(-1)}}
.cr rect{animation:cr 14s linear infinite}@keyframes cr{0%,40%,100%{opacity:.15}20%{opacity:.9}}`,
    bg: svg(`<defs><linearGradient id=sk x2=0 y2=1><stop offset=0 stop-color="#2a3358"/><stop offset=".46" stop-color="#3c4472"/><stop offset=".46" stop-color="#1b2a44"/><stop offset=1 stop-color="#0c1424"/></linearGradient><linearGradient id=be><stop offset=0 stop-color="#ffe7a8" stop-opacity=".55"/><stop offset=1 stop-color="#ffe7a8" stop-opacity="0"/></linearGradient></defs>
<rect width=360 height=300 fill="url(#sk)"/><path id=bm d="M304 118 60 70V166Z" fill="url(#be)"/><g class=cr fill="#ffe7a8" id=cr></g>
<path d="M286 230 294 122h20l8 108Z" fill="#f3efe6"/><path d="M290 176h28l1 18h-30Zm3-40h22l1 16h-24Z" fill="#c8413b"/><rect x=292 y=108 width=24 height=14 fill="#ffd98a"/><path d="M288 108h32l-16-12Z" fill="#2b2f44"/><path d="M250 236q50-14 110-6v70H240Z" fill="#141a26"/>`),
    js: `var c2=document.getElementById("cr"),h2="";for(var j=0;j<36;j++){var yy=150+Math.pow(j/36,1.5)*130,xx=(j*97)%330;h2+='<rect x="'+xx+'" y="'+yy.toFixed(0)+'" width="'+(8+yy/12).toFixed(0)+'" height="1.4" style="animation-delay:-'+((xx<304?xx/304*7:7+(xx-304)/56*7)).toFixed(1)+'s"/>'}c2.innerHTML=h2;`,
  },
  // rare lots: Japan — a snowy mountain, a red sun, terraced green hills and a farmhouse
  japan: {
    css: `.japan{--f:#2b2620;--m:rgba(43,38,32,.72);--l:rgba(43,38,32,.16);--p:rgba(255,255,255,.4);background:#c9b9a4}.japan .b{text-shadow:0 1px 0 rgba(255,255,255,.55)}`,
    bg: svg(`<defs><linearGradient id=jp x2=0 y2=1><stop offset=0 stop-color="#fbe9e1"/><stop offset=1 stop-color="#eef0e2"/></linearGradient></defs><rect width=360 height=300 fill="url(#jp)"/><circle cx=340 cy=80 r=26 fill="#e8503a" opacity=".85"/>
<path d="M150 210 252 104 360 200Z" fill="#8f97b8"/><path d="M232 125 252 104 274 126 262 120 252 128 242 120Z" fill="#fff"/><path d="M0 230Q120 180 360 214V300H0Z" fill="#9fc27c"/><path d="M0 262Q160 222 360 250V300H0Z" fill="#6f9a52"/>
<path d="M200 236h46v20h-46Z" fill="#f4eee2"/><path d="M194 238 223 220 252 238Z" fill="#5b3a2a"/><g fill="#4f7a3a" opacity=".5"><circle cx=60 cy=272 r=3/><circle cx=90 cy=266 r=3/><circle cx=120 cy=262 r=3/><circle cx=280 cy=268 r=3/><circle cx=310 cy=272 r=3/></g>`),
  },
  // Lake Kivu: misty hills over still water, dark firs on the shore
  eugenioides: {
    dark: true,
    css: `.eugenioides{background:#2e3b2c}`,
    bg: svg(`<defs><linearGradient id=eu x2=0 y2=1><stop offset=0 stop-color="#9fb7c0"/><stop offset=".5" stop-color="#6e8f96"/><stop offset=1 stop-color="#26382b"/></linearGradient></defs><rect width=360 height=300 fill="url(#eu)"/>
<path d="M0 170Q90 120 180 160T360 140V300H0Z" fill="#4f6d64" opacity=".8"/><path d="M0 196Q120 160 240 190T360 186V300H0Z" fill="#3d5a4a"/><rect y=214 width=360 height=40 fill="#7d9ea0" opacity=".45"/><path d="M0 254Q180 236 360 254V300H0Z" fill="#26382b"/>
<g fill="#1d2b22"><path d="M300 254 312 214 324 254Z"/><path d="M318 256 332 206 346 256Z"/><path d="M20 258 30 226 40 258Z"/></g>`),
  },
  // Liberia at sunset: a low orange sun, palms in silhouette
  liberica: {
    dark: true,
    css: `.liberica{background:#4a2a1f}`,
    bg: svg(`<defs><linearGradient id=li x2=0 y2=1><stop offset=0 stop-color="#f6a65a"/><stop offset=".4" stop-color="#d0643f"/><stop offset=".72" stop-color="#6b2e2a"/><stop offset=1 stop-color="#2c1a16"/></linearGradient></defs><rect width=360 height=300 fill="url(#li)"/>
<circle cx=250 cy=200 r=46 fill="#ffd27a" opacity=".9"/><path d="M0 222Q180 206 360 226V300H0Z" fill="#2c1a16"/>
<g fill="#1f120e"><path d="M300 226q6-60-4-110l5 1q10 50 4 109Z"/><path d="M298 118q-30-14-52 6 26-6 50 0-24 10-30 34 18-22 34-30 4 22 22 32-10-22-14-34 26 2 40 20-10-24-40-28 20-14 48-6-28-18-52 2Z"/><path d="M40 228q-4-44 8-80l4 1q-10 36-6 79Z"/><path d="M50 150q-22-12-40 4 20-4 36 0-16 8-20 24 12-16 26-20 2 16 16 24-8-16-10-26 18 2 28 14-8-18-30-20 14-10 34-4-22-14-40 4Z"/></g>`),
  },
};

const SCRIPT = `var T=window.TelegramWidget,$=function(i){return document.getElementById(i)},c=$("c"),av=$("av"),D={},x=0,y=0,tx=0,ty=0,last=-1e9,p0=null,on=1,t0=Date.now(),rm=0;
try{rm=matchMedia("(prefers-reduced-motion: reduce)").matches}catch(e){}
function el(t,k,s){var e=document.createElement(t);if(k)e.className=k;if(s!=null)e.textContent=s;return e}
function rd(){try{D=JSON.parse(T&&T.publicData||"{}")||{}}catch(e){D={}}
$("n").textContent=D.n||"";$("u").textContent=D.u?"@"+D.u:"";$("t").textContent=D.t||"";$("a").textContent=D.a||"";
var w=(D.n||"").trim().split(/\\s+/);av.textContent=c.className.indexOf("phosphor")>0?"><(8>":((w[0]||"").charAt(0)+(w[1]||"").charAt(0)).toUpperCase();
var bd=$("bd"),s=$("s");bd.textContent="";s.textContent="";
(D.b||[]).forEach(function(q){var r=el("div"),p=el("span",0,q[0]);r.appendChild(el("i","k-"+q[2]));if(q[1])p.appendChild(el("small",0,q[1]));r.appendChild(p);bd.appendChild(r)});
(D.s||[]).forEach(function(q){var li=el("li");li.appendChild(el("span",0,q[0]));li.appendChild(el("b",0,q[1]));s.appendChild(li)});
if($("no"))$("no").textContent=D.no!=null?"№"+D.no:""}
function f(){var n=Date.now();if(n-last>1600){var k=(n-t0)/1e3;tx=rm?0:.6*Math.sin(k*.8);ty=rm?0:.35*Math.sin(k*.55+1)}
x+=(tx-x)*.07;y+=(ty-y)*.07;c.style.setProperty("--x",x.toFixed(3));c.style.setProperty("--y",y.toFixed(3));if(on)requestAnimationFrame(f)}
function mv(e){var r=c.getBoundingClientRect();tx=Math.max(-1,Math.min(1,((e.clientX-r.left)/r.width-.5)*2));ty=Math.max(-1,Math.min(1,((e.clientY-r.top)/r.height-.5)*2));last=Date.now()}
c.onpointerdown=function(e){p0=[e.clientX,e.clientY];mv(e);try{c.setPointerCapture(e.pointerId)}catch(_){}};
c.onpointermove=function(e){if(p0||e.pointerType=="mouse")mv(e)};
c.onpointerup=function(e){if(p0&&Math.abs(e.clientX-p0[0])+Math.abs(e.clientY-p0[1])<8&&D.l&&T&&T.openTelegramLink)T.openTelegramLink(D.l);p0=null};
c.onpointercancel=function(){p0=null};
if(T){T.onEvent&&T.onEvent("publicDataChanged",rd);T.onEvent&&T.onEvent("activated",function(){if(!on){on=1;f()}});T.onEvent&&T.onEvent("deactivated",function(){on=0});T.watchPublicData&&T.watchPublicData()}
rd();f();T&&T.ready&&T.ready();`;

/** The whole widget for one background */
export function cardWidgetHtml(look: ProfileLook): string {
  const l = LOOKS[look];
  return `<style>${BASE_CSS}${l.css}</style><div id=c class="c ${look}${l.dark ? ' lt' : ''}"><div class=bg>${l.bg ?? ''}</div><div class=sh></div><div class=b>`
    + `<div class=h><div class=av id=av></div><div class=nm><b id=n></b><span id=u></span></div></div><div class=t id=t></div><p class=a id=a></p>`
    + `<div class=bd id=bd></div><ul class=s id=s></ul><div class=br>BREWBOOK</div></div>${look === 'diamond' ? '<div id=no></div>' : ''}</div>`
    + `<script>${SCRIPT}${l.js ?? ''}</script>`;
}

export const CARD_LOOKS = Object.keys(LOOKS) as ProfileLook[];

/* ---------- Telegram ---------- */

/**
 * Show the card in a chat: the first time for this background a new shared widget (sendWidget with is_shared),
 * after that the same widget again (sendSharedWidget), its data brought up to date first.
 * Returns the widget's id, or null with Telegram's reason.
 */
export async function sendProfileCard(token: string, chat: string, look: ProfileLook, data: string, widgetId: string | null, name: string, link: string | undefined, lang: Lang)
  : Promise<{ id: string | null; error?: string }> {
  const caption = say(lang, `${name} — профиль в Brewbook`, `${name} — profile on Brewbook`);
  const reply_markup = link ? { inline_keyboard: [[{ text: say(lang, '👤 Открыть профиль', '👤 Open the profile'), url: link }]] } : undefined;
  if (widgetId) {
    await editProfileCard(token, widgetId, data);
    const r = await api(token, 'sendSharedWidget', { chat_id: Number(chat), widget_id: widgetId, caption, reply_markup });
    if (r.ok) return { id: widgetId };
    console.log('sendSharedWidget failed:', r.description); // the widget may be gone: make a new one
  }
  const r = await api(token, 'sendWidget', { chat_id: Number(chat), html: cardWidgetHtml(look), public_data: data, is_shared: true, caption, reply_markup });
  if (!r.ok) console.log('sendWidget (profile) failed:', r.description);
  return r.ok && r.result?.widget?.id ? { id: String(r.result.widget.id) } : { id: null, error: r.description ?? 'no widget' };
}

/** every message showing this widget redraws with the new data */
export async function editProfileCard(token: string, widgetId: string, data: string) {
  const r = await api(token, 'editSharedWidgetData', { widget_id: widgetId, public_data: data, cache_time: 60 });
  if (!r.ok && !/not modified/i.test(r.description ?? '')) console.log('editSharedWidgetData failed:', r.description);
  return r.ok;
}
