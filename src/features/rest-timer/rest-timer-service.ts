import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';
import { i18n } from '@/shared/i18n';
import { getNativeRestTimer, type TNativeRestTimer } from './native-rest-timer';
import { restTimerStore } from './rest-timer-store';

export const REST_TIMER_CHANNEL_ID = 'rest-timer';
export const REST_TIMER_CATEGORY_ID = 'resttimer';
export const REST_TIMER_STOP_ACTION_ID = 'stop-rest-timer';
export const REST_TIMER_ACTIVE_NOTIFICATION_ID = 'fitnessmate-rest-timer-active';
// Android replaces the active notification at the deadline, including with JS suspended.
export const REST_TIMER_COMPLETION_NOTIFICATION_ID = REST_TIMER_ACTIVE_NOTIFICATION_ID;
const LEGACY_COMPLETION_NOTIFICATION_ID = 'fitnessmate-rest-timer-completion';
let pendingTimerOperation = Promise.resolve();
let timerOperationRevision = 0;
let subscribedNativeTimer: TNativeRestTimer | null = null;
const MAX_REMAINING_MILLISECONDS = 600_000;

function nativeTimer() {
  const timer = getNativeRestTimer();

  if (timer && timer !== subscribedNativeTimer) {
    timer.addListener('onDeadlineChanged', ({ endsAt }) => {
      restTimerStore.setState({ endsAt });
    });
    subscribedNativeTimer = timer;
  }

  return timer;
}

function serializeTimerOperation(operation: () => Promise<void>) {
  const next = pendingTimerOperation.then(operation);
  pendingTimerOperation = next.catch(() => undefined);

  return next;
}

function canUseNotifications() {
  return (
    Platform.OS === 'android' && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient
  );
}

function getNotifications(): typeof import('expo-notifications') {
  // Expo Go throws while importing expo-notifications on Android SDK 53+.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-notifications');
}

async function requestPermission(): Promise<boolean> {
  if (!canUseNotifications()) {
    return false;
  }

  const Notifications = getNotifications();
  // Android 13+ needs a channel before requesting notification permission.
  await configureNotifications(Notifications);
  const current = await Notifications.getPermissionsAsync();

  if (current.granted) {
    return true;
  }

  const requested = await Notifications.requestPermissionsAsync();

  return requested.granted;
}

async function configureNotifications(Notifications: typeof import('expo-notifications')) {
  await Notifications.setNotificationChannelAsync(REST_TIMER_CHANNEL_ID, {
    name: i18n.t('settings.restTimer'),
    importance: Notifications.AndroidImportance.HIGH,
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
  });
  await Notifications.setNotificationCategoryAsync(REST_TIMER_CATEGORY_ID, [
    {
      identifier: REST_TIMER_STOP_ACTION_ID,
      buttonTitle: i18n.t('restTimer.stop'),
      options: { opensAppToForeground: false },
    },
  ]);
}

async function clearExpoTimer() {
  const Notifications = getNotifications();
  await Notifications.cancelScheduledNotificationAsync(REST_TIMER_COMPLETION_NOTIFICATION_ID).catch(
    () => undefined,
  );
  // Clean up the separately scheduled notification from older app versions too.
  await Notifications.cancelScheduledNotificationAsync(LEGACY_COMPLETION_NOTIFICATION_ID).catch(
    () => undefined,
  );
  await Notifications.dismissNotificationAsync(REST_TIMER_ACTIVE_NOTIFICATION_ID).catch(
    () => undefined,
  );
  await Notifications.dismissNotificationAsync(LEGACY_COMPLETION_NOTIFICATION_ID).catch(
    () => undefined,
  );
}

async function clearTimer() {
  restTimerStore.setState({ endsAt: null });

  if (!canUseNotifications()) {
    return;
  }

  try {
    await nativeTimer()?.stop();
  } finally {
    await clearExpoTimer();
  }
}

