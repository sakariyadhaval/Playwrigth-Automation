import { normalizeWhitespace } from './text';

export type FormatName = 'email' | 'phone' | 'date' | 'datetime' | 'boolean' | 'integer' | 'decimal' | 'person-name';

export interface FormatDefinition {
  name: FormatName;
  description: string;
  test(value: string): boolean;
}

const isCalendarDate = (year: number, month: number, day: number) => {
  const d = new Date(year, month - 1, day);
  return d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day;
};

const fullYear = (year: string) => (year.length === 2 ? 2000 + Number(year) : Number(year));

const US_DATE = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const US_DATETIME = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AP]M)$/i;
const ISO_DATETIME = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;

/** Epoch milliseconds for US (M/D/YY[YY]) or ISO dates and date-times; NaN when the value is not a real date. */
export function parseDateTime(raw: string): number {
  const value = normalizeWhitespace(raw);
  let m = value.match(US_DATETIME);
  if (m) {
    const [year, month, day, hour, minute, second] = [fullYear(m[3]), +m[1], +m[2], +m[4], +m[5], +(m[6] ?? 0)];
    if (!isCalendarDate(year, month, day) || hour < 1 || hour > 12 || minute > 59 || second > 59) return Number.NaN;
    const hour24 = (hour % 12) + (m[7].toUpperCase() === 'PM' ? 12 : 0);
    return new Date(year, month - 1, day, hour24, minute, second).getTime();
  }
  m = value.match(ISO_DATETIME);
  if (m) {
    const [year, month, day, hour, minute, second] = [+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] ?? 0)];
    if (!isCalendarDate(year, month, day) || hour > 23 || minute > 59 || second > 59) return Number.NaN;
    return new Date(year, month - 1, day, hour, minute, second).getTime();
  }
  m = value.match(US_DATE);
  if (m) {
    const [year, month, day] = [fullYear(m[3]), +m[1], +m[2]];
    return isCalendarDate(year, month, day) ? new Date(year, month - 1, day).getTime() : Number.NaN;
  }
  m = value.match(ISO_DATE);
  if (m) {
    const [year, month, day] = [+m[1], +m[2], +m[3]];
    return isCalendarDate(year, month, day) ? new Date(year, month - 1, day).getTime() : Number.NaN;
  }
  return Number.NaN;
}

export const parseNumber = (raw: string): number => {
  const value = normalizeWhitespace(raw).replace(/[,$%]/g, '');
  return value === '' || !/^[-+]?\d*\.?\d+(e[-+]?\d+)?$/i.test(value) ? Number.NaN : Number(value);
};

/** Ordered by inference priority: on equal match share, the earlier (more specific) format wins. */
export const FORMATS: readonly FormatDefinition[] = [
  {
    name: 'email',
    description: 'name@domain.tld',
    test: (v) => /^[^\s@,;]+@[^\s@,;]+\.[A-Za-z]{2,}$/.test(normalizeWhitespace(v)),
  },
  {
    name: 'datetime',
    description: 'M/D/YY, h:mm AM/PM or ISO date-time',
    test: (v) => {
      const value = normalizeWhitespace(v);
      return (US_DATETIME.test(value) || ISO_DATETIME.test(value)) && !Number.isNaN(parseDateTime(value));
    },
  },
  {
    name: 'date',
    description: 'M/D/YY[YY] or YYYY-MM-DD',
    test: (v) => {
      const value = normalizeWhitespace(v);
      return (US_DATE.test(value) || ISO_DATE.test(value)) && !Number.isNaN(parseDateTime(value));
    },
  },
  {
    name: 'phone',
    description: '10-digit US phone number, optional extension',
    test: (v) => {
      const value = normalizeWhitespace(v);
      const [main, extension] = value.split(/\s*(?:x|ext\.?|extension)\s*/i);
      if (!/^[\d\s().+-]+$/.test(main) || (extension !== undefined && !/^\d{1,6}$/.test(extension))) return false;
      const digits = main.replace(/\D/g, '');
      return digits.length === 10 || (digits.length === 11 && digits.startsWith('1'));
    },
  },
  {
    name: 'boolean',
    description: 'Yes/No or True/False',
    test: (v) => /^(yes|no|true|false|y|n)$/i.test(normalizeWhitespace(v)),
  },
  {
    name: 'integer',
    description: 'whole number',
    test: (v) => /^[-+]?\d{1,3}(,?\d{3})*$/.test(normalizeWhitespace(v)),
  },
  {
    name: 'decimal',
    description: 'number',
    test: (v) => !Number.isNaN(parseNumber(v)),
  },
  {
    name: 'person-name',
    description: '"Last, First"',
    test: (v) => /^[\p{L}][\p{L}'’ .-]*,\s*[\p{L}][\p{L}'’ .()-]*$/u.test(normalizeWhitespace(v)),
  },
];

export const formatByName = (name: FormatName): FormatDefinition => {
  const format = FORMATS.find((f) => f.name === name);
  if (!format) throw new Error(`Unknown format '${name}'`);
  return format;
};

export const isFormatName = (value: string): value is FormatName => FORMATS.some((f) => f.name === value);
