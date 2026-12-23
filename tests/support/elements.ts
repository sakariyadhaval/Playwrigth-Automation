// Locators ported from Selenium TestElements.java as Playwright selector strings.
import { MEMBER } from './member-account';

const xpath = (s: string) => `xpath=${s}`;
// Locator hierarchy: data-testid -> role -> label/placeholder/text -> CSS; xpath only when nothing else can express it.
// Icon-font glyphs (private-use chars) are part of accessible names, so exact matching must ignore them.
const ICON = '\\s\\uE000-\\uF8FF';
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const exactName = (name: string) => new RegExp(`^[${ICON}]*${escapeRe(name)}[${ICON}]*$`);
const nameRe = (name: string) => `/^[${ICON}]*${escapeRe(name)}[${ICON}]*$/`;
const heading = (name: string) => `role=heading[name=${nameRe(name)}]`;
// Buttons use text matching: aria-label (e.g. "Clear file list") overrides the visible label in accessible names.
// internal:has-text sees descendant text (<button><strong>Label</strong></button>), unlike :text-is.
const exactText = (value: string) => `internal:has-text=/^\\s*${escapeRe(value)}\\s*$/`;
export const buttonText = (name: string) => `button >> ${exactText(name)}`;
const button = buttonText;
const tab = (name: string, exact = true) => `role=tab[name=${exact ? nameRe(name) : `/${escapeRe(name)}/i`}]`;
const text = (value: string, exact = true) => (exact ? `text="${value}"` : `text=${value}`);
// Anchors without href have no link role, so a/button pairs stay on text matching.
export const linkOrButtonText = (value: string) => `:is(a,button) >> ${exactText(value)}`;
const linkOrButton = (value: string, exact = true) =>
  exact ? linkOrButtonText(value) : `:is(a,button):has-text("${value}")`;
const linkButtonOrTab = (value: string, exact = true) =>
  exact ? `:is(a,button,[role=tab]) >> ${exactText(value)}` : `:is(a,button,[role=tab]):has-text("${value}")`;
const inDialog = (name: string, host = '') => `${host}[role=dialog] >> ${buttonText(name)}`;
const css = (s: string) => s;
const id = (s: string) => `#${s}`;
const tag = (s: string) => s;

export const HOME_BODY = tag("body");
export const NEW_WORKGROUP_HEADING = heading("New Workgroup");
export const BASIC_INFO_HEADING = heading("Basic Info");
export const WORKGROUP_TYPE_DROPDOWN =
            css("p-select[formcontrolname='workgroupType'] [role='combobox']");
export const WORKGROUP_TYPE_SELECTED_LABEL =
            css("p-select[formcontrolname='workgroupType'] .p-select-label");
export const WORKGROUP_TYPE_OPTIONS = css("li[role='option']");
export const LAUNCHPAD_TYPE_RADIOS =
            css("input[type='radio'][name='launchpadType']");
export const NOT_APPLICABLE_RADIO = id("NotApplicable");
export const DEFAULT_ENVIRONMENT_DROPDOWN =
            css("p-select[formcontrolname='defaultEnvironment']");
export const DEFAULT_ENVIRONMENT_SELECTED_LABEL =
            css("p-select[formcontrolname='defaultEnvironment'] .p-select-label");
export const SECONDARY_ENVIRONMENT_DROPDOWN =
            css("p-select[formcontrolname='secondEnvironment']");
export const SECONDARY_ENVIRONMENT_SELECTED_LABEL =
            css("p-select[formcontrolname='secondEnvironment'] .p-select-label");
export const VA_SPONSOR_DROPDOWN =
            css("p-select[formcontrolname='vaSponsor']");
export const VA_SPONSOR_INPUT =
            css("p-select[formcontrolname='vaSponsor'] input.p-select-label");
export const VA_SPONSOR_DESCRIPTION =
            css("textarea[formcontrolname='vaSponsorDescription']");
export const WORKGROUP_NAME_INPUT = id("workgroupName");
export const WORKGROUP_NAME_PREFIX =
            xpath("//input[@id='workgroupName']/preceding-sibling::span[normalize-space()='a_']");
export const SUBSCRIPTION_DROPDOWN =
            css("p-select[formcontrolname='azeSubscription']");
export const SUBSCRIPTION_SELECTED_LABEL =
            css("p-select[formcontrolname='azeSubscription'] .p-select-label");
export const SUBSCRIPTION_OPTIONS =
            css(".p-select-overlay:has(li[role='option'][aria-label='KSS']) li[role='option']");
export const WORKGROUP_DESCRIPTION =
            css("textarea[formcontrolname='workgroupDescription']");
export const NEXT_BUTTON =
            xpath("//*[self::button or self::a][contains(normalize-space(), 'Next')]");
export const PREVIOUS_BUTTON =
            xpath("//*[self::button or self::a][contains(normalize-space(), 'Previous')]");
export const VA_SPONSOR_DESCRIPTION_ERROR =
            text("Please enter a valid VA sponsor description.");
