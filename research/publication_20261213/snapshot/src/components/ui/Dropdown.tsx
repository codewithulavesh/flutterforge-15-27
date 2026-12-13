import { type ReactNode } from 'react';
import * as Popover from '@radix-ui/react-popover';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { cn } from '@/utils/cn';

interface DropdownProps {
  trigger: ReactNode;
  children: ReactNode;
  align?: 'left' | 'right';
  contentMode?: 'menu' | 'popover';
  className?: string;
}

export function Dropdown({ trigger, children, align = 'right', contentMode = 'menu', className }: DropdownProps) {
  if (contentMode === 'popover') return <Popover.Root><Popover.Trigger asChild>{trigger}</Popover.Trigger><Popover.Portal><Popover.Content align={align === 'right' ? 'end' : 'start'} sideOffset={6} collisionPadding={12} className={cn('z-50 ff-card p-1 shadow-lg', className)}>{children}</Popover.Content></Popover.Portal></Popover.Root>;
  return <DropdownMenu.Root>
    <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
    <DropdownMenu.Portal>
      <DropdownMenu.Content align={align === 'right' ? 'end' : 'start'} sideOffset={6} collisionPadding={12}
        className={cn('z-50 ff-card min-w-[180px] max-w-[calc(100vw-2rem)] max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto ff-scrollbar p-1 shadow-lg', className)}>
        {children}
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>;
}

export function DropdownItem({ children, onClick, icon, danger, disabled }: { children: ReactNode; onClick?: () => void; icon?: ReactNode; danger?: boolean; disabled?: boolean }) {
  return <DropdownMenu.Item disabled={disabled} onSelect={onClick} className={cn(
    'flex items-center gap-2 w-full rounded-md px-3 py-2 text-sm text-left outline-none cursor-pointer transition-colors data-[disabled]:opacity-45 data-[disabled]:cursor-default',
    danger ? 'text-red-500 focus:bg-red-500/10' : 'text-[var(--ff-text-muted)] focus:bg-[var(--ff-surface-2)] focus:text-[var(--ff-text)]',
  )}>{icon}{children}</DropdownMenu.Item>;
}
