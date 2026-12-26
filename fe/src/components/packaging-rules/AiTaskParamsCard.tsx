import { useEffect, useMemo, useState } from 'react'
import { Lock, LockOpen, Play, RotateCcw, XCircle } from 'lucide-react'
import {
  type AiTaskKey,
  type AiTaskSettings,
  type AiTaskTry,
  type AiTemperatureDemo,
  getAiSettings,
  runTemperatureDemo,
  tryAiTask,
  updateAiSettings,
} from '../../api/ai-settings.api'
import { formatApiError } from '../../lib/api'
import { cn } from '../../lib/cn'
import { type SaveState, SaveBar, SettingsCard } from './settings-ui'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { LoadingSkeleton } from '../ui/Spinner'
import { MAX_TOKENS_MAX, MAX_TOKENS_MIN, prettyJson, type Row, rowError, tryView } from './ai-task-params'

type Draft = Record<AiTaskKey, Row>

/** Một dòng việc: tên · temperature · max tokens · nút. Tiêu đề cột dùng cùng lưới để thẳng hàng. */
const GRID = 'grid items-center gap-x-4 gap-y-2 md:grid-cols-[minmax(0,1fr)_15rem_11rem_9.5rem]'

/**
 * `sample` là mô tả ca mẫu của nút Chạy thử.
 * shortcut: chép tay theo ca mẫu BE đăng ký qua registerTry, BE đổi ca mẫu thì sửa ở đây; cần chính xác tuyệt đối thì cho BE trả kèm.
 */
const TASK_TEXT: Record<AiTaskKey, { vi: string; en: string; viHint: string; enHint: string; viSample: string; enSample: string }> = {
  packing_guide: {
    vi: 'Viết hướng dẫn đóng gói',
    en: 'Write packing guides',
    viHint: 'Viết lời từng bước cho nhân viên; câu sai thì dùng câu mẫu.',
    enHint: 'Writes step-by-step wording; bad output falls back to templates.',
    viSample: 'thùng CTN-015, 1 kính mát dễ vỡ + 2 áo thun',
    enSample: 'box CTN-015, 1 fragile sunglasses + 2 T-shirts',
  },
  choice_explanation: {
    vi: 'Giải thích tab "Vì sao chọn"',
    en: 'Explain the "Why this box" tab',
    viHint: 'Viết lời giải thích vì sao chọn thùng này; lệch số thì dùng bản viết sẵn.',
    enHint: 'Explains why this box was picked; a number mismatch falls back to the prepared text.',
    viSample: 'kiện 3 món, chọn CTN-015 thay vì CTN-020',
    enSample: '3-item parcel, CTN-015 picked over CTN-020',
  },
  consolidation_rule: {
    vi: 'Dịch câu quy tắc gộp đơn',
    en: 'Translate consolidation rules',
    viHint: 'Đổi câu Admin gõ thành quy tắc gộp đơn cho hệ thống chạy.',
    enHint: 'Turns an Admin sentence into a consolidation rule the system runs.',
    viSample: 'câu «Gộp các đơn cùng số điện thoại người nhận trong 24 giờ»',
    enSample: 'the sentence "Gộp các đơn cùng số điện thoại người nhận trong 24 giờ"',
  },
  model_prompt: {
    vi: 'Dựng khung 3D từ mô tả',
    en: 'Pick a 3D frame from a description',
    viHint: 'Chọn khung 3D có sẵn trong thư viện giống món hàng nhất.',
    enHint: 'Picks the closest 3D frame from the library.',
    viSample: 'mô tả «mũ len»',
    enSample: 'the description "mũ len"',
  },
  receipt_ocr: {
    vi: 'Đọc ảnh phiếu nhà cung cấp',
    en: 'Read supplier slips',
    viHint: 'Đọc tên hàng và số lượng trên ảnh phiếu. Với Groq, max tokens luôn bị giữ dưới 950.',
    enHint: 'Reads item names and quantities from slip photos. On Groq, max tokens stays under 950.',
    viSample: '',
    enSample: '',
  },
}