async function scheduleTimer(endsAt: Date, revision: number, preserveVisibleTimer = false) {
  if (!canUseNotifications()) {
    return;
  }

  if (!preserveVisibleTimer) {
    restTimerStore.setState({ endsAt: null });
  }

  await clearExpoTimer();
  const native = nativeTimer();
  const time = endsAt.toLocaleTimeString(i18n.language, {
    hour: '2-digit',
    minute: '2-digit',
  });

  if (native) {
    let actualDeadline: number;

    try {
      actualDeadline = await native.start(endsAt.getTime(), {
        title: i18n.t('settings.restTimer'),
        until: i18n.t('restTimer.until', { time }),
        complete: i18n.t('restTimer.complete'),
        stop: i18n.t('restTimer.stop'),
      });
    } catch (error) {
      await clearTimer();
      throw error;
    }

    if (revision === timerOperationRevision) {
      restTimerStore.setState({
        endsAt: actualDeadline > Date.now() ? actualDeadline : null,
      });
    }

    return;
  }

  const Notifications = getNotifications();
  await configureNotifications(Notifications);

  try {
    if (endsAt.getTime() > Date.now()) {
      await Notifications.scheduleNotificationAsync({
        identifier: REST_TIMER_ACTIVE_NOTIFICATION_ID,
        content: {
          title: i18n.t('settings.restTimer'),
          body: i18n.t('restTimer.until', { time }),
          categoryIdentifier: REST_TIMER_CATEGORY_ID,
          sticky: false,
          autoDismiss: true,
          data: { kind: 'restTimerActive' },
        },
        trigger: { channelId: REST_TIMER_CHANNEL_ID },
      });
    }

    await Notifications.scheduleNotificationAsync({
      identifier: REST_TIMER_COMPLETION_NOTIFICATION_ID,
      content: {
        title: i18n.t('restTimer.complete'),
        sticky: false,
        autoDismiss: true,
        sound: 'default',
        data: { kind: 'restTimerComplete', endsAt: endsAt.getTime() },
      },
      trigger:
        endsAt.getTime() > Date.now()
          ? {
              type: Notifications.SchedulableTriggerInputTypes.DATE,
              date: endsAt,
              channelId: REST_TIMER_CHANNEL_ID,
            }
          : { channelId: REST_TIMER_CHANNEL_ID },
    });
  } catch (error) {
    await clearTimer();
    throw error;
  }

  if (revision === timerOperationRevision) {
    restTimerStore.setState({ endsAt: endsAt.getTime() });
  }
}

function start(durationSeconds: number, now?: Date) {
  const revision = ++timerOperationRevision;

  return serializeTimerOperation(() => {
    const startsAt = now?.getTime() ?? Date.now();

    return scheduleTimer(new Date(startsAt + durationSeconds * 1000), revision);
  });
}

function adjust(deltaSeconds: number) {
  const currentDeadline = restTimerStore.getState().endsAt;

  if (!canUseNotifications() || currentDeadline === null || !Number.isFinite(deltaSeconds)) {
    return Promise.resolve();
  }

  const now = Date.now();
  const remaining = Math.max(0, currentDeadline - now);
  const adjustedRemaining = Math.min(
    MAX_REMAINING_MILLISECONDS,
    Math.max(0, remaining + deltaSeconds * 1000),
  );
  const adjustedDeadline = now + adjustedRemaining;
  const revision = ++timerOperationRevision;
  restTimerStore.setState({ endsAt: adjustedDeadline });

  return serializeTimerOperation(() => scheduleTimer(new Date(adjustedDeadline), revision, true));
}

function stop() {
  timerOperationRevision++;
  restTimerStore.setState({ endsAt: null });

  // A stop requested while start is awaiting Android must also cancel its future alarm.
  return serializeTimerOperation(clearTimer);
}

function restore() {
  const revision = timerOperationRevision;

  return serializeTimerOperation(async () => {
    if (!canUseNotifications()) {
      return;
    }

    const native = nativeTimer();

    if (native) {
      const endsAt = await native.getEndsAt();

      if (revision === timerOperationRevision) {
        restTimerStore.setState({ endsAt });
      }

      return;
    }

    const scheduled = await getNotifications().getAllScheduledNotificationsAsync();
    const completion = scheduled.find(
      (notification) =>
        notification.identifier === REST_TIMER_COMPLETION_NOTIFICATION_ID &&
        notification.content.data?.kind === 'restTimerComplete',
    );
    const endsAt = completion?.content.data?.endsAt;

    if (revision !== timerOperationRevision) {
      return;
    }

    restTimerStore.setState({
      endsAt:
        typeof endsAt === 'number' && Number.isFinite(endsAt) && endsAt > Date.now()
          ? endsAt
          : null,
    });
  });
}

async function presentationStatus(): Promise<{ supported: boolean; enabled: boolean }> {
  if (!canUseNotifications()) {
    return { supported: false, enabled: false };
  }

  return (await nativeTimer()?.getPresentationState?.()) ?? { supported: false, enabled: false };
}

async function openLiveUpdatesSettings() {
  if (canUseNotifications()) {
    await nativeTimer()?.openLiveUpdatesSettings?.();
  }
}

export const restTimerService = {
  adjust,
  isAvailable: canUseNotifications,
  openLiveUpdatesSettings,
  presentationStatus,
  requestPermission,
  restore,
  start,
  stop,
};
