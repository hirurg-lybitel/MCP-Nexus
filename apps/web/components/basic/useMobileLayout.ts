'use client';

import { useSyncExternalStore } from 'react';

const query = '(width < 640px)';

function subscribe(callback: () => void) {
  const media = matchMedia(query);
  media.addEventListener('change', callback);
  return () => media.removeEventListener('change', callback);
}

export default function useMobileLayout() {
  return useSyncExternalStore(subscribe, () => matchMedia(query).matches, () => false);
}