const T_LABEL = { vi: 'Độ đa dạng (temperature)', en: 'Variety (temperature)' }
const M_LABEL = { vi: 'Độ dài tối đa (max tokens)', en: 'Max length (max tokens)' }

function toDraft(tasks: AiTaskSettings[]): Draft {
  return Object.fromEntries(
    tasks.map((t) => [
      t.task,
      { temperature: String(t.temperature), maxTokens: t.maxTokens === null ? '' : String(t.maxTokens) },
    ]),
  ) as Draft
}

function toBody(row: Row): { temperature: number; max_tokens: number | null } {
  return { temperature: Number(row.temperature), max_tokens: row.maxTokens.trim() === '' ? null : Number(row.maxTokens) }
}

const num = (n: number, vi: boolean): string => n.toLocaleString(vi ? 'vi-VN' : 'en-US')

function defaultLabel(t: AiTaskSettings, vi: boolean): string {
  const max = t.defaultMaxTokens === null ? (vi ? 'không giới hạn' : 'no limit') : num(t.defaultMaxTokens, vi)
  return vi ? `Về mặc định (${num(t.defaultTemperature, vi)} · ${max})` : `Reset to default (${num(t.defaultTemperature, vi)} · ${max})`
}

export function AiTaskParamsCard({ vi }: { vi: boolean }) {
  const [saved, setSaved] = useState<AiTaskSettings[] | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [aiOff, setAiOff] = useState(false)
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
        setAiOff(s.source === 'none')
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

  const groups: { title: string; note?: string; tasks: AiTaskSettings[] }[] = saved
    ? [
        { title: vi ? 'Viết cho người đọc' : 'Written for people', tasks: saved.filter((t) => !t.machineRead) },
        {
          title: vi ? 'Trả kết quả cho máy đọc' : 'Machine-read results',
          note: vi
            ? 'Nên để 0 để kết quả ổn định nhất.'
            : 'Keep at 0 for the most stable results.',
          tasks: saved.filter((t) => t.machineRead),
        },
      ].filter((g) => g.tasks.length > 0)
    : []

  return (
    <SettingsCard
      title={vi ? 'Tham số AI theo từng việc' : 'AI parameters per task'}
      description={
        vi
          ? 'AI chỉ viết lời và đọc chữ; chọn thùng, xếp hàng và tính số do bộ giải làm, nên đổi tham số ở đây không đổi kết quả đóng gói. Số mới áp dụng từ lượt gọi AI kế tiếp; hướng dẫn đã viết giữ nguyên tới khi bấm Tính lại.'
          : 'AI only writes wording and reads text; box choice, placement and numbers come from the solver, so these settings never change packing results. New values apply from the next AI call; guides already written stay until you recompute.'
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
          <ParamLegend vi={vi} />
          <TemperatureDemo vi={vi} aiOff={aiOff} />
          {aiOff ? (
            <p role="status" className="py-3 text-sm text-warning">
              {vi
                ? 'AI đang tắt: chưa có API key nên chưa chạy thử được. Nhập key ở thẻ Kết nối AI rồi tải lại trang.'
                : 'AI is off: there is no API key, so tasks cannot be tried. Add a key in the AI connection card and reload.'}
            </p>
          ) : null}
          <div className="py-2">
            <div className={cn(GRID, 'hidden pt-2 text-xs font-medium text-ink-muted md:grid')} aria-hidden>
              <span>{vi ? 'Việc' : 'Task'}</span>
              <span>{vi ? T_LABEL.vi : T_LABEL.en}</span>
              <span>{vi ? M_LABEL.vi : M_LABEL.en}</span>
              <span />
            </div>
            {groups.map((g) => (
              <section key={g.title} className="pt-3">
                <h3 className="text-xs font-semibold text-ink-subtle">
                  {g.title}
                  {g.note ? <span className="font-normal"> · {g.note}</span> : null}
                </h3>
                <div className="divide-y divide-line">
                  {g.tasks.map((t) => (
                    <TaskRow key={t.task} task={t} row={draft[t.task]} vi={vi} aiOff={aiOff} onChange={(next) => patch(t.task, next)} />
                  ))}
                </div>
              </section>
            ))}
          </div>
          <ParamGuide vi={vi} />
        </>
      )}
    </SettingsCard>
  )
}

