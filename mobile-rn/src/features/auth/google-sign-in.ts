import { Platform } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { env } from '@/lib/env';

/** Người dùng đóng hộp chọn tài khoản Google (không phải lỗi, không hiện thông báo). */
export class GoogleSignInCanceled extends Error {
  constructor() {
    super('Đã huỷ đăng nhập Google.');
    this.name = 'GoogleSignInCanceled';
  }
}

/** Không lấy được id_token (thiếu cấu hình, chạy trong Expo Go / web, máy không có Google Play Services…). */
export class GoogleSignInFailed extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GoogleSignInFailed';
  }
}

/** Lấy id_token Google cho `POST /auth/google/mobile`. Interface để test không cần Google. */
export interface GoogleIdTokenProvider {
  idToken(): Promise<string>;
  /** Quên tài khoản đã chọn, lần sau hiện lại hộp chọn tài khoản. */
  signOut(): Promise<void>;
}

type GoogleModule = typeof import('@react-native-google-signin/google-signin');

let configured = false;

/** Nạp thư viện lúc cần: Expo Go và web không có module native, import sẵn sẽ làm sập app. */
async function loadGoogle(): Promise<GoogleModule> {
  if (Platform.OS === 'web') {
    throw new GoogleSignInFailed('Đăng nhập Google chỉ có trên app Android/iOS. Trên web hãy dùng email và mật khẩu.');
  }
  if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) {
    throw new GoogleSignInFailed('Expo Go không có đăng nhập Google. Chạy bản dev build (npm run android).');
  }
  if (!env.googleWebClientId) {
    throw new GoogleSignInFailed('App chưa cấu hình Google. Đặt EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID trong .env.local.');
  }
  const google = await import('@react-native-google-signin/google-signin');
  if (!configured) {
    // webClientId = client **Web** của BE: BE kiểm `aud` của id_token đúng giá trị này.
    google.GoogleSignin.configure({ webClientId: env.googleWebClientId });
    configured = true;
  }
  return google;
}

export const platformGoogleIdToken: GoogleIdTokenProvider = {
  async idToken() {
    const google = await loadGoogle();
    const { GoogleSignin, isErrorWithCode, isSuccessResponse, statusCodes } = google;
    try {
      await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
      const res = await GoogleSignin.signIn();
      if (!isSuccessResponse(res)) throw new GoogleSignInCanceled();
      const token = res.data.idToken;
      if (!token) throw new GoogleSignInFailed('Google không trả về mã đăng nhập. Thử lại.');
      return token;
    } catch (err) {
      if (err instanceof GoogleSignInCanceled || err instanceof GoogleSignInFailed) throw err;
      if (isErrorWithCode(err)) {
        if (err.code === statusCodes.SIGN_IN_CANCELLED || err.code === statusCodes.IN_PROGRESS) {
          throw new GoogleSignInCanceled();
        }
        if (err.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
          throw new GoogleSignInFailed('Máy chưa có Google Play Services.');
        }
        // DEVELOPER_ERROR (mã 10): OAuth client Android sai package hoặc SHA-1.
        if (String(err.code) === '10') {
          throw new GoogleSignInFailed(
            'Cấu hình Google của app chưa đúng (cần OAuth client Android với đúng package và SHA-1).',
          );
        }
      }
      throw new GoogleSignInFailed('Không đăng nhập được bằng Google. Thử lại.');
    }
  },
  async signOut() {
    if (!configured) return;
    try {
      const { GoogleSignin } = await import('@react-native-google-signin/google-signin');
      await GoogleSignin.signOut();
    } catch {
      // Không quan trọng: chỉ để lần sau hiện lại hộp chọn tài khoản.
    }
  },
};
