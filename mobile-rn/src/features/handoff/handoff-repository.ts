import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';
import { api } from '@/features/auth/auth-store';
import { readHandoffInfo, type HandoffInfo } from './handoff-model';

const DEVICE_KEY = 'optipack:handoff-device';
let device: Promise<string> | null = null;

/** Mã cố định của máy (AOFP-527: mỗi mã nối chỉ 1 điện thoại); mở lại app vẫn là máy cũ. */
function deviceId(): Promise<string> {
  device ??= AsyncStorage.getItem(DEVICE_KEY)
    .then(async (saved) => {
      if (saved) return saved;
      const id = randomUUID();
      await AsyncStorage.setItem(DEVICE_KEY, id);
      return id;
    })
    .catch(() => randomUUID());
  return device;
}

const path = (token: string, rest = '') => `/photo-handoff/${encodeURIComponent(token)}${rest}`;

/** Route công khai: mã nối là chìa khoá, không gắn token đăng nhập (giống trang web /quet-ma). */
export const handoff = {
  async info(token: string): Promise<HandoffInfo> {
    return readHandoffInfo(await api.get(path(token), { isPublic: true, query: { device: await deviceId() } }));
  },
  async sendCode(token: string, code: string): Promise<void> {
    await api.post(path(token, '/codes'), { code }, { isPublic: true, query: { device: await deviceId() } });
  },
};
