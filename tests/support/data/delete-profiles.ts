export interface DeleteTaskProfile {
  submittedTaskTypes: string[];
  assignedTaskTypes: string[];
  completeTaskTypes: string[];
  submittedDescription: string;
  processedDescription: string;
}

export const DELETE_PROFILE_DATABRICKS: DeleteTaskProfile = {
  submittedTaskTypes: [
    'DeleteWorkgroup',
    'RemoveWorkgroupClearance',
    'RemoveWorkgroupMember',
    'RemoveAzureDatabricks',
    'RemoveAzureDataLakeStorage',
    'RemovePersonaGroup',
    'RemovePersonaMembership',
  ],
  assignedTaskTypes: ['DeleteWorkgroup', 'RemoveAzureDatabricks', 'RemoveAzureDataLakeStorage', 'RemovePersonaGroup'],
  completeTaskTypes: ['RemoveWorkgroupClearance', 'RemoveWorkgroupMember', 'RemovePersonaMembership'],
  submittedDescription:
    'These seven Associated Tasks have status Submitted: DeleteWorkgroup, RemoveWorkgroupClearance, RemoveWorkgroupMember, RemoveAzureDatabricks, RemoveAzureDataLakeStorage, RemovePersonaGroup, and RemovePersonaMembership',
  processedDescription:
    'After Process: DeleteWorkgroup, RemoveAzureDatabricks, RemoveAzureDataLakeStorage, and RemovePersonaGroup are Assigned; RemoveWorkgroupClearance, RemoveWorkgroupMember, and RemovePersonaMembership are Complete',
};

export const DELETE_PROFILE_DATABASE: DeleteTaskProfile = {
  submittedTaskTypes: [
    'DeleteWorkgroup',
    'RemoveWorkgroupClearance',
    'RemoveWorkgroupMember',
    'RemoveWorkgroupDatabase',
    'RemoveAzureDataLakeStorage',
    'RemovePersonaGroup',
    'RemovePersonaMembership',
  ],
  assignedTaskTypes: ['DeleteWorkgroup', 'RemoveWorkgroupDatabase', 'RemoveAzureDataLakeStorage', 'RemovePersonaGroup'],
  completeTaskTypes: ['RemoveWorkgroupClearance', 'RemoveWorkgroupMember', 'RemovePersonaMembership'],
  submittedDescription:
    'These seven Associated Tasks have status Submitted: DeleteWorkgroup, RemoveWorkgroupClearance, RemoveWorkgroupMember, RemoveWorkgroupDatabase, RemoveAzureDataLakeStorage, RemovePersonaGroup, and RemovePersonaMembership',
  processedDescription:
    'After Process: DeleteWorkgroup, RemoveWorkgroupDatabase, RemoveAzureDataLakeStorage, and RemovePersonaGroup are Assigned; RemoveWorkgroupClearance, RemoveWorkgroupMember, and RemovePersonaMembership are Complete',
};

export const DELETE_PROFILE_DATABRICKS_AND_DATABASE: DeleteTaskProfile = {
  submittedTaskTypes: [
    'DeleteWorkgroup',
    'RemoveWorkgroupClearance',
    'RemoveWorkgroupMember',
    'RemoveAzureDatabricks',
    'RemoveAzureDataLakeStorage',
    'RemoveWorkgroupDatabase',
    'RemovePersonaGroup',
    'RemovePersonaMembership',
  ],
  assignedTaskTypes: [
    'DeleteWorkgroup',
    'RemoveAzureDatabricks',
    'RemoveAzureDataLakeStorage',
    'RemoveWorkgroupDatabase',
    'RemovePersonaGroup',
  ],
  completeTaskTypes: ['RemoveWorkgroupClearance', 'RemoveWorkgroupMember', 'RemovePersonaMembership'],
  submittedDescription:
    'These eight Associated Tasks have status Submitted: DeleteWorkgroup, RemoveWorkgroupClearance, RemoveWorkgroupMember, RemoveAzureDatabricks, RemoveAzureDataLakeStorage, RemoveWorkgroupDatabase, RemovePersonaGroup, and RemovePersonaMembership',
  processedDescription:
    'After Process: DeleteWorkgroup, RemoveAzureDatabricks, RemoveAzureDataLakeStorage, and RemovePersonaGroup are Assigned; RemoveWorkgroupClearance, RemoveWorkgroupMember, and RemovePersonaMembership are Complete',
};

export const DELETE_PROFILE_DATABRICKS_THREE_CLEARANCES: DeleteTaskProfile = {
  submittedTaskTypes: [
    'DeleteWorkgroup',
    'RemoveWorkgroupClearance',
    'RemoveWorkgroupClearance',
    'RemoveWorkgroupClearance',
    'RemoveWorkgroupMember',
    'RemoveAzureDatabricks',
    'RemoveAzureDataLakeStorage',
    'RemovePersonaGroup',
    'RemovePersonaMembership',
  ],
  assignedTaskTypes: ['DeleteWorkgroup', 'RemoveAzureDatabricks', 'RemoveAzureDataLakeStorage', 'RemovePersonaGroup'],
  completeTaskTypes: [
    'RemoveWorkgroupClearance',
    'RemoveWorkgroupClearance',
    'RemoveWorkgroupClearance',
    'RemoveWorkgroupMember',
    'RemovePersonaMembership',
  ],
  submittedDescription:
    'These nine Associated Tasks have status Submitted: DeleteWorkgroup, RemoveWorkgroupClearance (3 tasks), RemoveWorkgroupMember, RemoveAzureDatabricks, RemoveAzureDataLakeStorage, RemovePersonaGroup, and RemovePersonaMembership',
  processedDescription:
    'After Process: DeleteWorkgroup, RemoveAzureDatabricks, RemoveAzureDataLakeStorage, and RemovePersonaGroup are Assigned; RemoveWorkgroupClearance (3 tasks), RemoveWorkgroupMember, and RemovePersonaMembership are Complete',
};
