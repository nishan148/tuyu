import { teamService } from "./services/team-service.js";

const routes = Object.freeze({
  "/": { loader: () => import("./pages/landing/landing-page.js") },
  "/dashboard": { loader: () => import("./pages/dashboard/dashboard-page.js"), permissions: ["chat"], label: "chat" },
  "/conversations": { loader: () => import("./pages/conversations/conversations-page.js"), permissions: ["chat"], label: "conversations" },
  "/agents": { loader: () => import("./pages/agents/agents-page.js"), permissions: ["agents"], label: "agents" },
  "/teams": { loader: () => import("./pages/teams/teams-page.js") },
  "/integrations": { loader: () => import("./pages/integrations/integrations-page.js"), permissions: ["integrations"], label: "integrations" },
  "/settings": { loader: () => import("./pages/settings/settings-page.js"), permissions: ["settings", "billing", "view_usage"], label: "settings" }
});

const normalize = (pathname) => pathname.replace(/\/+$/, "") || "/";

export class Router {
  #app;
  #cleanup = null;
  constructor(app) { this.#app = app; }

  async navigate(path, { replace = false } = {}) {
    const pathname = normalize(path);
    if (normalize(location.pathname) !== pathname) history[replace ? "replaceState" : "pushState"]({}, "", pathname);
    await this.render(routes[pathname] ?? routes["/"], pathname);
  }

  async render(route = routes[normalize(location.pathname)] ?? routes["/"], pathname = normalize(location.pathname)) {
    this.#cleanup?.();
    this.#cleanup = null;
    this.#app.replaceChildren();
    const routeLoader = document.querySelector("#routeLoader");
    routeLoader?.classList.remove("hidden");
    const loaderSafety = setTimeout(() => routeLoader?.classList.add("hidden"), 1600);
    if (route.permissions) {
      try {
        const access = await teamService.access(route.permissions);
        if (!access.allowed) {
          this.#app.append(this.#accessDenied(route.label, access.workspace?.name));
          document.title = "Access denied · mythmind";
          document.body.dataset.route = pathname;
          clearTimeout(loaderSafety);
          routeLoader?.classList.add("hidden");
          return;
        }
      } catch {
        this.#app.append(this.#accessDenied(route.label));
        document.title = "Access unavailable · mythmind";
        clearTimeout(loaderSafety);
        routeLoader?.classList.add("hidden");
        return;
      }
    }
    const module = await route.loader();
    const page = await module.createPage({ navigate: this.navigate.bind(this) });
    this.#app.append(page.element);
    await page.mount?.();
    this.#cleanup = page.destroy ?? null;
    document.title = page.title;
    document.body.dataset.route = pathname;
    clearTimeout(loaderSafety);
    requestAnimationFrame(() => routeLoader?.classList.add("hidden"));
    scrollTo({ top: 0, behavior: "instant" });
  }

  #accessDenied(label = "this area", workspaceName = "your workspace") {
    const page = document.createElement("main");
    page.className = "access-denied";
    page.innerHTML = `<a href="/" data-route class="access-denied__brand"><span>m</span>mythmind</a><section><i aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg></i><small>Workspace access</small><h1>You don't have permission to access ${label}.</h1><p>Your role or team in <b></b> does not include this permission. An owner or admin can update your team access.</p><div><a href="/teams" data-route>View your access</a><a href="/" data-route>Return home</a></div></section>`;
    page.querySelector("p b").textContent = workspaceName || "this workspace";
    return page;
  }

  start() {
    addEventListener("popstate", () => this.render());
    document.addEventListener("click", (event) => {
      const link = event.target.closest("a[data-route]");
      if (!link || event.defaultPrevented || event.metaKey || event.ctrlKey) return;
      event.preventDefault();
      this.navigate(new URL(link.href).pathname);
    });
    return this.render();
  }
}