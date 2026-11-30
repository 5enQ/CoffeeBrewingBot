/**
 * The app's picture backgrounds (src/ui/sceneSvg.ts) made fit for a Telegram widget: the same drawings, still.
 *
 * Nothing in the picture is redrawn; what goes is what a widget cannot have or does not need: comments, animations,
 * long ids, quotes, extra digits. The lighthouse also loses what widgets do not draw — its mask, blur filters and
 * clipping — so its stripes are cut by hand and the glints on the water are drawn by a few lines of the card's script.
 */
import { EUGENIOIDES_SVG, JAPAN_SVG, LIBERICA_SVG, LIGHTHOUSE_SVG } from '../../src/ui/sceneSvg.ts';

export type SceneLook = 'japan' | 'eugenioides' | 'liberica' | 'lighthouse';

/** smaller markup for the same picture */
export function svgMin(s: string): string {
  s = s.replace(/<!--[\s\S]*?-->/g, '').replace(/\s*style="[^"]*animation[^"]*"/g, '').replace(/\s*class="[^"]*"/g, '');
  // the app's own ids (all end in __U); one the card's script looks for (id="cr") stays
  const ids = [...new Set([...s.matchAll(/id="([^"]+__U)"/g)].map((m) => m[1]))];
  ids.forEach((id, i) => {
    const n = 'g' + i.toString(36); // short, and never one of the card's own ids (c, n, t, s…)
    s = s.split(`"${id}"`).join(`"${n}"`).split(`#${id})`).join(`#${n})`);
  });
  s = s.replace(/-?\d*\.\d+/g, (m) => String(+(+m).toFixed(1)).replace(/^(-?)0\./, '$1.'));
  s = s.replace(/ (x1|y1)="0"/g, '').replace(/="([\w#.%-]+)"/g, '=$1');
  // an unquoted value right before "/>" would take the slash in (#fbe9e1/ is no color): a space keeps them apart
  s = s.replace(/\s+/g, ' ').replace(/> </g, '><').replace(/\s*\/>/g, '/>').replace(/([^"\s])\/>/g, '$1 />');
  // inside path data only: no space before a command letter
  return s.replace(/ d="([^"]*)"/g, (_m, d: string) => ` d="${d.replace(/ ([MLCQHVZAmlcqhvza])/g, '$1')}"`).trim();
}

/** the tower's red stripes, cut to its sides (the app clips them; widgets cannot) */
function stripes() {
  const x = (y: number) => (y - 84) * 6 / 110;
  return [96, 124, 152, 180].map((a) => {
    const b = a + 14, f = (v: number) => +v.toFixed(1);
    return `<path d="M${f(276 - x(a))} ${a}H${f(292 + x(a))}L${f(292 + x(b))} ${b}H${f(276 - x(b))}Z"/>`;
  }).join('');
}

function lighthouse(): string {
  return LIGHTHOUSE_SVG
    .replace(/<!--[\s\S]*?-->/g, '')
    // the glare when the beam looks at us: a blend mode, and invisible at rest
    .replace(/<defs>\s*<radialGradient id="lh-bloom__U">[\s\S]*?<\/defs>/, '').replace(/<g style="animation: bg-glare[\s\S]*?<\/g>/, '')
    // the soft patch of light at the foot: a mask and a blur
    .replace(/<radialGradient id="lh-footfade__U"[\s\S]*?<\/radialGradient>/, '').replace(/<mask[\s\S]*?<\/mask>/, '')
    .replace(/<g clip-path="url\(#lh-below__U\)"[\s\S]*?<\/path><\/g>/, '')
    .replace(/<defs><clipPath id="lh-below__U">[\s\S]*?<\/defs>/, '')
    .replace(/<filter[\s\S]*?<\/filter>/g, '').replace(/ filter="url\(#[^"]+\)"/g, '')
    .replace(/<clipPath id="lh-tower__U">[\s\S]*?<\/clipPath>/, '')
    .replace(/<g clip-path="url\(#lh-tower__U\)" fill="#c8352b">[\s\S]*?<\/g>/, `<g fill="#c8352b">${stripes()}</g>`)
    .replace(/<g mask="url\(#lh-footmask__U\)"><g id="lh-water__U"[^>]*>__WATER__<\/g><\/g>/, '<g id="cr" fill="#ffe7a8"></g>')
    // the foam that shimmers on the rocks: barely there when still, and the lighthouse is the tightest fit
    .replace(/<g fill="none" stroke="#c9d6f2"[\s\S]*?<\/g>/, '')
    .replace(/__BEAMOP__|__BEAMSCALE__/g, '');
}

const SRC: Record<SceneLook, () => string> = { japan: () => JAPAN_SVG, eugenioides: () => EUGENIOIDES_SVG, liberica: () => LIBERICA_SVG, lighthouse };

/** the scene as the widget's background: the app's viewBox, filling the card like in the app */
export function widgetScene(id: SceneLook): string {
  return `<svg viewBox="0 0 360 224" preserveAspectRatio="xMidYMid slice">${svgMin(SRC[id]())}</svg>`;
}

/**
 * The glints on the sea, still: the crests under the beam (it points left, out to sea) catch the light,
 * nearer the horizon they are thin and many, nearer the shore longer and fewer — as in the app's traced water.
 */
export const LIGHTHOUSE_JS = `var g=document.getElementById("cr"),q=5,h="";function r(){q=q*16807%2147483647;return q/2147483647}
for(var i=0;i<90;i++){var y=141+Math.pow(r(),1.6)*60,x=r()*250,w=2+(y-138)/7,o=Math.max(.08,.75-Math.abs(x-150+(y-140)*1.6)/130);h+='<rect x="'+x.toFixed(0)+'" y="'+y.toFixed(1)+'" width="'+w.toFixed(0)+'" height=".9" opacity="'+o.toFixed(2)+'"/>'}g.innerHTML=h;`;
