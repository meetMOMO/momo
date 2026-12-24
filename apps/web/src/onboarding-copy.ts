import { onboardingText as fillIn, onboardingWording, type UiLanguage } from '@meetmomo/momo-wording';
import { forBuild } from './server-build';

export { onboardingFacets, onboardingItems, onboardingWording, type OnboardingItem } from '@meetmomo/momo-wording';
export const onboardingCopy = forBuild(onboardingWording);
export const onboardingText = (language: UiLanguage, local: boolean) => fillIn(onboardingCopy[language], local);
