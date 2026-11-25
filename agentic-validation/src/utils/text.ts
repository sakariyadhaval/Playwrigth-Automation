import type { DataRow, RowRef } from '../core/types';

/** Collapses UI whitespace (including the narrow no-break spaces Angular puts in dates) and trims. */
export const normalizeWhitespace = (value: string | null | undefined): string =>
  (value ?? '').replace(/[\u00a0\u202f\u2007]/g, ' ').replace(/\s+/g, ' ').trim();

export const isBlank = (value: string | null | undefined): boolean => normalizeWhitespace(value) === '';

/** Comparable form used for duplicate detection: whitespace-normalized and case-insensitive. */
export const canonical = (value: string | null | undefined): string => normalizeWhitespace(value).toLowerCase();

/** Structural shape of a value: letter runs become "a", digits become "9" (e.g. "(555) 123-4567" -> "(999) 999-9999"). */
export const valueShape = (value: string): string =>
  normalizeWhitespace(value).replace(/\p{L}+/gu, 'a').replace(/\d/g, '9');

export const rowKey = (row: DataRow, columns: string[]): string => columns.map((c) => canonical(row[c])).join('\u241f');

export const formatRef = (ref: RowRef): string => `p${ref.page}:r${ref.row}`;

export function formatRefs(refs: RowRef[] | undefined, limit = 10): string {
  if (!refs?.length) return '';
  const shown = refs.slice(0, limit).map(formatRef).join(', ');
  return refs.length > limit ? `${shown} (+${refs.length - limit} more)` : shown;
}

export const preview = (value: string, max = 80): string => {
  const text = normalizeWhitespace(value);
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
};

export function groupBy<T>(items: Iterable<T>, key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const group = groups.get(k);
    if (group) group.push(item);
    else groups.set(k, [item]);
  }
  return groups;
}

export const percent = (ratio: number, digits = 1): string => `${(ratio * 100).toFixed(digits)}%`;

export const slugify = (value: string): string =>
  value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'table';