export const WORKGROUP_NAME_ERROR =
            text("Please select a valid workgroup name.");
export const WORKGROUP_DESCRIPTION_ERROR =
            text("Please select a valid workgroup description.");
export const SUBSCRIPTION_ERROR =
            text("Please select a valid Subscription.");
export const CLEARANCES_HEADING =
            heading("Clearances");
export const CDW_DATA_YES_RADIO = id("usingCDWRadio1");
export const CDW_FULL_CHECKBOX =
            css("input[type='checkbox'][value='CDW_Full']");
export const CDW_SPATIENT_CHECKBOX =
            css("input[type='checkbox'][value='CDW_SPatient']");
export const CDW_SSTAFF_CHECKBOX =
            css("input[type='checkbox'][value='CDW_SStaff']");
export const CLEARANCE_CHECKBOXES = css("input[type='checkbox']");
export const TERMS_AGREEMENT_CHECKBOX =
            xpath("(//bc-workgroup-clearance//form//p-checkbox)[last()]//input[@type='checkbox']");
export const TERMS_AGREEMENT_CHECKED_INPUT =
            xpath("(//bc-workgroup-clearance//form//p-checkbox)[last()]//input[@type='checkbox']");
export const MEMBERS_HEADING =
            text("Members");
export const ADD_MEMBER_BUTTON = xpath(
            "//bc-new-workgroup//bc-workgroup-members//h4/button[contains(normalize-space(.), 'Add Member')]");
export const MEMBER_DIALOG = css("p-dialog[role='dialog'] .p-dialog");
export const MEMBER_DIALOG_TITLE =
            css("p-dialog[role='dialog'] .p-dialog-title");
export const MEMBER_ACCOUNT_INPUT =
            css("p-dialog[role='dialog'] p-autocomplete[formcontrolname='account'] input");
export const MEMBER_ACCOUNT_OPTIONS =
            css("p-autocomplete[formcontrolname='account'] li[role='option']");
export const MEMBER_POC_CHECKBOX =
            css("p-dialog[role='dialog'] p-checkbox[formcontrolname='isPOC'] input[type='checkbox']");
export const MEMBER_POC_CHECKBOX_TARGET =
            css("p-dialog[role='dialog'] p-checkbox[formcontrolname='isPOC'] input[type='checkbox']");
export const MEMBER_RESOURCE_PERMISSION_CHECKBOX =
            css("p-dialog[role='dialog'] p-checkbox[formcontrolname='isInADGroup'] input[type='checkbox']");
export const MEMBER_EXPIRATION_DATE_INPUT =
            css("p-dialog[role='dialog'] p-datepicker[formcontrolname='expirationDate'] input.p-datepicker-input");
export const MEMBER_EXPIRATION_DATE_CALENDAR_BUTTON =
            css("p-dialog[role='dialog'] button[aria-label='Choose Date']");
export const MEMBER_SAVE_BUTTON =
            inDialog("Save", 'p-dialog');
export const MEMBER_POC_HELP_TEXT = xpath(
            "//p-dialog[@role='dialog']//*[normalize-space()='All correspondence with the BISL support team is made to/from the POC. However the POC has exactly the same permissions to the resources as all other members.']");
export const MEMBER_RESOURCE_PERMISSION_HELP_TEXT = xpath(
            "//p-dialog[@role='dialog']//*[contains(normalize-space(), 'Uncheck this if the person is an administrative POC for the workgroup')]");
export const MEMBER_PERSONA_RADIOS =
            css("p-dialog[role='dialog'] input[type='radio'][id^='personaRadio']");
export const MEMBER_PUBLISHER_RADIO = id("personaRadio3");
export const MEMBER_PUBLISHER_RADIO_TARGET = MEMBER_PUBLISHER_RADIO;
export const PERMISSIONED_RESOURCES_BUTTON =
            button("Permissioned Resources");
export const WORKGROUP_NAME_FILTER =
            xpath("//label[contains(normalize-space(), 'Filter by Name')]/following::input[1]");
export const MANAGE_WORKGROUPS_TABLE =
            xpath("//table[.//th[normalize-space()='Pending Status'] and .//th[normalize-space()='Type']]");
export const EDIT_MEMBERS_LINK =
            linkOrButton("Members");
export const EDIT_CLEARANCES_LINK =
            linkOrButton("Clearances");
export const EDIT_PERMISSIONED_RESOURCES_LINK =
            linkOrButton("Permissioned Resources");
export const EDIT_MEMBER_ROW =
            xpath("//table[.//th[normalize-space()='Email']]"
                    + `//tr[td[contains(normalize-space(.), '${MEMBER.email}')]]`);
export const CLOUD_RESOURCES_TAB =
            tab("Cloud Resources", false);
export const ONPREM_RESOURCES_TAB =
            tab("OnPrem Resources", false);
export const CLOUD_RESOURCE_ENVIRONMENTS =
            css("p-tabs p-tabpanel.p-tabpanel-active table");
export const ADD_CLOUD_RESOURCE_INPUTS =
            css("p-autocomplete input[placeholder='Search Resource Type to Add...']");