function TaskRow({
  task,
  row,
  vi,
  aiOff,
  onChange,
}: {
  task: AiTaskSettings
  row: Row
  vi: boolean
  aiOff: boolean
  onChange: (next: Partial<Row>) => void
}) {
  const [trying, setTrying] = useState(false)
  const [tried, setTried] = useState<{ result: AiTaskTry; maxTokens: number | null } | null>(null)
  /** Số 0 hiện ở dạng khoá cho tới khi Admin bấm mở: chốt chống kéo nhầm, chỉ nằm ở giao diện (BE nhận 0–1 cho mọi việc). */
  const [open, setOpen] = useState(false)
  const text = TASK_TEXT[task.task]
  const err = rowError(row, vi)
  const id = `ai-task-${task.task}`
  const body = toBody(row)
  const changed = err === null && (body.temperature !== task.defaultTemperature || body.max_tokens !== task.defaultMaxTokens)
  const locked = body.temperature === 0 && !open
  const mobileLabel = 'mb-1 block text-xs font-medium text-ink-muted md:sr-only'

  async function runTry() {
    setTrying(true)
    setTried(null)
    try {
      setTried({ result: await tryAiTask(task.task, body), maxTokens: body.max_tokens })
    } catch (e: unknown) {
      setTried({
        result: { ok: false, latencyMs: 0, content: null, finishReason: null, promptTokens: null, completionTokens: null, error: formatApiError(e) },
        maxTokens: body.max_tokens,
      })
    } finally {
      setTrying(false)
    }
  }

  return (
    <div className="space-y-2 py-3">
      <div className={GRID}>
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">
            {vi ? text.vi : text.en}
            {changed ? <Badge tone="warning">{vi ? 'Đã đổi' : 'Changed'}</Badge> : null}
          </p>
          <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">{vi ? text.viHint : text.enHint}</p>
          {task.machineRead && err === null && body.temperature !== 0 ? (
            <p className="mt-0.5 text-xs leading-relaxed text-warning">
              {vi ? 'Đang khác 0: kết quả kém ổn định hơn giữa các lần chạy.' : 'Above 0: results are less stable between runs.'}
            </p>
          ) : null}
        </div>

        <div>
          <label htmlFor={`${id}-t`} className={mobileLabel}>
            {vi ? T_LABEL.vi : T_LABEL.en}
          </label>
          <div className="flex items-center gap-2">
            {/* eslint-disable-next-line no-restricted-syntax -- thanh kéo; components/ui chưa có ô kiểu range */}
            <input
              id={`${id}-t`}
              type="range"
              min={0}
              max={1}
              step={0.1}
              value={row.temperature}
              disabled={locked}
              onChange={(e) => {
                setOpen(true) // đang kéo thì không tự khoá khi chạm 0
                onChange({ temperature: e.target.value })
              }}
              className={cn('h-6 min-w-0 flex-1 accent-primary', locked ? 'cursor-not-allowed' : 'cursor-pointer')}
            />
            <output htmlFor={`${id}-t`} className="w-7 text-right text-sm font-semibold text-ink tabular-nums">
              {num(body.temperature, vi)}
            </output>
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              aria-pressed={locked}
              aria-label={locked ? (vi ? 'Mở khoá để chỉnh' : 'Unlock to adjust') : vi ? 'Khoá ở 0' : 'Lock at 0'}
              className={locked ? 'bg-surface-alt text-ink' : undefined}
              onClick={() => {
                if (!locked) onChange({ temperature: '0' })
                setOpen(locked)
              }}
            >
              {locked ? <Lock aria-hidden /> : <LockOpen aria-hidden />}
            </Button>
          </div>
          {/* pr-19 = ô số + nút khoá: hai nhãn nằm đúng hai đầu thanh kéo */}
          <div className="flex justify-between pr-19 text-xs text-ink-subtle" aria-hidden>
            <span>{vi ? 'Ổn định' : 'Stable'}</span>
            <span>{vi ? 'Đa dạng' : 'Varied'}</span>
          </div>
        </div>

        <div>
          <label htmlFor={`${id}-m`} className={mobileLabel}>
            {vi ? M_LABEL.vi : M_LABEL.en}
          </label>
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
        </div>

        <div className="flex items-center gap-1 md:justify-end">
          {changed ? (
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              aria-label={defaultLabel(task, vi)}
              onClick={() => {
                setOpen(false)
                onChange({
                  temperature: String(task.defaultTemperature),
                  maxTokens: task.defaultMaxTokens === null ? '' : String(task.defaultMaxTokens),
                })
              }}
            >
              <RotateCcw aria-hidden />
            </Button>
          ) : null}
          {task.task === 'receipt_ocr' ? (
            <span className="text-xs text-ink-subtle md:text-right">{vi ? 'Cần ảnh phiếu, không chạy thử' : 'Needs a slip photo, no try'}</span>
          ) : (
            <Button
              variant="secondary"
              size="sm"
              loading={trying}
              icon={<Play aria-hidden />}
              onClick={() => void runTry()}
              disabled={aiOff || err !== null}
            >
              {vi ? 'Chạy thử' : 'Try it'}
            </Button>
          )}
        </div>
      </div>
      {err ? (
        <p role="alert" className="text-xs text-danger">
          {err}
        </p>
      ) : null}
      {tried ? <TryResult task={task.task} result={tried.result} maxTokens={tried.maxTokens} vi={vi} /> : null}
    </div>
  )
}

