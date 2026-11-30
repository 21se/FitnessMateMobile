import Constants, { ExecutionEnvironment } from 'expo-constants';
import type { NotificationResponse, NotificationTaskPayload } from 'expo-notifications';
import { Platform } from 'react-native';
import { REST_TIMER_STOP_ACTION_ID, restTimerService } from './rest-timer-service';

export const REST_TIMER_TASK_NAME = 'fitnessmate-rest-timer';

const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
let Notifications: typeof import('expo-notifications') | null = null;
let TaskManager: typeof import('expo-task-manager') | null = null;
let responseSubscription: ReturnType<
  typeof import('expo-notifications').addNotificationResponseReceivedListener
> | null = null;

if (Platform.OS === 'android' && !isExpoGo) {
  // Expo Go throws while importing expo-notifications on Android SDK 53+.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  Notifications = require('expo-notifications');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  TaskManager = require('expo-task-manager');
}

async function handleResponse(response: Pick<NotificationResponse, 'actionIdentifier'>) {
  if (response.actionIdentifier === REST_TIMER_STOP_ACTION_ID) {
    await restTimerService.stop();
  }
}

if (Notifications && TaskManager && !TaskManager.isTaskDefined(REST_TIMER_TASK_NAME)) {
  TaskManager.defineTask<NotificationTaskPayload>(REST_TIMER_TASK_NAME, async ({ data }) => {
    if ('actionIdentifier' in data) {
      await handleResponse(data);
    }

    return Notifications.BackgroundNotificationTaskResult.NoData;
  });
}

export async function registerRestTimer() {
  if (Platform.OS !== 'android' || !Notifications || !TaskManager) {
    return;
  }

  Notifications.setNotificationHandler({
    handleNotification: async (notification) => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: notification.request.content.data?.kind === 'restTimerComplete',
      shouldSetBadge: false,
    }),
  });

  // TaskManager handles background actions only; foreground actions use this listener.
  responseSubscription ??= Notifications.addNotificationResponseReceivedListener((response) => {
    void handleResponse(response).catch(() => undefined);
  });

  if (!(await TaskManager.isTaskRegisteredAsync(REST_TIMER_TASK_NAME))) {
    await Notifications.registerTaskAsync(REST_TIMER_TASK_NAME);
  }
}