export const ONPREM_RESOURCES_CONTENT =
            css("p-tabs p-tabpanel.p-tabpanel-active");
export const ONPREM_NO_RESOURCES_MESSAGE =
            text("No resources found.");
export const ONPREM_LEAF_REQUEST_LINK =
            linkOrButton("Power BI LEAF Requests", false);
export const SUPPORTING_DOCUMENTS_HEADING =
            css("li.p-steps-item-active");
export const MEMBERS_CONFIRMATION_DIALOG =
            xpath("//*[contains(normalize-space(), 'The request only has one workgroup member')]/ancestor::*[@role='dialog' or contains(@class,'modal')][1]");
export const MEMBERS_CONFIRMATION_MESSAGE = text("The request only has one workgroup member", false);
export const MEMBERS_CONFIRMATION_YES_BUTTON =
            xpath("//*[contains(normalize-space(), 'The request only has one workgroup member')]/ancestor::*[@role='dialog' or contains(@class,'modal')][1]//button[normalize-space()='Yes']");
export const SUPPORTING_DOCUMENTS_FILE_INPUT =
            css("input[type='file']");
export const SUPPORTING_DOCUMENTS_CHOOSE_FILES_BUTTON =
            css("bc-workgroup-supporting-documents p-fileupload button.p-fileupload-choose-button");
export const SUPPORTING_DOCUMENTS_PDF_MESSAGE =
            text("Pdf files only");
export const SUPPORTING_DOCUMENTS_CLEAR_BUTTON =
            button("Clear");
export const REVIEW_CHANGES_STEP =
            css("li.p-steps-item-active");
export const REVIEW_CHANGE_CONTENT =
            css("bc-new-workgroup");
export const REVIEW_MEMBER_ROW =
            xpath("//bc-new-workgroup//table[.//th[contains(normalize-space(), 'AD Account')]]"
                    + `//tr[td[contains(normalize-space(.), '${MEMBER.email}')]]`);
export const REVIEW_CLOUD_RESOURCE_TABLES =
            xpath("//bc-new-workgroup//table[.//th[normalize-space()='Resource Type']]");
export const REVIEW_CDW_FULL =
            text("CDW SQL Datasets: Basic Read Access (CDW_Full)", false);
export const REVIEW_CDW_SPATIENT =
            text("CDW SQL Datasets: Privileged Read Patient Access (CDW_SPatient)", false);
export const REVIEW_CDW_SSTAFF =
            text("CDW SQL Datasets: Staff Real SSN Access (CDW_SStaff)", false);
export const REVIEW_NO_UTILITY_ACCOUNTS =
            text("No Utility Accounts found");
export const REVIEW_NO_DOCUMENTS =
            text("No documents selected");
export const REVIEW_SUBMIT_BUTTON =
            button("Submit");
export const EDIT_WORKGROUP_HEADING =
            xpath("//*[self::h1 or self::h2 or self::h3][starts-with(normalize-space(), 'Edit Workgroup -')]");
export const PENDING_REQUEST_BANNER =
            xpath("//app-edit-workgroup/div/div[1]/div/div");
export const GO_TO_REQUEST_BUTTON =
            linkOrButton("Go to Request");
export const REPORT_ISSUE_BUTTON =
            linkOrButton("Report Issue");
export const REQUEST_DETAILS_TAB =
            linkButtonOrTab("Request Details", false);
export const REQUEST_DETAILS_LAUNCHPAD_TYPE_VALUE =
            xpath("//*[normalize-space()='Launchpad Type:']/following-sibling::*[1]");
export const ASSOCIATED_TASKS_TAB =
            linkButtonOrTab("Associated Tasks", false);
export const ASSOCIATED_TASKS_TABLE =
            xpath("//table[.//th[normalize-space()='Task Type'] and .//th[normalize-space()='Task Status']]");
// These match only while the button is usable; PrimeNG can mark a disabled button by class alone.
export const PAGINATOR_NEXT_BUTTON =
            css("p-paginator button[aria-label='Next Page']:not(.p-disabled):not([disabled]):visible");
export const PAGINATOR_FIRST_BUTTON =
            css("p-paginator button[aria-label='First Page']:not(.p-disabled):not([disabled]):visible");
export const PROCESS_REQUEST_BUTTON =
            button("Process");
export const REQUEST_PROCESSED_SUCCESS_TOAST =
            css("p-toast .p-toast-message");
export const TASKS_HEADING =
            heading("Tasks");
export const PROVISIONER_TASKS_TAB =
            linkButtonOrTab("Provisioner Tasks");
export const TASK_WORKGROUP_NAME_FILTER =
            xpath("//label[contains(normalize-space(), 'Filter by Name')]/following::input[1]");
export const PROVISIONER_TASK_ROWS =
            xpath("//table[.//th[contains(normalize-space(), 'Workgroup Name')]"
                    + " and .//th[contains(normalize-space(), 'Task Status')]]/tbody/tr");