function TryResult({ task, result, maxTokens, vi }: { task: AiTaskKey; result: AiTaskTry; maxTokens: number | null; vi: boolean }) {
  if (!result.ok) {
    return (
      <p role="alert" className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
        <XCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        {result.error ?? (vi ? 'Chạy thử thất bại.' : 'Try failed.')}
      </p>
    )
  }
  const text = TASK_TEXT[task]
  const seconds = num(Math.round(result.latencyMs / 100) / 10, vi)
  const cap = maxTokens === null ? '' : ` / ${num(maxTokens, vi)}`
  const tokens =
    result.completionTokens === null
      ? ''
      : vi
        ? ` · ${result.promptTokens === null ? '?' : num(result.promptTokens, vi)} token vào · ${num(result.completionTokens, vi)}${cap} token ra`
        : ` · ${result.promptTokens === null ? '?' : num(result.promptTokens, vi)} tokens in · ${num(result.completionTokens, vi)}${cap} tokens out`
  const pretty = prettyJson(result.content)
  const view = tryView(task, result.content, vi)
  const cut = result.finishReason === 'length'
  const raw = <pre className="max-h-60 overflow-auto font-sans text-sm whitespace-pre-wrap text-ink">{pretty ?? result.content ?? ''}</pre>
  return (
    <div role="status" className="space-y-2 rounded-lg border border-line bg-surface-sunken px-3 py-2.5">
      <p className="text-xs text-ink-muted">
        {vi ? `Ca mẫu: ${text.viSample}` : `Sample: ${text.enSample}`} · {vi ? `${seconds} giây` : `${seconds} s`}
        {tokens}
      </p>
      {cut || pretty === null ? (
        <p className="text-xs text-warning">
          {vi
            ? `${cut ? 'Câu trả lời bị cắt vì chạm max tokens.' : 'Câu trả lời không đúng khung dữ liệu, thường do max tokens quá thấp nên bị cắt giữa chừng.'} Ở việc thật, câu này sẽ bị bỏ: hệ thống dùng câu mẫu hoặc báo làm bằng tay.`
            : `${cut ? 'The answer was cut off by max tokens.' : 'The answer does not match the data shape, usually because max tokens is too low and it was cut off.'} In real use it is dropped: the template is used or you are asked to do it by hand.`}
        </p>
      ) : null}
      {view ? (
        <>
          {view.summary ? <p className="text-sm font-medium text-ink">{view.summary}</p> : null}
          {view.ordered ? (
            <ol className="list-decimal space-y-1.5 pl-5 text-sm text-ink">
              {view.items.map((item, i) => (
                <li key={i}>
                  {item.body}
                  {item.note ? <p className="text-xs text-ink-muted">{item.note}</p> : null}
                </li>
              ))}
            </ol>
          ) : (
            <ul className="space-y-1.5 text-sm text-ink">
              {view.items.map((item, i) => (
                <li key={i}>
                  {item.title ? <span className="font-semibold">{item.title}: </span> : null}
                  {item.body}
                </li>
              ))}
            </ul>
          )}
          <details>
            <summary className="cursor-pointer text-xs text-ink-muted">{vi ? 'Xem dữ liệu gốc (JSON)' : 'Show raw data (JSON)'}</summary>
            <div className="mt-2">{raw}</div>
          </details>
        </>
      ) : (
        raw
      )}
    </div>
  )
}

