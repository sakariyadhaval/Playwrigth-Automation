import { parseDateTime, parseNumber } from './formats';
import { isBlank, normalizeWhitespace } from './text';

export type SortDirection = 'ascending' | 'descending';
/** 'none' checks only that the header reports the sort, not the order of the values. */
export type SortKey = 'text' | 'number' | 'date' | 'datetime' | 'none';
/** 'low': blanks first when ascending and last when descending; 'high': the reverse; 'any': not checked. */
export type BlankOrder = 'low' | 'high' | 'any';

export interface SortViolation {
  /** Index of the value that breaks the order (its predecessor is index - 1). */
  index: number;
  previous: string;
  current: string;
  reason: string;
}

// Servers collate punctuation differently from both char-code and ICU order ("a@x" vs "a1@x", "Abdul, S" vs "Abdul-B"),
// so neighbouring text values count as ordered when either comparison accepts them.
const collator = new Intl.Collator('en', { sensitivity: 'base' });

export function sortValue(value: string, key: SortKey): string | number {
  switch (key) {
    case 'number':
      return parseNumber(value);
    case 'date':
    case 'datetime':
      return parseDateTime(value);
    default:
      return normalizeWhitespace(value).toLowerCase();
  }
}

/** True when `previous` may appear directly before `current` in the given direction. */
export function inOrder(previous: string | number, current: string | number, direction: SortDirection): boolean {
  const sign = direction === 'ascending' ? 1 : -1;
  if (typeof previous === 'number' || typeof current === 'number') return sign * (Number(current) - Number(previous)) >= 0;
  const ordinal = previous < current ? -1 : previous > current ? 1 : 0;
  return sign * ordinal <= 0 || sign * collator.compare(previous, current) <= 0;
}

/** Every adjacent pair that is out of order, including blanks on the wrong side and values that cannot be parsed. */
export function findSortViolations(
  values: string[],
  direction: SortDirection,
  key: SortKey,
  blankOrder: BlankOrder = 'low',
): SortViolation[] {
  if (key === 'none') return [];
  const violations: SortViolation[] = [];
  const blanksFirst = (blankOrder === 'low') === (direction === 'ascending');
  let lastValue: { index: number; raw: string; key: string | number } | undefined;

  values.forEach((raw, index) => {
    if (isBlank(raw)) {
      if (blankOrder !== 'any' && blanksFirst && lastValue) {
        violations.push({ index, previous: lastValue.raw, current: raw, reason: `blank value after a value (blanks should come first when ${direction})` });
      }
      return;
    }
    if (blankOrder !== 'any' && !blanksFirst && index > 0 && isBlank(values[index - 1])) {
      violations.push({ index, previous: values[index - 1], current: raw, reason: `value after a blank (blanks should come last when ${direction})` });
    }
    const current = sortValue(raw, key);
    if (typeof current === 'number' && Number.isNaN(current)) {
      violations.push({ index, previous: lastValue?.raw ?? '', current: raw, reason: `value cannot be read as a ${key}` });
      return;
    }
    if (lastValue && !inOrder(lastValue.key, current, direction)) {
      violations.push({ index, previous: lastValue.raw, current: raw, reason: `not in ${direction} ${key} order` });
    }
    lastValue = { index, raw, key: current };
  });
  return violations;
}
