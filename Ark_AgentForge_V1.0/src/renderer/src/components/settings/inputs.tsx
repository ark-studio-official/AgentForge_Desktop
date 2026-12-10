import { cn } from '@/lib/cn'

export interface TextInputProps {
  value: string
  onChange: (next: string) => void
  placeholder?: string
  type?: string
  mono?: boolean
  className?: string
}

export function TextInput({
  value,
  onChange,
  placeholder,
  type = 'text',
  mono,
  className
}: TextInputProps) {
  return (
    <input
      value={value}
      type={type}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      className={cn(
        'h-8 rounded-sm border border-line bg-raise px-2.5 text-[12.5px] text-fg',
        'placeholder:text-subtle transition-colors hover:border-line-strong',
        'focus:border-accent focus:outline-none',
        mono && 'font-mono',
        className
      )}
    />
  )
}

export interface NumberInputProps {
  value: number
  onChange: (next: number) => void
  suffix: string
  min?: number
  max?: number
  step?: number
}

export function NumberInput({ value, onChange, suffix, min, max, step }: NumberInputProps) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(e) => onChange(Number(e.target.value))}
        className={cn(
          'h-8 w-[96px] rounded-sm border border-line bg-raise px-2.5 text-right',
          'font-mono text-[12.5px] text-fg tabular-nums transition-colors',
          'hover:border-line-strong focus:border-accent focus:outline-none'
        )}
      />
      <span className="text-[12px] text-subtle">{suffix}</span>
    </span>
  )
}