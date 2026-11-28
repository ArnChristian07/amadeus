import * as Notifications from 'expo-notifications';
import { AndroidImportance, AndroidNotificationVisibility, IosAuthorizationStatus } from 'expo-notifications';
import { Platform } from 'react-native';

import { isMood, type Mood } from '@/constants/moods';
import { C } from '@/theme/tokens';

import type { PlannedCall } from './plan';

/**
 * Native side of "Amadeus calls you": channels, permission, scheduling, and handing the opening
 * line of a tapped call to the call screen.
 */

export type NotifyStyle = 'CALL' | 'BANNER' | 'SILENT';
export type Opener = { mood: Mood; text: string };

export const NOTIFY_SUPPORTED = Platform.OS === 'ios' || Platform.OS === 'android';

const CALL_CHANNEL = 'incoming_calls';
const BANNER_CHANNEL = 'reminders';
/** No ':' or '-' allowed in category ids. */
const CALL_CATEGORY = 'incoming_call';
const ACTION_CONNECT = 'connect';
const ACTION_DECLINE = 'decline';

let setup: Promise<void> | null = null;

/** Handler, channels and the CONNECT / DECLINE actions. Idempotent; channels must exist before the Android 13 prompt. */
export function configureNotifications(): Promise<void> {
  if (!NOTIFY_SUPPORTED) return Promise.resolve();
  setup ??= (async () => {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(CALL_CHANNEL, {
        name: 'Incoming sessions',
        description: 'Amadeus calling you.',
        importance: AndroidImportance.MAX,
        vibrationPattern: [0, 400, 250, 400, 250, 400],
        lightColor: C.accent,
        lockscreenVisibility: AndroidNotificationVisibility.PUBLIC,
      });
      await Notifications.setNotificationChannelAsync(BANNER_CHANNEL, {
        name: 'Reminders',
        description: 'Things Amadeus remembers for you.',
        importance: AndroidImportance.DEFAULT,
        lightColor: C.accent,
      });
    }
    await Notifications.setNotificationCategoryAsync(CALL_CATEGORY, [
      { identifier: ACTION_DECLINE, buttonTitle: 'DECLINE', options: { opensAppToForeground: false, isDestructive: true } },
      { identifier: ACTION_CONNECT, buttonTitle: 'CONNECT', options: { opensAppToForeground: true } },
    ]);
  })().catch((e) => {
    setup = null;
    throw e;
  });
  return setup;
}

export type PermissionState = 'granted' | 'denied' | 'undetermined' | 'unsupported';

export async function permissionState(): Promise<PermissionState> {
  if (!NOTIFY_SUPPORTED) return 'unsupported';
  await configureNotifications();
  const p = await Notifications.getPermissionsAsync();
  return granted(p) ? 'granted' : p.canAskAgain ? 'undetermined' : 'denied';
}

/** Ask once if still undetermined. True when notifications may be shown. */
export async function ensurePermission(): Promise<boolean> {
  if (!NOTIFY_SUPPORTED) return false;
  await configureNotifications();
  const p = await Notifications.getPermissionsAsync();
  if (granted(p)) return true;
  if (!p.canAskAgain) return false;
  return granted(await Notifications.requestPermissionsAsync());
}

function granted(p: Notifications.NotificationPermissionsStatus) {
  // iOS reports through `ios.status`; provisional delivery still shows in Notification Centre.
  if (Platform.OS === 'ios' && p.ios) {
    const s = p.ios.status;
    return s === IosAuthorizationStatus.AUTHORIZED || s === IosAuthorizationStatus.PROVISIONAL || s === IosAuthorizationStatus.EPHEMERAL;
  }
  return p.granted;
}

/* ── schedule ──────────────────────────────────────────────────────────── */

/** Replace everything pending with `plan`. SILENT, or no permission, just clears. */
export async function syncSchedule(plan: PlannedCall[], style: NotifyStyle, { ask }: { ask: boolean }) {
  if (!NOTIFY_SUPPORTED) return;
  await configureNotifications();
  await Notifications.cancelAllScheduledNotificationsAsync();
  if (style === 'SILENT' || !plan.length) return;
  if (!(ask ? await ensurePermission() : (await permissionState()) === 'granted')) return;

  for (const c of plan) {
    const data = { opener: c.line };
    const content: Notifications.NotificationContentInput =
      style === 'CALL'
        ? {
            title: 'AMADEUS',
            body: c.kind === 'reminder' ? 'Incoming session · she has something to tell you.' : 'Incoming session · Amadeus is requesting a connection.',
            categoryIdentifier: CALL_CATEGORY,
            sound: 'default',
            priority: Notifications.AndroidNotificationPriority.MAX,
            color: C.accent,
            data,
          }
        : { title: 'AMADEUS', body: c.line.text, sound: 'default', color: C.accent, data };
    await Notifications.scheduleNotificationAsync({
      identifier: c.id,
      content,
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: c.at,
        channelId: style === 'CALL' ? CALL_CHANNEL : BANNER_CHANNEL,
      },
    });
  }
}

/* ── answering ─────────────────────────────────────────────────────────── */

let pending: Opener | null = null;
const openerListeners = new Set<() => void>();
let lastHandled: string | null = null;

/**
 * Take a tapped notification. Returns true when it should open the call (DECLINE does not).
 * The opener waits in `takeOpener()` for the call screen.
 */
export function acceptResponse(r: Notifications.NotificationResponse): boolean {
  // The cold-start response can also arrive through the listener; handle it once.
  const key = `${r.notification.request.identifier}@${r.notification.date}`;
  if (key === lastHandled) return false;
  lastHandled = key;
  if (r.actionIdentifier === ACTION_DECLINE) return false;
  const o = (r.notification.request.content.data as { opener?: unknown } | undefined)?.opener as Partial<Opener> | undefined;
  if (o && typeof o.text === 'string' && o.text) {
    pending = { mood: typeof o.mood === 'string' && isMood(o.mood) ? o.mood : 'neutral', text: o.text };
    openerListeners.forEach((l) => l());
  }
  return true;
}

/** The opening line of the call the user just answered, once. */
export function takeOpener(): Opener | null {
  const o = pending;
  pending = null;
  return o;
}

/** Fires when an answered call's opener becomes available (the call screen may already be open). */
export function onOpener(l: () => void) {
  openerListeners.add(l);
  return () => {
    openerListeners.delete(l);
  };
}