export const TASK_LAUNCHPAD_TYPE_VALUE =
            xpath("//*[normalize-space()='Launchpad Type:']/following-sibling::*[1]");
export const TASK_PERSONA_TYPE_VALUE =
            xpath("//*[@id='main-container']/bc-task-details/div[2]/form/div[2]/div[2]/div/div[1]");
export const TASK_JIRA_LINK =
            xpath("//*[normalize-space()='Jira Link:']/following::*[self::a][1]");
export const COMPLETE_TASK_BUTTON =
            button("Complete");
export const TASK_COMPLETION_CONFIRMATION_PROMPT =
            text("Please confirm the following info is correct:");
export const TASK_CONFIRM_BUTTON =
            button("Confirm");
export const PERSONA_GROUP_PROVISIONING_CONFIRMATION =
            xpath("//*[@role='dialog'][.//*[normalize-space()='Provisioning Confirmation']]");
export const PERSONA_GROUP_PROVISIONING_CONFIRM_BUTTON =
            xpath("//*[@role='dialog'][.//*[normalize-space()='Provisioning Confirmation']]"
                    + "//button[normalize-space()='Confirm']");
export const NOTIFY_CUSTOMER_CHECKBOX_CONTROL =
            xpath("(//bc-task-details//p-dialog//p-checkbox)[1]//input[@type='checkbox']");
export const TASK_COMPLETION_SUCCESS_MESSAGE =
            text("The task was completed.", false);
export const BACK_TO_TASK_SEARCH_BUTTON =
            linkOrButton("Back to Task Search");
export const EDIT_BASIC_INFO_HEADING =
            xpath("//*[self::h2 or self::h3 or self::h4][normalize-space()='Basic Info']");
export const EDIT_AD_GROUP_VALUE = xpath("//*[@id='adGroupName']");
export const DELETE_WORKGROUP_BUTTON =
            button("Delete Workgroup");
export const DELETE_WORKGROUP_DIALOG =
            xpath("//*[@role='dialog'][.//*[normalize-space()='Delete Workgroup']]");
export const DELETE_WORKGROUP_REASON_INPUT =
            xpath("//*[@role='dialog'][.//*[normalize-space()='Delete Workgroup']]//textarea");
export const DELETE_WORKGROUP_YES_BUTTON =
            xpath("//*[@role='dialog'][.//*[normalize-space()='Delete Workgroup']]"
                    + "//button[normalize-space()='Yes']");
export const EDIT_BASIC_INFO_FIELDS =
            css("input[readonly][id]");

export const WORKGROUP_ORIGINATOR_LABEL =
            xpath("//bc-workgroup-basic-info//label[normalize-space()='Workgroup Originator']");
export const WORKGROUP_ORIGINATOR_NAME = xpath("//*[@id='originatorName']");

export const fieldLabel = (label: string) => `label >> ${exactText(label)}`;


export const ADD_WORKGROUP_BUTTON =
            linkOrButton("Add Workgroup");
export const SUBSCRIPTION_CNG_OPTION =
            xpath("//li[@role='option' and normalize-space(.)='CNG']");
export const workgroupTypeOption = (name: string) => css(`li[role='option'][aria-label='${name}']`);
export const LAUNCHPAD_RADIO = id("Launchpad");
export const MEMBER_PERSONA_SECTION =
            xpath("//p-dialog[@role='dialog']//*[normalize-space()='Persona']");
export const memberPersonaFieldset = (index: number) =>
            xpath(`//*[@id='personaRadio${index}']/ancestor::fieldset[1]`);
export const SAVED_MEMBER_ROW = xpath(
            `//bc-workgroup-members//tr[td[contains(normalize-space(.), '${MEMBER.email}')]]`);
export const PERMISSIONED_RESOURCES_HEADING =
            heading("Permissioned Resources");
export const environmentButton = (env: string) => button(`Environment - ${env}`);
export const DIALOG_MASK = css(".p-dialog-mask");
export const WORKGROUP_STATUS_READONLY = css("input[readonly][id='workgroupStatus']");
export const taskHeading = (taskType: string) =>
            xpath(`//*[self::h1 or self::h2 or self::h3][normalize-space()='Task - ${taskType}']`);
export const completionDialog = (taskType: string) =>
            xpath(`//*[@role='dialog'][.//*[contains(normalize-space(), 'Complete Task ${taskType}')]]`);
export const LAUNCHPAD_EXTRA_RADIO = xpath(
            "//input[@type='radio'][@name='launchpadType'][@id='LaunchpadExtra' or @id='LaunchPadExtra' "
            + "or @value='LaunchpadExtra' or @value='Launchpad Extra']");
export const clearanceRadio = (questionText: string, answerLabel: string) =>
            xpath(`(//bc-workgroup-clearance//*[contains(normalize-space(text()), '${questionText}')]`
            + `/following::input[@type='radio'][following-sibling::label[1][normalize-space(.)='${answerLabel}']])[1]`);
