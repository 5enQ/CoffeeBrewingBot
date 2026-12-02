import { describe, expect, it } from 'vitest';
import { advise, checkRules, factsOf, holds, readInput, type Rules } from '../../worker/src/advice';
import { patronTier, readPayload } from '../../worker/src/pay';

// made-up rules for the engine's tests — the real ones live in the private repository
const RULES: Rules = {
  limit: 2,
  rules: [
    { id: 'sour-fast', topic: 'grind', weight: 10, when: { all: [{ fact: 'taste.acidity', gte: 4 }, { fact: 'time', lt: 150 }] },
      say: { ru: 'Кислит при {time} с — мельче', en: 'Sour at {time} s — finer' }, why: { ru: 'Недоэкстракция' } },
    { id: 'sour-any', topic: 'grind', weight: 5, when: { fact: 'taste.acidity', gte: 4 }, say: { ru: 'Кислит — мельче' } },
    { id: 'cool', topic: 'temp', weight: 7, when: { any: [{ fact: 'temp', lt: 90 }, { fact: 'descriptors', has: 'плоский' }] }, say: { ru: 'Горячее: {temp} мало' } },
    { id: 'ratio', topic: 'ratio', weight: 3, when: { fact: 'ratio', between: [10, 14] }, say: { ru: 'Крепко: 1:{ratio}' } },
    { id: 'best', topic: 'history', weight: 20, when: { all: [{ fact: 'bestDelta.rating', gte: 2 }, { fact: 'bestDelta.temp', gt: 0 }] }, say: { ru: 'В лучший раз было на {bestDelta.temp}° горячее' } },
    { id: 'natural', weight: 1, when: { not: { fact: 'bean.process', in: ['washed'] } }, say: { en: 'Only English' } },
  ],
};

const BREW = { id: 'b1', method: 'v60', rating: 2, taste: { acidity: 5, sweetness: 2, bitterness: 1, body: 2 }, descriptors: ['плоский'],
  dose: 15, water: 180, temp: 88, time: 120, bean: { process: 'washed' } };

describe('advice by rules', () => {
  it('reads only what it knows from the app: numbers in range, short strings', () => {
    expect(readInput({ ...BREW, id: 'bad id!' })).toBeNull();
    expect(readInput({ ...BREW, dose: -1 })).toBeNull();
    const r = readInput({ ...BREW, notes: 'secret', bean: { process: 'x'.repeat(500) }, history: Array(50).fill({ rating: 9 }) })!;
    expect('notes' in r).toBe(false);
    expect(r.bean!.process!.length).toBe(60);
    expect(r.history!.length).toBe(20);
    expect(r.history![0].rating).toBe(0); // out of range — dropped to 0
  });

  it('works out the facts: ratio, the best brew of the bean and how far from it', () => {
    const f = factsOf(readInput({ ...BREW, history: [{ date: 1, rating: 5, ratio: 15, temp: 94, time: 180 }, { date: 2, rating: 1, ratio: 12, temp: 80, time: 90 }] })!);
    expect(f.ratio).toBe(12);
    expect(f.bestDelta).toMatchObject({ rating: 3, temp: 6, time: 60, ratio: 3 });
  });

  it('conditions: all, any, not, comparisons, lists', () => {
    const f = factsOf(readInput(BREW)!);
    expect(holds({ fact: 'taste.acidity', gte: 5 }, f)).toBe(true);
    expect(holds({ fact: 'method', in: ['chemex'] }, f)).toBe(false);
    expect(holds({ fact: 'descriptors', has: 'плоский' }, f)).toBe(true);
    expect(holds({ fact: 'tds', exists: false }, f)).toBe(true);
    expect(holds({ fact: 'tds', gt: 1 }, f)).toBe(false); // missing numbers never pass a comparison
    expect(holds({ not: { any: [{ fact: 'temp', gt: 95 }, { fact: 'rating', eq: 5 }] } }, f)).toBe(true);
  });

  it('the strongest advice first, one per topic, at most the limit, in the person\'s language', () => {
    const a = advise(RULES, readInput(BREW)!, 'ru');
    expect(a.map((x) => x.id)).toEqual(['sour-fast', 'cool']);
    expect(a[0]).toEqual({ id: 'sour-fast', topic: 'grind', text: 'Кислит при 120 с — мельче', why: 'Недоэкстракция' });
    expect(advise(RULES, readInput(BREW)!, 'en')[0].text).toBe('Sour at 120 s — finer');
    // a past brew of the bean that was much better and hotter wins
    const h = advise(RULES, readInput({ ...BREW, history: [{ date: 1, rating: 5, ratio: 15, temp: 94, time: 180 }] })!, 'ru');
    expect(h[0].text).toBe('В лучший раз было на 6° горячее');
  });

  it('nothing to advise on a good brew', () => {
    expect(advise(RULES, readInput({ ...BREW, rating: 5, taste: { acidity: 3, sweetness: 4, bitterness: 2, body: 3 }, descriptors: [], temp: 94, water: 240 })!, 'ru')).toEqual([]);
  });

  it('a broken rules file is refused, with the reason', () => {
    expect(checkRules({ rules: [{ id: 'a', when: { fact: 'x', gte: 1 }, say: { ru: 'ok' } }] }).ok).toBe(true);
    expect(checkRules({ rules: [{ id: 'a', when: { fact: 'x', gte: 1 }, say: { ru: 'ok' } }, { id: 'a', when: { fact: 'y' }, say: { ru: 'ok' } }] })).toEqual({ ok: false, error: 'rule a: id twice' });
    expect(checkRules({ rules: [{ id: 'b', when: { fact: 'x', bigger: 1 }, say: { ru: 'ok' } }] })).toEqual({ ok: false, error: 'rule b: unknown «bigger»' });
    expect(checkRules({ rules: [{ id: 'c', when: { all: [{ fact: 'x' }, { nope: 1 }] }, say: { ru: 'ok' } }] })).toEqual({ ok: false, error: 'rule c.1: no fact' });
    expect(checkRules({ rules: [{ id: 'd', when: { fact: 'x' }, say: {} }] }).ok).toBe(false);
    expect(checkRules({}).ok).toBe(false);
  });
});

describe('payments', () => {
  it('reads what an invoice was for', () => {
    expect(readPayload('sub:acc123')).toEqual({ kind: 'sub', account: 'acc123' });
    expect(readPayload('sup:acc123:500')).toEqual({ kind: 'sup', account: 'acc123', amount: 500 });
    expect(readPayload('sup:acc123:0')).toBeNull();
    expect(readPayload('sup:acc123:10001')).toBeNull();
    expect(readPayload('sub:acc123:5')).toBeNull();
    expect(readPayload('gift:acc123')).toBeNull();
  });

  it('the patron badge by a single payment', () => {
    expect([1, 499, 500, 999, 1000, 2999, 3000, 9999, 10000].map(patronTier)).toEqual([null, null, 'bronze', 'bronze', 'silver', 'silver', 'gold', 'gold', 'diamond']);
  });
});
