import "./auth-dialog.css";
import { authService } from "../../services/auth-service.js";

export function createAuthDialog({ initialMode = "signup", onAuthenticated }) {
  const element = document.createElement("section");
  element.className = "auth-dialog";
  element.setAttribute("role", "dialog");
  element.setAttribute("aria-modal", "true");
  element.innerHTML = `<div class="auth-dialog__art" aria-hidden="true"><div>mythmind</div><p>Human direction.<br>Machine capability.</p></div><div class="auth-dialog__panel"><button class="auth-dialog__close" type="button" aria-label="Close">×</button><div class="auth-dialog__card"><b class="auth-dialog__brand">mythmind</b><small>Begin here</small><h2>Build what comes next.</h2><p>Create your account and bring an AI workforce into the work.</p><div class="auth-dialog__tabs"><button data-mode="signup">Sign up</button><button data-mode="signin">Sign in</button></div><button class="auth-dialog__google" type="button">Continue with Google</button><i>or continue with email</i><form novalidate><label data-name>Your name<input name="name" autocomplete="name" maxlength="80"></label><label>Email address<input name="email" type="email" autocomplete="email" required></label><label>Password<input name="password" type="password" minlength="8" required></label><button class="auth-dialog__submit" type="submit">Create account</button><button class="auth-dialog__reset" type="button">Forgot password?</button><button class="auth-dialog__resend" type="button" hidden>Resend confirmation email</button><output></output></form></div></div>`;
  const form = element.querySelector("form");
  const output = element.querySelector("output");
  let mode = initialMode;
  const status = (message = "", error = false) => { output.value = message; output.classList.toggle("error", error); };
  const busy = (value) => element.querySelectorAll("button,input").forEach((control) => { control.disabled = value; });
  const setMode = (next) => {
    mode = next;
    element.querySelectorAll("[data-mode]").forEach((button) => button.classList.toggle("active", button.dataset.mode === mode));
    element.querySelector("[data-name]").hidden = mode === "signin";
    form.elements.name.required = mode === "signup";
    element.querySelector(".auth-dialog__submit").textContent = mode === "signup" ? "Create account" : "Sign in";
    status();
  };
  const close = () => element.remove();
  element.querySelector(".auth-dialog__close").addEventListener("click", close);
  element.querySelectorAll("[data-mode]").forEach((button) => button.addEventListener("click", () => setMode(button.dataset.mode)));
  element.querySelector(".auth-dialog__google").addEventListener("click", async () => { busy(true); try { await authService.signInWithGoogle(); } catch (error) { status(error.message, true); busy(false); } });
  element.querySelector(".auth-dialog__reset").addEventListener("click", async () => { const email = form.elements.email.value.trim(); if (!form.elements.email.validity.valid) return status("Enter a valid email first.", true); busy(true); try { await authService.resetPassword(email); status("Reset instructions are on their way."); } catch (error) { status(error.message, true); } finally { busy(false); } });
  element.querySelector(".auth-dialog__resend").addEventListener("click", async () => { const email = form.elements.email.value.trim(); busy(true); try { await authService.resendConfirmation(email); status("A new confirmation link was sent. Open it, then sign in."); } catch (error) { status(error.message, true); } finally { busy(false); } });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    busy(true);
    const credentials = { name: form.elements.name.value.trim(), email: form.elements.email.value.trim(), password: form.elements.password.value };
    try { const data = mode === "signup" ? await authService.signUp(credentials) : await authService.signIn(credentials); if (data.session) { close(); onAuthenticated?.(data.session); } else { element.querySelector(".auth-dialog__resend").hidden = false; setMode("signin"); status("Account created. Confirm the email we sent, then sign in here."); } } catch (error) { status(error.message === "Email not confirmed" ? "Confirm your email before signing in. You can resend the link below." : error.message, true); element.querySelector(".auth-dialog__resend").hidden = !String(error.message).toLowerCase().includes("confirm"); } finally { busy(false); }
  });
  element.addEventListener("keydown", (event) => { if (event.key === "Escape") close(); });
  setMode(initialMode);
  requestAnimationFrame(() => element.classList.add("open"));
  return { element, close };
}