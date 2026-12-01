/**
 * Lỗi BE luôn có dạng `{ error_code, message, details }` (GUIDE_DOC/API_LIST.md).
 * Lỗi không có phản hồi (mất mạng, timeout) có `status` = null. Chép từ mobile/lib/core/network/api_exception.dart.
 */
export class ApiError extends Error {
  readonly status: number | null;
  readonly errorCode: string | null;
  readonly details: unknown;
  /** Không nhận được phản hồi (mất mạng, timeout, DNS…). */
  readonly isNetwork: boolean;

  constructor(
    message: string,
    opts: { status?: number | null; errorCode?: string | null; details?: unknown; isNetwork?: boolean } = {},
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = opts.status ?? null;
    this.errorCode = opts.errorCode ?? null;
    this.details = opts.details;
    this.isNetwork = opts.isNetwork ?? false;
  }

  /** Chỉ lỗi mạng / 408 / 429 / 5xx được thử lại. Lỗi nghiệp vụ (400, 404, 409, 422…) thì dừng. */
  get isRetryable(): boolean {
    if (this.isNetwork || this.status === null) return true;
    return this.status === 408 || this.status === 429 || this.status >= 500;
  }

  get isUnauthorized(): boolean {
    return this.status === 401;
  }

  get isForbidden(): boolean {
    return this.status === 403;
  }

  /** 409 `*_CONFLICT`: dữ liệu vừa bị người khác đổi — tải lại, không tự gửi lại. */
  get isStateConflict(): boolean {
    return this.status === 409 && (this.errorCode?.endsWith('_CONFLICT') ?? false);
  }

  static network(timeout: boolean): ApiError {
    return new ApiError(
      timeout
        ? 'Máy chủ phản hồi quá chậm. Kiểm tra mạng rồi thử lại.'
        : 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.',
      { isNetwork: true },
    );
  }

  static fromResponse(status: number, body: unknown): ApiError {
    let code: string | null = null;
    let message: string | null = null;
    let details: unknown;
    if (body && typeof body === 'object') {
      const b = body as Record<string, unknown>;
      if (typeof b.error_code === 'string') code = b.error_code;
      if (typeof b.message === 'string') message = b.message;
      else if (Array.isArray(b.message) && b.message.length > 0) message = b.message.map(String).join('\n');
      details = b.details;
    }
    return new ApiError(message ?? fallbackMessage(status), { status, errorCode: code, details });
  }
}

function fallbackMessage(status: number): string {
  switch (status) {
    case 401:
      return 'Phiên đăng nhập đã hết hạn.';
    case 403:
      return 'Bạn không có quyền thực hiện thao tác này.';
    case 404:
      return 'Không tìm thấy dữ liệu.';
    case 409:
      return 'Dữ liệu vừa được người khác cập nhật. Hãy tải lại.';
    case 429:
      return 'Gửi quá nhiều yêu cầu. Thử lại sau ít phút.';
  }
  return status >= 500 ? 'Máy chủ đang gặp sự cố. Thử lại sau.' : 'Đã có lỗi xảy ra.';
}
