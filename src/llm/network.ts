import * as Network from 'expo-network';
import { useSyncExternalStore } from 'react';

/**
 * Connectivity, as a module-level store. Starts listening on import so the first reply already
 * knows whether it can reach the cloud. On iOS `isInternetReachable` just mirrors `isConnected`,
 * so a captive portal still reads as online there; the cloud call's fallback covers that case.
 */

let online = false;
const listeners = new Set<() => void>();

function apply(s: Network.NetworkState) {
  const next = s.isConnected === true && s.isInternetReachable !== false;
  if (next === online) return;
  online = next;
  listeners.forEach((l) => l());
}

// Skip during server-side rendering / static export (Node has no `window`; expo-network's web
// implementation touches it). React Native defines `window`, so native still starts eagerly.
if (typeof window !== 'undefined') {
  Network.getNetworkStateAsync().then(apply, () => {});
  Network.addNetworkStateListener(apply);
}

export const isOnline = () => online;

export function useOnline(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    isOnline,
    isOnline,
  );
}
