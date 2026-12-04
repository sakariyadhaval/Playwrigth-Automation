import { test } from '../support/fixtures';
import { verifyNewWorkgroupBasicInfo } from '../support/workgroup-navigation-flow';

test('workgroup-navigation.spec -> Open Add Workgroup Page: verify the New Workgroup page, Basic Info section, and all workgroup type options', async ({ page }) => {
  await verifyNewWorkgroupBasicInfo(page);
});
