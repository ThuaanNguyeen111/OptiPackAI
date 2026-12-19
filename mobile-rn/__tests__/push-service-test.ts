import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { ApiClient } from '@/lib/api/api-client';
import { createMemoryTokenStore } from '@/lib/storage/token-store';
import { PushService } from '@/features/notifications/push-service';

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { executionEnvironment: 'bare', expoConfig: { version: '1.0.0' } },
  ExecutionEnvironment: { StoreClient: 'storeClient' },
}));

jest.mock('expo-notifications', () => ({
  DEFAULT_ACTION_IDENTIFIER: 'default',
  AndroidImportance: { HIGH: 4 },
  setNotificationHandler: jest.fn(),
  addNotificationReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  addPushTokenListener: jest.fn(() => ({ remove: jest.fn() })),
  getLastNotificationResponse: jest.fn(() => null),
  clearLastNotificationResponse: jest.fn(),
  dismissAllNotificationsAsync: jest.fn(async () => undefined),
  setNotificationChannelAsync: jest.fn(async () => null),
  getPermissionsAsync: jest.fn(async () => ({ granted: true })),
  requestPermissionsAsync: jest.fn(async () => ({ granted: true })),
  getDevicePushTokenAsync: jest.fn(async () => ({ type: 'android', data: 'firebase-token-1234567890' })),
}));

const TOKEN = 'firebase-token-1234567890';
const ID = '1234567890abcdef12345678';

function setup() {
  const api = new ApiClient('http://test', createMemoryTokenStore());
  const post = jest.spyOn(api, 'post').mockResolvedValue({ registered: true });
  const remove = jest.spyOn(api, 'delete').mockResolvedValue({ removed: true });
  return { service: new PushService(api, async () => Notifications), post, remove };
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.replaceProperty(Platform, 'OS', 'android');
});
afterEach(() => jest.restoreAllMocks());

it('registers native FCM token, handles notification taps only once and unregisters on logout', async () => {
  const { service, post, remove } = setup();
  const received = jest.fn();
  const opened = jest.fn();
  await service.start(received, opened);
  expect(Notifications.setNotificationChannelAsync).toHaveBeenCalledWith('optipack_alerts', expect.anything());
  expect(post).toHaveBeenCalledWith('/notifications/devices', { token: TOKEN, platform: 'android', app_version: '1.0.0' });

  const tap = jest.mocked(Notifications.addNotificationResponseReceivedListener).mock.calls[0][0];
  const response = {
    actionIdentifier: 'default',
    notification: { date: Date.now(), request: { identifier: 'msg-1', content: { data: { notification_id: ID } } } },
  } as unknown as Notifications.NotificationResponse;
  tap(response);
  tap(response);
  expect(opened).toHaveBeenCalledTimes(1);
  expect(opened).toHaveBeenCalledWith(ID);

  const refresh = jest.mocked(Notifications.addPushTokenListener).mock.calls[0][0];
  refresh({ type: 'android', data: 'firebase-token-9876543210' });
  await Promise.resolve();
  await service.stop();
  expect(remove).toHaveBeenCalledWith('/notifications/devices/firebase-token-9876543210');
  tap(response);
  expect(opened).toHaveBeenCalledTimes(1);
});

it('skips iOS APNs tokens because the backend expects FCM', async () => {
  jest.replaceProperty(Platform, 'OS', 'ios');
  const { service, post } = setup();
  await service.start(jest.fn(), jest.fn());
  expect(post).not.toHaveBeenCalled();
});
