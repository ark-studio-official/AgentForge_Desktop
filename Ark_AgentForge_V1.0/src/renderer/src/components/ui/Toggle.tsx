import { cn } from '@/lib/cn'

export interface ToggleProps {
  checked: boolean
  onChange: (next: boolean) => void
  label: string
  /** 关掉键盘可访问性会破坏可操作性，这里始终保留 */
  disabled?: boolean
}

export function Toggle({ checked, onChange, label, disabled }: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative h-[19px] w-[34px] shrink-0 rounded-full transition-colors duration-200',
        'disabled:cursor-not-allowed disabled:opacity-45',
        checked ? 'bg-accent' : 'bg-line-strong'
      )}
    >
      <span
        className={cn(
          'absolute top-[2.5px] left-[2.5px] size-[14px] rounded-full bg-white shadow-sm',
          'transition-transform duration-200 [transition-timing-function:cubic-bezier(0.22,1,0.36,1)]',
          checked && 'translate-x-[15px]'
        )}
      />
    </button>
  )
}