export const CDW_DATA_NO_RADIO = clearanceRadio("Are you using CDW Data?", "No");
export const PATIENT_DATA_YES_RADIO = clearanceRadio("Will Patient identifying data", "Yes");
export const PATIENT_DATA_NO_RADIO = clearanceRadio("Will Patient identifying data", "No");
export const TERMS_CHECKBOX_CLICK_TARGET = xpath(
            "(//bc-workgroup-clearance//form//p-checkbox)[last()]//input[@type='checkbox']");

export const environmentOption = (prefix: string) =>
            xpath(`//li[@role='option' and starts-with(normalize-space(.), '${prefix}')]`);
export const subscriptionOption = (name: string) => xpath(`//li[@role='option' and normalize-space(.)='${name}']`);
export const resourceTypeOption = (name: string) => xpath(`//li[@role='option' and normalize-space(.)='${name}']`);
export const ALL_RESOURCE_TYPE_OPTIONS = xpath("//li[@role='option']");
export const CONSULTATION_NO_BUTTON = xpath(
            "//*[@role='dialog'][contains(normalize-space(.), 'New Workgroup Consultation')]"
            + "//button[normalize-space()='No']");
export const DATA_LAKE_PROD_DIALOG = xpath(
            "//*[@role='dialog'][contains(normalize-space(.), 'Azure Data Lake Storage - Prod')]");
export const DATA_LAKE_PROD_SAVE_BUTTON = xpath(
            "//*[@role='dialog'][contains(normalize-space(.), 'Azure Data Lake Storage - Prod')]"
            + "//button[normalize-space()='Save']");
export const ADDED_PROD_RESOURCE_ROW = xpath(
            "//p-tabs//p-tabpanel[contains(@class,'p-tabpanel-active')]//table[1]//tbody/tr[contains(normalize-space(.), 'Azure Data Lake Storage')]");
export const ONPREM_ACTION_SELECT = xpath(
            "//p-tabs//p-tabpanel[contains(@class,'p-tabpanel-active')]//select");
export const WORKGROUP_DATABASE_DIALOG = xpath(
            "//*[@role='dialog'][.//*[normalize-space()='CreateWorkgroupDatabase']]");
export const WORKGROUP_DATABASE_SAVE_BUTTON = xpath(
            "//*[@role='dialog'][.//*[normalize-space()='CreateWorkgroupDatabase']]//button[normalize-space()='Save']");
export const MAX_DB_SIZE_INPUT = id("inputMaxDBSize");
export const WORKGROUP_FOLDER_ACTION_SELECT = `role=combobox >> visible=true`;
export const WORKGROUP_FOLDER_DIALOG = xpath(
            "//*[@role='dialog'][.//*[normalize-space()='CreateWorkgroupFolder']]");
export const WORKGROUP_FOLDER_DIALOG_TITLE = xpath(
            "//*[@role='dialog']//*[normalize-space()='CreateWorkgroupFolder']");
export const WORKGROUP_FOLDER_DESCRIPTION = text("Request a file system folder be created for use by all members of the workgroup");
export const WORKGROUP_FOLDER_LOCATION_RADIO = `role=radio[name=/Outside Vinci - FileOutsideVINCI/i]`;
export const WORKGROUP_FOLDER_SAVE_BUTTON = xpath(
            "//*[@role='dialog'][.//*[normalize-space()='CreateWorkgroupFolder']]//button[normalize-space()='Save']");
export const ADDED_WORKGROUP_FOLDER_ROW = xpath("//tbody/tr[td[normalize-space()='WorkgroupFolder']]");
export const REVIEW_WORKGROUP_FOLDER_ROW = xpath("//bc-new-workgroup//tbody/tr[td[normalize-space()='WorkgroupFolder']]");
export const ADDED_ONPREM_DATABASE_ROW = xpath(
            "//p-tabs//p-tabpanel[contains(@class,'p-tabpanel-active')]//tbody/tr[td[normalize-space()='WorkgroupDatabase']]");
export const UTILITY_ACCOUNTS_BUTTON = button("Utility Accounts");
export const UTILITY_ACCOUNTS_HEADING = xpath("//bc-utility-accounts//h4[contains(normalize-space(.), 'Utility Accounts')]");
export const UTILITY_ACCOUNTS_HEADERS = xpath("//bc-utility-accounts//table//th");
export const ADD_UTILITY_ACCOUNT_BUTTON = xpath(
            "//bc-utility-accounts//h4//button/strong");
export const UTILITY_ACCOUNT_OPTIONS = xpath(
            "//bc-utility-accounts//h4//div[contains(@class,'dropdown-menu')]//*[self::a or self::button]");
export const REVIEW_CLEARANCE_NCDW_NONPHI = xpath(
            "//bc-new-workgroup//*[normalize-space(.)='NCDW_nonPHI']/following-sibling::*[contains(normalize-space(.), 'NOT using PHI Data')]"
            + " | //bc-new-workgroup//*[contains(normalize-space(text()), 'NCDW_nonPHI')]");
