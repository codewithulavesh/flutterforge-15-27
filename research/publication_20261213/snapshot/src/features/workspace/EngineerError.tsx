import { KeyRound } from 'lucide-react';

import { isProviderAuthError } from './providerError';

export function EngineerError({ message }: { message: string }) {
  if (!isProviderAuthError(message)) {
    return <p className="engine-error">{message}</p>;
  }
  const accessDenied = /provider denied access to this model or operation/i.test(message);
  return <div className="engine-provider-error">
    <KeyRound size={18} aria-hidden="true" />
    <div>
      <strong>{accessDenied ? 'Model access denied' : 'Model provider sign-in failed'}</strong>
      <p>{accessDenied ? 'Check that this model and operation are allowed by your provider account and its policies.' : 'The provider rejected the server’s API key. Update the key before retrying this request.'}</p>
      <details>
        <summary>Server setup</summary>
        <ol>
          <li>For a local build, update the provider key in <code>.env.local</code>. OpenRouter uses <code>OPENROUTER_API_KEY</code>, DeepSeek uses <code>DEEPSEEK_API_KEY</code>, and compatible endpoints use <code>FLUTTERFORGE_LLM_API_KEY</code>.</li>
          <li>Restart the backend with <code>npm run dev:server</code>. An exported shell variable overrides the file value.</li>
          <li>Return to the project and retry. For a hosted workspace, ask its administrator to update the server key.</li>
        </ol>
      </details>
    </div>
  </div>;
}
