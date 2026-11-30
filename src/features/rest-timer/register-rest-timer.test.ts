import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import { restTimerService } from './rest-timer-service';

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { executionEnvironment: 'standalone' },
  ExecutionEnvironment: { StoreClient: 'storeClient' },
}));

jest.mock('expo-notifications', () => ({
  registerTaskAsync: jest.fn(),
  setNotificationHandler: jest.fn(),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  BackgroundNotificationTaskResult: { NoData: 1 },
}));

jest.mock('expo-task-manager', () => ({
  defineTask: jest.fn(),
  isTaskDefined: jest.fn(() => false),
  isTaskRegisteredAsync: jest.fn(),
}));

jest.mock('./rest-timer-service', () => ({
  REST_TIMER_STOP_ACTION_ID: 'stop-rest-timer',
  restTimerService: { stop: jest.fn() },
}));

jest.replaceProperty(Platform, 'OS', 'android');
const { registerRestTimer } =
  jest.requireActual<typeof import('./register-rest-timer')>('./register-rest-timer');
const taskExecutor = jest.mocked(TaskManager.defineTask).mock.calls[0]?.[1];

function notificationWithKind(kind: string): Notifications.Notification {
  return {
    date: Date.now(),
    request: {
      identifier: 'timer',
      trigger: null,
      content: {
        title: null,
        subtitle: null,
        body: null,
        categoryIdentifier: null,
        sound: null,
        data: { kind },
      },
    },
  };
}

describe('registerRestTimer', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.replaceProperty(Platform, 'OS', 'android');
    jest.mocked(TaskManager.isTaskDefined).mockReturnValue(false);
    jest.mocked(TaskManager.isTaskRegisteredAsync).mockResolvedValue(false);
    jest.mocked(Notifications.registerTaskAsync).mockResolvedValue(null);
  });

  it('handles the stop button in the foreground and subscribes only once', async () => {
    jest.mocked(restTimerService.stop).mockResolvedValue(undefined);
    await registerRestTimer();
    await registerRestTimer();

    expect(Notifications.addNotificationResponseReceivedListener).toHaveBeenCalledTimes(1);
    const listener = jest.mocked(Notifications.addNotificationResponseReceivedListener).mock
      .calls[0]?.[0];
    listener?.({ actionIdentifier: 'stop-rest-timer' } as Notifications.NotificationResponse);
    await Promise.resolve();

    expect(restTimerService.stop).toHaveBeenCalledTimes(1);
  });

  it('shows rest timer notifications while the app is in the foreground', async () => {
    await registerRestTimer();

    expect(Notifications.setNotificationHandler).toHaveBeenCalledTimes(1);
    const handler = jest.mocked(Notifications.setNotificationHandler).mock.calls[0]?.[0];

    await expect(
      handler?.handleNotification(notificationWithKind('restTimerActive')),
    ).resolves.toEqual({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    });

    await expect(
      handler?.handleNotification(notificationWithKind('restTimerComplete')),
    ).resolves.toEqual({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    });
  });

  it('defines a task whose stop action cancels the active timer', async () => {
    await taskExecutor?.({
      data: { actionIdentifier: 'stop-rest-timer' },
      error: null,
      executionInfo: { taskName: 'fitnessmate-rest-timer', eventId: 'event-1' },
    });

    expect(restTimerService.stop).toHaveBeenCalledTimes(1);
  });

  it('does not stop a timer when an unrelated notification or action arrives', async () => {
    await taskExecutor?.({
      data: {
        notification: {},
        data: {
          dataString: JSON.stringify({
            kind: 'restTimerComplete',
          }),
        },
      },
      error: null,
      executionInfo: { taskName: 'fitnessmate-rest-timer', eventId: 'event-2' },
    });

    await taskExecutor?.({
      data: { actionIdentifier: 'unrelated-action' },
      error: null,
      executionInfo: { taskName: 'fitnessmate-rest-timer', eventId: 'event-3' },
    });

    expect(restTimerService.stop).not.toHaveBeenCalled();
  });

  it('registers the task once on Android', async () => {
    await registerRestTimer();

    expect(Notifications.registerTaskAsync).toHaveBeenCalledWith('fitnessmate-rest-timer');
  });
});
