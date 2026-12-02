import { cn } from '@/utils/cn';

/** Shared Indian-inspired brand: compact icon or original horizontal lockup. */
export function BrandLogo({
  size = 32,
  className,
  alt = 'FlutterForge',
  variant = 'icon',
}: {
  size?: number;
  className?: string;
  alt?: string;
  variant?: 'icon' | 'wordmark';
}) {
  const wordmark = variant === 'wordmark';
  return (
    <img
      src={wordmark ? '/brand-wordmark.png' : size <= 48 ? '/brand-mark.png' : '/app-logo.png'}
      width={wordmark ? size * 3 : size}
      height={size}
      alt={alt}
      draggable={false}
      className={cn('object-contain shrink-0 select-none', wordmark ? 'bg-transparent' : 'rounded-[22%]', className)}
    />
  );
}