/** Hai tham số chỉnh được ở thẻ này, giải thích ngắn và luôn hiện. */
function ParamLegend({ vi }: { vi: boolean }) {
  const rows: [string, string][] = vi
    ? [
        [T_LABEL.vi, 'Ở 0 câu trả lời ổn định nhất; câu trả lời dài vẫn có thể khác vài chữ giữa các lần. Càng cao câu chữ càng đa dạng nhưng dễ nói sai số; hệ thống luôn kiểm lại số liệu, sai thì dùng câu mẫu.'],
        [M_LABEL.vi, 'Trần độ dài của câu trả lời. Đặt thấp quá thì câu bị cắt giữa chừng và hệ thống dùng câu mẫu. Bấm Chạy thử để xem một ca mẫu tốn bao nhiêu token.'],
      ]
    : [
        [T_LABEL.en, 'At 0 answers are the most stable; long answers can still differ by a few words between runs. Higher gives more varied wording but more risk of wrong numbers; numbers are always re-checked and bad output falls back to templates.'],
        [M_LABEL.en, 'The cap on answer length. Too low cuts the answer and the template is used. Use Try it to see how many tokens a sample case takes.'],
      ]
  return (
    <dl className="grid gap-x-8 gap-y-3 py-4 sm:grid-cols-2">
      {rows.map(([term, desc]) => (
        <div key={term}>
          <dt className="text-sm font-semibold text-ink">{term}</dt>
          <dd className="mt-1 text-xs leading-relaxed text-ink-muted">{desc}</dd>
        </div>
      ))}
    </dl>
  )
}

/**
 * AOFP-837 — minh hoạ temperature bằng một câu hỏi mở, trả lời rất ngắn: ở 0 các lần ra cùng một câu, ở 1 mỗi lần một khác.
 * Ca mẫu của các việc thật trả lời dài và bị ràng buộc chặt nên nút Chạy thử không cho thấy rõ điều này.
 */
