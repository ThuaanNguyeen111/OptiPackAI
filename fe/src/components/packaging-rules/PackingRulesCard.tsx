import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, ChevronRight, RotateCcw } from 'lucide-react'
import { listPackagingBoxes, type PackagingBox } from '../../api/packaging-catalog.api'
import { getPackingSettings, updatePackingSettings } from '../../api/packing-plan.api'
import { formatApiError } from '../../lib/api'
import { GUIDE_STYLE_PROMPT_MAX_LENGTH, type PackingSettings } from '../../types/packing-plan'
import {
  FieldLabel,
  type SaveState,
  SaveBar,
  Segmented,
  SettingsCard,
  SettingsRow,
  Toggle,
} from './settings-ui'
import { Input, Textarea } from '../ui/Input'
import { Button } from '../ui/Button'
import { LoadingSkeleton } from '../ui/Spinner'
import { cmToMm, gToKgInput, mmToCm } from '../../utils/units'
import { checkTolerance } from '../../lib/weight-tolerance'
import { WeightToleranceFields } from './WeightToleranceFields'

/** Các trường người dùng sửa được — so với bản đã lưu để biết có thay đổi hay không. */
type Draft = Omit<PackingSettings, 'allowReusedBoxForFragile' | 'weightToleranceMinG' | 'weightToleranceMaxG' | 'version' | 'guideStylePrompt' | 'guideStylePromptIsDefault' | 'guidePromptCoreHead' | 'guidePromptCoreTail' | 'guideStylePromptDefault'> & {
  /** null = khôi phục văn phong mặc định khi lưu. */
  guideStyle: string | null
  /** Giữ dạng chữ khi đang gõ ("0,05"); rỗng = không đặt. */
  toleranceMinKg: string
  toleranceMaxKg: string
}

function toDraft(s: PackingSettings): Draft {
  return {
    abnormalWeightThreshold: s.abnormalWeightThreshold,
    toleranceMinKg: s.weightToleranceMinG == null ? '' : gToKgInput(s.weightToleranceMinG),
    toleranceMaxKg: s.weightToleranceMaxG == null ? '' : gToKgInput(s.weightToleranceMaxG),
    fragileCushionMm: s.fragileCushionMm,
    defaultPrefer: s.defaultPrefer,
    maxParcelsPerOrder: s.maxParcelsPerOrder,
    requireScan: s.requireScan,
    requireSealPhoto: s.requireSealPhoto ?? false,
    mailerEnabled: s.mailerEnabled,
    mailerMarginWidthMm: s.mailerMarginWidthMm,
    mailerMarginLengthMm: s.mailerMarginLengthMm,
    mailerMaxThicknessMm: s.mailerMaxThicknessMm,
    splitMinSavingVnd: s.splitMinSavingVnd,
    estFeeFirstStepVnd: s.estFeeFirstStepVnd,
    estFeePerExtraStepVnd: s.estFeePerExtraStepVnd,
    autoRuleMinCount: s.autoRuleMinCount ?? 5,
    autoRuleMinUsers: s.autoRuleMinUsers ?? 2,
    autoRuleReverseToDisable: s.autoRuleReverseToDisable ?? 3,
    proposalExpireDays: s.proposalExpireDays ?? 30,
    guideStyle: s.guideStylePromptIsDefault ? null : s.guideStylePrompt,
  }
}

const round1 = (n: number): number => Math.round(n * 10) / 10

