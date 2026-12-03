/**
 * Suggestions under a text field, drawn by the app — the browser's own (<datalist>) look different or barely show
 * in Telegram's web views on Android and iPhone. The field stays free text; a suggestion is a shortcut.
 *
 * useSuggest gives the input its combobox props and the list to place right after the field (in the flow, so a card
 * that clips its corners does not clip the list). Arrows move, Enter picks, Escape closes; a tap picks.
 */
import { useId, useMemo, useState, type InputHTMLAttributes, type KeyboardEvent } from 'react';
import { COUNTRIES } from '../data/countries';
import { trValue } from '../i18n';
import { platform } from '../platform';
import { Field } from './kit';

export interface SuggestOption {
  /** what is stored when picked */
  value: string;
  /** what is shown */
  label: string;
  /** other names it is found by */
  keys?: string[];
}

const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е').replace(/[’'`\-—–.,()]/g, ' ').replace(/\s+/g, ' ').trim();

/** the options that fit what is typed: names that start with it first, then words that start with it */
export function matchOptions(options: SuggestOption[], query: string, max: number): SuggestOption[] {
  const q = norm(query);
  if (!q) return options.slice(0, max);
  const scored: [number, number, SuggestOption][] = [];
  options.forEach((o, i) => {
    const names = [o.label, o.value, ...(o.keys ?? [])].map(norm);
    const score = names.some((n) => n.startsWith(q)) ? 0 : names.some((n) => n.split(' ').some((w) => w.startsWith(q))) ? 1 : -1;
    if (score >= 0) scored.push([score, i, o]);
  });
  return scored.sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, max).map((x) => x[2]);
}

export function useSuggest({ value, options, onPick, max = 6, label }: {
  /** the text in the field now */
  value: string;
  options: SuggestOption[];
  onPick: (value: string) => void;
  max?: number;
  /** the list's accessible name */
  label: string;
}) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const items = useMemo(() => matchOptions(options, value, max), [options, value, max]);
  // nothing to suggest once the field holds exactly one of them
  const exact = items.length === 1 && norm(items[0].label) === norm(value);
  const shown = open && items.length > 0 && !exact;

  const pick = (o: SuggestOption) => { platform.haptic('select'); onPick(o.value); setOpen(false); setActive(-1); };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!shown) { setOpen(true); setActive(0); return; }
      setActive((a) => (e.key === 'ArrowDown' ? (a + 1) % items.length : (a - 1 + items.length) % items.length));
    } else if (e.key === 'Enter' && shown && active >= 0) { e.preventDefault(); pick(items[active]); }
    else if (e.key === 'Escape' && shown) { e.preventDefault(); e.stopPropagation(); setOpen(false); setActive(-1); }
  };

  const inputProps = {
    role: 'combobox' as const,
    'aria-autocomplete': 'list' as const,
    'aria-expanded': shown,
    'aria-controls': listId,
    'aria-activedescendant': shown && active >= 0 ? `${listId}-${active}` : undefined,
    autoComplete: 'off',
    onFocus: () => setOpen(true),
    onBlur: () => { setOpen(false); setActive(-1); },
    onKeyDown,
    onInput: () => { setOpen(true); setActive(-1); },
  };

  const list = shown ? (
    <ul className="suggest" id={listId} role="listbox" aria-label={label}>
      {items.map((o, i) => (
        <li key={o.value} id={`${listId}-${i}`} role="option" aria-selected={i === active} className={i === active ? 'on' : undefined}
          // keep the focus in the field: the tap picks, the keyboard stays up
          onPointerDown={(e) => e.preventDefault()} onClick={() => pick(o)}>{o.label}</li>
      ))}
    </ul>
  ) : null;

  return { inputProps, list };
}

/** a bare input with suggestions (rows of the blend and the drip box); the list follows it */
export function SuggestInput({ value, onChange, options, listLabel, ...rest }: {
  value: string; onChange: (v: string) => void; options: SuggestOption[]; listLabel: string;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const s = useSuggest({ value, options, onPick: onChange, label: listLabel });
  return <>
    <input {...rest} value={value} onChange={(e) => onChange(e.target.value)} {...s.inputProps} />
    {s.list}
  </>;
}

/** a labelled field with suggestions (kit Field); the list is the next row of the card */
export function SuggestField({ value, onChange, options, listLabel, label, id, ...rest }: {
  value: string; onChange: (v: string) => void; options: SuggestOption[]; listLabel: string; label: string; id: string;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'id'>) {
  const s = useSuggest({ value, options, onPick: onChange, label: listLabel });
  return <>
    <Field label={label} id={id} {...rest} value={value} onChange={(e) => onChange(e.target.value)} {...s.inputProps} />
    {s.list}
  </>;
}

/** the countries as suggestions: shown in the current language, stored in Russian, found by any of their names */
export const countryOptions = (): SuggestOption[] => COUNTRIES.map(([ru, keys]) => ({ value: ru, label: trValue(ru), keys: [ru, ...keys] }));
