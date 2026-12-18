import { Button } from '../../components/ui/Button'
import { Tabs, TabsList, TabsTrigger } from '../../components/ui/Tabs'
import { GROUP_STAGES, stageById, stageOfStatus } from './group-stages'
import type { GroupFilter } from './group-summary'

const ALL_TAB = 'all'

/**
 * 12 trạng thái gom thành 5 chặng. Chọn một chặng thì hiện thêm hàng nút con để xem từng trạng thái.
 * Địa chỉ `?status=…` cũ vẫn mở đúng: chặng được suy ra từ trạng thái.
 */
export function GroupStageTabs({
  vi,
  filter,
  onApply,
}: {
  vi: boolean
  filter: GroupFilter
  onApply: (next: GroupFilter) => void
}) {
  const activeStage = stageById(filter.stage) ?? stageOfStatus(filter.status)
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Tabs
        value={activeStage?.id ?? ALL_TAB}
        onValueChange={(value) =>
          onApply({ ...filter, status: null, stage: value === ALL_TAB ? null : value })
        }
        className="gap-0"
      >
        <TabsList aria-label={vi ? 'Chặng xử lý của nhóm đơn' : 'Group stage'}>
          <TabsTrigger value={ALL_TAB}>
            {vi ? 'Tất cả' : 'All'}
          </TabsTrigger>
          {GROUP_STAGES.map((stage) => (
            <TabsTrigger key={stage.id} value={stage.id}>
              {stage.label[vi ? 0 : 1]}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {activeStage && activeStage.statuses.length > 1 ? (
        <div role="group" aria-label={vi ? 'Trạng thái trong chặng' : 'Status within the stage'} className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] sm:flex-wrap sm:overflow-visible">
          <Button
            size="sm"
            className="shrink-0 whitespace-nowrap"
            variant={filter.status ? 'secondary' : 'primary'}
            aria-pressed={!filter.status}
            onClick={() => onApply({ ...filter, status: null, stage: activeStage.id })}
          >
            {vi ? 'Cả chặng' : 'Whole stage'}
          </Button>
          {activeStage.statuses.map((item) => (
            <Button
              key={item.status}
              size="sm"
              className="shrink-0 whitespace-nowrap"
              variant={filter.status === item.status ? 'primary' : 'secondary'}
              aria-pressed={filter.status === item.status}
              onClick={() => onApply({ ...filter, status: item.status, stage: null })}
            >
              {item.label[vi ? 0 : 1]}
            </Button>
          ))}
        </div>
      ) : null}
    </div>
  )
}
