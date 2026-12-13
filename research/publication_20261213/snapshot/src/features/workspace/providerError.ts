export const isProviderAuthError = (message: string) =>
  /provider denied access to this model or operation|provider rejected the configured credentials|MODEL_AUTHENTICATION|model call failed:\s*(?:401|403)\b/i.test(message);
