import { useEffect, useMemo, useState } from 'react'
import { Lock, Play, XCircle } from 'lucide-react'
import { type AiTaskKey, type AiTaskSettings, type AiTaskTry, getAiSettings, tryAiTask, updateAiSettings } from '../../api/ai-settings.api'
import { formatApiError } from '../../lib/api'
import { FieldLabel, type SaveState, SaveBar, SettingsCard, SettingsRow } from './settings-ui'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { LoadingSkeleton, Spinner } from '../ui/Spinner'
import { MAX_TOKENS_MAX, MAX_TOKENS_MIN, prettyJson, type Row, rowError } from './ai-task-params'

type Draft = Record<AiTaskKey, Row>

const TASK_TEXT: Record<AiTaskKey, { vi: string; en: string; viHint: string; enHint: string }> = {
  packing_guide: {
    vi: 'Viết hướng dẫn đóng gói',
    en: 'Write packing guides',
    viHint: 'Viết lời từng bước cho nhân viên. Thứ tự, vị trí và số liệu do bộ giải tính sẵn; câu sai thì dùng câu mẫu.',
    enHint: 'Writes step-by-step wording. Order, positions and numbers come from the solver; bad output falls back to templates.',
  },
  choice_explanation: {
    vi: 'Giải thích tab "Vì sao chọn"',
    en: 'Explain the "Why this box" tab',
    viHint: 'Viết lời giải thích vì sao chọn thùng này. Số liệu được kiểm lại, sai số thì dùng bản viết sẵn.',
    enHint: 'Explains why this box was picked. Numbers are re-checked; a mismatch falls back to the prepared text.',
  },
  consolidation_rule: {
    vi: 'Dịch câu quy tắc gộp đơn',
    en: 'Translate consolidation rules',
    viHint: 'Đổi câu Admin gõ thành quy tắc gộp đơn cho hệ thống chạy.',
    enHint: 'Turns an Admin sentence into a consolidation rule the system runs.',
  },
  model_prompt: {
    vi: 'Dựng khung 3D từ mô tả',
    en: 'Pick a 3D frame from a description',
    viHint: 'Chọn khung 3D có sẵn trong thư viện giống món hàng nhất.',
    enHint: 'Picks the closest 3D frame from the library.',
  },
  receipt_ocr: {
    vi: 'Đọc ảnh phiếu nhà cung cấp',
    en: 'Read supplier slips',
    viHint: 'Đọc tên hàng và số lượng trên ảnh phiếu. Với Groq, max tokens luôn bị giữ dưới 950 vì giới hạn token mỗi phút.',
    enHint: 'Reads item names and quantities from slip photos. On Groq, max tokens stays under 950 because of the per-minute limit.',
  },
}

function toDraft(tasks: AiTaskSettings[]): Draft {
  return Object.fromEntries(
    tasks.map((t) => [t.task, { temperature: String(t.temperature), maxTokens: t.maxTokens === null ? '' : String(t.maxTokens) }]),
  ) as Draft
}

function toBody(row: Row): { temperature: number; max_tokens: number | null } {
  return { temperature: Number(row.temperature), max_tokens: row.maxTokens.trim() === '' ? null : Number(row.maxTokens) }
}

function defaultLabel(t: AiTaskSettings, vi: boolean): string {
  const max = t.defaultMaxTokens === null ? (vi ? 'không giới hạn' : 'no limit') : String(t.defaultMaxTokens)
  return vi ? `Mặc định: ${String(t.defaultTemperature)} · ${max}` : `Default: ${String(t.defaultTemperature)} · ${max}`
}

