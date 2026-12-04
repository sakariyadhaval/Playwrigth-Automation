import { expect, Page } from '@playwright/test';
import {
  datesAreConsistent,
  readTaskRowValues,
  toValueMap,
  valuesMatch,
  VA_ACCOUNT,
} from '../helpers';
import type { DeleteFlowHooks } from './delete-workgroup.flow';

const DATA_LAKE_TASK = 'RemoveAzureDataLakeStorage';

function expectedDeleteValues(workgroupName: string) {
  const personaGroup = `VA-AZURE-VDW-${workgroupName.replace(/_/g, '-')}-Publishers`;
  const databaseName = `VHACDWA01.${workgroupName}`;
  return {
    personaMembership: `${personaGroup}_${VA_ACCOUNT}`,
    base: {
      DeleteWorkgroup: [workgroupName, ''],
      RemoveWorkgroupClearance: ['NCDW_nonPHI', ''],
      RemoveWorkgroupMember: [VA_ACCOUNT, ''],
      RemoveWorkgroupDatabase: [databaseName, databaseName],
      RemovePersonaGroup: [personaGroup, personaGroup],
    },
  };
}

export function internalHbDeleteTaskChecks(page: Page, workgroupName: string): DeleteFlowHooks {
  const { base, personaMembership } = expectedDeleteValues(workgroupName);
  return {
    afterSubmitted: async () => {
      const deleteTaskValues = toValueMap(await readTaskRowValues(page), false);
      expect(
        valuesMatch(deleteTaskValues, { ...base, RemovePersonaMembership: ['', personaMembership] }, DATA_LAKE_TASK),
        `Delete request tasks display the expected Relevant Param Value and Permission Object (actual=${JSON.stringify(deleteTaskValues)})`,
      ).toBe(true);
    },
    afterProcessed: async () => {
      const processedRows = await readTaskRowValues(page);
      const processedDeleteValues = toValueMap(processedRows, false);
      expect(
        valuesMatch(
          processedDeleteValues,
          { ...base, RemovePersonaMembership: [personaMembership, personaMembership] },
          DATA_LAKE_TASK,
        ),
        `After Process, delete tasks display the expected Relevant Param Value and Permission Object (actual=${JSON.stringify(processedDeleteValues)})`,
      ).toBe(true);
      const deleteTaskDates = processedRows.map(
        (r) => `${r.type} [${r.status}, assigned='${r.assignedAt}', closed='${r.closedAt}']`,
      );
      expect(
        datesAreConsistent(processedRows),
        `Complete delete tasks display a Closed date and Assigned tasks display an Assigned date with no Closed date (actual: [${deleteTaskDates.join(', ')}])`,
      ).toBe(true);
    },
  };
}
