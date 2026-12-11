export type AppStatus = 'active' | 'revoked';

export interface DeveloperAppItem {
  app_key: string;
  app_secret?: string; // Chỉ trả về khi vừa tạo mới hoặc vừa cấp lại Secret
  name: string;
  redirect_uri: string;
  status: AppStatus;
  created_at: string;
  updated_at?: string;
  revoked_at?: string | null;
  /** AOFP-532 — khoá mặc định của server (OptiPackAI đang dùng): chỉ xem, không sửa/thu hồi/xoá. */
  builtin?: boolean;
}

export interface CreateAppInput {
  name: string;
  redirect_uri: string;
}

export interface UpdateAppInput {
  name?: string;
  redirect_uri?: string;
}
