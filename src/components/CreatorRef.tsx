import { useEffect } from 'react';
import { captureRef, clearRef, lookupCreator, welcomeFrom } from '@/lib/creator-ref';

/**
 * Mounted once for the whole site. Remembers the creator a visitor arrived through (?ref=<creator>),
 * checks the link is real, and forgets it if that creator is no longer active. Renders nothing.
 */
const CreatorRef = () => {
  useEffect(() => {
    const captured = captureRef();
    if (!captured) return;
    let alive = true;
    lookupCreator(captured.slug).then((creator) => {
      if (!alive || creator === undefined) return; // couldn't ask: keep what we have, checkout re-checks
      if (creator === null) {
        clearRef();
        return;
      }
      if (captured.fresh) welcomeFrom(creator);
    });
    return () => {
      alive = false;
    };
  }, []);

  return null;
};

export default CreatorRef;
