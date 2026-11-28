import { router } from 'expo-router';

import { pickBackend } from './brain';
import { getEngine, scanInstalled } from './engine';

/**
 * Enter the call, detouring through model install when nothing is on disk yet — unless the
 * cloud can answer right now, in which case the local model can be installed later.
 */
export function openSession() {
  scanInstalled();
  const { phase } = getEngine();
  const noLocal = phase === 'missing' || phase === 'downloading' || phase === 'error';
  if (noLocal && pickBackend() !== 'cloud') router.replace({ pathname: '/model', params: { next: 'call' } });
  else router.replace('/call');
}
