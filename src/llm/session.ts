import { router } from 'expo-router';

import { getEngine, scanInstalled } from './engine';

/** Enter the call, detouring through model install when nothing is on disk yet. */
export function openSession() {
  scanInstalled();
  const { phase } = getEngine();
  if (phase === 'missing' || phase === 'downloading' || phase === 'error') router.replace({ pathname: '/model', params: { next: 'call' } });
  else router.replace('/call');
}
