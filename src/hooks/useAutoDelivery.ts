import { useEffect, useState } from 'react';

import { readAutoDelivery, type AutoDelivery } from '../api/governanceSwitches.js';

/** What a launch that opts out of the deliver gate will really do before it sends, from crew's own switches.
 *  `checking` until crew answers for this project; an answer for a project no longer on screen is dropped. */
export function useAutoDelivery(projectId: string | null, enabled: boolean): AutoDelivery {
  const [read, setRead] = useState<{ projectId: string | null; is: AutoDelivery } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void readAutoDelivery(projectId ?? undefined).then((is) => { if (live) setRead({ projectId, is }); });
    return () => { live = false; };
  }, [projectId, enabled]);
  return enabled && read !== null && read.projectId === projectId ? read.is : 'checking';
}
