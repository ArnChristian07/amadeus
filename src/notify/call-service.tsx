import * as Notifications from 'expo-notifications';
import { useEffect } from 'react';

import { openSession } from '@/llm/session';
import { useApp } from '@/state/app-store';

import { acceptResponse, configureNotifications, NOTIFY_SUPPORTED, syncSchedule } from './calls';
import { planCalls } from './plan';

/** Coalesce bursts (a call's worth of messages, memory merges) into one reschedule. */
const RESCHEDULE_DEBOUNCE_MS = 3000;

/**
 * Keeps Amadeus' scheduled calls in step with the conversation and archive, and routes an
 * answered call to the call screen. Renders nothing; mount once inside <AppProvider>.
 */
export function CallService() {
  const { memories, lastTalk, settings } = useApp();
  const { notification: style, userName } = settings;

  useEffect(() => {
    if (!NOTIFY_SUPPORTED) return;
    const t = setTimeout(() => {
      const plan = planCalls({ userName, memories, lastTalk });
      // Only prompt for permission once there is something to deliver: after the first conversation.
      syncSchedule(plan, style, { ask: lastTalk != null }).catch(() => {});
    }, RESCHEDULE_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [memories, lastTalk, style, userName]);

  useEffect(() => {
    if (!NOTIFY_SUPPORTED) return;
    configureNotifications().catch(() => {});
    // Cold start: the splash → boot flow already ends in the call, which picks up the opener.
    const last = Notifications.getLastNotificationResponse();
    if (last) {
      acceptResponse(last);
      Notifications.clearLastNotificationResponse();
    }
    const sub = Notifications.addNotificationResponseReceivedListener((r) => {
      Notifications.clearLastNotificationResponse();
      // Warm: go through openSession so a missing model still detours to install.
      if (acceptResponse(r)) openSession();
    });
    return () => sub.remove();
  }, []);

  return null;
}
