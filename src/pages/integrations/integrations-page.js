import "./integrations-page.css";
import { authService } from "../../services/auth-service.js";
import { integrationService } from "../../services/integration-service.js";

const escapeHtml = (value) => String(value).replace(/[&<>"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[character]);
const statusLabel = (status) => ({ ACTIVE: "Connected", INITIATED: "Authorization pending", FAILED: "Needs attention", EXPIRED: "Expired", REVOKED: "Revoked", DISABLED: "Disabled" })[status] || status;

export async function createPage({ navigate }) {
  const element = document.createElement("main");
  element.className = "integrations";
  element.innerHTML = `
    <aside class="integrations__sidebar">
      <a class="integrations__brand" href="/" data-route><span>m</span>mythmind</a>
      <nav aria-label="Workspace navigation">
        <a href="/dashboard" data-route>Workspace</a>
        <a href="/agents" data-route>Agents</a>
        <a class="active" href="/integrations" data-route>Integrations</a>
        <a href="/settings" data-route>Settings</a>
      </nav>
      <footer><span data-avatar>M</span><div><b data-name>Builder</b><small>Personal workspace</small></div></footer>
    </aside>
    <section class="integrations__main">
      <header class="integrations__header">
        <div><h1>Integrations</h1><p>Connect apps and make their tools available to MythMind.</p></div>
        <a href="/dashboard" data-route>Back to workspace</a>
      </header>
      <section class="integrations__summary" aria-label="Connection summary">
        <div><b data-connected-count>0</b><span>Connected</span></div>
        <p>Connections are private to your signed-in account and handled securely through Composio.</p>
      </section>
      <section class="integrations__toolbar">
        <label><span class="sr-only">Search apps</span><input type="search" placeholder="Search apps" autocomplete="off"></label>
        <div role="group" aria-label="Catalog filter"><button class="active" data-filter="all" type="button">All apps</button><button data-filter="connected" type="button">Connected</button></div>
      </section>
      <div class="integrations__notice" role="status" aria-live="polite"></div>
      <section class="integrations__catalog" aria-live="polite"><div class="integrations__loading"><span></span>Loading apps...</div></section>
      <button class="integrations__more" data-load-more type="button" hidden>Load more</button>
    </section>
    <section class="integrations__confirm" role="dialog" aria-modal="true" aria-labelledby="disconnect-title">
      <div><h2 id="disconnect-title">Disconnect app?</h2><p>MythMind will immediately lose access to this account. You can reconnect it later.</p><footer><button data-cancel type="button">Cancel</button><button data-confirm type="button">Disconnect</button></footer></div>
    </section>
    <div class="integrations__toast" role="status" aria-live="polite"></div>`;

  const catalog = element.querySelector(".integrations__catalog");
  const searchInput = element.querySelector("input[type=search]");
  const notice = element.querySelector(".integrations__notice");
  const confirmDialog = element.querySelector(".integrations__confirm");
  const toast = element.querySelector(".integrations__toast");
  const loadMoreButton = element.querySelector("[data-load-more]");
  let apps = []; let page = 1; let hasMore = false; let connectedOnly = false; let pendingDisconnect = null; let searchTimer; let pollTimer; let toastTimer;

  const showToast = (message, tone = "ok") => {
    toast.textContent = message;
    toast.dataset.tone = tone;
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), 3200);
  };

  const render = () => {
    element.querySelector("[data-connected-count]").textContent = apps.reduce((total, app) => total + app.connections.filter((connection) => connection.status === "ACTIVE").length, 0);
    loadMoreButton.hidden = !hasMore;
    if (!apps.length) {
      catalog.innerHTML = `<div class="integrations__empty"><h2>No apps found</h2><p>Try a different search or filter.</p></div>`;
      return;
    }
    catalog.innerHTML = apps.map((app) => {
      const account = app.connections.find((connection) => connection.status === "ACTIVE") || app.connections[0];
      const state = account?.status || "AVAILABLE";
      const details = [app.categories[0], `${app.toolsCount.toLocaleString()} tools`].filter(Boolean).join(" · ");
      return `<article class="integration-row" data-app="${escapeHtml(app.slug)}">
        <img src="${escapeHtml(app.logo)}" alt="" loading="lazy">
        <div class="integration-row__copy"><h2>${escapeHtml(app.name)}</h2><p>${escapeHtml(app.description)}</p><small>${escapeHtml(details)}</small></div>
        <span class="integration-row__status status--${state.toLowerCase()}">${escapeHtml(account ? statusLabel(state) : "Not connected")}</span>
        <div class="integration-row__actions">${account ? `<button data-test="${escapeHtml(account.id)}" type="button" ${state !== "ACTIVE" ? "disabled" : ""}>Test</button><button class="danger" data-disconnect="${escapeHtml(account.id)}" type="button">Disconnect</button>` : `<button class="primary" data-connect="${escapeHtml(app.slug)}" type="button">Connect</button>`}</div>
      </article>`;
    }).join("");
  };

  const load = async ({ append = false } = {}) => {
    if (!append) { page = 1; apps = []; catalog.innerHTML = `<div class="integrations__loading"><span></span>Loading apps...</div>`; }
    try {
      const response = await integrationService.catalog({ search: searchInput.value.trim(), page, connectedOnly });
      apps = append ? [...apps, ...response.apps] : response.apps;
      hasMore = response.hasMore;
      render();
    } catch (error) {
      catalog.innerHTML = `<div class="integrations__empty integrations__empty--error"><h2>Apps could not be loaded</h2><p>${escapeHtml(error.message)}</p><button data-retry type="button">Try again</button></div>`;
      loadMoreButton.hidden = true;
    }
  };

  const pollForReturn = async (connectionId) => {
    notice.textContent = "Checking authorization...";
    notice.classList.add("visible");
    let attempts = 0;
    const poll = async () => {
      attempts += 1;
      await load();
      const connection = apps.flatMap((app) => app.connections).find((item) => item.id === connectionId);
      if (connection?.status === "ACTIVE") {
        notice.textContent = "Connection completed successfully.";
        showToast("App connected");
        history.replaceState({}, "", "/integrations");
        return;
      }
      if (attempts < 12) pollTimer = setTimeout(poll, 2200);
      else notice.textContent = "Authorization is still pending. Complete it in the provider window, then refresh.";
    };
    await poll();
  };

  catalog.addEventListener("click", async (event) => {
    if (event.target.closest("[data-retry]")) return load();
    const connectButton = event.target.closest("[data-connect]");
    if (connectButton) {
      connectButton.disabled = true;
      connectButton.textContent = "Opening...";
      try {
        const request = await integrationService.connect(connectButton.dataset.connect);
        sessionStorage.setItem("mythmind.pending-connection", request.id);
        location.assign(request.redirectUrl);
      } catch (error) {
        showToast(error.message, "error");
        connectButton.disabled = false;
        connectButton.textContent = "Connect";
      }
      return;
    }
    const testButton = event.target.closest("[data-test]");
    if (testButton) {
      testButton.disabled = true;
      testButton.textContent = "Testing...";
      try { const result = await integrationService.test(testButton.dataset.test); showToast(result.message, result.ok ? "ok" : "error"); }
      catch (error) { showToast(error.message, "error"); }
      finally { testButton.disabled = false; testButton.textContent = "Test"; }
      return;
    }
    const disconnectButton = event.target.closest("[data-disconnect]");
    if (disconnectButton) { pendingDisconnect = disconnectButton.dataset.disconnect; confirmDialog.classList.add("open"); }
  });

  element.querySelectorAll("[data-filter]").forEach((button) => button.addEventListener("click", () => {
    connectedOnly = button.dataset.filter === "connected";
    element.querySelectorAll("[data-filter]").forEach((item) => item.classList.toggle("active", item === button));
    load();
  }));
  searchInput.addEventListener("input", () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => load(), 300); });
  loadMoreButton.addEventListener("click", async () => { page += 1; loadMoreButton.disabled = true; await load({ append: true }); loadMoreButton.disabled = false; });
  element.querySelector("[data-cancel]").addEventListener("click", () => { pendingDisconnect = null; confirmDialog.classList.remove("open"); });
  element.querySelector("[data-confirm]").addEventListener("click", async (event) => {
    if (!pendingDisconnect) return;
    event.currentTarget.disabled = true;
    try { await integrationService.disconnect(pendingDisconnect); pendingDisconnect = null; confirmDialog.classList.remove("open"); showToast("App disconnected"); await load(); }
    catch (error) { showToast(error.message, "error"); }
    finally { event.currentTarget.disabled = false; }
  });

  const session = await authService.session().catch(() => null);
  if (!session?.user) { await navigate("/", { replace: true }); return { element, title: "Integrations · mythmind" }; }
  const name = session.user.user_metadata?.display_name || session.user.email?.split("@")[0] || "Builder";
  element.querySelector("[data-name]").textContent = name;
  element.querySelector("[data-avatar]").textContent = name.charAt(0).toUpperCase();
  await load();
  const pendingConnection = sessionStorage.getItem("mythmind.pending-connection");
  if (new URLSearchParams(location.search).has("connection") && pendingConnection) {
    sessionStorage.removeItem("mythmind.pending-connection");
    await pollForReturn(pendingConnection);
  }
  return { element, title: "Integrations · mythmind", destroy: () => { clearTimeout(searchTimer); clearTimeout(pollTimer); clearTimeout(toastTimer); } };
}