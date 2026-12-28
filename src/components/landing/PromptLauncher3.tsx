import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { ArrowUp, Paperclip, X } from 'lucide-react';
import './PromptLauncher3.css';

const DEFAULT_SUGGESTIONS = [
  'Landing page',
  'Analytics dashboard',
  'Storefront',
  'Onboarding flow',
];

interface PromptLauncher3Props {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (prompt: string) => void;
  submitLabel?: string;
  placeholder?: string;
  label?: string;
  heading?: string;
  subheading?: string;
  showHeading?: boolean;
  suggestions?: string[];
  maxLength?: number;
}

export function PromptLauncher3({
  value,
  onChange,
  onSubmit,
  submitLabel = 'Get Started',
  placeholder = 'Ask anything',
  label = 'Describe your app idea',
  heading = 'What do you want to build?',
  subheading = 'Describe it in a sentence and get a working first draft.',
  showHeading = true,
  suggestions = DEFAULT_SUGGESTIONS,
  maxLength = 2000,
}: PromptLauncher3Props) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState(false);
  const [attachment, setAttachment] = useState<string | null>(null);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const prompt = value.trim();
    if (!prompt) {
      setError(true);
      textareaRef.current?.focus();
      return;
    }
    onSubmit(prompt);
  }

  function applySuggestion(text: string) {
    onChange(text);
    setError(false);
    textareaRef.current?.focus();
  }

  function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) setAttachment(file.name);
    event.target.value = '';
  }

  return (
    <div className="pl3">
      {showHeading && (
        <div className="pl3-head">
          <h2 className="pl3-heading">{heading}</h2>
          <p className="pl3-subheading">{subheading}</p>
        </div>
      )}

      <form className="pl3-form" onSubmit={handleSubmit} aria-label="Start building with a prompt" noValidate>
        <div className="pl3-box">
          <label className="lv-sr-only" htmlFor="pl3-input">{label}</label>
          <textarea
            ref={textareaRef}
            onPointerDown={event => { event.currentTarget.dataset.pointer = 'true'; }}
            onBlur={event => { delete event.currentTarget.dataset.pointer; }}
            id="pl3-input"
            value={value}
            rows={2}
            maxLength={maxLength}
            placeholder={placeholder}
            aria-invalid={error}
            aria-describedby={error ? 'pl3-error' : undefined}
            onChange={event => { onChange(event.target.value); setError(false); }}
          />

          {attachment && (
            <div className="pl3-attachment">
              <Paperclip size={13} aria-hidden="true" />
              <span>{attachment}</span>
              <button type="button" aria-label="Remove attachment" onClick={() => setAttachment(null)}>
                <X size={13} aria-hidden="true" />
              </button>
            </div>
          )}

          <div className="pl3-toolbar">
            <div className="pl3-tools-left">
              <input ref={fileRef} type="file" hidden onChange={handleFile} tabIndex={-1} />
              <button type="button" className="pl3-icon-btn" aria-label="Attach a file" onClick={() => fileRef.current?.click()}>
                <Paperclip size={16} aria-hidden="true" />
              </button>
            </div>
            <button type="submit" className="pl3-submit">
              <span>{submitLabel}</span>
              <ArrowUp size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
      </form>

      {error && (
        <p id="pl3-error" className="pl3-error" role="alert">Describe the app you want to build.</p>
      )}

      <div className="pl3-suggestions" aria-label="Suggested prompts">
        {suggestions.map(suggestion => (
          <button key={suggestion} type="button" className="pl3-chip" onClick={() => applySuggestion(suggestion)}>
            {suggestion}
          </button>
        ))}
      </div>
    </div>
  );
}