export function AiTaskParamsCard({ vi }: { vi: boolean }) {
  const [saved, setSaved] = useState<AiTaskSettings[] | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [saving, setSaving] = useState(false)
  const [justSaved, setJustSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    void getAiSettings()
      .then((s) => {
        if (!alive) return
        setSaved(s.tasks)
        setDraft(toDraft(s.tasks))
      })
      .catch((err: unknown) => alive && setError(formatApiError(err)))
    return () => {
      alive = false
    }
  }, [])

  const dirty = useMemo(
    () => saved !== null && draft !== null && JSON.stringify(toDraft(saved)) !== JSON.stringify(draft),
    [saved, draft],
  )
  const invalid = draft !== null && Object.values(draft).some((row) => rowError(row, vi) !== null)
  const state: SaveState = saving ? 'saving' : dirty ? 'dirty' : justSaved ? 'saved' : 'idle'

  function patch(task: AiTaskKey, next: Partial<Row>) {
    setJustSaved(false)
    setDraft((d) => (d ? { ...d, [task]: { ...d[task], ...next } } : d))
  }

  async function save() {
    if (!saved || !draft || invalid) return
    setSaving(true)
    setError(null)
    try {
      const next = await updateAiSettings({ tasks: saved.map((t) => ({ task: t.task, ...toBody(draft[t.task]) })) })
      setSaved(next.tasks)
      setDraft(toDraft(next.tasks))
      setJustSaved(true)
    } catch (err: unknown) {
      setError(formatApiError(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <SettingsCard
      title={vi ? 'Tham số AI theo từng việc' : 'AI parameters per task'}
      description={
        vi
          ? 'Mỗi việc gọi AI có tham số riêng. AI chỉ viết lời và đọc chữ; chọn thùng, xếp hàng và tính số do bộ giải làm, nên đổi tham số ở đây không đổi kết quả đóng gói. Số mới áp dụng từ lượt gọi AI kế tiếp; hướng dẫn đã viết giữ nguyên tới khi bấm Tính lại.'
          : 'Each AI task has its own parameters. AI only writes wording and reads text; box choice, placement and numbers come from the solver, so these settings never change packing results. New values apply from the next AI call; guides already written stay until you recompute.'
      }
      footer={
        <SaveBar
          vi={vi}
          state={state}
          error={error ?? (invalid ? (vi ? 'Có ô nhập chưa hợp lệ.' : 'Some fields are invalid.') : null)}
          label={vi ? 'Lưu tham số' : 'Save parameters'}
          onSave={() => void save()}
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
          <ParamGuide vi={vi} />
          {saved.map((t) => (
            <TaskRow key={t.task} task={t} row={draft[t.task]} vi={vi} onChange={(next) => patch(t.task, next)} />
          ))}
        </>
      )}
    </SettingsCard>
  )
}

function TaskRow({
  task,
  row,
  vi,
  onChange,
}: {
  task: AiTaskSettings
  row: Row
  vi: boolean
  onChange: (next: Partial<Row>) => void
}) {
  const [trying, setTrying] = useState(false)
  const [result, setResult] = useState<AiTaskTry | null>(null)
  const text = TASK_TEXT[task.task]
  const err = rowError(row, vi)
  const id = `ai-task-${task.task}`

  async function runTry() {
    setTrying(true)
    setResult(null)
    try {
      setResult(await tryAiTask(task.task, toBody(row)))
    } catch (e: unknown) {
      setResult({ ok: false, latencyMs: 0, content: null, finishReason: null, promptTokens: null, completionTokens: null, error: formatApiError(e) })
    } finally {
      setTrying(false)
    }
  }

  return (
    <SettingsRow title={vi ? text.vi : text.en} hint={vi ? text.viHint : text.enHint}>
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-36">
          <FieldLabel
            label="Temperature"
            htmlFor={`${id}-t`}
            hint={task.locked ? (vi ? 'Khoá ở 0: kết quả cho máy đọc phải ổn định.' : 'Locked at 0: machine-read output must be stable.') : '0 – 1'}
          >
            <div className="relative">
              <Input
                id={`${id}-t`}
                type="number"
                min={0}
                max={1}
                step={0.1}
                inputMode="decimal"
                value={row.temperature}
                disabled={task.locked}
                onChange={(e) => onChange({ temperature: e.target.value })}
              />
              {task.locked ? <Lock className="absolute top-1/2 right-3 h-3.5 w-3.5 -translate-y-1/2 text-ink-subtle" aria-hidden /> : null}
            </div>
          </FieldLabel>
        </div>
        <div className="w-44">
          <FieldLabel label="Max tokens" htmlFor={`${id}-m`} hint={vi ? 'Trống = không giới hạn' : 'Empty = no limit'}>
            <Input
              id={`${id}-m`}
              type="number"
              min={MAX_TOKENS_MIN}
              max={MAX_TOKENS_MAX}
              step={50}
              inputMode="numeric"
              placeholder={vi ? 'Không giới hạn' : 'No limit'}
              value={row.maxTokens}
              onChange={(e) => onChange({ maxTokens: e.target.value })}
            />
          </FieldLabel>
        </div>
        {task.task === 'receipt_ocr' ? null : (
          <Button variant="secondary" onClick={() => void runTry()} disabled={trying || err !== null}>
            {trying ? <Spinner label="" /> : <Play className="h-4 w-4" aria-hidden />}
            {vi ? 'Chạy thử' : 'Try it'}
          </Button>
        )}
      </div>
      <p className="text-xs text-ink-subtle">
        {defaultLabel(task, vi)}
        {task.customized ? (vi ? ' · đang dùng số đã lưu' : ' · using saved values') : ''}
      </p>
      {err ? (
        <p role="alert" className="text-xs text-danger">
          {err}
        </p>
      ) : null}
      <TryResult result={result} vi={vi} />
    </SettingsRow>
  )
}

function TryResult({ result, vi }: { result: AiTaskTry | null; vi: boolean }) {
  if (!result) return null
  if (!result.ok) {
    return (
      <p role="alert" className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
        <XCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        {result.error ?? (vi ? 'Chạy thử thất bại.' : 'Try failed.')}
      </p>
    )
  }
  const tokens =
    result.completionTokens === null
      ? ''
      : vi
        ? ` · ${String(result.promptTokens ?? '?')} token vào, ${String(result.completionTokens)} token ra`
        : ` · ${String(result.promptTokens ?? '?')} in, ${String(result.completionTokens)} out tokens`
  const pretty = prettyJson(result.content)
  const cut = result.finishReason === 'length'
  return (
    <div role="status" className="space-y-2 rounded-lg border border-line bg-surface-sunken px-3 py-2.5">
      <p className="text-xs text-ink-muted">
        {vi ? 'Ca mẫu, đúng câu lệnh của việc thật' : 'Sample case, same prompt as the real task'} · {String(result.latencyMs)} ms{tokens}
      </p>
      {cut || pretty === null ? (
        <p className="text-xs text-warning">
          {vi
            ? `${cut ? 'Câu trả lời bị cắt vì chạm max tokens.' : 'Câu trả lời không đúng khung dữ liệu, thường do max tokens quá thấp nên bị cắt giữa chừng.'} Ở việc thật, câu này sẽ bị bỏ: hệ thống dùng câu mẫu hoặc báo làm bằng tay.`
            : `${cut ? 'The answer was cut off by max tokens.' : 'The answer does not match the data shape, usually because max tokens is too low and it was cut off.'} In real use it is dropped: the template is used or you are asked to do it by hand.`}
        </p>
      ) : null}
      <pre className="max-h-60 overflow-auto font-sans text-sm whitespace-pre-wrap text-ink">{pretty ?? result.content ?? ''}</pre>
    </div>
  )
}

/** Khung "Tìm hiểu thêm": giải thích từng tham số bằng lời dễ hiểu. */
function ParamGuide({ vi }: { vi: boolean }) {
  const rows: [string, string][] = vi
    ? [
        ['Nhà cung cấp / URL', 'AI chạy ở đâu. Mọi nhà cung cấp ở đây đều dùng chuẩn API của OpenAI, nên đổi nhà cung cấp chỉ là đổi địa chỉ, key và tên model.'],
        ['Model', '"Bộ não" được gọi. Model lớn viết hay hơn nhưng chậm và tốn hơn. Model đọc ảnh dùng riêng cho phiếu nhà cung cấp.'],
        ['Temperature', 'Độ "sáng tạo", từ 0 đến 1. Ở 0, cùng câu hỏi luôn ra cùng câu trả lời, nên dùng cho việc cần chính xác. Cao hơn thì câu chữ đa dạng hơn nhưng dễ nói sai số. Hệ thống luôn kiểm lại số liệu, sai thì dùng câu mẫu.'],
        ['Max tokens', 'Độ dài tối đa của câu trả lời. 1 token khoảng ¾ từ tiếng Anh; tiếng Việt tốn token hơn. Đặt thấp quá thì câu bị cắt giữa chừng và hệ thống dùng câu mẫu. Một số model (ví dụ Gemini 2.5) tính cả phần "suy nghĩ" vào số này. Groq còn giới hạn số token mỗi phút.'],
        ['Chờ tối đa (timeout)', 'Chờ AI bao lâu. Hết giờ thì dùng câu mẫu hoặc cho nhập tay, công việc không bị chặn.'],
        ['Định dạng trả về', 'Không chỉnh được. Hệ thống ép AI trả đúng khung dữ liệu (JSON) để kiểm tra được từng trường.'],
        ['Tham số không mở', 'top_p, seed, penalty… không phải nhà cung cấp nào cũng hỗ trợ, và temperature đã đủ để điều chỉnh độ đa dạng, nên không cho chỉnh.'],
      ]
    : [
        ['Provider / URL', 'Where the AI runs. Every provider here speaks the OpenAI API, so switching is just URL, key and model name.'],
        ['Model', 'The "brain" being called. Bigger models write better but are slower and cost more. The image model is used only for supplier slips.'],
        ['Temperature', '"Creativity", 0 to 1. At 0 the same question always gets the same answer, for tasks that must be exact. Higher gives more varied wording but more risk of wrong numbers. Numbers are always re-checked; bad output falls back to templates.'],
        ['Max tokens', 'Maximum answer length (1 token ≈ ¾ of an English word; Vietnamese uses more). Too low cuts the answer and the template is used. Some models (e.g. Gemini 2.5) count "thinking" toward it. Groq also caps tokens per minute.'],
        ['Timeout', 'How long to wait. On timeout the template or manual entry is used; work is never blocked.'],
        ['Response format', 'Not editable. The AI must return a fixed data shape (JSON) so each field can be checked.'],
        ['Not exposed', 'top_p, seed, penalties… are not supported by every provider, and temperature already controls variety.'],
      ]
  return (
    <details className="py-4">
      <summary className="cursor-pointer text-sm font-medium text-primary">{vi ? 'Tìm hiểu thêm: các tham số AI nghĩa là gì?' : 'Learn more: what do the AI parameters mean?'}</summary>
      <dl className="mt-3 space-y-3">
        {rows.map(([term, desc]) => (
          <div key={term} className="grid gap-1 md:grid-cols-[11rem_minmax(0,1fr)] md:gap-4">
            <dt className="text-sm font-semibold text-ink">{term}</dt>
            <dd className="text-sm leading-relaxed text-ink-muted">{desc}</dd>
          </div>
        ))}
      </dl>
    </details>
  )
}
