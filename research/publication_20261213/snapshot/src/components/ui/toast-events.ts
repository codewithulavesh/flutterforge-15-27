export type ToastType = 'success' | 'error' | 'info' | 'warning';

let toastCallback: ((type: ToastType, message: string) => void) | null = null;

export function toast(type: ToastType, message: string) {
  toastCallback?.(type, message);
}

export function subscribeToToasts(callback: NonNullable<typeof toastCallback>) {
  toastCallback = callback;
  return () => {
    if (toastCallback === callback) toastCallback = null;
  };
}
