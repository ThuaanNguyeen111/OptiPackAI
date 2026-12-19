import Constants, { ExecutionEnvironment } from 'expo-constants';
import { AppState, Platform } from 'react-native';
import type { DevicePushToken, NotificationResponse } from 'expo-notifications';
import type { ApiClient } from '@/lib/api/api-client';
import { isId } from '@/lib/api/response';

type Notifications = typeof import('expo-notifications');
type PushSession = {
  subscriptions: { remove(): void }[];
  registeredToken?: string;
  syncing: boolean;
  permitted: boolean;
};

/** Đăng ký token FCM trực tiếp với BE khi đã đăng nhập. */
export class PushService {
  private session: PushSession | null = null;
  private native: Notifications | null = null;
  private token: string | null = null;
  private registration = Promise.resolve();

  constructor(
    private readonly api: ApiClient,
    private readonly loadNative: () => Promise<Notifications> = () => import('expo-notifications'),
  ) {}

  async start(onReceive: () => void, onOpen: (id: string) => void): Promise<void> {
    // shortcut: Expo trả APNs token trên iOS; cần tích hợp Firebase iOS khi triển khai iOS.
    if (Platform.OS !== 'android' || Constants.executionEnvironment === ExecutionEnvironment.StoreClient || this.session) return;
    const session: PushSession = { subscriptions: [], syncing: false, permitted: false };
    this.session = session;

    try {
      const native = await this.loadNative();
      if (this.session !== session) return;
      this.native = native;
      native.setNotificationHandler({
        handleNotification: async () => ({
          shouldShowBanner: this.session === session,
          shouldShowList: this.session === session,
          shouldPlaySound: this.session === session,
          shouldSetBadge: false,
        }),
      });

      let lastResponse: string | undefined;
      const open = (response: NotificationResponse): void => {
        if (this.session !== session || response.actionIdentifier !== native.DEFAULT_ACTION_IDENTIFIER) return;
        const { identifier, content } = response.notification.request;
        if (lastResponse === identifier) return;
        lastResponse = identifier;
        native.clearLastNotificationResponse();
        if (isId(content.data?.notification_id)) onOpen(content.data.notification_id);
      };

      session.subscriptions.push(
        native.addNotificationReceivedListener(() => {
          if (this.session === session) onReceive();
        }),
        native.addNotificationResponseReceivedListener(open),
        native.addPushTokenListener((token) => void this.register(session, token)),
        AppState.addEventListener('change', (state) => {
          if (state === 'active') void this.sync(session, native, false);
        }),
      );
      const initial = native.getLastNotificationResponse();
      if (initial) open(initial);
      await this.sync(session, native, true);
    } catch {
      // App cũ / chưa cấu hình Firebase vẫn dùng được mọi chức năng khác.
      if (this.session === session) this.pause();
    }
  }

  private async sync(session: PushSession, native: Notifications, askPermission: boolean): Promise<void> {
    if (this.session !== session || session.syncing) return;
    session.syncing = true;
    try {
      await native.setNotificationChannelAsync('optipack_alerts', {
        name: 'Cảnh báo OptiPack',
        importance: native.AndroidImportance.HIGH,
      });
      if (this.session !== session) return;
      let permission = await native.getPermissionsAsync();
      if (!permission.granted && askPermission && this.session === session) permission = await native.requestPermissionsAsync();
      session.permitted = permission.granted;
      if (!session.permitted || this.session !== session) return;
      await this.register(session, await native.getDevicePushTokenAsync());
    } catch {
      // Thử lại lần sau khi app trở về foreground.
    } finally {
      session.syncing = false;
    }
  }

  private register(session: PushSession, device: DevicePushToken): Promise<void> {
    if (device.type !== 'android' || typeof device.data !== 'string' || device.data.length < 20) return Promise.resolve();
    const token = device.data;
    this.registration = this.registration.then(async () => {
      if (this.session !== session || !session.permitted || session.registeredToken === token) return;
      this.token = token;
      try {
        const result = await this.api.post<{ push_enabled: boolean }>('/notifications/devices', {
          token,
          platform: 'android',
          app_version: Constants.expoConfig?.version,
        });
        session.registeredToken = token;
        if (__DEV__ && result.push_enabled === false) console.warn('Push FCM: backend chưa cấu hình service account.');
      } catch {
        // Mạng lỗi: giữ token để lần sau thử đăng ký lại.
      }
    });
    return this.registration;
  }

  pause(): void {
    this.session?.subscriptions.forEach((subscription) => subscription.remove());
    this.session = null;
  }

  async stop(unregister = true): Promise<void> {
    this.pause();
    const token = this.token;
    this.token = null;
    if (this.native) {
      try {
        this.native.clearLastNotificationResponse();
        await this.native.dismissAllNotificationsAsync();
      } catch {
        // App không có native module thì vẫn phải đăng xuất được.
      }
    }
    if (unregister && token) {
      // Đợi POST đang chạy để DELETE không xảy ra trước khi BE lưu token.
      await this.registration;
      await this.api.delete(`/notifications/devices/${encodeURIComponent(token)}`).catch(() => undefined);
    }
  }
}
