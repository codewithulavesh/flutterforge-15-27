import { useState } from 'react';
import { MetalPromptBar } from './metal-prompt-bar';
export default function MetalPromptBarDemo() {
  const [sent, setSent] = useState<string[]>([]);
  return <div className="mx-auto flex w-full max-w-[560px] flex-col gap-5 py-10">
    <MetalPromptBar chips={[]} onSubmit={text => setSent(list => [text, ...list].slice(0, 3))} />
    {sent.length ? <ul className="space-y-1 text-sm text-muted-foreground">{sent.map((line, index) => <li key={index} className="truncate">→ {line}</li>)}</ul> : <p className="text-sm text-muted-foreground">Type and press Enter to send.</p>}
  </div>;
}
