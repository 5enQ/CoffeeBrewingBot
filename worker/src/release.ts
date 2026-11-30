/**
 * What the bot tells testers when a new version comes out: the version's title and what changed, from CHANGELOG.md.
 *
 * A version may carry short notes for people, in Russian and English, under its heading:
 *   ### Коротко        — bullets for testers who use the app in Russian
 *   ### In short       — the same in English
 * Without them the bot takes the first sentence of each entry of Added / Changed / Fixed.
 */
import { say, type Lang } from './lang.ts';

export interface Notes { version: string; title: string; items: string[] }

const GROUPS: [RegExp, string][] = [[/^added/i, '✨'], [/^changed/i, '🔧'], [/^fixed/i, '🐞']];

/** the first sentence of a CHANGELOG entry, without its markdown */
function first(entry: string): string {
  const plain = entry.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim();
  const m = plain.match(/^(.+?[.!?])(\s|$)/);
  const s = (m ? m[1] : plain).replace(/[.:]$/, '');
  return s.length > 220 ? s.slice(0, 217).trimEnd() + '…' : s;
}

export function releaseNotes(changelog: string, version: string, lang: Lang): Notes | null {
  const lines = changelog.split('\n');
  const start = lines.findIndex((l) => l.startsWith(`## v${version} `) || l.trim() === `## v${version}`);
  if (start < 0) return null;
  const end = lines.findIndex((l, i) => i > start && l.startsWith('## '));
  const body = lines.slice(start + 1, end < 0 ? undefined : end);
  const title = lines[start].replace(/^##\s*/, '').replace(/\s*\(\d{4}-\d{2}-\d{2}\)\s*$/, '');
  // sections: their heading and their bullets (an entry may run over several lines)
  const sections: { head: string; items: string[] }[] = [];
  for (const l of body) {
    if (l.startsWith('### ')) sections.push({ head: l.slice(4).trim(), items: [] });
    else if (/^- /.test(l) && sections.length) sections[sections.length - 1].items.push(l.slice(2));
    else if (/^\s+\S/.test(l) && sections.at(-1)?.items.length) sections[sections.length - 1].items.push(sections.at(-1)!.items.pop() + ' ' + l.trim());
  }
  const short = sections.find((s) => (lang === 'en' ? /^in short$/i : /^коротко$/i).test(s.head))
    ?? sections.find((s) => /^(коротко|in short)$/i.test(s.head));
  if (short) return { version, title, items: short.items.map((x) => x.trim()) };
  const items = sections.flatMap((s) => {
    const g = GROUPS.find(([re]) => re.test(s.head));
    return g ? s.items.map((x) => `${g[1]} ${first(x)}`) : [];
  });
  return { version, title, items };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** the bot's message (HTML), within Telegram's 4096 characters */
export function releaseMessage(n: Notes, lang: Lang): string {
  const head = `🆕 <b>${esc(say(lang, 'Вышла новая версия Brewbook', 'A new version of Brewbook is out'))}</b>\n<b>${esc(n.title)}</b>`;
  const foot = `\n\n<i>${esc(say(lang, 'Это сообщение приходит тестировщикам Brewbook. Отключить — кнопкой ниже или в панели тестировщика.',
    'Testers of Brewbook get this message. Turn it off with the button below or in the tester\'s panel.'))}</i>`;
  let list = '';
  let shown = 0;
  for (const it of n.items) {
    const line = `\n${/^\p{Extended_Pictographic}/u.test(it) ? '' : '• '}${esc(it)}`;
    if (head.length + list.length + line.length + foot.length > 3800) break;
    list += line; shown++;
  }
  const more = n.items.length - shown;
  if (more > 0) list += `\n${esc(say(lang, `…и ещё ${more}`, `…and ${more} more`))}`;
  return head + (list ? `\n${list}` : '') + foot;
}
