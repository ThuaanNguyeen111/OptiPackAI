import { useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { PhotoCapture } from '@/components/PhotoCapture';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Checkbox } from '@/components/ui/Checkbox';
import { Input } from '@/components/ui/Input';
import { Segmented } from '@/components/ui/Segmented';
import { Sheet } from '@/components/ui/Sheet';
import { Text } from '@/components/ui/Text';
import { uploadProofPhotos } from '@/features/proof-photos/proof-photos';
import { packing } from '@/features/packing/packing-repository';
import { errorMessage } from '@/lib/errors';
import { ApiError } from '@/lib/api/api-error';
import { RefundCard } from '@/features/returns/RefundCard';
import { preferredReturnedPackaging, type ReturnedPackagingHint } from '@optipack/ops-core/return-inspect-defaults';
import { RETURN_TYPE_LABELS, type ReturnRequest } from '@optipack/ops-core/returns';
import { INSPECT_OPTIONS, draftFor, missingBins, otherBinMessage, packagingInput, preferredReturnBin, type InspectDraft } from './warehouse-returns-model';
import { warehouseReturns } from './warehouse-returns-repository';
import { ReturnBinPicker, ReturnWarehousePicker, useReturnStock } from './ReturnStockPicker';
import { SealPhotos } from './SealPhotos';

