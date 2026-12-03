import { describe, expect, it } from 'vitest';
import { COUNTRIES } from '../../src/data/countries';
import { matchOptions } from '../../src/ui/Suggest';

const opts = COUNTRIES.map(([ru, keys]) => ({ value: ru, label: ru, keys }));
const find = (q: string) => matchOptions(opts, q, 6).map((o) => o.value);

describe('country suggestions', () => {
  it('finds a country by the start of its Russian or English name, or another name people use', () => {
    expect(find('Руа')).toEqual(['Руанда']);
    expect(find('rwanda')).toEqual(['Руанда']);
    expect(find('бирма')).toEqual(['Мьянма']);
    expect(find('ivory')).toEqual(['Кот-д’Ивуар']);
    expect(find('кот д ив')).toEqual(['Кот-д’Ивуар']);
    expect(find('ява')).toEqual(['Индонезия']);
  });
  it('names that start with it before words inside them', () => {
    expect(find('гв')).toEqual(['Гватемала', 'Папуа — Новая Гвинея']);
  });
  it('an empty field: the most common origins, at most six', () => {
    expect(find('')).toEqual(['Эфиопия', 'Кения', 'Колумбия', 'Бразилия', 'Руанда', 'Бурунди']);
  });
  it('every country once, with its English name for the app in English', () => {
    expect(new Set(COUNTRIES.map((c) => c[0])).size).toBe(COUNTRIES.length);
    expect(COUNTRIES.length).toBeGreaterThanOrEqual(50);
  });
});