function TemperatureDemo({ vi, aiOff }: { vi: boolean; aiOff: boolean }) {
  const [running, setRunning] = useState(false)
  const [demo, setDemo] = useState<AiTemperatureDemo | null>(null)

  async function run() {
    setRunning(true)
    try {
      setDemo(await runTemperatureDemo())
    } catch (e: unknown) {
      setDemo({ ok: false, prompt: '', runs: [], error: formatApiError(e) })
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="space-y-3 py-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="max-w-[65ch] text-xs leading-relaxed text-ink-muted">
          {vi
            ? 'Muốn thấy tận mắt độ đa dạng làm gì? Hệ thống hỏi AI cùng một câu ngắn 3 lần ở mức 0 và 3 lần ở mức 1 rồi đặt cạnh nhau.'
            : 'Want to see what variety does? The system asks the AI one short question 3 times at 0 and 3 times at 1, side by side.'}
        </p>
        <Button variant="secondary" size="sm" loading={running} icon={<Play aria-hidden />} onClick={() => void run()} disabled={aiOff}>
          {vi ? 'Xem minh hoạ' : 'Show me'}
        </Button>
      </div>
      {demo && !demo.ok ? (
        <p role="alert" className="flex items-start gap-1.5 text-xs text-danger">
          <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          {demo.error}
        </p>
      ) : null}
      {demo?.ok ? (
        <div role="status" className="rounded-lg border border-line bg-surface-alt p-3">
          <p className="text-xs text-ink-muted">
            {vi ? 'Câu hỏi: ' : 'Question: '}
            <span className="text-ink">{demo.prompt}</span>
          </p>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            {demo.runs.map((r) => {
              const distinct = new Set(r.outputs).size
              return (
                <div key={r.temperature}>
                  <p className="text-sm font-semibold text-ink">
                    {vi ? 'Độ đa dạng ' : 'Variety '}
                    {num(r.temperature, vi)}
                  </p>
                  <p className="text-xs text-ink-muted">
                    {distinct === 1
                      ? vi ? `${r.outputs.length} lần ra cùng một câu` : `${r.outputs.length} runs, one answer`
                      : vi ? `${r.outputs.length} lần ra ${distinct} câu khác nhau` : `${r.outputs.length} runs, ${distinct} different answers`}
                  </p>
                  <ol className="mt-2 space-y-1 text-sm text-ink">
                    {r.outputs.map((text, i) => (
                      <li key={i} className="flex gap-2">
                        <span className="w-4 shrink-0 text-ink-subtle tabular-nums">{i + 1}.</span>
                        <span className="min-w-0 break-words">{text}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              )
            })}
          </div>
        </div>
      ) : null}
    </div>
  )
}

/** Khung "Tìm hiểu thêm": các tham số còn lại, giải thích bằng lời dễ hiểu. */
function ParamGuide({ vi }: { vi: boolean }) {
  const rows: [string, string][] = vi
    ? [
        ['Nhà cung cấp / URL', 'AI chạy ở đâu. Mọi nhà cung cấp ở đây đều dùng chuẩn API của OpenAI, nên đổi nhà cung cấp chỉ là đổi địa chỉ, key và tên model.'],
        ['Model', '"Bộ não" được gọi. Model lớn viết hay hơn nhưng chậm và tốn hơn. Model đọc ảnh dùng riêng cho phiếu nhà cung cấp.'],
        ['Token', 'Đơn vị đo độ dài của AI. 1 token khoảng ¾ từ tiếng Anh; tiếng Việt tốn token hơn. Một số model (ví dụ Gemini 2.5) tính cả phần "suy nghĩ" vào max tokens. Groq còn giới hạn số token mỗi phút.'],
        ['Chờ tối đa (timeout)', 'Chờ AI bao lâu. Hết giờ thì dùng câu mẫu hoặc cho nhập tay, công việc không bị chặn.'],
        ['Định dạng trả về', 'Không chỉnh được. Hệ thống ép AI trả đúng khung dữ liệu (JSON) để kiểm tra được từng trường.'],
        ['Tham số không mở', 'top_p, seed, penalty… không phải nhà cung cấp nào cũng hỗ trợ, và temperature đã đủ để điều chỉnh độ đa dạng, nên không cho chỉnh.'],
      ]
    : [
        ['Provider / URL', 'Where the AI runs. Every provider here speaks the OpenAI API, so switching is just URL, key and model name.'],
        ['Model', 'The "brain" being called. Bigger models write better but are slower and cost more. The image model is used only for supplier slips.'],
        ['Token', 'How AI measures length. 1 token ≈ ¾ of an English word; Vietnamese uses more. Some models (e.g. Gemini 2.5) count "thinking" toward max tokens. Groq also caps tokens per minute.'],
        ['Timeout', 'How long to wait. On timeout the template or manual entry is used; work is never blocked.'],
        ['Response format', 'Not editable. The AI must return a fixed data shape (JSON) so each field can be checked.'],
        ['Not exposed', 'top_p, seed, penalties… are not supported by every provider, and temperature already controls variety.'],
      ]
  return (
    <details className="py-4">
      <summary className="cursor-pointer text-sm font-medium text-primary">{vi ? 'Tìm hiểu thêm: các tham số AI khác nghĩa là gì?' : 'Learn more: what do the other AI parameters mean?'}</summary>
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
