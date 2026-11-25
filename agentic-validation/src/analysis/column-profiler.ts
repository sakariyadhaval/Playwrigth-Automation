import type { ColumnProfile, RowRecord, SemanticType } from '../core/types';
import { FORMATS, type FormatName } from '../utils/formats';
import { canonical, isBlank, normalizeWhitespace, valueShape } from '../utils/text';

/** A format is inferred when at least this share of the non-blank values match it. */
export const TYPE_CONFIDENCE_THRESHOLD = 0.8;
const MIN_VALUES_FOR_ENUM = 10;
const MAX_ENUM_VALUES = 15;

function mostCommon(values: string[]): { value: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
}

/** Infers what a column holds purely from its values. */
export function profileColumn(column: string, records: RowRecord[]): ColumnProfile {
  const all = records.map((r) => normalizeWhitespace(r.data[column]));
  const values = all.filter((v) => !isBlank(v));
  const total = all.length;
  const filled = values.length;
  const distinct = new Set(values.map(canonical)).size;
  const topValues = mostCommon(values);
  const shapes = mostCommon(values.map(valueShape));

  const formatShares: Partial<Record<FormatName, number>> = {};
  let bestFormat: FormatName | undefined;
  let bestShare = 0;
  for (const format of FORMATS) {
    if (!filled) break;
    const share = values.filter((v) => format.test(v)).length / filled;
    if (share > 0) formatShares[format.name] = share;
    if (share > bestShare) {
      bestShare = share;
      bestFormat = format.name;
    }
  }

  let inferredType: SemanticType = 'text';
  let typeConfidence = 1;
  const enumLimit = Math.max(2, Math.min(MAX_ENUM_VALUES, Math.ceil(filled * 0.2)));
  if (!filled) {
    inferredType = 'empty';
  } else if (bestFormat && bestShare >= TYPE_CONFIDENCE_THRESHOLD) {
    inferredType = bestFormat;
    typeConfidence = bestShare;
  } else if (filled >= MIN_VALUES_FOR_ENUM && distinct <= enumLimit) {
    inferredType = 'enum';
    typeConfidence = 1 - distinct / filled;
  }

  return {
    column,
    total,
    filled,
    blank: total - filled,
    fillRate: total ? filled / total : 0,
    distinct,
    distinctRatio: filled ? distinct / filled : 0,
    inferredType,
    typeConfidence,
    formatShares,
    dominantShape: shapes[0]?.value ?? '',
    dominantShapeShare: filled ? (shapes[0]?.count ?? 0) / filled : 0,
    topValues: topValues.slice(0, 10),
  };
}

export function profileColumns(columns: string[], records: RowRecord[]): Record<string, ColumnProfile> {
  return Object.fromEntries(columns.map((c) => [c, profileColumn(c, records)]));
}
