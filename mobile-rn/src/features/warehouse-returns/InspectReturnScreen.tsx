import { useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { ScanCamera } from '@/components/ScanCamera';
import { PhotoCapture } from '@/components/PhotoCapture';
import { Alert } from '@/components/ui/Alert';
import { LocationBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Segmented } from '@/components/ui/Segmented';
import { Sheet } from '@/components/ui/Sheet';
import { Text } from '@/components/ui/Text';
import { uploadProofPhotos } from '@/features/proof-photos/proof-photos';
import { ApiError } from '@/lib/api/api-error';
import { errorMessage } from '@/lib/errors';
import { RETURN_TYPE_LABELS, type ReturnRequest } from '@optipack/ops-core/returns';
import { INSPECT_OPTIONS, draftFor, missingBins, otherBinMessage, type InspectDraft } from './warehouse-returns-model';
import { warehouseReturns } from './warehouse-returns-repository';

/** Kiểm hàng hoàn: mỗi dòng chọn Nhập lại ô (quét mã ô) / Cách ly / Loại bỏ, kèm ảnh tình trạng. */
export function InspectReturnScreen({ id }: { id: string }): React.JSX.Element {
  const [slip, setSlip] = useState<ReturnRequest | null>(null);
  const [lines, setLines] = useState<InspectDraft[]>([]);
  const [photos, setPhotos] = useState<string[]>([]);
  const [scanFor, setScanFor] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState<string | null>(null);
  // Ảnh đã tải lên cho đúng bộ ảnh đang chọn: gửi lại sau khi xác nhận ô khác thì không tải lại.
  const uploaded = useRef<{ key: string; urls: string[] } | null>(null);

  useEffect(() => {
    warehouseReturns.get(id)
      .then((next) => { setSlip(next); setLines(draftFor(next)); })
      .catch((err: unknown) => setError(errorMessage(err)));
  }, [id]);

  const update = (index: number, patch: Partial<InspectDraft>) => setLines(lines.map((line, i) => (i === index ? { ...line, ...patch } : line)));

  async function pickBin(index: number, code: string) {
    setError('');
    try {
      update(index, { bin: await warehouseReturns.binByCode(code) });
    } catch (err) {
      setError(err instanceof ApiError && err.status === 404 ? `Không thấy ô ${code} trong kho.` : errorMessage(err));
    }
  }

  async function submit(confirmOtherBin: boolean) {
    if (!slip) return;
    setBusy(true);
    setError('');
    try {
      const key = photos.join('|');
      if (uploaded.current?.key !== key) uploaded.current = { key, urls: await uploadProofPhotos(photos) };
      await warehouseReturns.inspect(slip, lines, uploaded.current.urls, confirmOtherBin);
      setConfirm(null);
      router.back();
    } catch (err) {
      const ask = otherBinMessage(err);
      if (ask) setConfirm(ask);
      else setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (!slip) {
    return (
      <View className="flex-1 p-4">
        {error ? <Alert tone="danger">{error}</Alert> : <Text className="text-ink-muted">Đang tải phiếu…</Text>}
      </View>
    );
  }

  const missing = missingBins(lines);

  return (
    <ScrollView contentContainerClassName="gap-4 p-4 pb-10" keyboardShouldPersistTaps="handled">
      <Card className="gap-1 p-4">
        <Text className="font-mono text-lg">{slip.rmaCode}</Text>
        <Text className="text-ink-muted">{[RETURN_TYPE_LABELS[slip.type]?.vi, slip.orderGroupCode].filter(Boolean).join(' · ')}</Text>
      </Card>
      {error ? <Alert tone="danger">{error}</Alert> : null}

      {lines.map((line, index) => (
        <Card key={`${line.sellerSku}-${String(index)}`} className="gap-3 p-4">
          <View className="flex-row justify-between gap-3">
            <Text className="min-w-0 flex-1 font-mono text-base">{line.sellerSku}</Text>
            <Text className="font-medium tabular-nums">×{line.quantity}</Text>
          </View>
          <Segmented value={line.result} options={INSPECT_OPTIONS} onChange={(result) => update(index, { result })} disabled={busy} />
          {line.result === 'restock' ? (
            <View className="flex-row items-center gap-3">
              {line.bin ? <LocationBadge bin={line.bin.code} large /> : <Text className="min-w-0 flex-1 text-ink-muted">Chưa chọn ô.</Text>}
              {line.bin ? <View className="flex-1" /> : null}
              <Button size="md" variant="secondary" disabled={busy} onPress={() => setScanFor(index)}>{line.bin ? 'Quét ô khác' : 'Quét mã ô'}</Button>
            </View>
          ) : null}
        </Card>
      ))}

      <PhotoCapture label="Ảnh tình trạng hàng (không bắt buộc)" photos={photos} onChange={setPhotos} disabled={busy} />
      {missing.length > 0 ? <Text className="text-ink-muted">Còn {missing.length} dòng nhập lại chưa quét ô.</Text> : null}
      <Button loading={busy} disabled={missing.length > 0} onPress={() => void submit(false)}>Lưu kết quả kiểm</Button>

      {scanFor !== null ? (
        <ScanCamera
          title={`Quét ô cho ${lines[scanFor]?.sellerSku ?? ''}`}
          hint="Đưa mã trên nhãn ô kệ vào khung."
          onClose={() => setScanFor(null)}
          onScan={(code) => { const index = scanFor; setScanFor(null); void pickBin(index, code); }}
        />
      ) : null}
      {confirm ? (
        <Sheet title="SKU đã ở ô khác" onClose={() => setConfirm(null)}>
          <Text className="text-base">{confirm}</Text>
          <Button loading={busy} onPress={() => void submit(true)}>Vẫn nhập vào ô đã chọn</Button>
          <Button variant="secondary" disabled={busy} onPress={() => setConfirm(null)}>Chọn ô khác</Button>
        </Sheet>
      ) : null}
    </ScrollView>
  );
}
