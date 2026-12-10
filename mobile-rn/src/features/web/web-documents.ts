import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { api } from '@/features/auth/auth-store';
import { env } from '@/lib/env';

/**
 * Trang web xin mở tài liệu (phiếu đơn hàng, nhãn, phiếu bàn giao, phiếu kho — đều là PDF từ BE):
 * WebView Android không mở được PDF dạng blob, nên app tải bằng token của mình rồi mở bảng chia sẻ
 * (chọn In / mở bằng trình xem PDF). Token hết hạn thì làm mới một lần rồi tải lại.
 */
export async function openDocument(path: string): Promise<void> {
  const url = `${env.apiBaseUrl.replace(/\/+$/, '')}${path}`;
  const name = `optipack-${Date.now()}.pdf`;
  let token = await api.accessTokenFor(null);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (!token) throw new Error('Phiên đăng nhập đã hết. Đăng nhập lại rồi in lại.');
    try {
      const file = await File.downloadFileAsync(url, new File(Paths.cache, name), {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/pdf' },
        idempotent: true,
      });
      await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' });
      return;
    } catch (error) {
      if (attempt === 1) throw error;
      token = await api.accessTokenFor(token);
    }
  }
}
