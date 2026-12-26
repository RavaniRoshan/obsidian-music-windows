import type { ReactNode } from 'react'
import {
  ContextMenu as RadixContextMenu,
  Dialog as RadixDialog,
  DropdownMenu as RadixDropdownMenu,
  Switch as RadixSwitch,
  Tooltip as RadixTooltip
} from 'radix-ui'
import { X } from 'lucide-react'
import { cn } from '../lib/cn'
import { classNames } from '../lib/format'

// ── Tooltip ────────────────────────────────────────────────────────────────

export function TooltipProvider({ children }: { children: ReactNode }) {
  return (
    <RadixTooltip.Provider delayDuration={450} skipDelayDuration={120}>
      {children}
    </RadixTooltip.Provider>
  )
}

export function Tooltip({
  content,
  children,
  side = 'top'
}: {
  content?: ReactNode
  children: ReactNode
  side?: 'top' | 'bottom' | 'left' | 'right'
}) {
  if (!content) return <>{children}</>
  return (
    <RadixTooltip.Root>
      <RadixTooltip.Trigger asChild>{children}</RadixTooltip.Trigger>
      <RadixTooltip.Portal>
        <RadixTooltip.Content
          side={side}
          sideOffset={8}
          className="z-[600] max-w-[280px] rounded-lg border border-white/10 bg-[#1b1b1e] px-2.5 py-1.5 text-[11.5px] font-medium text-white shadow-2xl animate-fade-in"
        >
          {content}
          <RadixTooltip.Arrow className="fill-[#1b1b1e]" />
        </RadixTooltip.Content>
      </RadixTooltip.Portal>
    </RadixTooltip.Root>
  )
}

// ── Buttons & pills ────────────────────────────────────────────────────────

export function IconButton({
  children,
  onClick,
  title,
  active,
  disabled,
  className,
  size = 'md'
}: {
  children: ReactNode
  onClick?: () => void
  title?: string
  active?: boolean
  disabled?: boolean
  className?: string
  size?: 'sm' | 'md' | 'lg'
}) {
  const sizes = { sm: 'w-7 h-7', md: 'w-9 h-9', lg: 'w-11 h-11' }
  return (
    <Tooltip content={title}>
      <button
        type="button"
        aria-label={title}
        aria-pressed={active === undefined ? undefined : active}
        disabled={disabled}
        onClick={onClick}
        className={cn(
          'inline-flex items-center justify-center rounded-full transition-colors duration-150 no-drag',
          sizes[size],
          active
            ? 'bg-[var(--accent)] text-black shadow-[0_0_18px_-4px_var(--accent)]'
            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/8',
          disabled && 'opacity-35 cursor-not-allowed hover:bg-transparent',
          className
        )}
      >
        {children}
      </button>
    </Tooltip>
  )
}

export function Pill({
  children,
  onClick,
  active,
  className,
  title
}: {
  children: ReactNode
  onClick?: () => void
  active?: boolean
  className?: string
  title?: string
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors no-drag',
        active
          ? 'bg-[var(--accent)] text-black'
          : 'bg-white/6 text-[var(--text-secondary)] hover:bg-white/10 hover:text-[var(--text-primary)]',
        className
      )}
    >
      {children}
    </button>
  )
}

// ── Switch (Radix) ─────────────────────────────────────────────────────────

export function Toggle({
  checked,
  onChange,
  disabled,
  label
}: {
  checked: boolean
  onChange: (v: boolean) => void
  disabled?: boolean
  label?: string
}) {
  return (
    <RadixSwitch.Root
      checked={checked}
      onCheckedChange={onChange}
      disabled={disabled}
      aria-label={label}
      className={cn(
        'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors no-drag',
        checked ? 'bg-[var(--accent)]' : 'bg-white/12',
        disabled && 'opacity-40 cursor-not-allowed'
      )}
    >
      <RadixSwitch.Thumb
        className={cn(
          'block h-5 w-5 rounded-full bg-white shadow transition-transform duration-150',
          checked ? 'translate-x-[22px]' : 'translate-x-[2px]'
        )}
      />
    </RadixSwitch.Root>
  )
}

// ── Dialog / Modal (Radix) ─────────────────────────────────────────────────

export function Modal({
  open,
  title,
  onClose,
  children,
  footer,
  width = 'max-w-lg'
}: {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  width?: string
}) {
  return (
    <RadixDialog.Root
      open={open}
      onOpenChange={(value) => {
        if (!value) onClose()
      }}
    >
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-[400] bg-black/65 animate-fade-in" />
        <RadixDialog.Content
          className={cn(
            'glass fixed left-1/2 top-1/2 z-[401] w-[calc(100vw-32px)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border p-5 shadow-2xl animate-slide-up focus:outline-none',
            width
          )}
        >
          <div className="mb-4 flex items-center justify-between gap-4">
            <RadixDialog.Title className="text-[18px] font-semibold" style={{ fontFamily: 'var(--font-display)' }}>
              {title}
            </RadixDialog.Title>
            <RadixDialog.Close asChild>
              <button
                type="button"
                aria-label="Close"
                className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors hover:bg-white/8 hover:text-white"
              >
                <X size={18} />
              </button>
            </RadixDialog.Close>
          </div>
          <div>{children}</div>
          {footer ? <div className="mt-5 flex justify-end gap-2">{footer}</div> : null}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  )
}

