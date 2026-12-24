import { accountWording } from '@meetmomo/momo-wording';
import { forBuild } from './server-build';

export { accountWording };
export const accountCopy = forBuild(accountWording);
