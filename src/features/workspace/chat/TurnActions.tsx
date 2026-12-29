import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Pencil, RefreshCw, ThumbsDown, ThumbsUp } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

type TurnActionsProps = {
  text: string;
  onEdit?: () => void;
  onRetry?: () => void;
  jobId?: string;
};

export function TurnActions({ text, onEdit, onRetry, jobId }: TurnActionsProps) {
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timer = useRef<number>();
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const storageKey = jobId && `ff-rating:${jobId}`;
  const [rating, setRating] = useState(() => {
    try { return storageKey ? localStorage.getItem(storageKey) : null; } catch { return null; }
  });
  function rate(value: string) {
    const next = rating === value ? null : value;
    setRating(next);
    if (!storageKey) return;
    try {
      if (next) localStorage.setItem(storageKey, next);
      else localStorage.removeItem(storageKey);
    } catch { /* Still allow in-memory feedback when storage is disabled. */ }
  }
  async function copyText() {
    try {
      await navigator.clipboard.writeText(text);
      setCopy('copied');
    } catch { setCopy('failed'); }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopy('idle'), 2000);
  }
  const actions = [
    { label: onEdit ? 'Copy message' : 'Copy reply', Icon: copy === 'copied' ? Check : Copy, run: copyText },
    ...(onEdit ? [{ label: 'Edit message', Icon: Pencil, run: onEdit }] : [
      { label: 'Good response', Icon: ThumbsUp, run: () => rate('good'), pressed: rating === 'good' },
      { label: 'Bad response', Icon: ThumbsDown, run: () => rate('bad'), pressed: rating === 'bad' },
    ]),
    ...(onRetry ? [{ label: 'Retry reply', Icon: RefreshCw, run: onRetry }] : []),
  ];
  return (
    <footer className="python-engine-reply-actions">
      {actions.map(action => <Tooltip key={action.label} delayDuration={250}>
        <TooltipTrigger asChild>
          <button type="button" aria-label={action.label} onClick={action.run}
            aria-pressed={'pressed' in action ? action.pressed : undefined}>
            <action.Icon size={15} aria-hidden />
          </button>
        </TooltipTrigger>
        <TooltipContent>{action.label}</TooltipContent>
      </Tooltip>)}
      <span role="status" className={copy === 'failed' ? '' : 'sr-only'}>
        {copy === 'failed' ? 'Select text to copy' : copy === 'copied' ? 'Copied' : ''}
      </span>
    </footer>
  );
}
