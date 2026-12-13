"use client";

import * as React from 'react';
import { ArrowUp, Paperclip, Square } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useSurfaceTheme, type SurfaceTheme } from './metal-prompt-bar-utils/use-surface-theme';
import './metal-prompt-bar.css';

const DEFAULT_CHIPS = ['Agent', 'Auto'];
export interface MetalPromptBarProps {
  placeholder?: string;
  chips?: string[];
  preset?: 'chromatic' | 'gold' | 'silver';
  theme?: SurfaceTheme;
  onSubmit?: (text: string) => void | Promise<void>;
  onChipClick?: (chip: string) => void;
  onAttach?: () => void;
  maxRows?: number;
  className?: string;
  value?: string;
  onValueChange?: (text: string) => void;
  disabled?: boolean;
  busy?: boolean;
  stopDisabled?: boolean;
  stopLabel?: string;
  onStop?: () => void;
  maxLength?: number;
  ariaLabel?: string;
  textareaRef?: React.Ref<HTMLTextAreaElement>;
  controls?: React.ReactNode;
  children?: React.ReactNode;
}

/** Controlled in Studio so drafts and failed submissions remain recoverable.
 * CSS ring fallback: metal-fx installation is blocked by registry connectivity.
 */
export function MetalPromptBar({ placeholder = 'Build anything…', chips = DEFAULT_CHIPS,
  preset = 'chromatic', theme = 'auto', onSubmit, onChipClick, onAttach, maxRows = 6,
  className, value, onValueChange, disabled = false, busy = false, stopDisabled = false, stopLabel = 'Stop',
  onStop, maxLength = 32000, ariaLabel = 'Prompt', textareaRef, controls, children,
}: MetalPromptBarProps) {
  const resolved = useSurfaceTheme(theme);
  const [draft, setDraft] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);
  const [failure, setFailure] = React.useState('');
  const field = React.useRef<HTMLTextAreaElement | null>(null);
  const locked = React.useRef(false);
  const text = value ?? draft;
  const setText = (next: string) => { if (value === undefined) setDraft(next); onValueChange?.(next); };
  const canSend = !!text.trim() && !disabled && !busy && !submitting && !!onSubmit;
  React.useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = '0px';
    const line = parseFloat(getComputedStyle(el).lineHeight) || 24;
    el.style.height = `${Math.min(el.scrollHeight || line, line * Math.max(1, maxRows) + 12)}px`;
  }, [text, maxRows]);
  const submit = async () => {
    if (!canSend || locked.current) return;
    locked.current = true; setSubmitting(true); setFailure('');
    try { await onSubmit?.(text.trim()); if (value === undefined) setText(''); }
    catch (error) { setFailure(error instanceof Error ? error.message : 'Could not send. Your draft is preserved.'); }
    finally { locked.current = false; setSubmitting(false); }
  };
  return <div className={cn('metal-prompt-bar', className)} data-surface-theme={resolved} data-preset={preset}>
    <textarea ref={el => { field.current = el; if (typeof textareaRef === 'function') textareaRef(el); else if (textareaRef) (textareaRef as React.MutableRefObject<HTMLTextAreaElement | null>).current = el; }}
      rows={1} value={text} placeholder={placeholder} aria-label={ariaLabel} maxLength={maxLength}
      disabled={disabled || busy || submitting} onChange={event => setText(event.target.value)}
      onKeyDown={event => {
        if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229 && !window.matchMedia?.('(pointer: coarse)').matches) {
          event.preventDefault(); void submit();
        }
      }} />
    {children}
    <div className="metal-prompt-footer">
      <div className="metal-prompt-controls">
        {onAttach && <button type="button" aria-label="Attach" className="metal-chip" disabled={disabled || busy} onClick={onAttach}><Paperclip size={16} /></button>}
        {controls ?? chips.map((chip, index) => <button type="button" className="metal-chip" key={`${chip}-${index}`} disabled={!onChipClick || disabled || busy} onClick={() => onChipClick?.(chip)}>{chip}</button>)}
      </div>
      <span className="metal-send-ring">
        {busy && onStop ? <button type="button" aria-label={stopLabel} title={stopLabel} disabled={stopDisabled} onClick={onStop}><Square size={16} fill="currentColor" aria-hidden="true" /><span className="sr-only">{stopLabel}</span></button>
          : <button type="button" aria-label="Send message" disabled={!canSend} onClick={() => void submit()}><ArrowUp size={19} aria-hidden="true" /><span className="sr-only">Send</span></button>}
      </span>
    </div>
    {failure && <p role="alert" className="text-sm text-destructive">{failure}</p>}
  </div>;
}
export default MetalPromptBar;