export const REVIEW_ONPREM_RESOURCES_TAB = xpath("//bc-new-workgroup//*[@role='tab'][contains(normalize-space(.), 'OnPrem Resources')]");
export const REVIEW_ONPREM_DATABASE_ROW = xpath("//bc-new-workgroup//tbody/tr[td[normalize-space()='WorkgroupDatabase']]");
export const PREVIOUS_BUTTON_EXACT = button("Previous");
export const AZURE_RESOURCE_FORM = xpath("//bc-manage-azure-resource");
export const DATA_LAKE_STORAGE_SELECT = xpath("//bc-manage-azure-resource/form/div/div[1]/div[2]/select");
export const DATA_FACTORY_INSTANCE_SELECT = id("datafactory_instance");
export const DIALOG_SAVE_BUTTON = inDialog("Save", '');
export const DEDICATED_DATA_LAKE_LABEL = xpath(
  "//bc-manage-azure-resource//label[contains(normalize-space(),'Create a dedicated AzureDataLakeStorage')]");
export const DEDICATED_CHECKBOX_LABEL = xpath(
  "//bc-manage-azure-resource//label[starts-with(normalize-space(),'Create a dedicated')]");
export const AZURE_RESOURCE_DATA_LAKE_SELECT = xpath(
  "//bc-manage-azure-resource//label[contains(normalize-space(),'AzureDataLakeStorage') and not(contains(normalize-space(),'dedicated'))]/following::select[1]");
export const AZURE_RESOURCE_INSTANCE_SELECT = xpath(
  "//bc-manage-azure-resource//label[contains(normalize-space(),'Instance')]/following::select[1]");
export const DATA_FACTORY_ROW = xpath(
            "(//p-tabs//p-tabpanel[contains(@class,'p-tabpanel-active')]//table)[1]//tbody/tr[td[normalize-space()='Azure Data Factory']]");
export const childResourceMenuItem = (name: string) =>
            xpath(`//*[contains(@class,'dropdown-menu')]//*[normalize-space()='${name}']`);
export const RESOURCE_DIALOG = xpath("//div[@role='dialog']");
export const SQL_DATABASE_NAME_INPUT = id("database_name");
export const ASP_OS_TYPE_SELECT = id("asp_os_type");
export const ASP_INSTANCE_SELECT = id("app_service_plan_instance");
export const RESOURCE_INSTANCE_SELECT = id("instance");
export const RESOURCE_DIALOG_CANCEL_BUTTON = xpath("//div[@role='dialog']//button[normalize-space()='Cancel']");
export const CLOUD_ROW_EXPAND_BUTTON = css("button:has(i.fa-chevron-right)");
export const CLOUD_ROW_COLLAPSE_BUTTON = css("button:has(i.fa-chevron-down)");
export const CLOUD_ROW_PARAMETER_ITEMS = css("div.col-4");
export const CLOUD_ROW_ADD_CHILD_BUTTON = xpath(".//button[contains(normalize-space(.),'Add')]");
export const childMenuItemInRow = (name: string) =>
             xpath(`.//*[contains(@class,'dropdown-menu')]//*[normalize-space()='${name}']`);
export const DIALOG_EDITABLE_SELECTS = css("select:not([disabled])");
export const DIALOG_EDITABLE_TEXT_INPUTS = css("input[type='text']:not([disabled]):not([readonly])");
export const DIALOG_EDITABLE_NUMBER_INPUTS = css("input[type='number']:not([disabled]):not([readonly])");
export const DIALOG_CHECKBOXES = css("p-checkbox");
export const DIALOG_REQUIRED_MESSAGES = text("This field is required.");
export const CHILD_MENU_ITEMS_IN_ROW = css("[class*='dropdown-menu'] > *");
export const SHIR_DEFAULT_REQUIRED_SELECT = xpath("//div[@role='dialog']//select");

export const UTILITY_DIALOG_SAVE_BUTTON = xpath(
            "//bc-utility-accounts//p-dialog//button[normalize-space()='Save']");
export const utilityAccountMenuOption = (name: string) => xpath(
            "//bc-utility-accounts//h4//div[contains(@class,'dropdown-menu')]"
            + `//*[self::a or self::button][normalize-space()='${name}']`);
export const utilityAccountDialog = (title: string) =>
            xpath(`//*[@role='dialog'][.//*[normalize-space()='${title}']]`);
export const UTILITY_ACCOUNT_DIALOG_LABEL = xpath(
            "//*[@role='dialog']//*[normalize-space(text())='Utility Account']");
export const UTILITY_ACCOUNT_DIALOG = xpath("//bc-utility-accounts/p-dialog");
export const appAccountRadio = (questionText: string, answerLabel: string) => xpath(
            `(//*[@role='dialog']//*[contains(normalize-space(text()), '${questionText}')]`
            + `/following::input[@type='radio'][following-sibling::label[1][normalize-space(.)='${answerLabel}']])[1]`);
export const MEMBERS_TABLE_HEADERS = xpath("//bc-workgroup-members//table//th");
export const NEW_UTILITY_ACCOUNT_ROWS = xpath("//bc-utility-accounts//table//tbody/tr[td]");
export const utilityAccountTableRow = (adAccount: string) =>
            xpath(`//bc-utility-accounts//table//tbody/tr[td[normalize-space()='${adAccount}']]`);
