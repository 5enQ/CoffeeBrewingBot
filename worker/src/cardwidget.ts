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
import { LIGHTHOUSE_JS, widgetScene } from './cardscene.ts';
import { CARD_ICONS, METHOD_ICON } from './cardicons.ts';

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
.c{--x:0;--y:0;--f:#2f2a23;--m:#7b7163;--l:rgba(47,42,35,.12);--p:rgba(47,42,35,.06);position:relative;overflow:hidden;border-radius:22px;padding:18px 18px 14px;min-height:196px;box-sizing:border-box;color:var(--f);font:14px/1.4 -apple-system,system-ui,sans-serif;user-select:none;-webkit-user-select:none;cursor:pointer}
.bg{position:absolute;inset:-10px;transform:translate(calc(var(--x)*-7px),calc(var(--y)*-5px))}
.bg svg{width:100%;height:100%}
.sh{position:absolute;inset:-60%;pointer-events:none;background:linear-gradient(105deg,transparent 43%,rgba(255,255,255,.15) 49%,rgba(255,255,255,.05) 52%,transparent 57%);transform:translate(calc(var(--x)*28%),calc(var(--y)*14%))}
.b{position:relative;display:flex;flex-direction:column;gap:10px;min-height:164px}
.h{display:flex;align-items:center;gap:12px}
.av{width:56px;height:56px;flex:none;border-radius:50%;display:grid;place-items:center;font-weight:700;font-size:20px;background:rgba(255,255,255,.6);box-shadow:0 0 0 2px rgba(255,255,255,.7),0 2px 6px rgba(0,0,0,.12)}
.nm{display:flex;flex-direction:column;min-width:0}.nm b{font-size:20px;line-height:1.2;overflow-wrap:anywhere}.nm span{opacity:.75;font-size:14px}
.t{font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;opacity:.8}
.a{margin:0;opacity:.9}
.bd{display:flex;flex-direction:column;align-items:flex-start;gap:6px}
.bd div{display:flex;align-items:center;gap:6px;padding:3px 9px 3px 3px;border-radius:99px;background:var(--p);box-shadow:0 0 0 1px var(--l);font-size:14px;font-weight:600;line-height:1.15}
.bd small{display:block;font-weight:400;font-size:11px;color:var(--m)}
.bd i{width:26px;height:26px;flex:none;border-radius:50%;background:linear-gradient(135deg,#9db7c9,#4f6b80)}
.bd .k-b{background:linear-gradient(135deg,#f2c193,#7a4825)}.bd .k-s{background:linear-gradient(135deg,#fff,#7f8a95)}.bd .k-g{background:linear-gradient(135deg,#fff3c4,#a87b1c)}.bd .k-v{background:radial-gradient(#c9d4ff,#1c2350)}.bd .k-d{background:conic-gradient(#ff9ac4,#ffe08a,#9affc0,#8ad8ff,#c4a6ff,#ff9ac4)}
.s{list-style:none;margin:0;padding:10px 0 0;border-top:1px solid var(--l);display:grid;grid-template-columns:1fr 1fr;gap:6px 14px}
.s li{min-width:0}.s span{display:block;font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:var(--m)}
.s b{display:block;font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.br{align-self:flex-end;margin-top:auto;font-size:10px;font-weight:800;letter-spacing:.22em;opacity:.45}
#t:empty,#a:empty,#bd:empty,#s:empty,#u:empty{display:none}
.ic{position:absolute;top:10px;right:12px;pointer-events:none}.ic~.b .h{padding-right:64px}
.lt{--f:#fff6ee;--m:rgba(255,246,238,.68);--l:rgba(255,255,255,.18);--p:rgba(255,255,255,.12)}
.lt .b{text-shadow:0 1px 3px rgba(0,0,0,.45)}.lt .av{background:rgba(255,255,255,.2);box-shadow:0 0 0 2px rgba(255,255,255,.4)}`;

/** each background: its CSS, the layers behind the text, and (rarely) a few lines of script */
interface Look { css: string; bg?: string; js?: string; dark?: boolean; icon?: string; after?: string }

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
  // the green monitor: monospace, scan lines, a frame of characters, a blinking prompt, the fish in its glass
  phosphor: {
    css: `.phosphor{--f:#8be39b;--m:#4f8f5c;--l:#2f5a38;--p:transparent;background:#050806;border-radius:0;border:10px solid transparent;border-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='30' height='30' font-family='monospace' font-size='15' font-weight='700' fill='%238be39b' fill-opacity='.7' text-anchor='middle' dominant-baseline='central'%3E%3Ctext x='5' y='5'%3E%23%3C/text%3E%3Ctext x='15' y='5'%3E=%3C/text%3E%3Ctext x='25' y='5'%3E%23%3C/text%3E%3Ctext x='5' y='15'%3EH%3C/text%3E%3Ctext x='25' y='15'%3EH%3C/text%3E%3Ctext x='5' y='25'%3E%23%3C/text%3E%3Ctext x='15' y='25'%3E=%3C/text%3E%3Ctext x='25' y='25'%3E%23%3C/text%3E%3C/svg%3E") 10/10px round;padding:8px 8px 4px;font-family:ui-monospace,Menlo,Consolas,monospace;text-shadow:0 0 6px rgba(139,227,155,.45)}
.phosphor .sh{background:repeating-linear-gradient(transparent 0 2px,rgba(0,0,0,.25) 2px 3px);inset:0;transform:none}
.phosphor .av{border-radius:0;background:none;box-shadow:none;width:auto;height:auto;font:8px/1.05 ui-monospace,Menlo,monospace;white-space:pre;color:#8be39b}
.phosphor .nm b{text-transform:uppercase;color:#c9ffd3}.phosphor .t{color:#8be39b}.phosphor .bd div{border-radius:0;box-shadow:inset 0 0 0 1px #2f5a38}.phosphor .bd i{background:#3f8f4f}
.phosphor .pr{position:absolute;right:10px;top:6px;font-size:12px;color:#64a872}.phosphor .pr i{font-style:normal;animation:k 1.1s steps(1) infinite}
@keyframes k{50%{opacity:0}}`,
    bg: `<div class=pr>C:\\&gt;<i>█</i></div>`,
    // the fish in its glass, a frame of ascii.tsx fishFrame(0)
    js: `window.FISH=[".-------------.","|          '  |","|-~-~-~-~-~-~-|","|'            |","|:     o      |","|:><(8>       |","|  ,(    ._.  |","|.:,:.:.,:.:.:|","'-------------'"," \\___________/ "].join(String.fromCharCode(10));av.textContent=FISH;`,
  },
  // metals: a brushed gradient larger than the card; its bright band follows the finger
  bronze: { dark: true, css: `.bronze{background:repeating-linear-gradient(100deg,rgba(255,255,255,.05) 0 1px,transparent 1px 3px),linear-gradient(120deg,#4e2c14,#7a4825 20%,#b97a47 38%,#f2c193 50%,#b97a47 62%,#7a4825 80%,#4e2c14);background-size:100%,260% 260%;background-position:0 0,calc(50% - var(--x)*45%) calc(50% - var(--y)*35%)}` },
  silver: { css: `.silver{--f:#18202a;--m:#4b5866;--l:rgba(0,0,0,.14);--p:rgba(255,255,255,.4);background:repeating-linear-gradient(100deg,rgba(255,255,255,.08) 0 1px,transparent 1px 3px),linear-gradient(120deg,#6f7a85,#9aa5b0 20%,#cfd6dd 38%,#fff 50%,#cfd6dd 62%,#9aa5b0 80%,#6f7a85);background-size:100%,260% 260%;background-position:0 0,calc(50% - var(--x)*45%) calc(50% - var(--y)*35%)}` },
  gold: { css: `.gold{--f:#2b1c02;--m:#6e5212;--l:rgba(60,40,0,.18);--p:rgba(255,255,255,.35);background:repeating-linear-gradient(100deg,rgba(255,255,255,.08) 0 1px,transparent 1px 3px),linear-gradient(120deg,#6e4a0c,#a87b1c 20%,#dcb04a 38%,#fff3c4 50%,#dcb04a 62%,#a87b1c 80%,#6e4a0c);background-size:100%,260% 260%;background-position:0 0,calc(50% - var(--x)*45%) calc(50% - var(--y)*35%)}` },
  // the night sky: stars that twinkle, drawn by a few lines of script; the method's constellation is added per icon
  volume: {
    dark: true,
    css: `.volume{--f:#eef2ff;--m:#a9b4d6;--l:rgba(190,205,255,.16);--p:rgba(255,255,255,.09);background:linear-gradient(118deg,transparent 30%,rgba(150,170,255,.1) 45%,transparent 66%),radial-gradient(120% 60% at 50% 120%,rgba(90,60,140,.45),transparent 60%),linear-gradient(170deg,#0b1230,#060914 70%)}
.volume .t{color:#c9d4ff;text-shadow:0 0 8px rgba(150,170,255,.5)}.volume circle{fill:#fff}.tw{animation:w 3s ease-in-out infinite}@keyframes w{50%{opacity:.15}}`,
    bg: svg('<g id=st></g>'),
    js: `var g=document.getElementById("st"),q=7,h="";function r(){q=q*16807%2147483647;return q/2147483647}for(var i=0;i<70;i++)h+='<circle cx="'+(r()*360).toFixed(0)+'" cy="'+(r()*300).toFixed(0)+'" r="'+(r()*1.1+.3).toFixed(1)+'" opacity="'+(r()*.6+.3).toFixed(2)+'"'+(i%5?"":' class=tw style="animation-delay:-'+(r()*3).toFixed(1)+'s"')+"/>";g.innerHTML=h;`,
  },
  // diamond, as in the app: a rainbow rim that turns with the tilt, a pastel stone cut into facets that catch the
  // light as the card moves (white toward it, dark away, rainbow fire at the brightest), a frosted plate, the drop
  diamond: {
    css: `.diamond{--f:#0c1630;--m:#3c4a6e;--l:rgba(12,22,48,.16);--p:rgba(255,255,255,.55);padding:19px 19px 22px;background:conic-gradient(from calc(var(--x)*200deg + var(--y)*120deg),#fff,#ffb3d9,#fff2b3,#b3ffd9,#b3e6ff,#d9b3ff,#fff)}
.diamond .bg{z-index:0;inset:3px;border-radius:15px;overflow:hidden;transform:none;background:linear-gradient(135deg,#9fc4f2,#dcd2ff 30%,#a9eadb 55%,#c9b8ff 80%,#9fc4f2)}
.diamond .bg svg{position:absolute;inset:0}.diamond .bg:before{content:"";position:absolute;inset:0;z-index:1;background:linear-gradient(160deg,rgba(255,255,255,.62),rgba(255,255,255,.4))}
.diamond .bg:after{content:"";position:absolute;inset:-40%;opacity:.22;filter:blur(18px);background:conic-gradient(#ff6b9a,#ffd36b,#8bff9a,#6bd6ff,#b18bff,#ff6b9a);transform:translate(calc(var(--x)*12%),calc(var(--y)*12%))}
.diamond .sh{display:none}.diamond .b:before{content:"";position:absolute;inset:-6px -8px;border-radius:16px;background:rgba(255,255,255,.5);z-index:-1}
.diamond .b{z-index:1;text-shadow:0 1px 0 rgba(255,255,255,.6)}.diamond .br{padding-left:64px}.diamond .ic.m{color:#2c4a9a;opacity:.7}
#no{position:absolute;left:19px;bottom:13px;font-weight:800;font-size:26px;line-height:1;letter-spacing:-.02em;text-shadow:0 1px 0 rgba(255,255,255,.8),0 0 12px rgba(255,255,255,.6)}#no small{font-size:13px;margin-right:2px;opacity:.7;vertical-align:6px}`,
    bg: `<svg id=fc viewBox="0 0 100 64" preserveAspectRatio=none></svg>`,
    // the app's facets: the same seeded mesh, lit by the same rule (ProfileCard.tsx, makeFacets / FacetsAt)
    js: `var F=[],sd=7,P=[],lx=9,ly=9;function rn(){sd=sd*16807%2147483647;return sd/2147483647}
for(var j=0;j<=5;j++){P.push([]);for(var i=0;i<=7;i++){var e=!i||!j||i==7||j==5;P[j].push([i/7*100+(e?0:(rn()-.5)*9),j/5*64+(e?0:(rn()-.5)*7)])}}
function tr(a,b,c){var pg=document.createElementNS("http://www.w3.org/2000/svg","polygon");pg.setAttribute("points",[a,b,c].join(" "));pg.setAttribute("stroke","rgba(255,255,255,.85)");pg.setAttribute("stroke-width",".22");$("fc").appendChild(pg);F.push([pg,rn()*2-1,rn()*2-1,rn()*360])}
for(j=0;j<5;j++)for(i=0;i<7;i++){var A=P[j][i],B=P[j][i+1],C=P[j+1][i+1],E=P[j+1][i];if((i+j)%2){tr(A,B,C);tr(A,C,E)}else{tr(A,B,E);tr(B,C,E)}}
window.tick=function(x,y){x=Math.round(x*25)/25;y=Math.round(y*25)/25;if(x==lx&&y==ly)return;lx=x;ly=y;F.forEach(function(f){var l=Math.max(0,Math.min(1,.5+(f[1]*x+f[2]*y)*.65)),fi=l>.82;
f[0].setAttribute("fill",fi?"hsl("+((f[3]+x*160+y*110)%360+360)%360+" 90% 80%)":l<.4?"rgba(30,50,110,"+((.4-l)*1.1).toFixed(3)+")":"rgba(255,255,255,"+(l*.78).toFixed(3)+")");f[0].setAttribute("fill-opacity",fi?Math.min(.85,(l-.72)*3).toFixed(3):1)})};`,
  },
  // the developer: dark, two glows that drift with the finger, code scrolling behind, a terminal title, the </> mark
  dev: {
    dark: true,
    css: `.dev{--f:#e6edf3;--m:#8b98a9;--l:rgba(88,166,255,.22);--p:rgba(255,255,255,.07);background:radial-gradient(70% 60% at calc(80% + var(--x)*30%) calc(10% + var(--y)*30%),rgba(56,189,248,.28),transparent 70%),radial-gradient(60% 60% at calc(10% - var(--x)*20%) calc(100% - var(--y)*20%),rgba(168,85,247,.25),transparent 70%),#0d1117;box-shadow:inset 0 0 0 1px rgba(88,166,255,.35)}
.dev .nm b,.dev .t,.dev pre{font-family:ui-monospace,Menlo,Consolas,monospace}.dev .t{color:#7ee787;text-transform:none}.dev .t:before{content:"> ";color:#58a6ff}.dev .t:after{content:"▍";color:#7ee787;animation:k 1.1s steps(1) infinite}@keyframes k{50%{opacity:0}}
.dev pre{margin:0;padding:20px 24px;font-size:10.5px;line-height:1.55;color:rgba(126,231,135,.13);animation:sc 26s linear infinite}@keyframes sc{to{transform:translateY(-50%)}}
.dev .ic{color:#58a6ff;opacity:.85;filter:drop-shadow(0 0 6px rgba(88,166,255,.6))}`,
    bg: `<pre id=cd></pre>`,
    icon: '<svg width=60 height=60 viewBox="0 0 32 32" fill=none stroke=currentColor stroke-width=2 stroke-linecap=round stroke-linejoin=round><path d="M11 9l-6 7 6 7M21 9l6 7-6 7M18 7l-4 18"/></svg>',
    js: `var L=['const brew = await v60({ dose: 15, water: 250 });','if (bloom.done) pour(to: 150);','export default function Brewbook() {','  return <Coffee strength="just right" />;','git commit -m "more coffee"','// TODO: drink while hot','while (awake) refill(cup);','npm run brew --profile=light','SELECT * FROM beans WHERE roast > now() - 14d;','} catch (e) { makeEspresso(); }'];$("cd").textContent=L.concat(L).join(String.fromCharCode(10));`,
  },
  // the beta tester: dark teal, a measuring grid that drifts with the finger, a gold β title, the ribbon, the flask
  beta: {
    dark: true,
    css: `.beta{--f:#e9f6f3;--m:#93b3ad;--l:rgba(255,196,84,.22);--p:rgba(255,255,255,.07);background:radial-gradient(80% 70% at 85% 0,rgba(255,186,73,.2),transparent 70%),linear-gradient(160deg,#0f2b2b,#0b1d26 60%,#10162b);box-shadow:inset 0 0 0 1px rgba(255,196,84,.35)}
.beta .bg{opacity:.55;background:repeating-linear-gradient(0deg,rgba(127,224,207,.16) 0 1px,transparent 1px 24px),repeating-linear-gradient(90deg,rgba(127,224,207,.16) 0 1px,transparent 1px 24px),repeating-linear-gradient(0deg,rgba(127,224,207,.07) 0 1px,transparent 1px 6px),repeating-linear-gradient(90deg,rgba(127,224,207,.07) 0 1px,transparent 1px 6px);transform:translate(calc(var(--x)*8px),calc(var(--y)*8px))}
.beta .t{color:#ffc454}.beta .t:before{content:"β ";color:#7fe0cf;text-transform:none}
.rb{position:absolute;bottom:9px;left:-29px;width:96px;transform:rotate(45deg);text-align:center;background:repeating-linear-gradient(45deg,#ffc454 0 10px,#f2a93b 10px 20px);color:#2a1b00;font:800 8px/15px ui-monospace,Menlo,monospace;letter-spacing:.3em;box-shadow:0 2px 6px rgba(0,0,0,.35)}
.beta .ic{color:#ffc454;opacity:.9;filter:drop-shadow(0 0 8px rgba(255,186,73,.55))}`,
    after: `<div class=rb>BETA</div>`,
    icon: '<svg width=52 height=52 viewBox="0 0 32 32" fill=none stroke=currentColor stroke-width=1.8 stroke-linecap=round stroke-linejoin=round><path d="M12 4h8M13.5 4v8.5L6.8 24.2A2.4 2.4 0 0 0 8.9 28h14.2a2.4 2.4 0 0 0 2.1-3.8L18.5 12.5V4"/><path d="M9.5 19.5h13"/><circle cx=14 cy=23.5 r=1.1 fill=currentColor stroke=none /><circle cx=18.5 cy=22 r=.8 fill=currentColor stroke=none /></svg>',
  },
  // picture backgrounds: the app's own drawings (cardscene.ts), still; the card sways over them like any other
  lighthouse: { dark: true, css: `.lighthouse{background:#1b2238}.lighthouse .t{color:#ffd98a}`, bg: widgetScene('lighthouse'), js: LIGHTHOUSE_JS },
  japan: { css: `.japan{--f:#2b2620;--m:rgba(43,38,32,.72);--l:rgba(43,38,32,.16);--p:rgba(255,255,255,.35);background:#c9b9a4}.japan .b{text-shadow:0 1px 0 rgba(255,255,255,.55)}`, bg: widgetScene('japan') },
  eugenioides: { dark: true, css: `.eugenioides{background:#2e3b2c}`, bg: widgetScene('eugenioides') },
  liberica: { dark: true, css: `.liberica{background:#4a2a1f}`, bg: widgetScene('liberica') },
};

const SCRIPT = `var T=window.TelegramWidget,$=function(i){return document.getElementById(i)},c=$("c"),av=$("av"),D={},x=0,y=0,tx=0,ty=0,last=-1e9,p0=null,on=1,t0=Date.now(),rm=0;
try{rm=matchMedia("(prefers-reduced-motion: reduce)").matches}catch(e){}
function el(t,k,s){var e=document.createElement(t);if(k)e.className=k;if(s!=null)e.textContent=s;return e}
function rd(){try{D=JSON.parse(T&&T.publicData||"{}")||{}}catch(e){D={}}
$("n").textContent=D.n||"";$("u").textContent=D.u?"@"+D.u:"";$("t").textContent=D.t||"";$("a").textContent=D.a||"";
var w=(D.n||"").trim().split(/\\s+/);av.textContent=window.FISH||((w[0]||"").charAt(0)+(w[1]||"").charAt(0)).toUpperCase();
var bd=$("bd"),s=$("s");bd.textContent="";s.textContent="";
(D.b||[]).forEach(function(q){var r=el("div"),p=el("span",0,q[0]);r.appendChild(el("i","k-"+q[2]));if(q[1])p.appendChild(el("small",0,q[1]));r.appendChild(p);bd.appendChild(r)});
(D.s||[]).forEach(function(q){var li=el("li");li.appendChild(el("span",0,q[0]));li.appendChild(el("b",0,q[1]));s.appendChild(li)});
var no=$("no");if(no){no.textContent="";if(D.no!=null){no.appendChild(el("small",0,"№"));no.appendChild(document.createTextNode(D.no))}}}
function f(){var n=Date.now();if(n-last>1600){var k=(n-t0)/1e3;tx=rm?0:.6*Math.sin(k*.8);ty=rm?0:.35*Math.sin(k*.55+1)}
x+=(tx-x)*.07;y+=(ty-y)*.07;c.style.setProperty("--x",x.toFixed(3));c.style.setProperty("--y",y.toFixed(3));window.tick&&tick(x,y);if(on)requestAnimationFrame(f)}
function mv(e){var r=c.getBoundingClientRect();tx=Math.max(-1,Math.min(1,((e.clientX-r.left)/r.width-.5)*2));ty=Math.max(-1,Math.min(1,((e.clientY-r.top)/r.height-.5)*2));last=Date.now()}
c.onpointerdown=function(e){p0=[e.clientX,e.clientY];mv(e);try{c.setPointerCapture(e.pointerId)}catch(_){}};
c.onpointermove=function(e){if(p0||e.pointerType=="mouse")mv(e)};
c.onpointerup=function(e){if(p0&&Math.abs(e.clientX-p0[0])+Math.abs(e.clientY-p0[1])<8&&D.l&&T&&T.openTelegramLink)T.openTelegramLink(D.l);p0=null};
c.onpointercancel=function(){p0=null};
if(T){T.onEvent&&T.onEvent("publicDataChanged",rd);T.onEvent&&T.onEvent("activated",function(){if(!on){on=1;f()}});T.onEvent&&T.onEvent("deactivated",function(){on=0});T.watchPublicData&&T.watchPublicData()}
rd();f();T&&T.ready&&T.ready();`;

/* ---------- the achievement's icon: in the corner of a metal, a constellation in the night sky ---------- */

const TIERS: string[] = ['bronze', 'silver', 'gold', 'volume', 'diamond'];

/**
 * The icon an achievement card carries (as the app: card.ts achievementIcon): the method's own, the star for ratings,
 * the drop for liters. Undefined for every other background.
 */
export function iconOf(card: { theme?: Record<string, string | undefined> }, look: ProfileLook | null): string | undefined {
  const ach = card.theme?.ach;
  if (!ach || !look || !TIERS.includes(look)) return undefined;
  const icon = ach.startsWith('method:') ? METHOD_ICON[ach.slice(7)] : ach === 'ratings' ? 'star' : 'drop';
  return icon && CARD_ICONS[icon] ? icon : undefined;
}

/** the metals' corner (ProfileCard .pcard-corner): the icon embossed in the metal */
const CORNER_CSS = `.ic.m{top:10px;right:10px;color:var(--f);opacity:.55;filter:drop-shadow(0 1px 0 rgba(255,255,255,.35)) drop-shadow(0 -1px 0 rgba(0,0,0,.25))}.ic.m svg{width:72px;height:72px}.ic.m .st{width:64px;height:64px;margin:4px}`;

/** the constellation (ProfileCard Constellation): a faint figure of the icon, stars at its key points, lines between */
const SKY_CSS = `.k{position:absolute;top:4px;right:6px;width:118px;height:118px;transform:translate(calc(var(--x)*-7px),calc(var(--y)*-7px)) rotate(-8deg)}
.k svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}.k .kf{inset:5.56%;width:88.9%;height:88.9%;color:rgba(150,178,255,.17);stroke-width:2;filter:blur(.5px) drop-shadow(0 0 5px rgba(120,150,255,.3))}
.k line{stroke:rgba(190,210,255,.55);stroke-width:.18;stroke-linecap:round}.k .fl{stroke:rgba(235,242,255,.75);stroke-width:.12;stroke-linecap:round;fill:none}
.ks{filter:drop-shadow(0 0 .8px #dce6ff) drop-shadow(0 0 2.6px rgba(150,175,255,.75))}.k1{animation:w 3s ease-in-out infinite}.k2{animation:w 4.2s -1.4s ease-in-out infinite}`;

/**
 * The same key points as the app finds them, on the same geometry: corners where a line turns sharply, the ends of
 * open lines, a star every ~9 units along long curves, rectangle corners; nearby points merge; the same seeded
 * random decides which stars twinkle and how big they are (junctions shine brighter).
 */
const SKY_JS = (seed: number, svg: string) => {
  // only the shapes this icon has: every byte counts toward the 4 KB
  const rect = svg.includes('<rect') ? `if(t=="rect"){var x=A("x"),y=A("y"),w=A("width"),h=A("height");k=w<3||h<3?[{x:x,y:y+h/2},{x:x+w,y:y+h/2}]:[{x:x,y:y},{x:x+w,y:y},{x:x+w,y:y+h},{x:x,y:y+h}];cl=k.length==4}else ` : '';
  const circle = svg.includes('<circle') ? `if(t=="circle"){var R=A("r"),n=R<2.5?1:5;for(i=0;i<n;i++)k.push({x:A("cx")+R*M.cos(i/n*M.PI*2-M.PI/2),y:A("cy")+R*M.sin(i/n*M.PI*2-M.PI/2)});cl=n>1}else ` : '';
  return `(function(){var S=[],E=[],q=${seed},M=Math,A;function r(){q=q*16807%2147483647;return q/2147483647}
function at(x,y){for(var i=0;i<S.length;i++)if(M.hypot(S[i].x-x,S[i].y-y)<3.2)return S[i];var s={x:x,y:y,w:r()<.3?1+M.floor(r()*2):0,d:0};S.push(s);return s}
function ln(a,b){if(a==b||E.some(function(e){return e[0]==a&&e[1]==b||e[0]==b&&e[1]==a}))return;E.push([a,b]);a.d++;b.d++}
[].forEach.call(document.querySelectorAll("#kf *"),function(g){var k=[],cl=0,t=g.tagName,i;A=function(n){return+g.getAttribute(n)||0};
${rect}${circle}{var L=g.getTotalLength(),N=M.max(8,M.round(L*2)),p=[];for(i=0;i<=N;i++)p.push(g.getPointAtLength(i/N*L));cl=M.hypot(p[0].x-p[N].x,p[0].y-p[N].y)<.5;k.push(p[0]);
var W=M.max(2,M.round(N/24)),o=0;for(i=W;i<=N-W;i++){var u=M.abs(M.atan2(p[i+W].y-p[i].y,p[i+W].x-p[i].x)-M.atan2(p[i].y-p[i-W].y,p[i].x-p[i-W].x)),a=(i-o)/N*L;if(u>M.PI)u=2*M.PI-u;if(u>.6&&a>2.5||a>9){k.push(p[i]);o=i}}if(!cl)k.push(p[N])}
var s=k.map(function(p){return at(p.x,p.y)});for(i=1;i<s.length;i++)ln(s[i-1],s[i]);if(cl&&s.length>2)ln(s[s.length-1],s[0])});
function v(n){return n.toFixed(2)}var h="",z=["","",""];E.forEach(function(e){h+='<line x1='+v(e[0].x)+' y1='+v(e[0].y)+' x2='+v(e[1].x)+' y2='+v(e[1].y)+' />'});kl.innerHTML=h;
S.forEach(function(p){p.r=.55+M.min(3,p.d)*.17+r()*.25;var f=p.r*2.6;z[p.w]+='<circle cx='+v(p.x)+' cy='+v(p.y)+' r='+v(p.r)+' />'+(p.r>1.05?'<path class=fl d="M'+v(p.x-f)+" "+v(p.y)+"H"+v(p.x+f)+"M"+v(p.x)+" "+v(p.y-f)+"V"+v(p.y+f)+'"/>':"")});
k0.innerHTML=z[0];k1.innerHTML=z[1];k2.innerHTML=z[2]})();`;
};

function sky(icon: string) {
  const box = (id: string, k = '') => `<svg viewBox="-2 -2 36 36" id=${id}${k ? ` class="${k}"` : ''}></svg>`;
  return `<div class=k>${CARD_ICONS[icon].replace('<svg', '<svg id=kf class=kf')}${box('kl')}${box('k0', 'ks')}${box('k1', 'ks k1')}${box('k2', 'ks k2')}</div>`;
}

/**
 * The whole widget for one background. `icon` (iconOf) is the achievement's: the metals and the diamond wear it
 * in the corner, the night sky draws it as a constellation (the ratings' star stays in the corner, as in the app).
 */
export function cardWidgetHtml(look: ProfileLook, icon?: string): string {
  const l = LOOKS[look];
  if (look === 'diamond') icon ??= 'drop';
  const svgIcon = icon && TIERS.includes(look) ? CARD_ICONS[icon] : undefined;
  const constellation = svgIcon && look === 'volume' && icon !== 'star';
  const corner = svgIcon && !constellation ? `<div class="ic m">${icon === 'star' ? svgIcon.replace('<svg', '<svg class=st') : svgIcon}</div>` : l.icon ? `<div class=ic>${l.icon}</div>` : '';
  const css = l.css + (constellation ? SKY_CSS : corner && svgIcon ? CORNER_CSS : '');
  const bg = (l.bg ?? '') + (constellation ? sky(icon!) : '');
  const js = (l.js ?? '') + (constellation ? SKY_JS(icon!.length * 131 + icon!.charCodeAt(0) * 7, CARD_ICONS[icon!]) : '');
  return `<style>${BASE_CSS}${css}</style><div id=c class="c ${look}${l.dark ? ' lt' : ''}"><div class=bg>${bg}</div><div class=sh></div>${corner}<div class=b>`
    + `<div class=h><div class=av id=av></div><div class=nm><b id=n></b><span id=u></span></div></div><div class=t id=t></div><p class=a id=a></p>`
    + `<div class=bd id=bd></div><ul class=s id=s></ul><div class=br>BREWBOOK</div></div>${look === 'diamond' ? '<div id=no></div>' : ''}${l.after ?? ''}</div>`
    + `<script>${SCRIPT}${js}</script>`;
}

export const CARD_LOOKS = Object.keys(LOOKS) as ProfileLook[];

/* ---------- Telegram ---------- */

/**
 * Show the card in a chat: the first time for this background a new shared widget (sendWidget with is_shared),
 * after that the same widget again (sendSharedWidget), its data brought up to date first.
 * Returns the widget's id, or null with Telegram's reason.
 */
export async function sendProfileCard(token: string, chat: string, look: ProfileLook, icon: string | undefined, data: string, widgetId: string | null, name: string, link: string | undefined, lang: Lang)
  : Promise<{ id: string | null; error?: string }> {
  const caption = say(lang, `${name} — профиль в Brewbook`, `${name} — profile on Brewbook`);
  const reply_markup = link ? { inline_keyboard: [[{ text: say(lang, '👤 Открыть профиль', '👤 Open the profile'), url: link }]] } : undefined;
  if (widgetId) {
    await editProfileCard(token, widgetId, data);
    const r = await api(token, 'sendSharedWidget', { chat_id: Number(chat), widget_id: widgetId, caption, reply_markup });
    if (r.ok) return { id: widgetId };
    console.log('sendSharedWidget failed:', r.description); // the widget may be gone: make a new one
  }
  const r = await api(token, 'sendWidget', { chat_id: Number(chat), html: cardWidgetHtml(look, icon), public_data: data, is_shared: true, caption, reply_markup });
  if (!r.ok) console.log('sendWidget (profile) failed:', r.description);
  return r.ok && r.result?.widget?.id ? { id: String(r.result.widget.id) } : { id: null, error: r.description ?? 'no widget' };
}

/** every message showing this widget redraws with the new data */
export async function editProfileCard(token: string, widgetId: string, data: string) {
  const r = await api(token, 'editSharedWidgetData', { widget_id: widgetId, public_data: data, cache_time: 60 });
  if (!r.ok && !/not modified/i.test(r.description ?? '')) console.log('editSharedWidgetData failed:', r.description);
  return r.ok;
}
