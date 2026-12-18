import { api } from '@/features/auth/auth-store';
import { ApiError } from '@/lib/api/api-error';

/** Khớp `MAX_PROOF_PHOTOS` của BE (proof-photo.util.ts). */
export const MAX_PROOF_PHOTOS = 3;

/** Ảnh chụp trên máy (uri file). Gửi lên `POST /proof-photos` lúc bấm lưu, không gửi trước. */
export async function uploadProofPhotos(uris: string[]): Promise<string[]> {
  if (uris.length === 0) return [];
  const form = new FormData();
  uris.slice(0, MAX_PROOF_PHOTOS).forEach((uri, index) => {
    // React Native nhận { uri, name, type } thay cho Blob.
    form.append('files', { uri, name: `photo-${String(index + 1)}.jpg`, type: 'image/jpeg' } as unknown as Blob);
  });
  const res = (await api.post('/proof-photos', form)) as { photos?: { url?: unknown }[] } | null;
  const urls = (res?.photos ?? []).map((photo) => photo.url).filter((url): url is string => typeof url === 'string');
  if (urls.length !== Math.min(uris.length, MAX_PROOF_PHOTOS)) {
    throw new ApiError('Không lưu được ảnh. Thử lại.', { status: 502 });
  }
  return urls;
}
