import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { restTimerStore } from './rest-timer-store';
import { getNativeRestTimer, type TNativeRestTimer } from './native-rest-timer';
import {
  REST_TIMER_CATEGORY_ID,
  REST_TIMER_CHANNEL_ID,
  REST_TIMER_ACTIVE_NOTIFICATION_ID,
  restTimerService,
} from './rest-timer-service';

jest.mock('expo-notifications', () => ({
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  setNotificationChannelAsync: jest.fn(),
  setNotificationCategoryAsync: jest.fn(),
  scheduleNotificationAsync: jest.fn(),
  cancelScheduledNotificationAsync: jest.fn(),
  dismissNotificationAsync: jest.fn(),
  getAllScheduledNotificationsAsync: jest.fn(),
  AndroidImportance: { HIGH: 4 },
  AndroidNotificationVisibility: { PUBLIC: 1 },
  SchedulableTriggerInputTypes: { DATE: 'date' },
  PermissionStatus: { DENIED: 'denied', GRANTED: 'granted' },
}));

jest.mock('./native-rest-timer', () => ({ getNativeRestTimer: jest.fn(() => null) }));

jest.mock('@/shared/i18n', () => ({
  i18n: {
    t: (key: string, values?: { time?: string }) => (values?.time ? `${key}:${values.time}` : key),
  },
}));

const mockNotifications = jest.mocked(Notifications);

function pendingCompletion(endsAt: unknown): Notifications.NotificationRequest {
  return {
    identifier: REST_TIMER_ACTIVE_NOTIFICATION_ID,
    content: {
      title: null,
      subtitle: null,
      body: null,
      categoryIdentifier: null,
      sound: null,
      data: { kind: 'restTimerComplete', endsAt },
    },
    trigger: null,
  };
}

