import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { CARD_LOOKS, cardWidgetData, cardWidgetHtml, iconOf, lookOf } from '../../worker/src/cardwidget';
import { CARD_ICONS } from '../../worker/src/cardicons';
import { cardIconsSource } from '../../scripts/card-icons';

const TIERS = ['bronze', 'silver', 'gold', 'volume', 'diamond'] as const;

describe('the profile card as a widget', () => {
  it('every background fits Telegram: 32 KB of HTML, 4 KB compressed', () => {
    expect(CARD_LOOKS.length).toBe(21);
    for (const l of CARD_LOOKS) {
      const h = cardWidgetHtml(l);
      expect(Buffer.byteLength(h), l).toBeLessThan(32768);
      expect(deflateSync(Buffer.from(h), { level: 9 }).length, l).toBeLessThan(4096);
      expect(h.includes('\u0000')).toBe(false);
    }
  });

  it('a metal, the diamond and the night sky fit with every icon they can carry', () => {
    for (const l of TIERS) for (const i of Object.keys(CARD_ICONS)) {
      const h = cardWidgetHtml(l, i);
      expect(deflateSync(Buffer.from(h), { level: 9 }).length, `${l} ${i}`).toBeLessThan(4096);
      expect(h, `${l} ${i}`).toContain(l === 'volume' && i !== 'star' ? 'id=kf' : 'class="ic m"');
    }
  });

  it('carries the app\'s own icons (regenerate: node scripts/gen-card-icons.mjs)', () => {
    expect(readFileSync('worker/src/cardicons.ts', 'utf8')).toBe(cardIconsSource());
  });

  it('uses only what the widget sandbox draws: no 3D, blend modes, masks, outside fonts or files', () => {
    for (const l of CARD_LOOKS) {
      const h = cardWidgetHtml(l);
      expect(h, l).not.toMatch(/perspective|translateZ|rotate[XY3]|preserve-3d|mix-blend-mode|mask|clip-path|@font-face|url\(['"]?http|color-mix|oklch|\dvh\b|<img|src=/);
    }
  });

  it('writes what people typed as text, never as markup', () => {
    const h = cardWidgetHtml('paper');
    expect(h).toContain('textContent');
    expect(h).not.toMatch(/D\.[nuat]\b[^;]*innerHTML|innerHTML\s*=\s*D/);
  });

  it('keeps its data within 1 KB: the setup, then the about, then badges give way; the name stays', () => {
    const long = 'Очень длинный текст о себе '.repeat(20);
    const d = cardWidgetData({ n: 'Анастасия Кофеманова-Пуроверова', u: 'anya', t: 'Хранитель маяка', a: long,
      b: [['1 000 литров кофе', 'Бриллиант', 'd'], ['V60 · 1 000 заварок', 'Объёмный', 'v'], ['Чемпионат России по бреве', '1 место · 2025', 'o']],
      s: Array.from({ length: 6 }, (_, i) => ['Кофемолка', `Очень длинное название кофемолки ${i}`] as [string, string]), l: 'https://t.me/bot/app?startapp=pabc' });
    expect(new TextEncoder().encode(d).length).toBeLessThanOrEqual(1024);
    const j = JSON.parse(d);
    expect(j.n).toBe('Анастасия Кофеманова-Пуроверова');
    expect(j.b.length).toBe(3);
    expect(j.l).toBe('https://t.me/bot/app?startapp=pabc');
  });

  it('cleans what it is given: a strange link or kind is dropped', () => {
    const j = JSON.parse(cardWidgetData({ n: 'A', u: 'a b<c', b: [['x', 'y', 'zz']], l: 'javascript:alert(1)' }));
    expect(j.u).toBe('abc');
    expect(j.b[0][2]).toBe('o');
    expect(j.l).toBeUndefined();
  });

  it('takes the background from the verified card; the glass of coffee is not a widget', () => {
    expect(lookOf({ theme: { base: 'berry' } })).toBe('berry');
    expect(lookOf({ theme: { base: 'nonsense' } })).toBe('paper');
    expect(lookOf({ theme: { special: 'lighthouse' } })).toBe('lighthouse');
    expect(lookOf({ theme: { rare: 'japan' } })).toBe('japan');
    expect(lookOf({ theme: { ach: 'method:v60' }, earned: { 'method:v60': { tier: 'volume' } } })).toBe('volume');
    expect(lookOf({ theme: { ach: 'liters' }, earned: { liters: { tier: 'diamond' } } })).toBe('diamond');
    expect(lookOf({ theme: { ach: 'liters' }, earned: { liters: { tier: 'gold' } } })).toBeNull();
    expect(lookOf({ theme: { ach: 'liters' } })).toBe('paper');
  });

  it('gives an achievement card its icon: the method\'s, the star for ratings, the drop for liters', () => {
    expect(iconOf({ theme: { ach: 'method:v60' } }, 'gold')).toBe('v60');
    expect(iconOf({ theme: { ach: 'method:drip' } }, 'volume')).toBe('dripbag');
    expect(iconOf({ theme: { ach: 'ratings' } }, 'silver')).toBe('star');
    expect(iconOf({ theme: { ach: 'liters' } }, 'diamond')).toBe('drop');
    expect(iconOf({ theme: { ach: 'method:nonsense' } }, 'gold')).toBeUndefined();
    expect(iconOf({ theme: { ach: 'method:v60' } }, 'paper')).toBeUndefined();
    expect(iconOf({ theme: { base: 'berry' } }, 'berry')).toBeUndefined();
  });
});