export function PackingRulesCard({
  vi,
  canEdit,
  canEditTolerance,
}: {
  vi: boolean
  canEdit: boolean
  /** Sai số cân chỉ Admin chỉnh (BE cũng chặn). */
  canEditTolerance: boolean
}) {
  const [saved, setSaved] = useState<PackingSettings | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [boxes, setBoxes] = useState<PackagingBox[] | null>(null)
  const [saving, setSaving] = useState(false)
  const [justSaved, setJustSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    void getPackingSettings()
      .then((s) => {
        if (!alive) return
        setSaved(s)
        setDraft(toDraft(s))
      })
      .catch((err: unknown) => alive && setError(formatApiError(err)))
    void listPackagingBoxes(false)
      .then((rows) => alive && setBoxes(rows))
      .catch(() => alive && setBoxes([]))
    return () => {
      alive = false
    }
  }, [])

  const dirty = useMemo(
    () => saved !== null && draft !== null && JSON.stringify(toDraft(saved)) !== JSON.stringify(draft),
    [saved, draft],
  )
  const state: SaveState = saving ? 'saving' : dirty ? 'dirty' : justSaved ? 'saved' : 'idle'

  function patch(next: Partial<Draft>) {
    setJustSaved(false)
    setDraft((d) => (d ? { ...d, ...next } : d))
  }

  async function save() {
    if (!saved || !draft) return
    const tolerance = checkTolerance(draft.toleranceMinKg, draft.toleranceMaxKg, vi)
    if (tolerance.minError || tolerance.maxError) {
      setError(vi ? 'Kiểm tra lại ô sai số cân.' : 'Check the weight tolerance fields.')
      return
    }
    if (canEditTolerance && (draft.abnormalWeightThreshold < 0.01 || draft.abnormalWeightThreshold > 0.5)) {
      setError(vi ? 'Tỷ lệ lệch cân từ 1% đến 50%.' : 'Weight ratio must be 1–50%.')
      return
    }
    if (badParcels) {
      setError(vi ? 'Số kiện tối đa mỗi đơn từ 1 đến 20, hoặc để trống.' : 'Max parcels is 1–20, or empty.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const styleChanged = draft.guideStyle !== toDraft(saved).guideStyle
      const next = await updatePackingSettings({
        ...(saved.version != null ? { expected_version: saved.version } : {}),
        // Người không được chỉnh sai số thì không gửi: BE giữ nguyên giá trị đang dùng.
        ...(canEditTolerance
          ? {
              abnormal_weight_threshold: draft.abnormalWeightThreshold,
              weight_tolerance_min_g: tolerance.minG,
              weight_tolerance_max_g: tolerance.maxG,
            }
          : {}),
        fragile_cushion_mm: draft.fragileCushionMm,
        default_prefer: draft.defaultPrefer,
        max_parcels_per_order: draft.maxParcelsPerOrder,
        require_scan: draft.requireScan,
        require_seal_photo: draft.requireSealPhoto,
        mailer_enabled: draft.mailerEnabled,
        mailer_margin_width_mm: draft.mailerMarginWidthMm,
        mailer_margin_length_mm: draft.mailerMarginLengthMm,
        mailer_max_thickness_mm: draft.mailerMaxThicknessMm,
        split_min_saving_vnd: draft.splitMinSavingVnd,
        est_fee_first_step_vnd: draft.estFeeFirstStepVnd,
        est_fee_per_extra_step_vnd: draft.estFeePerExtraStepVnd,
        auto_rule_min_count: draft.autoRuleMinCount,
        auto_rule_min_users: draft.autoRuleMinUsers,
        auto_rule_reverse_to_disable: draft.autoRuleReverseToDisable,
        proposal_expire_days: draft.proposalExpireDays,
        // Chỉ gửi khi đổi, để lưu ô khác không biến văn phong mặc định thành "đã chỉnh".
        ...(styleChanged ? { guide_style_prompt: draft.guideStyle } : {}),
      })
      setSaved(next)
      setDraft(toDraft(next))
      setJustSaved(true)
    } catch (err: unknown) {
      setError(formatApiError(err))
    } finally {
      setSaving(false)
    }
  }

  const parcelLimit = draft?.maxParcelsPerOrder ?? null
  const badParcels = parcelLimit !== null && (!Number.isInteger(parcelLimit) || parcelLimit < 1 || parcelLimit > 20)

  const lowBoxes = boxes?.filter((b) => b.stockStatus !== 'in_stock').length ?? 0

  return (
    <SettingsCard
      title={vi ? 'Quy tắc đóng gói' : 'Packing rules'}
      description={
        vi
          ? 'Áp dụng khi tính phương án đóng gói và khi nhân viên đóng kiện.'
          : 'Applied when computing packing plans and while staff pack.'
      }
      footer={
        <SaveBar
          vi={vi}
          state={state}
          error={error}
          label={vi ? 'Lưu quy tắc' : 'Save rules'}
          onSave={() => void save()}
          readOnlyNote={canEdit ? null : vi ? 'Chỉ xem — chủ shop hoặc Admin mới sửa được.' : 'View only — Owner or Admin can edit.'}
        />
      }
    >
      {!draft || !saved ? (
        error ? (
          <p className="py-8 text-sm text-danger">{error}</p>
        ) : (
          <LoadingSkeleton label={vi ? 'Đang tải…' : 'Loading…'} rows={4} className="py-6" />
        )
      ) : (
        <>
          <SettingsRow
            title={vi ? 'Chọn thùng' : 'Box choice'}
            hint={
              <>
                {boxes === null
                  ? vi ? 'Đang đọc danh mục thùng…' : 'Reading box catalog…'
                  : vi
                    ? `Chọn trong ${String(boxes.length)} loại thùng${lowBoxes > 0 ? `, ${String(lowBoxes)} loại sắp hết hoặc hết` : ''}.`
                    : `Picks from ${String(boxes.length)} box types${lowBoxes > 0 ? `, ${String(lowBoxes)} low or out` : ''}.`}{' '}
                <Link
                  to="/app/packaging-materials"
                  className="inline-flex items-center gap-0.5 font-medium text-primary underline-offset-2 hover:underline"
                >
                  {vi ? 'Quản lý thùng' : 'Manage boxes'}
                  <ArrowUpRight className="h-3 w-3" aria-hidden />
                </Link>
              </>
            }
          >
            <div className="space-y-1.5">
              <p id="prefer-label" className="text-xs font-medium text-ink-muted">
                {vi ? 'Ưu tiên' : 'Optimise for'}
              </p>
              <div>
                <Segmented
                  name="prefer"
                  labelledBy="prefer-label"
                  value={draft.defaultPrefer}
                  disabled={!canEdit}
                  onChange={(v) => patch({ defaultPrefer: v })}
                  options={[
                    { value: 'fewest_parcels', label: vi ? 'Ít kiện nhất' : 'Fewest parcels' },
                    { value: 'fullest', label: vi ? 'Đầy thùng nhất' : 'Fullest box' },
                  ]}
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <FieldLabel
                label={vi ? 'Số kiện tối đa mỗi đơn' : 'Max parcels per order'}
                htmlFor="max-parcels"
                hint={vi ? 'Bỏ trống = không giới hạn.' : 'Empty = no limit.'}
              >
                <Input
                  id="max-parcels"
                  type="number"
                  min={1}
                  max={20}
                  inputMode="numeric"
                  disabled={!canEdit}
                  value={draft.maxParcelsPerOrder ?? ''}
                  aria-invalid={badParcels ? true : undefined}
                  onChange={(e) => patch({ maxParcelsPerOrder: e.target.value === '' ? null : Number(e.target.value) })}
                />
                {badParcels ? <p className="text-xs text-danger">{vi ? 'Từ 1 đến 20.' : '1 to 20.'}</p> : null}
              </FieldLabel>
              <FieldLabel
                label={vi ? 'Đệm quanh hàng dễ vỡ (cm)' : 'Fragile cushion (cm)'}
                htmlFor="cushion"
                hint={vi ? 'Mỗi phía, từ 0 đến 5 cm.' : 'Per side, 0–5 cm.'}
              >
                <Input
                  id="cushion"
                  type="number"
                  min={0}
                  max={5}
                  step={0.1}
                  inputMode="decimal"
                  disabled={!canEdit}
                  value={round1(mmToCm(draft.fragileCushionMm))}
                  onChange={(e) => patch({ fragileCushionMm: cmToMm(Number(e.target.value)) })}
                />
              </FieldLabel>
            </div>
          </SettingsRow>

          <SettingsRow
            title={vi ? 'Kiểm tra khi đóng' : 'Checks while packing'}
            hint={vi ? 'Kiện cân ra ngoài sai số cho phép sẽ bị giữ lại chờ xem.' : 'Parcels outside the accepted difference are held for review.'}
          >
            <WeightToleranceFields
              vi={vi}
              canEdit={canEditTolerance}
              lockedNote={canEdit && !canEditTolerance}
              ratio={draft.abnormalWeightThreshold}
              minKg={draft.toleranceMinKg}
              maxKg={draft.toleranceMaxKg}
              onChange={patch}
            />
            <Toggle
              id="require-scan"
              checked={draft.requireScan}
              disabled={!canEdit}
              onChange={(v) => patch({ requireScan: v })}
              label={vi ? 'Bắt buộc quét từng món' : 'Require scanning every item'}
              hint={vi ? 'Tắt lối đóng nhanh không quét.' : 'Disables packing without scanning.'}
            />
            <Toggle
              id="require-seal-photo"
              checked={draft.requireSealPhoto}
              disabled={!canEdit}
              onChange={(v) => patch({ requireSealPhoto: v })}
              label={vi ? 'Bắt buộc chụp ảnh khi niêm phong' : 'Require a photo when sealing'}
              hint={vi ? 'Ảnh làm bằng chứng khi khách khiếu nại thiếu món hoặc hàng bể. Hệ thống không chấm ảnh.' : 'Evidence for missing-item or damage claims. Photos are not checked automatically.'}
            />
          </SettingsRow>

          <SettingsRow
            title={vi ? 'Túi niêm phong' : 'Mailers'}
            hint={vi ? 'Hàng mềm có thể đi túi thay vì thùng khi rẻ hơn.' : 'Soft goods may ship in a mailer when cheaper.'}
          >
            <Toggle
              id="mailer"
              checked={draft.mailerEnabled}
              disabled={!canEdit}
              onChange={(v) => patch({ mailerEnabled: v })}
              label={vi ? 'Cho phép dùng túi niêm phong' : 'Allow mailers'}
              hint={vi ? 'Cần ít nhất 1 túi niêm phong trong danh mục vật tư.' : 'Needs at least one mailer in the catalog.'}
            />
            {draft.mailerEnabled ? (
              <div className="grid gap-3 sm:grid-cols-3">
                {(
                  [
                    ['mailerMarginWidthMm', vi ? 'Lề rộng (cm)' : 'Width margin (cm)'],
                    ['mailerMarginLengthMm', vi ? 'Lề dài, gồm nắp (cm)' : 'Length margin (cm)'],
                    ['mailerMaxThicknessMm', vi ? 'Dày tối đa (cm)' : 'Max thickness (cm)'],
                  ] as const
                ).map(([key, label]) => (
                  <FieldLabel key={key} label={label} htmlFor={key}>
                    <Input
                      id={key}
                      type="number"
                      min={0}
                      step={0.1}
                      inputMode="decimal"
                      disabled={!canEdit}
                      value={round1(mmToCm(draft[key]))}
                      onChange={(e) => patch({ [key]: cmToMm(Number(e.target.value)) })}
                    />
                  </FieldLabel>
                ))}
                {(
                  [
                    ['splitMinSavingVnd', vi ? 'Tách túi + thùng khi rẻ hơn (đ)' : 'Split if it saves (VND)'],
                    ['estFeeFirstStepVnd', vi ? 'Cước ước tính bậc đầu (đ)' : 'Est. first-step fee (VND)'],
                    ['estFeePerExtraStepVnd', vi ? 'Cước mỗi bậc thêm (đ)' : 'Est. fee per extra step (VND)'],
                  ] as const
                ).map(([key, label]) => (
                  <FieldLabel key={key} label={label} htmlFor={key}>
                    <Input
                      id={key}
                      type="number"
                      min={0}
                      step={500}
                      inputMode="numeric"
                      disabled={!canEdit}
                      value={draft[key]}
                      onChange={(e) => patch({ [key]: Number(e.target.value) })}
                    />
                  </FieldLabel>
                ))}
                <p className="text-xs text-ink-subtle sm:col-span-3">
                  {vi
                    ? 'Cước ở đây chỉ để so phương án lúc tính. Phí thật do hãng vận chuyển báo khi tạo vận đơn.'
                    : 'Fees here only rank options. The carrier quotes the real fee.'}
                </p>
              </div>
            ) : null}
          </SettingsRow>

          <SettingsRow
            title={vi ? 'Tự học từ cấu hình lại' : 'Learning from reconfigured plans'}
            hint={
              vi
                ? 'Người đóng đổi thùng hoặc đổi thứ tự đặt món khi cấu hình lại kế hoạch. Cách sửa lặp lại đủ nhiều thì tự thành luật cho các kiện cùng loại hàng.'
                : 'Packers change boxes or the placing order when reconfiguring a plan. A change repeated often enough becomes a rule for parcels with the same kinds of items.'
            }
          >
            <div className="grid gap-3 sm:grid-cols-2">
              {(
                [
                  ['autoRuleMinCount', vi ? 'Tự thành luật sau số lần' : 'Becomes a rule after (times)', 2, 100],
                  ['autoRuleMinUsers', vi ? 'Từ ít nhất số người' : 'From at least (people)', 1, 20],
                  ['autoRuleReverseToDisable', vi ? 'Tự tắt luật khi bị sửa ngược số lần' : 'Rule turns off after reversals (times)', 1, 100],
                  ['proposalExpireDays', vi ? 'Đề xuất lẻ hết hạn sau số ngày' : 'One-off proposals expire after (days)', 1, 365],
                ] as const
              ).map(([key, label, min, max]) => (
                <FieldLabel key={key} label={label} htmlFor={key}>
                  <Input
                    id={key}
                    type="number"
                    min={min}
                    max={max}
                    step={1}
                    inputMode="numeric"
                    disabled={!canEdit}
                    value={draft[key] ?? ''}
                    onChange={(e) => patch({ [key]: Math.min(max, Math.max(min, Math.round(Number(e.target.value)) || min)) })}
                  />
                </FieldLabel>
              ))}
              <p className="text-xs text-ink-subtle sm:col-span-2">
                {vi
                  ? 'Chỉ tự thành luật khi không ai sửa ngược lại. Luật tự tắt cần ít nhất 2 người sửa ngược. Câu chữ của hướng dẫn không bao giờ tự áp, luôn chờ Admin duyệt.'
                  : 'A change only becomes a rule when nobody reverses it. Turning a rule off needs at least 2 people reversing it. Guide wording never applies by itself; an admin always approves it.'}
              </p>
            </div>
          </SettingsRow>

          <GuideStyleRow vi={vi} canEdit={canEdit} saved={saved} value={draft.guideStyle} onChange={(v) => patch({ guideStyle: v })} />
        </>
      )}
    </SettingsCard>
  )
}