export const popupDialog = (title: string) => xpath(`//*[@role='dialog'][.//*[normalize-space()='${title}']]`);
export const popupButton = (title: string, label: string) =>
            xpath(`//*[@role='dialog'][.//*[normalize-space()='${title}']]//button[normalize-space()='${label}']`);
export const REVIEW_SECOND_ENVIRONMENT = css("bc-new-workgroup input[readonly][id='secondEnvironment']");
export const REVIEW_NO_RESOURCES_FOUND = xpath("//bc-new-workgroup//*[normalize-space()='No resources found.']");
export const reviewUtilityAccountRow = (adAccount: string) => xpath(
            "//bc-new-workgroup//table[.//th[normalize-space()='Type']]"
            + `//tbody/tr[td[normalize-space()='${adAccount}']]`);
export const PROVISIONER_SECTION_ACCOUNT_INPUT = xpath(
            "(//*[normalize-space(text())='Provisioner Section']/following::input[not(@type='hidden')])[1]");
export const PROVISIONER_SECTION_PASSWORD_INPUT = xpath(
            "(//*[normalize-space(text())='Provisioner Section']/following::input[not(@type='hidden')])[2]");
export const PAGE_COMPLETE_BUTTON = xpath("//button[normalize-space()='Complete'][not(ancestor::*[@role='dialog'])]");
export const COMPLETE_DIALOG_BUTTON = inDialog("Complete", '');
export const COMPLETE_DIALOG_CLOSE = inDialog("Close", '');
export const COMPLETE_DIALOG_COMMENTS = xpath("//*[@role='dialog']//textarea");
export const CANCEL_TASK_BUTTON = button("Cancel Task");
export const settingsMenuItem = (name: string) =>
            xpath(`//*[self::a or self::button or self::li or self::span][normalize-space()='${name}']`);
export const SETTINGS_MENU_UTILITY_ACCOUNTS = xpath("//*[self::a or self::button or self::li][normalize-space()='Utility Accounts']");
export const UTILITY_ACCOUNT_SEARCH_INPUT = xpath(
            "(//*[normalize-space(text())='Utility Account']/following::input[@type!='hidden'])[1]");
export const UTILITY_ACCOUNT_NAME_LABEL = xpath("//*[normalize-space(text())='Utility Account Name']");
export const FIND_BUTTON = button("Find");
export const pageButton = (label: string) => button(label);
export const WORKGROUP_MEMBER_CHECKBOX = xpath("(//*[normalize-space(text())='Workgroup Member']/following::p-checkbox)[1]");
export const WORKGROUP_MEMBER_LABEL = xpath("//*[normalize-space(text())='Workgroup Member']");
export const PASSWORD_UPDATED_TOAST = xpath("//*[contains(normalize-space(text()),'Password updated successfully.')]");
export const CREDENTIALS_VALID_TOAST = xpath("//*[contains(normalize-space(text()),'Credentials are valid.')]");
export const EDIT_UTILITY_ACCOUNTS_LINK = linkOrButton("Utility Accounts");
export const EDIT_ADD_UTILITY_BUTTON = xpath("//button[contains(normalize-space(),'Add Utility Account')]");
export const EDIT_UTILITY_ACCOUNTS_TITLE = xpath(
            "//*[normalize-space(text())='Utility Accounts'][not(self::a or self::button or self::li)]");
export const EDIT_UTILITY_HEADERS = xpath("//table//th");
export const editUtilityAccountRow = (adAccount: string) =>
            xpath(`//table//tbody/tr[td[contains(normalize-space(.), '${adAccount}')]]`);
export const editValidateButton = (rowIndex: number) => xpath(
            `(//table[.//th[normalize-space()='AD Account']])[1]/tbody/tr[${rowIndex}]/td[9]/button`);
export const accountValidAlert = (account?: string) => xpath(
            `//*[contains(normalize-space(text()),'${account ? `Account ${account} is valid.` : 'is valid.'}')]`);
export const manageWorkgroupRow = (name: string) => xpath(`//table//tbody/tr[td[normalize-space()='${name}']]`);
export const SETTINGS_HEADING = heading("BaseCamp Settings");
export const SETTINGS_UTILITY_ACCOUNTS_HEADING = heading("Utility Accounts");
export const UTILITY_ACCOUNT_LABEL_ANY = text("Utility Account");
export const EXTERNAL_APPLICATIONS_INPUT = xpath(
            "//*[@role='dialog']//*[normalize-space(text())='External Applications']"
            + "/following::input[@type='text'][1]");
export const UTILITY_DIALOG_JUSTIFICATION_LABEL = xpath("//*[@role='dialog']//*[normalize-space(text())='Justification']");
export const UTILITY_DIALOG_TEMPLATE_LINK = xpath(
            "//*[@role='dialog']//*[contains(normalize-space(.),'Click here to download the template')]");