/** Kiểm hàng hoàn: mỗi dòng chọn Nhập lại ô (quét mã ô) / Loại bỏ, kèm ảnh tình trạng. */
export function InspectReturnScreen({ id }: { id: string }): React.JSX.Element {
  const selection = useReturnStock();
  const [slip, setSlip] = useState<ReturnRequest | null>(null);
  const [lines, setLines] = useState<InspectDraft[]>([]);
  const [photos, setPhotos] = useState<string[]>([]);
  const [hint, setHint] = useState<ReturnedPackagingHint | null>(null);
  const [hintLoading, setHintLoading] = useState(true);
  const [materialCode, setMaterialCode] = useState<string | null>(null);
  const [materialQuantity, setMaterialQuantity] = useState<string | null>(null);
  const [usable, setUsable] = useState(true);
  const [labelRemoved, setLabelRemoved] = useState(false);
  /** Mã vật liệu chỉ dùng một lần (VD túi niêm phong): luôn Loại bỏ, không cho chọn dùng lại. */
  const [singleUse, setSingleUse] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const submitting = useRef(false);
  // Ảnh đã tải lên cho đúng bộ ảnh đang chọn: gửi lại sau khi xác nhận ô khác thì không tải lại.
  const uploaded = useRef<{ key: string; urls: string[] } | null>(null);

  useEffect(() => {
    let active = true;
    warehouseReturns.get(id).then(async (next) => {
      if (!active) return;
      setSlip(next);
      setLines(draftFor(next));
      const plan = await packing.plan(next.orderGroupId).catch(() => null);
      if (active) setHint(preferredReturnedPackaging(plan?.parcels));
    }).catch((err: unknown) => { if (active) setError(errorMessage(err)); })
      .finally(() => { if (active) setHintLoading(false); });
    return () => { active = false; };
  }, [id, attempt]);

  useEffect(() => {
    let active = true;
    // Không tải được danh mục thì vẫn kiểm bình thường: máy chủ chặn lúc lưu và mã đó được khóa lại (submit).
    warehouseReturns.singleUseCodes()
      .then((codes) => { if (active) setSingleUse((current) => new Set([...current, ...codes])); })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);

  const update = (index: number, patch: Partial<InspectDraft>) => setLines((current) => current.map((line, i) => (i === index ? { ...line, ...patch } : line)));

  const filledLines = lines.map((line) => ({
    ...line,
    bin: line.bin?.warehouseId === selection.stock?.warehouse.id ? line.bin : preferredReturnBin(line.sellerSku, selection.stock),
  }));
  const packagingCode = materialCode ?? hint?.materialCode ?? '';
  const packagingKey = packagingCode.trim().toUpperCase();
  const locked = singleUse.has(packagingKey);
  const canReuse = usable && !locked;
  const packagingDraft = { code: packagingCode, quantity: materialQuantity ?? String(hint?.quantity ?? 1), usable: canReuse, labelRemoved };
  const missing = missingBins(filledLines);

  async function submit(confirmOtherBin: boolean) {
    if (!slip || submitting.current || missing.length > 0 || hintLoading || slip.status !== 'received') return;
    let packaging;
    try {
      packaging = packagingInput(packagingDraft, selection.warehouse?.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kiểm tra thông tin vật tư hoàn.');
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError('');
    setConfirm(null);
    try {
      const key = photos.join('|');
      if (uploaded.current?.key !== key) uploaded.current = { key, urls: await uploadProofPhotos(photos) };
      await warehouseReturns.inspect(slip, filledLines, uploaded.current.urls, confirmOtherBin, packaging);
      setConfirm(null);
      router.back();
    } catch (err) {
      const ask = otherBinMessage(err);
      if (ask) setConfirm(ask);
      else if (err instanceof ApiError && err.errorCode === 'PKG_MATERIAL_NOT_REUSABLE') setSingleUse((current) => new Set([...current, packagingKey]));
      else setError(errorMessage(err));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  if (!slip) {
    return (
      <View className="flex-1 gap-3 p-4">
        {error ? <Alert tone="danger">{error}</Alert> : <Text className="text-ink-muted">Đang tải phiếu…</Text>}
        {error ? <Button variant="secondary" onPress={() => { setError(''); setHintLoading(true); setAttempt((n) => n + 1); }}>Tải lại</Button> : null}
      </View>
    );
  }

  if (slip.status !== 'received') return <Alert tone="warning" className="m-4">Phiếu này hiện không ở bước chờ kiểm. Quay lại danh sách hoàn hàng.</Alert>;

  return (
    <ScrollView contentContainerClassName="gap-4 p-4 pb-10" keyboardShouldPersistTaps="handled">
      <Card className="gap-3 p-4">
        <Text className="font-mono text-lg">{slip.rmaCode}</Text>
        <Text className="text-ink-muted">{[RETURN_TYPE_LABELS[slip.type]?.vi, slip.orderGroupCode].filter(Boolean).join(' · ')}</Text>
        <SealPhotos groupId={slip.orderGroupId} />
      </Card>
      <RefundCard slip={slip} />
      <ReturnWarehousePicker selection={selection} disabled={busy} />

      {filledLines.map((line, index) => (
        <Card key={`${line.sellerSku}-${String(index)}`} className="gap-3 p-4">
          <View className="flex-row justify-between gap-3">
            <View className="min-w-0 flex-1">
              {slip.items[index]?.name ? <Text className="text-base font-semibold">{[slip.items[index].name, slip.items[index].variation].filter(Boolean).join(' · ')}</Text> : null}
              <Text className={slip.items[index]?.name ? 'font-mono text-ink-muted' : 'font-mono text-base'}>{line.sellerSku}</Text>
            </View>
            <Text className="font-medium tabular-nums">×{line.quantity}</Text>
          </View>
          {slip.items[index]?.reasonLabel ? <Text className="text-ink-muted">{slip.items[index].reasonLabel}</Text> : null}
          <Text className="font-medium">Kết quả kiểm</Text>
          <Segmented value={line.result} options={INSPECT_OPTIONS} onChange={(result) => update(index, { result })} disabled={busy} />
          {line.result === 'restock' ? (
            <ReturnBinPicker stock={selection.stock} sku={line.sellerSku} value={line.bin} onChange={(bin) => update(index, { bin })} disabled={busy} />
          ) : null}
        </Card>
      ))}

      <PhotoCapture label="Ảnh tình trạng hàng (không bắt buộc)" photos={photos} onChange={setPhotos} disabled={busy} />
      <Card className="gap-3 p-4">
        <Text className="text-base font-semibold">Thùng / vật tư hoàn</Text>
        <Text className="text-ink-muted">{hintLoading ? 'Đang tải vật tư từ kiện đã đóng…' : hint ? 'Từ kiện đã đóng, sửa nếu khác.' : 'Không bắt buộc nếu không thu hồi thùng.'}</Text>
        <Input label="Mã thùng hoặc vật tư" accessibilityLabel="Mã thùng hoặc vật tư" placeholder="CTN-009" autoCapitalize="characters" autoCorrect={false} maxLength={20}
          value={packagingDraft.code} onChangeText={(code) => { setMaterialCode(code.toUpperCase()); setLabelRemoved(false); }} editable={!busy} />
        {packagingDraft.code.trim() ? (
          <>
            <Input label="Số lượng" accessibilityLabel="Số lượng vật tư hoàn" inputMode="numeric" maxLength={4} value={packagingDraft.quantity}
              onChangeText={setMaterialQuantity} editable={!busy} />
            <Text className="font-medium">Còn dùng lại được không?</Text>
            <Segmented value={canReuse ? 'reuse' : 'discard'} options={[{ value: 'reuse', label: 'Dùng lại được', disabled: locked }, { value: 'discard', label: 'Loại bỏ' }]}
              disabled={busy} onChange={(result) => { if (!locked) setUsable(result === 'reuse'); }} />
            {locked ? (
              <Alert tone="warning" title={`${packagingKey} không tái sử dụng được`}>
                Vật liệu này chỉ dùng một lần, nên hệ thống tự chọn «Loại bỏ» và không cộng vào tồn. Không thể chuyển sang «Dùng lại được».
              </Alert>
            ) : null}
            {canReuse ? <Checkbox checked={labelRemoved} label="Đã gỡ nhãn vận chuyển cũ" onChange={(checked) => { if (!busy) setLabelRemoved(checked); }} /> : null}
          </>
        ) : null}
      </Card>
      {missing.length > 0 ? <Text className="text-ink-muted">Còn {missing.length} dòng nhập lại chưa chọn ô.</Text> : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Button loading={busy} disabled={missing.length > 0 || hintLoading} onPress={() => void submit(false)}>Lưu kết quả kiểm</Button>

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
