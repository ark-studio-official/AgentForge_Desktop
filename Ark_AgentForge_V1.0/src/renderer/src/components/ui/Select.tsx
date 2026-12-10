import { ChevronDown } from 'lucide-react'
import type { SelectHTMLAttributes } from 'react'
import { cn } from '@/lib/cn'

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  /** 空值时的占位项 */
  placeholder?: string
}

/**
 * 原生 select 加一层外壳：桌面端原生下拉的手感比自绘弹层可靠，
 * 尤其是选项多、需要键盘直达的场景。
 */
export function Select({ placeholder, className, children, ...rest }: SelectProps) {
  return (
    <div className="relative inline-flex">
      <select
        className={cn(
          'h-8 min-w-[120px] appearance-none rounded-sm border border-line bg-raise pr-7 pl-2.5',
          'text-[12.5px] text-fg transition-colors hover:border-line-strong',
          'focus:border-accent focus:outline-none',
          className
        )}
        {...rest}
      >
        {placeholder && (
          <option value="" disabled>
            {placeholder}
          </option>
        )}
        {children}
      </select>
      <ChevronDown
        className="pointer-events-none absolute top-1/2 right-2 size-3.5 -translate-y-1/2 text-subtle"
        aria-hidden
      />
    </div>
  )
}