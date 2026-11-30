import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { releaseMessage, releaseNotes } from '../../worker/src/release';

const LOG = `# Changelog

## Unreleased

### Fixed
- Not yet out.

## v2.0.1 — Small Fix (2026-12-01)

### Коротко
- Таймер больше не сбивается
- Новая кнопка <b>«Выйти»</b>

### In short
- The timer keeps time

### Fixed
- The timer kept time badly. Long story.

## v2.0.0 — Big One (2026-11-30)

### Added
- **Live cards** in the chat. Many more words here.
- English: the app speaks it. More.

### Fixed
- A crash on start: it no longer happens.
`;

describe('release notes for testers', () => {
  it('takes the short notes in the person\'s language when the version has them', () => {
    const ru = releaseNotes(LOG, '2.0.1', 'ru')!;
    expect(ru.title).toBe('v2.0.1 — Small Fix');
    expect(ru.items).toEqual(['Таймер больше не сбивается', 'Новая кнопка <b>«Выйти»</b>']);
    expect(releaseNotes(LOG, '2.0.1', 'en')!.items).toEqual(['The timer keeps time']);
  });

  it('without them: the first sentence of each entry, marked by its kind', () => {
    const n = releaseNotes(LOG, '2.0.0', 'ru')!;
    expect(n.items).toEqual(['✨ Live cards in the chat', '✨ English: the app speaks it', '🐞 A crash on start: it no longer happens']);
  });

  it('knows nothing of a version that is not in the changelog', () => {
    expect(releaseNotes(LOG, '9.9.9', 'ru')).toBeNull();
  });

  it('writes a message Telegram takes: escaped, within 4096 characters, however long the version', () => {
    const m = releaseMessage(releaseNotes(LOG, '2.0.1', 'ru')!, 'ru');
    expect(m).toContain('&lt;b&gt;«Выйти»&lt;/b&gt;');
    expect(m).toContain('Вышла новая версия Brewbook');
    const long = { version: '1', title: 'v1', items: Array.from({ length: 200 }, (_, i) => `Изменение номер ${i} `.repeat(5)) };
    const lm = releaseMessage(long, 'ru');
    expect(lm.length).toBeLessThan(4096);
    expect(lm).toMatch(/…и ещё \d+/);
  });

  it('reads the real changelog: every released version has notes', () => {
    const log = readFileSync('CHANGELOG.md', 'utf8');
    for (const v of [...log.matchAll(/^## v(\d+\.\d+\.\d+)/gm)].map((m) => m[1]).slice(0, 5)) {
      const n = releaseNotes(log, v, 'ru');
      expect(n?.items.length, v).toBeGreaterThan(0);
      expect(releaseMessage(n!, 'ru').length, v).toBeLessThan(4096);
    }
  });
});
