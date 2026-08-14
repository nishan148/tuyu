import "./agents-page.css";
import { gsap } from "gsap";
import Lenis from "lenis";
import { authService } from "../../services/auth-service.js";
import { agentService } from "../../services/agent-service.js";

const icons = Object.freeze({
  refresh: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66L20 8M20 4v4h-4"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5v14M15 5v14"/></svg>',
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 5 11 7-11 7Z"/></svg>',
  power: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2v10M6.3 5.3a9 9 0 1 0 11.4 0"/></svg>',
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>',
  lock: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
  clock: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  activity: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h4l2-7 4 14 2-7h6"/></svg>'
});

const number = new Intl.NumberFormat();
const stateCopy = Object.freeze({ active: "Active", paused: "Paused", deactivated: "Deactivated" });
const formatDuration = (milliseconds) => {
  if (!milliseconds) return "0s";
  if (milliseconds < 1000) return `${Math.round(milliseconds)}ms`;
  return `${(milliseconds / 1000).toFixed(milliseconds < 10_000 ? 1 : 0)}s`;
};
const formatLastRun = (value) => {
  if (!value) return "No runs yet";
  const date = new Date(value);
  const elapsed = Date.now() - date.getTime();
  if (elapsed < 60_000) return "Just now";
  if (elapsed < 3_600_000) return `${Math.floor(elapsed / 60_000)}m ago`;
  if (elapsed < 86_400_000) return `${Math.floor(elapsed / 3_600_000)}h ago`;
  return date.toLocaleDateString([], { month: "short", day: "numeric", year: date.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
};
const successRate = (agent) => agent.totalRuns ? Math.round(agent.successfulRuns / agent.totalRuns * 100) : 0;
const averageDuration = (agent) => agent.totalRuns ? agent.totalDurationMs / agent.totalRuns : 0;

const agentCard = (agent, index) => {
  const initials = agent.name.split(/\s+/).filter((word) => !/^agent$/i.test(word)).map((word) => word[0]).join("").slice(0, 2).toUpperCase();
  const paused = agent.state === "paused";
  const deactivated = agent.state === "deactivated";
  return `<article class="agent-card" data-agent-id="${agent.id}" data-state="${agent.state}" style="--agent-index:${index}">
    <header>
      <span class="agent-card__mark">${initials}</span>
      <div><h3>${agent.name}</h3><p>${agent.role}</p></div>
      <span class="agent-status"><i></i>${stateCopy[agent.state]}</span>
    </header>
    <p class="agent-card__description">${agent.description}</p>
    <dl>
      <div><dt>Runs</dt><dd>${number.format(agent.totalRuns)}</dd></div>
      <div><dt>Success</dt><dd>${successRate(agent)}%</dd></div>
      <div><dt>Avg. time</dt><dd>${formatDuration(averageDuration(agent))}</dd></div>
    </dl>
    <footer>
      <span>${icons.clock}${formatLastRun(agent.lastRunAt)}</span>
      <div class="agent-card__actions">
        ${deactivated
          ? `<button class="agent-action agent-action--primary" data-set-state="active" type="button">${icons.play}<span>Activate</span></button>`
          : `<button class="agent-action" data-set-state="${paused ? "active" : "paused"}" type="button">${paused ? icons.play : icons.pause}<span>${paused ? "Resume" : "Pause"}</span></button><button class="agent-icon-action" data-deactivate type="button" aria-label="Deactivate ${agent.name}" title="Deactivate agent">${icons.power}</button>`}
      </div>
    </footer>
  </article>`;
};

export async function createPage({ navigate }) {
  const element = document.createElement("main");
  element.className = "agents-page";
  element.innerHTML = `<header class="agents-nav">
    <a class="agents-nav__brand" href="/" data-route><span>m</span>mythmind</a>
    <nav aria-label="Workspace navigation"><a href="/dashboard" data-route>Workspace</a><a class="active" href="/agents" data-route>Agents</a><a href="/integrations" data-route>Integrations</a><a href="/settings" data-route>Settings</a></nav>
    <div class="agents-nav__account"><span data-avatar>M</span><b data-name>Builder</b></div>
  </header>
  <section class="agents-main" data-lenis-content>
    <header class="agents-header"><div><small class="agents-kicker">Workforce control</small><h1>Agents</h1><p>Control how WYNSA delegates work across your workspace.</p></div><div><span class="agents-sync"><i></i>Live</span><button class="agents-refresh" data-refresh type="button" title="Refresh agent data" aria-label="Refresh agent data">${icons.refresh}</button></div></header>
    <section class="agents-summary" aria-label="Agent summary"><div><span>Available agents</span><b data-stat="available">-</b></div><div><span>Total specialist runs</span><b data-stat="runs">-</b></div><div><span>Success rate</span><b data-stat="success">-</b></div><div><span>Average run time</span><b data-stat="duration">-</b></div></section>
    <section class="agent-network" aria-live="polite"><div class="agents-loading"><span></span><p>Loading agent activity...</p></div></section>
  </section>
  <section class="agent-confirm" role="dialog" aria-modal="true" aria-labelledby="agent-confirm-title"><div><span class="agent-confirm__icon">${icons.power}</span><h2 id="agent-confirm-title">Deactivate agent?</h2><p data-confirm-copy></p><footer><button data-cancel-deactivate type="button">Cancel</button><button data-confirm-deactivate type="button">Deactivate</button></footer></div></section>
  <div class="agents-toast" role="status" aria-live="polite"></div>`;

  const network = element.querySelector(".agent-network");
  const toast = element.querySelector(".agents-toast");
  const confirmDialog = element.querySelector(".agent-confirm");
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let control = null;
  let pendingAgentId = null;
  let toastTimer;
  let destroyed = false;
  let lenis;

  const showToast = (message, tone = "ok") => {
    toast.textContent = message;
    toast.dataset.tone = tone;
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), 2800);
  };

  const animateNetwork = () => {
    if (reduceMotion) return;
    const master = element.querySelector(".master-agent");
    const ticker = element.querySelector(".master-agent__ticker > div");
    const cards = element.querySelectorAll(".agent-card");
    const signals = element.querySelectorAll(".branch-map i");
    gsap.fromTo(master, { opacity: 0, y: -22, scale: .985 }, { opacity: 1, y: 0, scale: 1, duration: .72, ease: "power4.out" });
    gsap.fromTo(cards, { opacity: 0, y: 32, rotateX: 8 }, { opacity: 1, y: 0, rotateX: 0, duration: .68, stagger: .07, delay: .16, ease: "power4.out" });
    gsap.fromTo(element.querySelectorAll(".branch-line"), { scaleX: 0 }, { scaleX: 1, duration: 1.1, stagger: .08, transformOrigin: "left center", ease: "power3.inOut" });
    gsap.fromTo(signals, { scaleY: 0, transformOrigin: "top center" }, { scaleY: 1, duration: .45, stagger: .08, delay: .72, ease: "power2.out" });
    gsap.to(master.querySelector(".master-agent__mark i"), { scale: 1.5, opacity: .45, duration: 1.15, repeat: -1, yoyo: true, ease: "sine.inOut" });
    gsap.to(ticker, { xPercent: -50, duration: 20, repeat: -1, ease: "none" });
    cards.forEach((card) => {
      card.addEventListener("pointermove", (event) => {
        const bounds = card.getBoundingClientRect();
        const rotateY = ((event.clientX - bounds.left) / bounds.width - .5) * 3;
        const rotateX = ((event.clientY - bounds.top) / bounds.height - .5) * -3;
        gsap.to(card, { rotateX, rotateY, y: -4, duration: .25, overwrite: true, ease: "power2.out" });
      });
      card.addEventListener("pointerleave", () => gsap.to(card, { rotateX: 0, rotateY: 0, y: 0, duration: .5, overwrite: true, ease: "power3.out" }));
    });
  };

  const render = () => {
    const { master, agents } = control;
    const available = agents.filter((agent) => agent.state === "active").length;
    element.querySelector('[data-stat="available"]').textContent = `${available} / ${agents.length}`;
    element.querySelector('[data-stat="runs"]').textContent = number.format(master.totalRuns);
    element.querySelector('[data-stat="success"]').textContent = `${successRate(master)}%`;
    element.querySelector('[data-stat="duration"]').textContent = formatDuration(averageDuration(master));
    network.innerHTML = `<section class="master-agent" aria-label="WYNSA master agent">
      <div class="master-agent__mark"><span>W</span><i></i></div>
      <div class="master-agent__identity"><small>Master model</small><h2>WYNSA</h2><p>${master.role}</p></div>
      <div class="master-agent__state"><span>${icons.check}Active</span><small>${icons.lock}Fixed system</small></div>
      <dl><div><dt>Specialist runs</dt><dd>${number.format(master.totalRuns)}</dd></div><div><dt>Last activity</dt><dd>${formatLastRun(master.lastRunAt)}</dd></div></dl>
      <div class="master-agent__ticker" aria-hidden="true"><div><span>ORCHESTRATE</span><i></i><span>DIRECT</span><i></i><span>REVIEW</span><i></i><span>EXECUTE</span><i></i><span>ORCHESTRATE</span><i></i><span>DIRECT</span><i></i><span>REVIEW</span><i></i><span>EXECUTE</span></div></div>
    </section>
    <div class="branch-map" aria-hidden="true"><span class="branch-line branch-line--stem"></span><span class="branch-line branch-line--bar"></span>${agents.map(() => '<i></i>').join("")}</div>
    <section class="agent-grid" aria-label="Specialist agents">${agents.map(agentCard).join("")}</section>
    <footer class="agent-network__note">${icons.lock}<span>Roles and system instructions are fixed. Paused and deactivated specialists remain out of chat.</span></footer>`;
    animateNetwork();
  };

  const load = async ({ quiet = false } = {}) => {
    const refreshButton = element.querySelector("[data-refresh]");
    refreshButton.disabled = true;
    refreshButton.classList.add("is-loading");
    try {
      control = await agentService.control();
      if (!destroyed) render();
      if (quiet) showToast("Agent data refreshed");
    } catch (error) {
      if (!control) network.innerHTML = `<div class="agents-error"><h2>Agent state unavailable</h2><p>${error.message}</p><button data-retry type="button">Try again</button></div>`;
      else showToast(error.message, "error");
    } finally {
      refreshButton.disabled = false;
      refreshButton.classList.remove("is-loading");
    }
  };

  const updateState = async (agentId, state) => {
    const card = network.querySelector(`[data-agent-id="${agentId}"]`);
    const buttons = card ? card.querySelectorAll("button") : [];
    buttons.forEach((button) => { button.disabled = true; });
    card?.classList.add("is-updating");
    try {
      control = await agentService.setState(agentId, state);
      render();
      const agent = control.agents.find((item) => item.id === agentId);
      showToast(`${agent.name} ${state === "active" ? "is active" : state === "paused" ? "is paused" : "was deactivated"}`);
    } catch (error) {
      card?.classList.remove("is-updating");
      buttons.forEach((button) => { button.disabled = false; });
      showToast(error.message, "error");
    }
  };

  network.addEventListener("click", (event) => {
    if (event.target.closest("[data-retry]")) return load();
    const stateButton = event.target.closest("[data-set-state]");
    if (stateButton) return updateState(stateButton.closest("[data-agent-id]").dataset.agentId, stateButton.dataset.setState);
    const deactivateButton = event.target.closest("[data-deactivate]");
    if (!deactivateButton) return;
    pendingAgentId = deactivateButton.closest("[data-agent-id]").dataset.agentId;
    const agent = control.agents.find((item) => item.id === pendingAgentId);
    element.querySelector("[data-confirm-copy]").textContent = `${agent.name} will stop participating in chat until you activate it again. Usage history will be preserved.`;
    confirmDialog.classList.add("open");
    requestAnimationFrame(() => element.querySelector("[data-cancel-deactivate]").focus());
  });
  element.querySelector("[data-refresh]").addEventListener("click", () => load({ quiet: true }));
  element.querySelector("[data-cancel-deactivate]").addEventListener("click", () => { pendingAgentId = null; confirmDialog.classList.remove("open"); });
  element.querySelector("[data-confirm-deactivate]").addEventListener("click", async () => {
    if (!pendingAgentId) return;
    const agentId = pendingAgentId;
    pendingAgentId = null;
    confirmDialog.classList.remove("open");
    await updateState(agentId, "deactivated");
  });

  const session = await authService.session().catch(() => null);
  if (!session?.user) { await navigate("/", { replace: true }); return { element, title: "Agents · mythmind" }; }
  const name = session.user.user_metadata?.display_name || session.user.email?.split("@")[0] || "Builder";
  element.querySelector("[data-name]").textContent = name;
  element.querySelector("[data-avatar]").textContent = name.charAt(0).toUpperCase();
  if (!reduceMotion) lenis = new Lenis({ autoRaf: true, duration: 1.05, smoothWheel: true });
  await load();
  return {
    element,
    title: "Agents · mythmind",
    destroy: () => {
      destroyed = true;
      clearTimeout(toastTimer);
      lenis?.destroy();
      gsap.killTweensOf(element.querySelectorAll("*"));
    }
  };
}