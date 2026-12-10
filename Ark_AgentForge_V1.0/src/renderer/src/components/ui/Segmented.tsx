import { cn } from '@/lib/cn'

export interface SegmentedOption<T extends string> {
  value: T
  label: string
}

export interface SegmentedProps<T extends string> {
  value: T
  options: SegmentedOption<T>[]
  onChange: (value: T) => void
  size?: 'sm' | 'md'
  className?: string
  /** 每项的补充说明， hover 时作为 title 展示 */
  titleOf?: (value: T) => string | undefined
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  size = 'md',
  className,
  titleOf
}: SegmentedProps<T>) {
  return (
    <div
      role="tablist"
      className={cn(
        'inline-flex items-center gap-0.5 rounded-md border border-line bg-panel p-0.5',
        className
      )}
    >
      {options.map((opt) => {
        const active = opt.value === value
        return (
          <button
            key={opt.value}
            role="tab"
            type="button"
            aria-selected={active}
            title={titleOf?.(opt.value)}
            onClick={() => onChange(opt.value)}
            className={cn(
              'rounded-sm font-medium transition-colors duration-150',
              size === 'sm' ? 'h-6 px-2 text-[12px]' : 'h-7 px-2.5 text-[12.5px]',
              active
                ? 'bg-raise text-fg shadow-card'
                : 'text-muted hover:text-fg'
            )}
          >
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}