function GuideStyleRow({
  vi,
  canEdit,
  saved,
  value,
  onChange,
}: {
  vi: boolean
  canEdit: boolean
  saved: PackingSettings
  value: string | null
  onChange: (next: string | null) => void
}) {
  const text = value ?? saved.guideStylePromptDefault
  const isDefault = value === null
  return (
    <SettingsRow
      title={vi ? 'Văn phong hướng dẫn AI' : 'AI guide style'}
      hint={
        vi
          ? 'Cách AI viết từng bước đóng gói cho nhân viên. Phần luật bắt buộc và khuôn kết quả cố định, không sửa ở đây.'
          : 'How the AI words each packing step. The mandatory rules and output format are fixed.'
      }
    >
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="guide-style" className="text-xs font-medium text-ink-muted">
            {vi ? 'Văn phong' : 'Style'}{' '}
            <span className="font-normal text-ink-subtle">
              · {isDefault ? (vi ? 'mặc định' : 'default') : vi ? 'đã chỉnh' : 'customised'}
            </span>
          </label>
          {canEdit && !isDefault ? (
            <Button variant="ghost" size="sm" onClick={() => onChange(null)} className="text-xs">
              <RotateCcw className="h-3 w-3" aria-hidden />
              {vi ? 'Về mặc định' : 'Reset to default'}
            </Button>
          ) : null}
        </div>
        <Textarea
          id="guide-style"
          rows={6}
          disabled={!canEdit}
          maxLength={GUIDE_STYLE_PROMPT_MAX_LENGTH}
          value={text}
          onChange={(e) => onChange(e.target.value)}
          className="font-mono"
        />
        <p className="text-right text-xs tabular-nums text-ink-subtle">
          {text.length.toLocaleString(vi ? 'vi-VN' : 'en-US')}/{GUIDE_STYLE_PROMPT_MAX_LENGTH.toLocaleString(vi ? 'vi-VN' : 'en-US')}
        </p>
      </div>
      <details className="group rounded-lg border border-line">
        <summary className="cursor-pointer list-none rounded-lg px-3 py-2 text-xs font-medium text-ink-muted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 [&::-webkit-details-marker]:hidden">
          <ChevronRight className="mr-1 inline h-3.5 w-3.5 align-[-2px] transition-transform duration-200 group-open:rotate-90" aria-hidden />
          {vi ? 'Xem toàn bộ prompt gửi cho AI' : 'View the full prompt sent to the AI'}
        </summary>
        <div className="space-y-2 border-t border-line px-3 py-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-ink-muted">
          <p>{saved.guidePromptCoreHead}</p>
          <p className="rounded-md bg-primary/10 px-2 py-1 text-ink">{text}</p>
          <p>{saved.guidePromptCoreTail}</p>
        </div>
      </details>
    </SettingsRow>
  )
}
