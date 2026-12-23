import type { Me } from '@wfp/shared';

/** A demo company shows its strip (screens) and its note (printouts) unless the platform setting demoMark is "none". */
export const demoShown = (me: Me | null | undefined) => !!me?.company?.isDemo && String(me.settings.demoMark ?? 'fence') !== 'none';