describe('restTimerService', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-10-01T12:00:00.000Z'));
    jest.mocked(getNativeRestTimer).mockReturnValue(null);
    jest.replaceProperty(Platform, 'OS', 'android');
    restTimerStore.setState({ endsAt: null });
    mockNotifications.getPermissionsAsync.mockReset();
    mockNotifications.requestPermissionsAsync.mockReset();
    mockNotifications.setNotificationChannelAsync.mockReset();
    mockNotifications.setNotificationCategoryAsync.mockReset();
    mockNotifications.scheduleNotificationAsync.mockReset();
    mockNotifications.cancelScheduledNotificationAsync.mockReset();
    mockNotifications.dismissNotificationAsync.mockReset();
    mockNotifications.getAllScheduledNotificationsAsync.mockReset();
    mockNotifications.getAllScheduledNotificationsAsync.mockResolvedValue([]);
    mockNotifications.setNotificationChannelAsync.mockResolvedValue(null);
    mockNotifications.setNotificationCategoryAsync.mockResolvedValue({
      identifier: REST_TIMER_CATEGORY_ID,
      actions: [],
    });
    mockNotifications.cancelScheduledNotificationAsync.mockResolvedValue(undefined);
    mockNotifications.dismissNotificationAsync.mockResolvedValue(undefined);
  });

  afterEach(() => jest.useRealTimers());

  it('requests Android notification permission when it is not already granted', async () => {
    mockNotifications.getPermissionsAsync.mockResolvedValue({
      granted: false,
      canAskAgain: true,
      expires: 'never',
      status: Notifications.PermissionStatus.DENIED,
    });
    mockNotifications.requestPermissionsAsync.mockResolvedValue({
      granted: true,
      canAskAgain: true,
      expires: 'never',
      status: Notifications.PermissionStatus.GRANTED,
    });
    await expect(restTimerService.requestPermission()).resolves.toBe(true);
    expect(mockNotifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(mockNotifications.setNotificationChannelAsync.mock.invocationCallOrder[0]).toBeLessThan(
      mockNotifications.requestPermissionsAsync.mock.invocationCallOrder[0],
    );
  });

  it('uses the visible rest channel and lets the user dismiss the active notification', async () => {
    mockNotifications.scheduleNotificationAsync
      .mockResolvedValueOnce('active-id')
      .mockResolvedValueOnce('completion-id');
    await restTimerService.start(180, new Date('2026-10-01T12:00:00.000Z'));

    expect(mockNotifications.setNotificationChannelAsync).toHaveBeenCalledWith(
      REST_TIMER_CHANNEL_ID,
      expect.objectContaining({
        name: expect.any(String),
        importance: Notifications.AndroidImportance.HIGH,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      }),
    );
    expect(mockNotifications.setNotificationCategoryAsync).toHaveBeenCalledWith(
      REST_TIMER_CATEGORY_ID,
      expect.any(Array),
    );
    expect(mockNotifications.scheduleNotificationAsync).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        identifier: 'fitnessmate-rest-timer-active',
        content: expect.objectContaining({
          sticky: false,
          autoDismiss: true,
          categoryIdentifier: REST_TIMER_CATEGORY_ID,
        }),
        trigger: { channelId: REST_TIMER_CHANNEL_ID },
      }),
    );
    expect(mockNotifications.scheduleNotificationAsync).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        content: expect.objectContaining({
          data: {
            kind: 'restTimerComplete',
            endsAt: new Date('2026-10-01T12:03:00.000Z').getTime(),
          },
          sticky: false,
          autoDismiss: true,
        }),
        // Replacing the active card works even when no JS background task is running.
        identifier: REST_TIMER_ACTIVE_NOTIFICATION_ID,
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: new Date('2026-10-01T12:03:00.000Z'),
          channelId: REST_TIMER_CHANNEL_ID,
        },
      }),
    );
    expect(restTimerStore.getState().endsAt).toBe(new Date('2026-10-01T12:03:00.000Z').getTime());
  });

  it('cancels and dismisses the previous timer before restarting', async () => {
    mockNotifications.scheduleNotificationAsync
      .mockResolvedValueOnce('active-1')
      .mockResolvedValueOnce('completion-1')
      .mockResolvedValueOnce('active-2')
      .mockResolvedValueOnce('completion-2');
    await restTimerService.start(180);
    await restTimerService.start(90);

    expect(restTimerStore.getState().endsAt).toBeGreaterThan(Date.now());
    expect(restTimerStore.getState().endsAt).toBeLessThanOrEqual(Date.now() + 90_000);

    expect(mockNotifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith(
      REST_TIMER_ACTIVE_NOTIFICATION_ID,
    );
    expect(mockNotifications.dismissNotificationAsync).toHaveBeenCalledWith(
      'fitnessmate-rest-timer-active',
    );
  });

  it('stops the timer after the JavaScript process loses its in-memory state', async () => {
    restTimerStore.setState({ endsAt: Date.now() + 180_000 });
    const stopping = restTimerService.stop();

    expect(restTimerStore.getState().endsAt).toBeNull();
    await stopping;

    expect(mockNotifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith(
      REST_TIMER_ACTIVE_NOTIFICATION_ID,
    );
    expect(mockNotifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith(
      'fitnessmate-rest-timer-completion',
    );
    expect(mockNotifications.dismissNotificationAsync).toHaveBeenCalledWith(
      'fitnessmate-rest-timer-active',
    );
    expect(mockNotifications.dismissNotificationAsync).toHaveBeenCalledWith(
      'fitnessmate-rest-timer-completion',
    );
  });

  it('continues cleanup when one stale notification cannot be cancelled', async () => {
    mockNotifications.cancelScheduledNotificationAsync.mockRejectedValueOnce(
      new Error('not found'),
    );

    await expect(restTimerService.stop()).resolves.toBeUndefined();

    expect(mockNotifications.dismissNotificationAsync).toHaveBeenCalledWith(
      REST_TIMER_ACTIVE_NOTIFICATION_ID,
    );
  });

  it('cancels completion when stop is pressed while the active notification is being scheduled', async () => {
    let releaseActive!: (identifier: string) => void;
    let markActiveScheduled!: () => void;
    const activePending = new Promise<string>((resolve) => {
      releaseActive = resolve;
    });
    const activeScheduled = new Promise<void>((resolve) => {
      markActiveScheduled = resolve;
    });
    mockNotifications.scheduleNotificationAsync
      .mockImplementationOnce(() => {
        markActiveScheduled();

        return activePending;
      })
      .mockResolvedValueOnce(REST_TIMER_ACTIVE_NOTIFICATION_ID);

    const starting = restTimerService.start(180);
    await activeScheduled;
    const observedDeadlines: (number | null)[] = [];
    const unsubscribe = restTimerStore.subscribe((state) => {
      observedDeadlines.push(state.endsAt);
    });
    mockNotifications.cancelScheduledNotificationAsync.mockClear();
    const stopping = restTimerService.stop();
    await Promise.resolve();
    expect(mockNotifications.cancelScheduledNotificationAsync).not.toHaveBeenCalled();

    releaseActive(REST_TIMER_ACTIVE_NOTIFICATION_ID);
    await Promise.all([starting, stopping]);
    unsubscribe();

    expect(observedDeadlines.every((endsAt) => endsAt === null)).toBe(true);
    expect(mockNotifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith(
      REST_TIMER_ACTIVE_NOTIFICATION_ID,
    );
    expect(mockNotifications.scheduleNotificationAsync.mock.invocationCallOrder[1]).toBeLessThan(
      mockNotifications.cancelScheduledNotificationAsync.mock.invocationCallOrder[0],
    );
  });

  it('can stop after an earlier start fails', async () => {
    mockNotifications.scheduleNotificationAsync.mockRejectedValueOnce(new Error('unavailable'));

    await expect(restTimerService.start(180)).rejects.toThrow('unavailable');
    await expect(restTimerService.stop()).resolves.toBeUndefined();
  });

  it('cleans up the active card and UI when completion scheduling fails', async () => {
    mockNotifications.scheduleNotificationAsync
      .mockResolvedValueOnce(REST_TIMER_ACTIVE_NOTIFICATION_ID)
      .mockRejectedValueOnce(new Error('could not schedule completion'));

    await expect(restTimerService.start(180)).rejects.toThrow('could not schedule completion');

    expect(restTimerStore.getState().endsAt).toBeNull();
    expect(mockNotifications.dismissNotificationAsync).toHaveBeenLastCalledWith(
      'fitnessmate-rest-timer-completion',
    );
    expect(mockNotifications.dismissNotificationAsync).toHaveBeenCalledWith(
      REST_TIMER_ACTIVE_NOTIFICATION_ID,
    );
  });

  it('restores the deadline after a cold start from the pending native completion', async () => {
    const endsAt = Date.now() + 90_000;
    mockNotifications.getAllScheduledNotificationsAsync.mockResolvedValue([
      pendingCompletion(endsAt),
    ]);

    await restTimerService.restore();

    expect(restTimerStore.getState().endsAt).toBe(endsAt);
  });

  it.each([undefined, 'invalid', Number.NaN, -1])(
    'ignores an invalid or elapsed restored deadline: %s',
    async (endsAt) => {
      restTimerStore.setState({ endsAt: Date.now() + 180_000 });
      mockNotifications.getAllScheduledNotificationsAsync.mockResolvedValue([
        pendingCompletion(endsAt),
      ]);

      await restTimerService.restore();

      expect(restTimerStore.getState().endsAt).toBeNull();
    },
  );

  it('clears stale foreground state after the timer was stopped by the background process', async () => {
    restTimerStore.setState({ endsAt: Date.now() + 180_000 });

    await restTimerService.restore();

    expect(restTimerStore.getState().endsAt).toBeNull();
  });

  it('adds and removes 30 seconds from the current deadline without changing preferences', async () => {
    const now = Date.now();
    restTimerStore.setState({ endsAt: now + 120_000 });

    await restTimerService.adjust(30);
    expect(restTimerStore.getState().endsAt).toBe(now + 150_000);
    expect(mockNotifications.scheduleNotificationAsync).toHaveBeenLastCalledWith(
      expect.objectContaining({
        trigger: expect.objectContaining({ date: new Date(now + 150_000) }),
      }),
    );

    await restTimerService.adjust(-30);
    expect(restTimerStore.getState().endsAt).toBe(now + 120_000);
  });

  it('accumulates rapid adjustments and caps the remaining duration at ten minutes', async () => {
    const now = Date.now();
    restTimerStore.setState({ endsAt: now + 570_000 });
    await Promise.all([restTimerService.adjust(30), restTimerService.adjust(30)]);

    expect(restTimerStore.getState().endsAt).toBe(now + 600_000);
  });

  it('posts completion immediately when subtracting past zero', async () => {
    const now = Date.now();
    restTimerStore.setState({ endsAt: now + 10_000 });

    await restTimerService.adjust(-30);

    expect(restTimerStore.getState().endsAt).toBe(now);
    expect(mockNotifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
    expect(mockNotifications.scheduleNotificationAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.objectContaining({
          sound: 'default',
          data: { kind: 'restTimerComplete', endsAt: now },
        }),
        trigger: { channelId: REST_TIMER_CHANNEL_ID },
      }),
    );
  });

  it('ignores adjustment while no timer is active', async () => {
    await restTimerService.adjust(30);

    expect(mockNotifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('prefers the native timer, reschedules its deadline and syncs notification stop events', async () => {
    const native: jest.Mocked<TNativeRestTimer> = {
      start: jest
        .fn<ReturnType<TNativeRestTimer['start']>, Parameters<TNativeRestTimer['start']>>()
        .mockImplementation(async (endsAt) => endsAt),
      stop: jest.fn(async () => undefined),
      getEndsAt: jest.fn(async () => Date.now() + 180_000),
      getPresentationState: jest.fn(async () => ({ supported: true, enabled: false })),
      openLiveUpdatesSettings: jest.fn(async () => undefined),
      addListener: jest
        .fn<
          ReturnType<TNativeRestTimer['addListener']>,
          Parameters<TNativeRestTimer['addListener']>
        >()
        .mockReturnValue({ remove: jest.fn() }),
    };
    jest.mocked(getNativeRestTimer).mockReturnValue(native);
    const now = Date.now();

    await restTimerService.start(180);
    await restTimerService.adjust(30);

    expect(native.start).toHaveBeenLastCalledWith(now + 210_000, {
      title: 'settings.restTimer',
      until: expect.any(String),
      complete: 'restTimer.complete',
      stop: 'restTimer.stop',
    });
    expect(mockNotifications.scheduleNotificationAsync).not.toHaveBeenCalled();
    expect(native.addListener).toHaveBeenCalledTimes(1);
    native.addListener.mock.calls[0]?.[1]({ endsAt: null });
    expect(restTimerStore.getState().endsAt).toBeNull();

    await restTimerService.restore();
    expect(restTimerStore.getState().endsAt).toBe(now + 180_000);
    await restTimerService.stop();
    expect(native.stop).toHaveBeenCalledTimes(1);
    await expect(restTimerService.presentationStatus()).resolves.toEqual({
      supported: true,
      enabled: false,
    });
    await restTimerService.openLiveUpdatesSettings();
    expect(native.openLiveUpdatesSettings).toHaveBeenCalledTimes(1);
  });

  it('reports Live Updates as unsupported without a compatible native module', async () => {
    await expect(restTimerService.presentationStatus()).resolves.toEqual({
      supported: false,
      enabled: false,
    });
    await expect(restTimerService.openLiveUpdatesSettings()).resolves.toBeUndefined();
  });

  it('does not call notification APIs outside Android', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    await expect(restTimerService.requestPermission()).resolves.toBe(false);
    await restTimerService.start(180);
    await restTimerService.stop();
    await restTimerService.restore();

    expect(mockNotifications.scheduleNotificationAsync).not.toHaveBeenCalled();
    expect(mockNotifications.getAllScheduledNotificationsAsync).not.toHaveBeenCalled();
  });
});