export const UTILITY_DIALOG_CHOOSE_FILE = xpath("//*[@role='dialog']//*[contains(normalize-space(.),'Choose a file')]");
export const UTILITY_DIALOG_CLEAR = xpath("//*[@role='dialog']//*[contains(normalize-space(.),'Clear')]");
export const UTILITY_DIALOG_FILE_INPUT = xpath("//bc-utility-accounts//p-dialog//input[@type='file']");
export const UTILITY_DIALOG = xpath("//bc-utility-accounts//p-dialog");
export const SSIS_ACCOUNT_ROW = xpath("//bc-utility-accounts//table//tbody/tr[td[3][normalize-space()='SSIS']]");
export const PERMISSIONED_RESOURCES_ACTION_SELECT = xpath("//bc-workgroup-permissioned-resources//select");
export const DIALOG_MAX_DB_SIZE_INPUT = xpath(
            "//*[@role='dialog']//*[contains(normalize-space(text()),'Max DB Size')]/following::input[1]");
export const APP_SCHEMA_PERMISSION_CHECKBOX = id("appSchemaPermission");
export const PERMISSIONED_APP_ACCOUNT_SELECT = id("permissionedAppAccount");
export const ANY_DIALOG_SAVE_BUTTON = inDialog("Save", '');
export const PERMISSIONED_DATABASE_RESOURCE_ROW = xpath(
            "//table[.//th[normalize-space()='Resource'] and .//th[normalize-space()='Type']]"
            + "//tbody/tr[td[normalize-space()='WorkgroupDatabase']]");
export const reviewWorkgroupDatabaseRow = (workgroupName: string) => xpath(
            "//bc-new-workgroup//table[.//th[normalize-space()='Resource']]"
            + `//tr[td[normalize-space()='${workgroupName}'] and td[normalize-space()='WorkgroupDatabase']]`);
export const REVIEW_UTILITY_TABLE_ROWS = xpath(
            "//bc-new-workgroup//table[.//th[contains(normalize-space(),'AD Account')]]//tbody/tr[td]");
export const reviewUtilityAccountRowByAdAccount = (adAccount: string) => xpath(
            "//bc-new-workgroup//table[.//th[contains(normalize-space(),'AD Account')]]"
            + `//tbody/tr[td[normalize-space()='${adAccount}']]`);
export const SUPPORTING_DOCUMENTS_TAB = linkButtonOrTab("Supporting Documents", false);
export const supportingDocumentLink = (fileName: string) => xpath(`//table//a[normalize-space()='${fileName}']`);
export const supportingDocumentRow = (fileName: string) => xpath(`//table//tr[.//a[normalize-space()='${fileName}']]`);
export const VIEW_IN_FOLDER_LINK = xpath("//table[.//th[contains(normalize-space(),'File Name')]]//th[1]//a");
export const SIGN_IN_EMAIL_INPUT = xpath("//input[@type='email' or @name='loginfmt']");
export const SIGN_IN_NEXT_BUTTON = xpath("//input[@type='submit' and @value='Next'] | //button[normalize-space()='Next']");
// Jira issue page: the status button opens the workflow transitions (e.g. Not Started -> Invalidate).
export const JIRA_STATUS_BUTTON = '#opsbar-transitions_more';
export const JIRA_PARENT_LINK = '#parent_issue_summary';
export const JIRA_FIX_VERSION_VALUE = '#fixfor-val, #fixVersions-val';
export const JIRA_FIX_VERSION_PENCIL = ':is(#fixfor-val, #fixVersions-val) .overlay-icon';
// Inline-edit multi-select: typing into the textarea shows the version suggestions.
export const JIRA_FIX_VERSION_INPUT = ':is(#fixfor-val, #fixVersions-val) form textarea';
export const JIRA_INLINE_EDIT_SAVE = ".save-options button[type='submit']";
export const jiraTransition = (name: string) => `text="${name}"`;
export const sharePointDocumentRow = (fileName: string) =>
            xpath(`//*[@role='row'][contains(normalize-space(.),'${fileName}')]`);
export const sharePointMenuItem = (label: string) => xpath(
            `//*[@role='menuitem'][normalize-space()='${label}' or .//*[normalize-space(text())='${label}']]`);
export const APPROVE_REJECT_DIALOG = xpath("//*[@role='dialog'][contains(normalize-space(.),'Approve/Reject')]");
export const APPROVE_REJECT_APPROVED_OPTION = xpath(
            "//*[@role='dialog']//*[self::label or self::span][starts-with(normalize-space(.),'Approved')]");
export const APPROVE_REJECT_OK_BUTTON = inDialog("Ok", '');
export const ALL_TASKS_TAB = linkButtonOrTab("All Tasks", false);
export const ALL_TASKS_ROWS = xpath("//table[.//th[contains(normalize-space(),'Task Type')]]//tbody/tr[td]");
export const EDIT_WORKGROUP_DATABASE_TEXT = xpath("//*[contains(normalize-space(text()),'WorkgroupDatabase')]");
