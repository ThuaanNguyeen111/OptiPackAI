import { Platform } from 'react-native';

/**
 * Cấu hình lúc build, đặt trong `mobile-rn/.env.local` (xem `.env.example`).
 * BE chạy ở gốc, không có tiền tố `/api` (production: https://api.optipack.io.vn).
 * Mặc định trỏ máy dev: Android emulator thấy máy chủ ở 10.0.2.2, web/iOS simulator ở localhost.
 * Điện thoại thật phải dùng IP LAN của máy chạy BE.
 */
export const env = {
  apiBaseUrl:
    process.env.EXPO_PUBLIC_API_BASE_URL ||
    (Platform.OS === 'android' ? 'http://10.0.2.2:3000' : 'http://localhost:3000'),
  /** Web nội bộ (mở trong WebView cho các tab dùng trang web). Production: https://optipack.io.vn. */
  webBaseUrl: process.env.EXPO_PUBLIC_WEB_BASE_URL || 'https://optipack.io.vn',
  /** Client **Web** của BE (`GOOGLE_CLIENT_ID`): BE kiểm `aud` của id_token đúng giá trị này. */
  googleWebClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? '',
};
