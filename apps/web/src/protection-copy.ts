import { protectionWording } from '@meetmomo/momo-wording';
import { forBuild } from './server-build';

export { protectionWording };
export const protectionCopy = forBuild(protectionWording);
