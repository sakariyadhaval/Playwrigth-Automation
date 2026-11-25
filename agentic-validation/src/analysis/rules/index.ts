import type { ValidationRule } from '../../core/types';
import { duplicateRowsRule } from './duplicate-rows.rule';
import { formatRule } from './format.rule';
import { missingFieldsRule } from './missing-fields.rule';
import { paginationRule } from './pagination.rule';
import { sortingRule } from './sorting.rule';
import { statusValuesRule } from './status-values.rule';

export { duplicateRowsRule, formatRule, missingFieldsRule, paginationRule, sortingRule, statusValuesRule };
export { sortKeyFor } from './sorting.rule';

export const defaultRules: readonly ValidationRule[] = [
  duplicateRowsRule,
  missingFieldsRule,
  formatRule,
  statusValuesRule,
  sortingRule,
  paginationRule,
];
