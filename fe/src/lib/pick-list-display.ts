import { cn } from './cn'

export function pickProgressLabel(input: {
  vi: boolean
  pickedCount: number
  lineCount: number
  pickedUnits: number
  totalUnits: number
}): string {
  const units = `${input.pickedUnits}/${input.totalUnits} ${input.vi ? 'món' : 'units'}`
  if (input.lineCount <= 1 || input.pickedCount === input.lineCount) return units
  return input.vi
    ? `${units} · ${input.pickedCount}/${input.lineCount} SKU đủ số`
    : `${units} · ${input.pickedCount}/${input.lineCount} SKUs complete`
}

export function pickListRowClass(input: {
  done: boolean
  selected: boolean
  damaged: boolean
  missing: boolean
}): string {
  return cn(
    'overflow-hidden rounded-lg border',
    input.damaged
      ? 'border-danger/50 bg-danger-soft'
      : input.missing
        ? 'border-warning/60 bg-warning-soft'
        : input.done
          ? 'border-success/40 bg-success-soft'
          : input.selected
            ? 'border-primary/40 bg-primary-soft'
            : 'border-line bg-surface',
    input.selected && 'ring-2 ring-primary ring-offset-1 ring-offset-surface',
  )
}
