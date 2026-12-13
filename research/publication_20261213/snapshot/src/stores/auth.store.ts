import { create } from 'zustand';
import type { Session, User } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '@/services/supabase';
import type { Profile } from '@/types';

const supabaseConfigError = 'Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your .env file.';

function formatAuthError(error: unknown): string {
  const e = (error && typeof error === 'object' ? error : {}) as { message?: string; code?: string; status?: number };
  const message = typeof e.message === 'string' ? e.message : String(error);
  if (e.code === 'invalid_credentials' || message.toLowerCase().includes('invalid login credentials')) {
    return 'The email or password is incorrect.';
  }
  if (e.code === 'email_not_confirmed' || message.toLowerCase().includes('email not confirmed')) {
    return 'Please confirm your email address before signing in.';
  }
  if (e.code === 'user_not_found') {
    return 'No account was found for this email. Sign up first.';
  }
  if (e.status === 429) {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  if (/token has expired|otp has expired|expired/i.test(message)) {
    return 'This code has expired. Request a new code and try again.';
  }
  if (/invalid.*(token|otp)|otp.*invalid/i.test(message)) {
    return 'That code is invalid. Check the code and try again.';
  }
  return message;
}

interface AuthState {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  loading: boolean;
  error: string | null;
  initialized: boolean;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signUp: (email: string, password: string, fullName: string) => Promise<{ error: string | null }>;
  verifyEmailOtp: (email: string, token: string) => Promise<{ error: string | null }>;
  resendEmailOtp: (email: string) => Promise<{ error: string | null }>;
  signInWithOAuth: (provider: 'google' | 'github') => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<{ error: string | null }>;
  setSession: (session: Session | null) => void;
  loadProfile: () => Promise<void>;
  updateProfile: (patch: { full_name?: string; avatar_url?: string | null }) => Promise<{ error: string | null }>;
  clearError: () => void;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  session: null,
  user: null,
  profile: null,
  loading: false,
  error: null,
  initialized: false,

  signIn: async (email, password) => {
    set({ loading: true, error: null });
    if (!isSupabaseConfigured) {
      set({ loading: false, error: supabaseConfigError });
      return { error: supabaseConfigError };
    }
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      const message = formatAuthError(error);
      set({ loading: false, error: message });
      return { error: message };
    }
    set({ loading: false });
    return { error: null };
  },

  signUp: async (email, password, fullName) => {
    set({ loading: true, error: null });
    if (!isSupabaseConfigured) {
      set({ loading: false, error: supabaseConfigError });
      return { error: supabaseConfigError };
    }
    const { error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { data: { full_name: fullName } },
    });
    if (error) {
      const message = formatAuthError(error);
      set({ loading: false, error: message });
      return { error: message };
    }
    set({ loading: false });
    return { error: null };
  },

  verifyEmailOtp: async (email, token) => {
    set({ loading: true, error: null });
    if (!isSupabaseConfigured) {
      set({ loading: false, error: supabaseConfigError });
      return { error: supabaseConfigError };
    }
    const { error } = await supabase.auth.verifyOtp({
      email: email.trim(),
      token: token.trim(),
      type: 'signup',
    });
    if (error) {
      const message = formatAuthError(error);
      set({ loading: false, error: message });
      return { error: message };
    }
    set({ loading: false });
    return { error: null };
  },

  resendEmailOtp: async (email) => {
    set({ loading: true, error: null });
    if (!isSupabaseConfigured) {
      set({ loading: false, error: supabaseConfigError });
      return { error: supabaseConfigError };
    }
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: email.trim(),
    });
    if (error) {
      const message = formatAuthError(error);
      set({ loading: false, error: message });
      return { error: message };
    }
    set({ loading: false });
    return { error: null };
  },

  signInWithOAuth: async (provider) => {
    set({ loading: true, error: null });
    if (!isSupabaseConfigured) {
      set({ loading: false, error: supabaseConfigError });
      return { error: supabaseConfigError };
    }
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider,
        options: {
          redirectTo: `${window.location.origin}/dashboard`,
          queryParams: { prompt: 'select_account' },
        },
      });
      if (error) {
        const message = formatAuthError(error);
        set({ loading: false, error: message });
        return { error: message };
      }
      return { error: null };
    } catch (err) {
      const message = formatAuthError(err);
      set({ loading: false, error: message });
      return { error: message };
    }
  },

  signOut: async () => {
    if (!isSupabaseConfigured) return;
    await supabase.auth.signOut();
    set({ session: null, user: null, profile: null });
  },

  resetPassword: async (email) => {
    set({ loading: true, error: null });
    if (!isSupabaseConfigured) {
      set({ loading: false, error: supabaseConfigError });
      return { error: supabaseConfigError };
    }
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim());
    if (error) {
      const message = formatAuthError(error);
      set({ loading: false, error: message });
      return { error: message };
    }
    set({ loading: false });
    return { error: null };
  },

  setSession: (session) => {
    set({ session, user: session?.user ?? null, initialized: true });
    if (session?.user) {
      get().loadProfile();
    } else {
      set({ profile: null });
    }
  },

  loadProfile: async () => {
    const user = get().user;
    if (!user) return;
    try {
      const { data } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', user.id)
        .maybeSingle();
      if (data) set({ profile: data as Profile });
    } catch (err) {
      console.warn('Failed to load profile:', err);
    }
  },

  updateProfile: async (patch) => {
    const user = get().user;
    if (!user) return { error: 'Sign in to update your profile.' };
    if (!isSupabaseConfigured) return { error: supabaseConfigError };

    const payload = {
      full_name: patch.full_name?.trim() || null,
      avatar_url: patch.avatar_url?.trim() || null,
    };

    const { data, error } = await supabase
      .from('profiles')
      .update(payload)
      .eq('id', user.id)
      .select()
      .maybeSingle();

    if (error) return { error: error.message };

    const current = get().profile;
    set({ profile: (data as Profile | null) ?? (current ? { ...current, ...payload } : current) });

    // Keep auth metadata in sync so the name survives re-login on another client.
    if (payload.full_name) {
      await supabase.auth.updateUser({ data: { full_name: payload.full_name } }).catch(() => {});
    }

    return { error: null };
  },

  clearError: () => set({ error: null }),
}));