// ── Menus (Radix DropdownMenu / ContextMenu) ──────────────────────────────

export interface MenuItemDef {
  label?: ReactNode
  icon?: ReactNode
  onSelect?: () => void
  disabled?: boolean
  danger?: boolean
  separator?: boolean
  hint?: ReactNode
}

function renderMenuItems(items: MenuItemDef[], kind: 'dropdown' | 'context') {
  const Item = kind === 'dropdown' ? RadixDropdownMenu.Item : RadixContextMenu.Item
  const Separator = kind === 'dropdown' ? RadixDropdownMenu.Separator : RadixContextMenu.Separator
  return items.map((item, i) => {
    if (item.separator) return <Separator key={`sep-${i}`} className="my-1 h-px bg-[var(--border)]" />
    return (
      <Item
        key={`item-${i}-${typeof item.label === 'string' ? item.label : i}`}
        disabled={item.disabled}
        onSelect={item.onSelect}
        className={cn(
          'flex cursor-pointer select-none items-center gap-2.5 rounded-xl px-3 py-2 text-[12.5px] outline-none transition-colors',
          'data-[highlighted]:bg-white/8 data-[disabled]:opacity-40 data-[disabled]:cursor-not-allowed',
          item.danger ? 'text-[#ff8a8c]' : 'text-[var(--text-primary)]'
        )}
      >
        {item.icon}
        <span className="flex-1">{item.label}</span>
        {item.hint ? <span className="text-[10.5px] text-[var(--text-muted)]">{item.hint}</span> : null}
      </Item>
    )
  })
}

export function DropdownMenu({
  trigger,
  items,
  align = 'start',
  side = 'bottom',
  contentClassName
}: {
  trigger: ReactNode
  items: MenuItemDef[]
  align?: 'start' | 'center' | 'end'
  side?: 'top' | 'bottom' | 'left' | 'right'
  contentClassName?: string
}) {
  return (
    <RadixDropdownMenu.Root>
      <RadixDropdownMenu.Trigger asChild>{trigger}</RadixDropdownMenu.Trigger>
      <RadixDropdownMenu.Portal>
        <RadixDropdownMenu.Content
          align={align}
          side={side}
          sideOffset={6}
          className={cn(
            'z-[450] min-w-[200px] rounded-2xl border border-[var(--border-alt)] bg-[var(--bg-surface-2)] p-1.5 shadow-2xl animate-fade-in',
            contentClassName
          )}
        >
          {renderMenuItems(items, 'dropdown')}
        </RadixDropdownMenu.Content>
      </RadixDropdownMenu.Portal>
    </RadixDropdownMenu.Root>
  )
}

export function ContextMenu({ items, children }: { items: MenuItemDef[]; children: ReactNode }) {
  if (items.length === 0) return <>{children}</>
  return (
    <RadixContextMenu.Root>
      <RadixContextMenu.Trigger asChild>{children}</RadixContextMenu.Trigger>
      <RadixContextMenu.Portal>
        <RadixContextMenu.Content className="z-[450] min-w-[210px] rounded-2xl border border-[var(--border-alt)] bg-[var(--bg-surface-2)] p-1.5 shadow-2xl animate-fade-in">
          {renderMenuItems(items, 'context')}
        </RadixContextMenu.Content>
      </RadixContextMenu.Portal>
    </RadixContextMenu.Root>
  )
}

// ── Layout helpers ─────────────────────────────────────────────────────────

export function EmptyState({
  icon,
  title,
  subtitle,
  action
}: {
  icon?: ReactNode
  title: string
  subtitle?: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
      {icon ? <div className="text-[var(--text-muted)]">{icon}</div> : null}
      <div className="text-base font-medium text-[var(--text-secondary)]">{title}</div>
      {subtitle ? <div className="max-w-md text-sm text-[var(--text-muted)]">{subtitle}</div> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  )
}

export function Spinner({ size = 18, className }: { size?: number; className?: string }) {
  return (
    <svg className={cn('animate-spin-slow', className)} width={size} height={size} viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  )
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between">
      <h3 className="text-[15px] font-semibold tracking-wide" style={{ fontFamily: 'var(--font-display)' }}>
        {children}
      </h3>
      {action}
    </div>
  )
}

export function PlayPauseBars({ playing }: { playing: boolean }) {
  return (
    <span className="inline-flex h-3.5 w-3.5 items-end gap-[2px]" aria-hidden>
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="w-[3px] rounded-sm bg-[var(--accent)] origin-bottom"
          style={{
            height: '100%',
            animation: playing ? `eq-bar 900ms ease-in-out ${i * 140}ms infinite` : 'none',
            transform: playing ? undefined : 'scaleY(0.4)'
          }}
        />
      ))}
    </span>
  )
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded-md border border-white/10 bg-white/6 px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--text-secondary)]">
      {children}
    </kbd>
  )
}

export { classNames }
