import "./landing-page.css";
import { createAuthDialog } from "../../components/auth/auth-dialog.js";
import { authService } from "../../services/auth-service.js";

const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

export async function createPage({ navigate }) {
  const params = new URLSearchParams(location.search);
  const signedOut = params.has("signedout");
  const requestedAuth = params.get("auth");
  const requestedNext = params.get("next");
  if (signedOut) history.replaceState({}, "", "/");
  const element = document.createElement("main");
  element.className = "landing-page";
  element.innerHTML = `
    <canvas class="landing__light" aria-hidden="true"></canvas>
    <nav class="landing__nav"><a class="landing__brand" href="/" data-route>mythmind</a><div><button data-auth="signin" type="button">Sign in</button><button class="landing__join" data-auth="signup" type="button">Join</button></div></nav>
    <section class="landing__hero"><div class="landing__mark"><canvas id="landingParticles" aria-label="Animated MythMind wordmark"></canvas></div><p class="landing__hint">Move through the field</p></section>
    <article class="landing__story"><p>Every ambitious idea begins with a thought: a possibility that exists in someone’s mind before it becomes something real. MythMind is built around that moment—the space between imagination and execution.</p><p>MythMind is an AI workforce built for people who want to build what comes next. Specialized agents research, plan, design, build, grow, and execute together, coordinated by Wynsa.</p><p class="landing__principles">Intelligence with purpose &amp; context that carries forward &amp; agents that work together &amp; tools that extend human capability.</p><p>For founders, creators, researchers, developers, and teams working on ambitious ideas, MythMind turns uncertain beginnings into clear, useful outcomes.</p><div class="landing__divider">&amp;you</div><p class="landing__invitation">If you believe something should exist, <a href="mailto:hello@mythmind.co">talk with us</a>.</p><div class="landing__wordmark">mythmind</div><footer><a href="mailto:hello@mythmind.co">Contact</a><button data-auth="signup" type="button">Join the field</button><a href="/dashboard" data-route>Workspace</a></footer></article>`;

  const canvas = element.querySelector("#landingParticles");
  const context = canvas.getContext("2d");
  const particles = [];
  let frame;
  let pointer = { x: -1000, y: -1000 };
  const colors = ["#4d7896", "#728f80", "#b56d55", "#8a7898", "#5c7869"];

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.ceil(rect.width * dpr); canvas.height = Math.ceil(rect.height * dpr); context.setTransform(dpr, 0, 0, dpr, 0, 0);
    const mask = document.createElement("canvas"); mask.width = Math.ceil(rect.width); mask.height = Math.ceil(rect.height);
    const maskContext = mask.getContext("2d"); const fontSize = Math.min(rect.height * .58, rect.width * .18);
    maskContext.font = `800 ${fontSize}px Sen, sans-serif`; maskContext.textAlign = "center"; maskContext.textBaseline = "middle"; maskContext.fillText("mythmind", rect.width / 2, rect.height / 2);
    const data = maskContext.getImageData(0, 0, mask.width, mask.height).data;
    particles.length = 0;
    for (let y = 0; y < rect.height; y += 3.4) for (let x = 0; x < rect.width; x += 3.4) if (data[(Math.floor(y) * mask.width + Math.floor(x)) * 4 + 3] > 120 && Math.random() > .2) particles.push({ x: Math.random() * rect.width, y: Math.random() * rect.height, targetX: x, targetY: y, vx: 0, vy: 0, color: colors[Math.floor(Math.random() * colors.length)] });
  };
  const animate = (time) => {
    const width = canvas.clientWidth; const height = canvas.clientHeight; context.clearRect(0, 0, width, height);
    particles.forEach((particle) => { const dx = particle.targetX - particle.x; const dy = particle.targetY - particle.y; const dist = Math.hypot(particle.x - pointer.x, particle.y - pointer.y); const force = dist < 130 ? (1 - dist / 130) * .8 : 0; particle.vx = (particle.vx + dx * .004 + (particle.x - pointer.x) * force * .002) * .9; particle.vy = (particle.vy + dy * .004 + (particle.y - pointer.y) * force * .002) * .9; particle.x += particle.vx * (reduceMotion ? .25 : 1); particle.y += particle.vy * (reduceMotion ? .25 : 1); context.globalAlpha = .62; context.fillStyle = particle.color; context.beginPath(); context.arc(particle.x, particle.y, 1.15 + Math.sin(time * .002 + particle.targetX) * .2, 0, Math.PI * 2); context.fill(); });
    frame = requestAnimationFrame(animate);
  };
  const authButtons = [...element.querySelectorAll("[data-auth]")];
  const safeNext = requestedNext?.startsWith("/") && !requestedNext.startsWith("//") ? requestedNext : "/dashboard";
  const showAuth = (initialMode = "signin") => { const dialog = createAuthDialog({ initialMode, onAuthenticated: () => navigate(safeNext, { replace: true }) }); document.body.append(dialog.element); };
  const openAuth = (event) => showAuth(event.currentTarget.dataset.auth);
  authButtons.forEach((button) => button.addEventListener("click", openAuth));
  canvas.addEventListener("pointermove", (event) => { const rect = canvas.getBoundingClientRect(); pointer = { x: event.clientX - rect.left, y: event.clientY - rect.top }; });
  canvas.addEventListener("pointerleave", () => { pointer = { x: -1000, y: -1000 }; });
  let destroyed = false;
  if (!signedOut) authService.session().then((session) => { if (!destroyed && session?.user) element.querySelector(".landing__nav div").innerHTML = `<a class="landing__account" href="/dashboard" data-route>Workspace</a>`; }).catch(() => { /* anonymous landing remains available */ });
  const mount = () => { if (destroyed) return; addEventListener("resize", resize); resize(); frame = requestAnimationFrame(animate); if (requestedAuth === "signin" || requestedAuth === "signup") requestAnimationFrame(() => showAuth(requestedAuth)); };
  return { element, title: "mythmind", mount, destroy: () => { destroyed = true; cancelAnimationFrame(frame); removeEventListener("resize", resize); authButtons.forEach((button) => button.removeEventListener("click", openAuth)); } };
}