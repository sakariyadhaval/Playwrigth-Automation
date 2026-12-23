import { environmentName } from './config';

const testMember = {
  name: 'Test2, VHACDWBaseCamp',
  adAccount: 'vhamaster\\VHACDWBaseCampTest2',
  email: 'VHACDWBaseCampTest2@va.gov',
};

const ownMember = {
  name: 'Sakariya, Dhavalkumar',
  adAccount: 'VA\\OITTAMSAKARD',
  email: 'Dhavalkumar.Sakariya@va.gov',
};

const member = ['dev', 'test', 'stage'].includes(environmentName) ? testMember : ownMember;

// The app may show a space after the domain, e.g. "vhamaster\ VHACDWBaseCampTest2".
const adAccountSource = member.adAccount.replace('\\', '\\\\\\s*');

/** Account added as the workgroup member: a test account in Dev, Test and Stage. */
export const MEMBER = {
  ...member,
  adAccountPattern: new RegExp(adAccountSource),
  searchOptionPattern: new RegExp(`${member.name} - ${adAccountSource}, ${member.email}`),
};
