import { supabase } from "../lib/supabase.js";

const safeRedirect = () => `${window.location.origin}/dashboard`;

export const authService = Object.freeze({
  async session() {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    return data.session;
  },

  onChange(callback) {
    const { data } = supabase.auth.onAuthStateChange((_event, session) => callback(session));
    return () => data.subscription.unsubscribe();
  },

  async signUp({ name, email, password }) {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { display_name: name }, emailRedirectTo: safeRedirect() }
    });
    if (error) throw error;
    return data;
  },

  async signIn({ email, password }) {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return data;
  },

  async signInWithGoogle() {
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: safeRedirect(), queryParams: { access_type: "offline", prompt: "consent" } }
    });
    if (error) throw error;
    return data;
  },

  async resetPassword(email) {
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: safeRedirect() });
    if (error) throw error;
  },

  async resendConfirmation(email) {
    const { error } = await supabase.auth.resend({ type: "signup", email, options: { emailRedirectTo: safeRedirect() } });
    if (error) throw error;
  },

  async deleteAccount() {
    const { error } = await supabase.rpc("delete_my_account");
    if (error) throw error;
    localStorage.removeItem("mythmind.settings.v1");
    localStorage.removeItem("mythmind.credits.v1");
    await this.signOut();
  },

  async signOut() {
    let signOutError;
    try {
      const { error } = await supabase.auth.signOut({ scope: "local" });
      signOutError = error;
    } finally {
      localStorage.removeItem("mythmind.auth");
      sessionStorage.removeItem("mythmind.auth");
    }
    if (signOutError) throw signOutError;
  }
});