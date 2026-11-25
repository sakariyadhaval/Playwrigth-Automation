import type { TableSchema } from '../src/core/types';

export const CUSTOMER_TYPES = ['Healthcare Operations', 'SDP Operations', 'Other', 'Internal', 'Research'];

/**
 * What is known about the Manage Customers table. Anything not declared here (e.g. the values of Is Contractor,
 * the Phone and AD Account patterns) is inferred by the agent from the data itself.
 */
export const manageCustomersSchema: TableSchema = {
  name: 'Manage Customers',
  columns: {
    // Name format is left to inference: test accounts (e.g. "Test3, VHACDWBaseCamp") deviate and are reported as warnings.
    'Customer Name': { required: true, sortKey: 'text' },
    'Email Address': { required: true, format: 'email', unique: true },
    'AD Account': { required: true, unique: true },
    // Customers that had several types (e.g. deleted ones) list them together in one cell.
    'Customer Type': { required: true, allowedValues: CUSTOMER_TYPES, multiValueSeparator: /\s*[,;\n]\s*/ },
    'Is Contractor': { status: true, sortKey: 'none' },
    Phone: {},
    'Auth Expiration Date': { format: 'datetime', sortKey: 'datetime' },
  },
  defaultSort: { column: 'Customer Name', direction: 'ascending' },
  pageSize: 50,
  blankOrder: 'low',
};
