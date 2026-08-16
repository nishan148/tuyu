import "./studio-page.css";
import { agentService } from "../../services/agent-service.js";
import { billingService } from "../../services/billing-service.js";
import { creditService } from "../../services/credit-service.js";
import { integrationService } from "../../services/integration-service.js";
import { teamService } from "../../services/team-service.js";
import { workspaceService } from "../../services/workspace-service.js";
import { artifactFiles, artifactMetadata } from "../dashboard/artifact-studio.js";

const PROJECT_KINDS = Object.freeze([
  { id: "app", artifactType: "code", label: "App", description: "Interactive product or tool", icon: "code" },
  { id: "website", artifactType: "website", label: "Website", description: "Responsive site or landing page", icon: "layout" },
  { id: "web-game", artifactType: "code", label: "Web game", description: "Playable browser experience", icon: "gamepad" }
]);

const STYLES = Object.freeze([
  { id: "professional", label: "Professional" },
  { id: "minimal", label: "Minimal" },
  { id: "aesthetic", label: "Aesthetic" },
  { id: "bold", label: "Bold" },
  { id: "editorial", label: "Editorial" },
  { id: "playful", label: "Playful" }
]);

const SUPABASE_REGIONS = Object.freeze([
  ["apac", "Asia Pacific"],
  ["emea", "Europe, Middle East, and Africa"],
  ["americas", "Americas"]
]);

const ICONS = Object.freeze({
  arrowLeft: '<path d="m15 18-6-6 6-6"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  code: '<path d="m8 9-4 3 4 3M16 9l4 3-4 3M14 5l-4 14"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  desktop: '<rect width="18" height="12" x="3" y="4" rx="2"/><path d="M8 20h8M12 16v4"/>',
  database: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  external: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
  gamepad: '<path d="M6 11h4M8 9v4M15 12h.01M18 10h.01"/><path d="M17.3 5H6.7a4 4 0 0 0-3.8 2.8L2 11c-1.1 3.8.9 6 3 6 1.5 0 2.4-1 3.2-2h7.6c.8 1 1.7 2 3.2 2 2.1 0 4.1-2.2 3-6l-.9-3.2A4 4 0 0 0 17.3 5Z"/>',
  github: '<path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3.3-.4 6.8-1.6 6.8-7A5.4 5.4 0 0 0 19.4 4 5 5 0 0 0 19.3.5S18.2.1 15 1.8a13.4 13.4 0 0 0-7 0C4.8.1 3.7.5 3.7.5A5 5 0 0 0 3.6 4a5.4 5.4 0 0 0-1.4 3.7c0 5.4 3.5 6.6 6.8 7A4.8 4.8 0 0 0 8 18v4"/><path d="M8 19c-3 .9-3-1.5-4-2"/>',
  image: '<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/>',
  layout: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18M9 21V9"/>',
  loader: '<path d="M21 12a9 9 0 1 1-6.2-8.56"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  mobile: '<rect width="12" height="20" x="6" y="2" rx="2"/><path d="M11 18h2"/>',
  monitor: '<rect width="20" height="14" x="2" y="3" rx="2"/><path d="M8 21h8M12 17v4"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  paperclip: '<path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/>',
  play: '<path d="m5 3 14 9-14 9V3z"/>',
  refresh: '<path d="M20 11a8.1 8.1 0 0 0-15.5-2M4 4v5h5M4 13a8.1 8.1 0 0 0 15.5 2M20 20v-5h-5"/>',
  send: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
  sidebar: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>',
  slides: '<rect width="18" height="14" x="3" y="3" rx="2"/><path d="M8 21h8M12 17v4M7 8h5M7 12h8"/>',
  sparkles: '<path d="m12 3-1.7 4.3L6 9l4.3 1.7L12 15l1.7-4.3L18 9l-4.3-1.7ZM5 16l-.8 2.2L2 19l2.2.8L5 22l.8-2.2L8 19l-2.2-.8Z"/>',
  table: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18M3 15h18M9 3v18"/>',
  tablet: '<rect width="16" height="20" x="4" y="2" rx="2"/><path d="M9 18h6"/>'
});

const icon = (name, className = "") => `<svg class="${className}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ""}</svg>`;
const bytesFromBase64 = (value) => { const binary = atob(value); const bytes = new Uint8Array(binary.length); for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index); return bytes; };
const artifactBlob = (artifact, preview = false) => {
  const content = preview && artifact.previewHtml ? artifact.previewHtml : artifact.contentBase64 ? bytesFromBase64(artifact.contentBase64) : null;
  if (!content) throw new Error("This saved artifact is unavailable. Generate a new version to continue.");
  return new Blob([content], { type: preview && artifact.previewHtml ? "text/html;charset=utf-8" : artifact.mimeType });
};
const titleFromPrompt = (prompt) => { const words = String(prompt).trim().split(/\s+/).slice(0, 6); return words.length ? words.join(" ") : "Untitled project"; };
const escapeHtml = (value) => String(value || "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);

const starterPreview = () => `
  <div class="studio-welcome-preview">
    <header><span><i></i><i></i><i></i></span><b>Northstar</b><nav>Overview&nbsp;&nbsp;&nbsp; Forecasts&nbsp;&nbsp;&nbsp; Reports</nav><button>Invite</button></header>
    <main><small>MONDAY, AUGUST 15</small><h2>Good afternoon, Maya.</h2><p>Your workspace is on track. Here is what needs your attention today.</p><section><article><span>Revenue</span><strong>$84,240</strong><em>+12.4% this month</em></article><article><span>Active projects</span><strong>18</strong><em>4 shipping this week</em></article><article><span>Runway</span><strong>16.8 mo</strong><em>Healthy forecast</em></article></section><div class="studio-welcome-preview__lower"><article><header><b>Performance</b><span>Last 6 months</span></header><div class="studio-chart"><i></i><i></i><i></i><i></i><i></i><i></i><svg viewBox="0 0 500 130" preserveAspectRatio="none"><path d="M0 112 C60 98 70 102 120 74 S210 96 260 54 S340 62 390 30 S450 44 500 12"/></svg></div></article><aside><b>Next up</b><p>Product review</p><small>Today · 2:30 PM</small><hr><p>Q3 planning</p><small>Tomorrow · 10:00 AM</small></aside></div></main>
  </div>`;

const projectKindOptions = (attribute) => PROJECT_KINDS.map((kind) => `<button ${attribute}="${kind.id}" type="button" aria-pressed="false"><i>${icon(kind.icon)}</i><span><b>${kind.label}</b><small>${kind.description}</small></span>${icon("check", "studio-type-check")}</button>`).join("");

export async function createPage() {
  const element = document.createElement("main");
  const listenerController = new AbortController();
  element.className = "studio-page";
  element.innerHTML = `
    <header class="studio-topbar">
      <div class="studio-topbar__project">
        <a href="/dashboard" data-route aria-label="Back to dashboard">${icon("arrowLeft")}</a>
        <a class="studio-brand" href="/" data-route><i>m</i><span>mythmind</span></a>
        <span class="studio-divider"></span>
        <div class="studio-project-picker"><button class="studio-project-name" data-project-toggle type="button" aria-expanded="false"><span data-project-title>Untitled project</span>${icon("chevronDown")}</button><div class="studio-project-menu" data-project-menu><small>Recent projects</small><div data-recent-projects><span>Loading projects...</span></div><a href="/studio/projects" data-route>View all projects</a><hr><button data-project-rename type="button">Rename project</button><button data-project-new type="button">Create new project</button></div></div>
        <small data-project-kind-label>Website</small>
      </div>
      <div class="studio-topbar__view" role="group" aria-label="Preview size">
        <button data-device="desktop" class="active" type="button" aria-label="Desktop preview" title="Desktop preview">${icon("desktop")}</button>
        <button data-device="tablet" type="button" aria-label="Tablet preview" title="Tablet preview">${icon("tablet")}</button>
        <button data-device="mobile" type="button" aria-label="Mobile preview" title="Mobile preview">${icon("mobile")}</button>
      </div>
      <div class="studio-topbar__actions">
        <button class="studio-credit" data-studio-credit type="button" title="Open credit usage"><span data-studio-credit-label>Credits</span></button>
        <button data-backend type="button" aria-label="Configure Supabase backend" title="Configure Supabase backend">${icon("database")}</button>
        <button data-refresh-preview type="button" aria-label="Refresh preview" title="Refresh preview">${icon("refresh")}</button>
        <button data-download disabled type="button" aria-label="Download project" title="Download project">${icon("download")}</button>
        <button data-open-preview disabled type="button" aria-label="Open preview in new tab" title="Open preview in new tab">${icon("external")}</button>
        <div class="studio-publish-wrap"><button class="studio-publish" data-publish type="button" aria-expanded="false"><span>Publish</span>${icon("chevronDown")}</button><div class="studio-publish-menu" data-publish-menu><button data-publish-github type="button">${icon("github")}Push to GitHub</button><hr><button data-publish-open type="button">Open share preview</button><button data-publish-download type="button">Download current file</button><button data-publish-copy type="button">Copy preview source</button></div></div>
      </div>
    </header>

    <section class="studio-workspace">
      <aside class="studio-prompt-panel">
        <header>
          <div><span>${icon("sparkles")}</span><b>Wynsa builder</b></div>
          <button data-close-panel type="button" aria-label="Close build panel">${icon("sidebar")}</button>
        </header>
        <div class="studio-thread" aria-live="polite">
          <section class="studio-thread__intro">
            <small>BUILD WITH MYTHMIND</small>
            <h1>What will you <em>build</em>?</h1>
            <p>Turn an idea into a polished, working website, app, or web game.</p>
            <div>
              <button data-suggestion="Build a focused project management dashboard for a creative agency with projects, tasks, timelines, and a client portal." type="button">Creative agency portal</button>
              <button data-suggestion="Create a modern landing page for an AI finance product with pricing, customer proof, FAQ, and a strong signup flow." type="button">AI finance website</button>
              <button data-suggestion="Design a clean analytics app for a subscription business with revenue, churn, cohorts, and recent activity." type="button">Analytics dashboard</button>
            </div>
          </section>
          <div class="studio-iterations"></div>
        </div>
        <div class="studio-composer-wrap">
          <div class="studio-composer-options">
            <div class="studio-type-picker">
              <button data-type-toggle type="button"><span>${icon("layout")}<b data-type-label>Website</b></span>${icon("chevronDown")}</button>
              <div class="studio-type-menu">${projectKindOptions("data-type")}</div>
            </div>
            <label class="studio-style-picker"><span class="sr-only">Design direction</span><select data-style>${STYLES.map((style) => `<option value="${style.id}">${style.label}</option>`).join("")}</select>${icon("chevronDown")}</label>
          </div>
          <form class="studio-composer">
            <textarea rows="3" maxlength="8000" placeholder="Describe what you want to build..." aria-label="Describe what you want to build"></textarea>
            <footer>
              <span><button data-attach type="button" aria-label="Attach files" title="Attach files">${icon("paperclip")}</button><small data-status>Wynsa 0.1</small></span>
              <button data-submit type="submit" aria-label="Generate project">${icon("send")}</button>
            </footer>
          </form>
        </div>
      </aside>

      <section class="studio-preview-panel">
        <header>
          <button class="studio-panel-toggle" data-open-panel type="button" aria-label="Open build panel">${icon("sidebar")}</button>
          <div class="studio-view-tabs" role="tablist">
            <button data-view="preview" class="active" type="button" role="tab" aria-selected="true">${icon("play")}Preview</button>
            <button data-view="code" type="button" role="tab" aria-selected="false">${icon("code")}Code</button>
          </div>
          <div class="studio-preview-meta"><i></i><span data-preview-status>Ready</span></div>
        </header>
        <div class="studio-canvas" data-device-state="desktop">
          <div class="studio-frame" data-preview-frame>
            <div class="studio-browser-bar"><span><i></i><i></i><i></i></span><div>${icon("monitor")}<b data-preview-url>preview.mythmind.co</b></div><div class="studio-preview-picker"><button data-preview-toggle type="button" aria-label="Preview options" aria-expanded="false">${icon("more")}</button><div class="studio-preview-menu" data-preview-menu><button data-preview-fullscreen type="button">Enter fullscreen</button><button data-preview-copy type="button">Copy preview source</button><button data-preview-reset type="button">Reset preview</button></div></div></div>
            <div class="studio-frame__content">${starterPreview()}</div>
          </div>
        </div>
      </section>
    </section>
    <div class="studio-toast" role="status" aria-live="polite"></div>
    <section class="studio-dialog" data-rename-dialog role="dialog" aria-modal="true" aria-labelledby="studio-rename-title" hidden><form><div><small>PROJECT SETTINGS</small><h2 id="studio-rename-title">Rename project</h2><p>Give this project a name you will recognize later.</p></div><input data-rename-input maxlength="120" autocomplete="off" aria-label="Project name"><footer><button data-rename-cancel type="button">Cancel</button><button type="submit">Save name</button></footer></form></section>
    <section class="studio-dialog" data-create-dialog role="dialog" aria-modal="true" aria-labelledby="studio-create-title" hidden><form class="studio-create-project"><div><small>NEW PROJECT</small><h2 id="studio-create-title">Choose what to create</h2><p>Select a project type. You can refine the design and behavior in your prompt.</p><p class="studio-create-project__entitlement" data-create-entitlement>Checking Studio project limit...</p></div><div class="studio-create-project__types">${projectKindOptions("data-create-kind")}</div><footer><a data-create-upgrade href="/settings#billing" data-route hidden>Upgrade plan</a><button data-create-cancel type="button">Cancel</button><button data-create-submit type="submit">Create project</button></footer></form></section>
    <section class="studio-dialog" data-github-dialog role="dialog" aria-modal="true" aria-labelledby="studio-github-title" hidden><form class="studio-github-publish"><header><i>${icon("github")}</i><div><small>GITHUB</small><h2 id="studio-github-title">Push project code</h2><p data-github-description>Checking your GitHub connection...</p></div></header><div class="studio-github-publish__connect" data-github-connect-state hidden><p>Connect your GitHub account through Composio to create repositories and push Studio code.</p><button data-github-connect type="button">Connect GitHub</button></div><div data-github-fields hidden><div class="studio-github-publish__target" role="group" aria-label="Repository target"><button class="active" data-github-target="new" type="button" aria-pressed="true">New repository</button><button data-github-target="existing" type="button" aria-pressed="false">Existing repository</button></div><label data-github-new-field><span>Repository name</span><input data-github-name maxlength="80" autocomplete="off" required></label><label data-github-existing-field hidden><span>Repository</span><select data-github-repository></select></label><label><span>Commit message</span><input data-github-message maxlength="120" value="Publish from MythMind Studio" required></label><label class="studio-github-publish__private" data-github-private><input type="checkbox" checked><span>Make repository private</span></label></div><footer><button data-github-cancel type="button">Cancel</button><button data-github-submit type="submit" disabled>Push code</button></footer></form></section>
    <section class="studio-dialog" data-backend-dialog role="dialog" aria-modal="true" aria-labelledby="studio-backend-title" hidden><form class="studio-backend-dialog"><header><i>${icon("database")}</i><div><small>SUPABASE BACKEND</small><h2 id="studio-backend-title">Project backend</h2><p data-backend-description>Checking your connection...</p></div></header><div class="studio-backend-dialog__error" data-backend-error role="alert" hidden><b>Could not load Supabase</b><p data-backend-error-text></p><button data-backend-retry type="button">Retry connection</button></div><div data-backend-connect hidden><button data-backend-connect-button type="button">Connect Supabase with OAuth</button></div><div class="studio-backend-dialog__connected" data-backend-connected hidden><span>Connected account</span><b data-backend-account></b></div><label data-backend-project-field hidden><span>Supabase project</span><select data-backend-project></select></label><div class="studio-backend-dialog__empty" data-backend-empty hidden><b>No projects in this account</b><p>Create a backend in this account, then refresh the list.</p><div><button data-backend-show-create type="button">Create Supabase project</button><button data-backend-refresh type="button">Refresh projects</button></div></div><fieldset class="studio-backend-dialog__create" data-backend-create hidden><legend>Create Supabase project</legend><label><span>Organization</span><select data-backend-organization></select></label><label><span>Project name</span><input data-backend-name maxlength="80" autocomplete="off" placeholder="my-product-backend"></label><label><span>Region</span><select data-backend-region>${SUPABASE_REGIONS.map(([value, label]) => `<option value="${value}" ${value === "apac" ? "selected" : ""}>${label}</option>`).join("")}</select></label><label><span>Database password</span><input data-backend-password type="password" minlength="16" maxlength="128" autocomplete="new-password"></label><p>The password is sent directly to Supabase for project creation and is not stored by MythMind.</p><div><button data-backend-create-cancel type="button">Cancel</button><button data-backend-create-submit type="button">Create project</button></div></fieldset><div data-backend-migration hidden><p>A generated schema is ready. Review the SQL in Code view before applying it.</p><label><input data-backend-confirm type="checkbox"><span>I reviewed this migration and want to apply it.</span></label><button data-backend-apply type="button" disabled>Apply schema</button></div><footer><button data-backend-cancel type="button">Cancel</button><button data-backend-save type="submit" disabled>Use project</button></footer></form></section>
    <input class="sr-only" data-file-input type="file" multiple>
  `;

  const thread = element.querySelector(".studio-thread");
  const iterations = element.querySelector(".studio-iterations");
  const form = element.querySelector(".studio-composer");
  const input = form.querySelector("textarea");
  const submit = form.querySelector("[data-submit]");
  const status = element.querySelector("[data-status]");
  const previewStatus = element.querySelector("[data-preview-status]");
  const frameContent = element.querySelector(".studio-frame__content");
  const frame = element.querySelector("[data-preview-frame]");
  const canvas = element.querySelector(".studio-canvas");
  const typeMenuNode = element.querySelector(".studio-type-menu");
  const toast = element.querySelector(".studio-toast");
  const renameDialog = element.querySelector("[data-rename-dialog]");
  const renameInput = element.querySelector("[data-rename-input]");
  const createDialog = element.querySelector("[data-create-dialog]");
  const githubDialog = element.querySelector("[data-github-dialog]");
  const backendDialog = element.querySelector("[data-backend-dialog]");
  let selectedProjectKind = "website";
  let pendingProjectKind = "website";
  let selectedType = "website";
  let selectedStyle = "professional";
  let selectedView = "preview";
  let activeArtifact = null;
  let previewUrl = "";
  let projectThread = null;
  let running = false;
  let toastTimer;
  let files = [];
  const chatHistory = [];
  const artifacts = [];
  let renderSequence = 0;
  let activeCodePath = "";
  let unsubscribeCredits = () => {};
  let studioEntitlement = null;
  let studioEntitlementLoading = true;
  let studioEntitlementUnavailable = false;
  let githubTarget = "new";
  let githubRepositories = [];
  let selectedBackend = null;
  let supabaseOrganizations = [];

  const renderRecentProjects = async () => {
    const target = element.querySelector("[data-recent-projects]");
    try {
      const projects = (await workspaceService.listStudioProjects()).slice(0, 3);
      target.innerHTML = projects.length ? projects.map((project) => `<a href="/studio?thread=${encodeURIComponent(project.id)}" data-route class="${project.id === projectThread?.id ? "active" : ""}"><b>${escapeHtml(project.title.replace(/^Studio ·\s*/, ""))}</b><span>${new Date(project.updated_at).toLocaleDateString([], { month: "short", day: "numeric" })}</span></a>`).join("") : "<span>No saved projects yet.</span>";
    } catch { target.innerHTML = "<span>Projects unavailable.</span>"; }
  };

  const showToast = (message) => { toast.textContent = message; toast.classList.add("visible"); clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove("visible"), 2400); };
  const renderCredits = (summary, error = null) => {
    const target = element.querySelector("[data-studio-credit-label]");
    if (!target) return;
    if (summary?.restricted || (!summary && error?.code === "CREDITS_FORBIDDEN")) {
      target.textContent = "Credits";
      element.querySelector("[data-studio-credit]").hidden = true;
      return;
    }
    element.querySelector("[data-studio-credit]").hidden = false;
    target.textContent = summary ? `${summary.remaining} credits` : "Credits unavailable";
    element.querySelector("[data-studio-credit]").setAttribute("aria-label", summary ? `${summary.remaining} credits remaining` : "Credits unavailable");
  };
  const revokePreview = () => { if (previewUrl) URL.revokeObjectURL(previewUrl); previewUrl = ""; };
  const artifactDownloadBlob = async (artifact, preview = false) => {
    if (preview && artifact.previewHtml) return artifactBlob(artifact, true);
    if (artifact.contentBase64) return artifactBlob(artifact);
    if (!artifact.downloadUrl) throw new Error("This saved artifact is unavailable. Generate a new version to continue.");
    const response = await fetch(artifact.downloadUrl);
    if (!response.ok) throw new Error("The saved artifact could not be loaded.");
    return response.blob();
  };
  const syncType = () => {
    const kind = PROJECT_KINDS.find((item) => item.id === selectedProjectKind) || PROJECT_KINDS[1];
    selectedType = kind.artifactType;
    element.querySelector("[data-type-label]").textContent = kind.label;
    element.querySelector("[data-project-kind-label]").textContent = kind.label;
    element.querySelector("[data-type-toggle] span svg").outerHTML = icon(kind.icon);
    typeMenuNode.querySelectorAll("[data-type]").forEach((button) => {
      const active = button.dataset.type === selectedProjectKind;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
  };
  const renderDeck = (artifact) => `<div class="studio-deck studio-deck--${artifact.style}">${(artifact.previewSlides || []).map((slide, index) => `<article><small>${escapeHtml(slide.eyebrow || "MYTHMIND STUDIO")}</small><h2>${escapeHtml(slide.title)}</h2><ul>${slide.body.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>${slide.stat ? `<strong>${escapeHtml(slide.stat)}</strong>` : ""}<span>${String(index + 1).padStart(2, "0")}</span></article>`).join("")}</div>`;
  const codeFiles = (artifact) => {
    if (artifact.sourceFiles?.length) return artifact.sourceFiles;
    if (artifact.previewHtml) return [{ path: "index.html", content: artifact.previewHtml }];
    if (artifact.previewText) return [{ path: artifact.fileName || "document.txt", content: artifact.previewText }];
    if (artifact.previewSlides?.length) return [{ path: "presentation.json", content: JSON.stringify({ title: artifact.title, slides: artifact.previewSlides }, null, 2) }];
    return [{ path: "artifact.json", content: JSON.stringify({ title: artifact.title, summary: artifact.summary, type: artifact.type, style: artifact.style, fileName: artifact.fileName, mimeType: artifact.mimeType }, null, 2) }];
  };
  const renderCodeEmpty = () => {
    activeCodePath = "";
    frameContent.innerHTML = `<div class="studio-code-empty"><i>${icon("code")}</i><h2>No source files yet</h2><p>Generate a website or web app to inspect its project files here.</p></div>`;
  };
  const renderCode = (artifact) => {
    const sourceFiles = codeFiles(artifact);
    if (!sourceFiles.some((file) => file.path === activeCodePath)) activeCodePath = sourceFiles[0].path;
    const activeFile = sourceFiles.find((file) => file.path === activeCodePath) || sourceFiles[0];
    const lineCount = String(activeFile.content || "").split("\n").length;
    frameContent.innerHTML = `<div class="studio-code-view"><aside><header><b>Project files</b><small>${sourceFiles.length}</small></header><div>${sourceFiles.map((file) => `<button class="${file.path === activeFile.path ? "active" : ""}" data-code-path="${escapeHtml(file.path)}" type="button">${icon(/\.(html?|js|css|json|md)$/i.test(file.path) ? "code" : "file")}<span>${escapeHtml(file.path)}</span></button>`).join("")}</div></aside><section class="studio-code-editor"><header><div><b>${escapeHtml(activeFile.path)}</b><small>${lineCount} line${lineCount === 1 ? "" : "s"}</small></div><button data-copy-code type="button">${icon("copy")}<span>Copy</span></button></header><pre><code>${escapeHtml(activeFile.content)}</code></pre></section></div>`;
  };
  const renderArtifact = async (artifact = activeArtifact) => {
    const sequence = ++renderSequence;
    revokePreview();
    activeArtifact = artifact;
    const codeView = selectedView === "code";
    frame.classList.toggle("is-code-view", codeView);
    canvas.classList.toggle("is-code-view", codeView);
    element.querySelectorAll(".studio-iteration").forEach((node) => node.classList.toggle("active", node.dataset.artifactId === artifact?.id));
    element.querySelector("[data-download]").disabled = !artifact;
    element.querySelector("[data-open-preview]").disabled = !artifact;
    if (!artifact) { if (codeView) renderCodeEmpty(); else frameContent.innerHTML = starterPreview(); return; }
    element.querySelector("[data-preview-url]").textContent = `${artifact.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 42) || "project"}.preview.mythmind.co`;
    if (selectedView === "code") {
      renderCode(artifact);
    } else if (artifact.type === "website" || artifact.type === "code") {
      previewUrl = URL.createObjectURL(await artifactDownloadBlob(artifact, true));
      if (sequence !== renderSequence) return;
      frameContent.innerHTML = `<iframe title="${escapeHtml(artifact.title)} preview" sandbox="allow-scripts" referrerpolicy="no-referrer"></iframe>`;
      frameContent.querySelector("iframe").src = previewUrl;
    } else if (artifact.type === "image") {
      previewUrl = URL.createObjectURL(await artifactDownloadBlob(artifact));
      if (sequence !== renderSequence) return;
      frameContent.innerHTML = `<div class="studio-image-preview"><img alt="${escapeHtml(artifact.title)}"></div>`;
      frameContent.querySelector("img").src = previewUrl;
    } else if (artifact.type === "pdf") {
      previewUrl = URL.createObjectURL(await artifactDownloadBlob(artifact));
      if (sequence !== renderSequence) return;
      frameContent.innerHTML = `<iframe title="${escapeHtml(artifact.title)} preview"></iframe>`;
      frameContent.querySelector("iframe").src = previewUrl;
    } else if (artifact.type === "pptx") frameContent.innerHTML = renderDeck(artifact);
    else frameContent.innerHTML = `<pre class="studio-file-preview">${escapeHtml(artifact.previewText || "Preview unavailable. Download the generated file to open it.")}</pre>`;
  };
  const download = async (artifact) => { const blob = await artifactDownloadBlob(artifact); const url = URL.createObjectURL(blob); const link = document.createElement("a"); link.href = url; link.download = artifact.fileName; document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 30_000); };
  const openPreview = async (artifact) => { const blob = await artifactDownloadBlob(artifact, artifact.type === "website" || artifact.type === "code"); const url = URL.createObjectURL(blob); open(url, "_blank", "noopener,noreferrer"); setTimeout(() => URL.revokeObjectURL(url), 60_000); };
  const copyPreviewSource = async (artifact) => {
    if (!artifact) return showToast("Generate a project before copying its preview.");
    const source = artifact.previewHtml || artifact.previewText || artifact.sourceFiles?.map((file) => `// ${file.path}\n${file.content}`).join("\n\n") || "Preview source is not available for this file type.";
    try { await navigator.clipboard.writeText(source); showToast("Preview source copied"); } catch { showToast("Copy is unavailable in this browser"); }
  };
  const githubRepositoryName = () => (activeArtifact?.title || element.querySelector("[data-project-title]").textContent || "mythmind-project").toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "mythmind-project";
  const syncGithubTarget = () => {
    githubDialog.querySelectorAll("[data-github-target]").forEach((button) => { const active = button.dataset.githubTarget === githubTarget; button.classList.toggle("active", active); button.setAttribute("aria-pressed", String(active)); });
    githubDialog.querySelector("[data-github-new-field]").hidden = githubTarget !== "new";
    githubDialog.querySelector("[data-github-existing-field]").hidden = githubTarget !== "existing";
    githubDialog.querySelector("[data-github-private]").hidden = githubTarget !== "new";
    githubDialog.querySelector("[data-github-name]").required = githubTarget === "new";
    githubDialog.querySelector("[data-github-submit]").disabled = !activeArtifact || (githubTarget === "existing" && !githubRepositories.length);
  };
  const loadGithubDialog = async () => {
    const description = githubDialog.querySelector("[data-github-description]");
    const connectState = githubDialog.querySelector("[data-github-connect-state]");
    const fields = githubDialog.querySelector("[data-github-fields]");
    description.textContent = "Checking your GitHub connection..."; connectState.hidden = true; fields.hidden = true; githubDialog.querySelector("[data-github-submit]").disabled = true;
    const statusResult = await integrationService.githubStatus();
    if (!statusResult.connected) { description.textContent = "GitHub is not connected."; connectState.hidden = false; return; }
    description.textContent = `${codeFiles(activeArtifact).length} project file${codeFiles(activeArtifact).length === 1 ? "" : "s"} ready to push.`; fields.hidden = false;
    githubDialog.querySelector("[data-github-name]").value = githubRepositoryName();
    try {
      githubRepositories = (await integrationService.githubRepositories()).repositories || [];
      const select = githubDialog.querySelector("[data-github-repository]");
      select.innerHTML = githubRepositories.length ? githubRepositories.map((repository) => `<option value="${escapeHtml(repository.fullName)}">${escapeHtml(repository.fullName)}${repository.private ? " · Private" : ""}</option>`).join("") : '<option value="">No writable repositories found</option>';
    } catch { githubRepositories = []; }
    syncGithubTarget();
  };
  const showGithubDialog = async () => { closeMenus(); if (!activeArtifact) return showToast("Generate a project before pushing to GitHub"); githubDialog.hidden = false; try { await loadGithubDialog(); } catch (error) { githubDialog.hidden = true; showToast(error.message); } };
  const migrationFile = () => activeArtifact?.sourceFiles?.find((file) => file.path.startsWith("supabase/migrations/") && file.path.endsWith(".sql"));
  const hideBackendCreate = () => {
    backendDialog.querySelector("[data-backend-create]").hidden = true;
    backendDialog.querySelector("[data-backend-password]").value = "";
  };
  const showBackendCreate = async () => {
    const create = backendDialog.querySelector("[data-backend-create]");
    const button = backendDialog.querySelector("[data-backend-show-create]");
    const organization = backendDialog.querySelector("[data-backend-organization]");
    const errorBox = backendDialog.querySelector("[data-backend-error]");
    button.disabled = true;
    errorBox.hidden = true;
    try {
      const result = await integrationService.supabaseOrganizations();
      supabaseOrganizations = result.organizations || [];
      organization.innerHTML = supabaseOrganizations.length
        ? supabaseOrganizations.map((item) => `<option value="${escapeHtml(item.slug)}">${escapeHtml(item.name)}</option>`).join("")
        : '<option value="">No organizations available</option>';
      create.hidden = false;
      backendDialog.querySelector("[data-backend-create-submit]").disabled = !supabaseOrganizations.length;
      backendDialog.querySelector("[data-backend-description]").textContent = supabaseOrganizations.length
        ? "Create a backend in your connected Supabase organization."
        : "The connected Supabase account has no organizations available.";
      requestAnimationFrame(() => backendDialog.querySelector("[data-backend-name]").focus());
    } catch (error) {
      backendDialog.querySelector("[data-backend-error-text]").textContent = error.message || "Supabase organizations could not be loaded.";
      errorBox.hidden = false;
    } finally {
      button.disabled = false;
    }
  };
  const loadBackendDialog = async () => {
    const description = backendDialog.querySelector("[data-backend-description]"); const connect = backendDialog.querySelector("[data-backend-connect]"); const field = backendDialog.querySelector("[data-backend-project-field]"); const save = backendDialog.querySelector("[data-backend-save]"); const errorBox = backendDialog.querySelector("[data-backend-error]");
    const retry = backendDialog.querySelector("[data-backend-retry]");
    const connected = backendDialog.querySelector("[data-backend-connected]"); const empty = backendDialog.querySelector("[data-backend-empty]");
    description.textContent = "Checking your Supabase connection..."; connect.hidden = true; connected.hidden = true; field.hidden = true; empty.hidden = true; hideBackendCreate(); save.disabled = true; errorBox.hidden = true; retry.disabled = true; backendDialog.querySelector("[data-backend-migration]").hidden = true;
    let result;
    try {
      result = await integrationService.supabaseProjects();
    } catch (error) {
      description.textContent = "Supabase connection could not be checked.";
      backendDialog.querySelector("[data-backend-error-text]").textContent = error.message || "The integration service did not respond.";
      errorBox.hidden = false; retry.disabled = false;
      return;
    }
    retry.disabled = false;
    if (!result.connected) { description.textContent = "Connect your own Supabase account with MythMind's native OAuth integration."; connect.hidden = false; return; }
    connected.hidden = false;
    backendDialog.querySelector("[data-backend-account]").textContent = result.account?.label || "Supabase account";
    description.textContent = selectedBackend ? `Using ${selectedBackend.projectName}.` : result.projects.length ? "Choose the project that will power this Studio build." : "Supabase is connected, but this account has no projects yet.";
    field.hidden = !result.projects.length; empty.hidden = Boolean(result.projects.length);
    const select = backendDialog.querySelector("[data-backend-project]"); select.innerHTML = result.projects.length ? result.projects.map((project) => `<option value="${escapeHtml(project.ref)}" ${project.ref === selectedBackend?.projectRef ? "selected" : ""}>${escapeHtml(project.name)}${project.region ? ` · ${escapeHtml(project.region)}` : ""}${project.status && project.status !== "ACTIVE_HEALTHY" ? ` · ${escapeHtml(project.status)}` : ""}</option>`).join("") : ""; save.disabled = !result.projects.length;
    backendDialog.querySelector("[data-backend-migration]").hidden = !migrationFile() || !selectedBackend;
  };
  const showBackendDialog = async () => { closeMenus(); backendDialog.hidden = false; await loadBackendDialog(); };
  const closeMenus = () => { ["[data-project-menu]", "[data-publish-menu]", "[data-preview-menu]", ".studio-type-menu"].forEach((selector) => element.querySelector(selector).classList.remove("open")); ["[data-project-toggle]", "[data-publish]", "[data-preview-toggle]"].forEach((selector) => element.querySelector(selector).setAttribute("aria-expanded", "false")); };
  const updateProjectUrl = (threadId) => { const url = new URL(location.href); if (threadId) url.searchParams.set("thread", threadId); else url.searchParams.delete("thread"); window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`); };
  const showRenameDialog = () => { closeMenus(); renameInput.value = element.querySelector("[data-project-title]").textContent; renameDialog.hidden = false; requestAnimationFrame(() => { renameInput.focus(); renameInput.select(); }); };
  const syncCreateDialog = () => {
    createDialog.querySelectorAll("[data-create-kind]").forEach((button) => {
      const active = button.dataset.createKind === pendingProjectKind;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
  };
  const entitlementLabel = (entitlement) => {
    if (studioEntitlementLoading) return "Checking Studio project limit...";
    if (studioEntitlementUnavailable || !entitlement) return "Studio project limit is unavailable.";
    const planName = entitlement.name || `${String(entitlement.plan || "free").charAt(0).toUpperCase()}${String(entitlement.plan || "free").slice(1)}`;
    const limit = entitlement.project_limit === null ? "Unlimited projects" : `${entitlement.project_count || 0} of ${entitlement.project_limit} projects used`;
    return `${planName} plan · ${limit}`;
  };
  const syncCreateEntitlement = () => {
    const canCreate = !studioEntitlementLoading && studioEntitlement?.can_create === true;
    createDialog.querySelector("[data-create-entitlement]").textContent = entitlementLabel(studioEntitlement);
    createDialog.querySelector("[data-create-submit]").disabled = !canCreate;
    createDialog.querySelector("[data-create-upgrade]").hidden = studioEntitlementLoading || studioEntitlementUnavailable || studioEntitlement?.can_create !== false;
  };
  const refreshStudioEntitlement = async () => {
    studioEntitlementLoading = true;
    studioEntitlementUnavailable = false;
    syncCreateEntitlement();
    try {
      studioEntitlement = await billingService.studioEntitlement();
    } catch {
      try {
        const projects = await workspaceService.listStudioProjects();
        studioEntitlement = { plan: "free", name: "Free", project_count: projects.length, project_limit: 1, can_create: projects.length < 1 };
      } catch {
        studioEntitlement = null;
        studioEntitlementUnavailable = true;
      }
    }
    studioEntitlementLoading = false;
    syncCreateEntitlement();
  };
  const showCreateDialog = () => { closeMenus(); pendingProjectKind = selectedProjectKind; syncCreateDialog(); syncCreateEntitlement(); createDialog.hidden = false; void refreshStudioEntitlement(); requestAnimationFrame(() => createDialog.querySelector(`[data-create-kind="${pendingProjectKind}"]`)?.focus()); };
  const resetProject = (projectKind, createdThread = null) => {
    selectedProjectKind = projectKind;
    syncType();
    projectThread = createdThread; selectedBackend = null; artifacts.length = 0; chatHistory.length = 0; activeArtifact = null; activeCodePath = ""; selectedView = "preview"; renderSequence += 1;
    iterations.replaceChildren(); element.querySelector(".studio-thread__intro").hidden = false; element.querySelector("[data-project-title]").textContent = createdThread?.title?.replace(/^Studio ·\s*/, "") || "Untitled project";
    element.querySelectorAll("[data-view]").forEach((button) => { const active = button.dataset.view === "preview"; button.classList.toggle("active", active); button.setAttribute("aria-selected", String(active)); });
    updateProjectUrl(createdThread?.id || null); void renderArtifact(null); input.value = ""; files = []; element.querySelector("[data-file-input]").value = ""; status.textContent = "Wynsa 0.1"; previewStatus.textContent = "Ready"; showToast(`${PROJECT_KINDS.find((kind) => kind.id === projectKind)?.label || "New"} project created`); input.focus();
  };
  const addIteration = (prompt, artifact, reply, timeline = []) => {
    artifacts.push(artifact);
    const item = document.createElement("article"); item.className = "studio-iteration active"; item.dataset.artifactId = artifact.id;
    item.innerHTML = `<div class="studio-iteration__user"><span>You</span><p></p></div><ol class="studio-iteration__timeline"></ol><div class="studio-iteration__result"><i>${icon("check")}</i><div><b></b><p></p><button type="button">View delivery</button></div></div>`;
    item.querySelector(".studio-iteration__user p").textContent = prompt;
    item.querySelector(".studio-iteration__timeline").innerHTML = timeline.map((step) => `<li>${escapeHtml(step)}</li>`).join("");
    item.querySelector(".studio-iteration__timeline").hidden = !timeline.length;
    item.querySelector(".studio-iteration__result b").textContent = artifact.title;
    item.querySelector(".studio-iteration__result p").textContent = artifact.summary || reply;
    iterations.append(item);
    thread.scrollTo({ top: thread.scrollHeight, behavior: "smooth" });
  };
  const beginBuildTimeline = (prompt) => {
    const item = document.createElement("article"); item.className = "studio-iteration studio-iteration--building active";
    item.innerHTML = `<div class="studio-iteration__user"><span>You</span><p></p></div><ol class="studio-iteration__timeline"></ol>`;
    item.querySelector("p").textContent = prompt;
    iterations.append(item); element.querySelector(".studio-thread__intro").hidden = true;
    const steps = [];
    return {
      step(label) { steps.push(label); item.querySelector("ol").innerHTML = steps.map((value, index) => `<li class="${index === steps.length - 1 ? "active" : "done"}">${escapeHtml(value)}</li>`).join(""); thread.scrollTo({ top: thread.scrollHeight, behavior: "smooth" }); },
      finish() { item.remove(); return [...steps, "Final delivery ready"]; },
      fail() { item.remove(); }
    };
  };
  const resolveSavedArtifact = async (artifact, message) => {
    const attachment = (message.message_attachments || []).find((file) => file.file_name === artifact.fileName);
    if (!attachment) return artifact;
    const downloadUrl = attachment.preview_url || (attachment.storage_path ? await workspaceService.createSignedUrl(attachment.storage_path) : "");
    return { ...artifact, downloadUrl };
  };
  const loadProject = async (threadId) => {
    status.textContent = "Loading project...";
    previewStatus.textContent = "Loading";
    const savedThread = await workspaceService.getStudioProject(threadId);
    if (!savedThread) throw new Error("This Studio project no longer exists.");
    projectThread = savedThread;
    selectedBackend = savedThread.studio_backend_project_ref ? { provider: "supabase", projectRef: savedThread.studio_backend_project_ref, projectName: savedThread.studio_backend_project_name } : null;
    artifacts.length = 0;
    chatHistory.length = 0;
    iterations.replaceChildren();
    const messages = savedThread.messages || [];
    const savedArtifactRequest = [...messages].reverse().find((message) => message.metadata?.artifactRequest)?.metadata.artifactRequest;
    const savedProjectKind = savedArtifactRequest?.projectKind || (savedArtifactRequest?.type === "code" ? "app" : "website");
    selectedProjectKind = PROJECT_KINDS.some((kind) => kind.id === savedProjectKind) ? savedProjectKind : "website";
    syncType();
    messages.forEach((message) => chatHistory.push({ role: message.role, content: message.content }));
    for (let index = 0; index < messages.length; index += 1) {
      const message = messages[index];
      if (message.role !== "assistant" || !message.metadata?.artifacts?.length) continue;
      const prompt = [...messages.slice(0, index)].reverse().find((entry) => entry.role === "user")?.content || "Continue this project";
      for (const artifact of message.metadata.artifacts) addIteration(prompt, await resolveSavedArtifact(artifact, message), message.content, message.metadata.deliveryTimeline || []);
    }
    element.querySelector(".studio-thread__intro").hidden = Boolean(artifacts.length);
    element.querySelector("[data-project-title]").textContent = savedThread.title || artifacts.at(-1)?.title || "Untitled project";
    if (artifacts.length) {
      await renderArtifact(artifacts.at(-1));
      previewStatus.textContent = "Saved preview";
    } else {
      await renderArtifact(null);
      previewStatus.textContent = "Ready";
    }
    status.textContent = "Wynsa 0.1";
  };
  const ensureThread = async (prompt) => {
    if (projectThread) return projectThread;
    projectThread = await workspaceService.createStudioProject(`Studio · ${titleFromPrompt(prompt)}`, "Wynsa 0.1");
    if (studioEntitlement) {
      const projectCount = Number(studioEntitlement.project_count || 0) + 1;
      studioEntitlement = { ...studioEntitlement, project_count: projectCount, can_create: studioEntitlement.project_limit === null || projectCount < studioEntitlement.project_limit };
      syncCreateEntitlement();
    }
    return projectThread;
  };
  const currentProjectContext = () => {
    if (!activeArtifact?.sourceFiles?.length) return null;
    let remaining = 100_000;
    const sourceFiles = activeArtifact.sourceFiles.slice(0, 12).map((file) => {
      const content = String(file.content || "").slice(0, Math.max(0, remaining));
      remaining -= content.length;
      return { path: String(file.path || "").slice(0, 120), content };
    }).filter((file) => file.path && file.content);
    return sourceFiles.length ? { title: activeArtifact.title, summary: activeArtifact.summary, sourceFiles } : null;
  };
  const generate = async (prompt) => {
    if (running) return;
    running = true; submit.disabled = true; input.disabled = true; element.classList.add("is-building");
    status.textContent = "Building..."; previewStatus.textContent = "Generating";
    const timeline = beginBuildTimeline(prompt);
    try {
      timeline.step("Preparing project workspace");
      if (!projectThread) {
        await refreshStudioEntitlement();
        if (studioEntitlement?.can_create === false) throw new Error("PLAN_STUDIO_PROJECT_LIMIT_REACHED");
      }
      renderCredits(await creditService.consume({ model: "Wynsa 0.1", action: "Studio creation" }));
      const activeThread = await ensureThread(prompt);
      await workspaceService.addMessage(activeThread.id, "user", prompt, files);
      updateProjectUrl(activeThread.id);
      timeline.step(selectedBackend ? `Connecting ${selectedBackend.projectName} database` : "Planning full website structure");
      const artifactRequest = { type: selectedType, projectKind: selectedProjectKind, style: selectedStyle, prompt, currentProject: currentProjectContext() };
      timeline.step("Designing pages and gathering project requirements");
      const result = await agentService.chat({ prompt, artifact: artifactRequest, studioBackend: selectedBackend, history: chatHistory });
      const artifact = result.artifacts?.[0];
      if (!artifact) throw new Error("The studio did not return a preview.");
      timeline.step("Packaging frontend and backend files");
      const deliveryTimeline = timeline.finish();
      const savedArtifactRequest = { type: artifactRequest.type, projectKind: artifactRequest.projectKind, style: artifactRequest.style, prompt: artifactRequest.prompt };
      const metadata = { orchestrator: "wynsa", activeAgents: result.activeAgents || [], agentRuns: result.agentRuns || [], artifacts: artifactMetadata(result.artifacts), artifactRequest: savedArtifactRequest, deliveryTimeline };
      await workspaceService.addMessage(activeThread.id, "assistant", result.content, artifactFiles(result.artifacts), metadata);
      chatHistory.push({ role: "user", content: prompt }, { role: "assistant", content: result.content });
      addIteration(prompt, artifact, result.content, deliveryTimeline);
      element.querySelector(".studio-thread__intro").hidden = true;
      element.querySelector("[data-project-title]").textContent = artifact.title;
      if (artifacts.length === 1) { await workspaceService.renameThread(activeThread.id, artifact.title); activeThread.title = artifact.title; }
      selectedView = "preview";
      element.querySelectorAll("[data-view]").forEach((button) => { const active = button.dataset.view === selectedView; button.classList.toggle("active", active); button.setAttribute("aria-selected", String(active)); });
      await renderArtifact(artifact);
      files = [];
      status.textContent = "Wynsa 0.1"; previewStatus.textContent = "Live preview";
      showToast("New version generated");
    } catch (error) {
      timeline.fail();
      const code = `${error?.code || ""} ${error?.message || ""}`;
      const message = code.includes("PLAN_STUDIO_PROJECT_LIMIT_REACHED") ? "Your plan has reached its Studio project limit. Upgrade to create another project." : error.message;
      status.textContent = message; previewStatus.textContent = "Build failed"; showToast(message);
    } finally {
      running = false; submit.disabled = false; input.disabled = false; element.classList.remove("is-building"); input.focus();
    }
  };

  element.querySelector("[data-type-toggle]").addEventListener("click", () => { closeMenus(); typeMenuNode.classList.toggle("open"); });
  typeMenuNode.addEventListener("click", (event) => { const button = event.target.closest("[data-type]"); if (!button) return; selectedProjectKind = button.dataset.type; syncType(); typeMenuNode.classList.remove("open"); });
  element.querySelector("[data-style]").addEventListener("change", (event) => { selectedStyle = event.target.value; });
  element.querySelectorAll("[data-suggestion]").forEach((button) => button.addEventListener("click", () => { input.value = button.dataset.suggestion; input.focus(); }));
  form.addEventListener("submit", async (event) => { event.preventDefault(); const prompt = input.value.trim(); if (!prompt) return input.focus(); input.value = ""; await generate(prompt); });
  input.addEventListener("keydown", (event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); form.requestSubmit(); } });
  element.querySelectorAll("[data-device]").forEach((button) => button.addEventListener("click", () => { element.querySelectorAll("[data-device]").forEach((item) => item.classList.toggle("active", item === button)); canvas.dataset.deviceState = button.dataset.device; }));
  element.querySelectorAll("[data-view]").forEach((button) => button.addEventListener("click", () => { selectedView = button.dataset.view; element.querySelectorAll("[data-view]").forEach((item) => { const active = item === button; item.classList.toggle("active", active); item.setAttribute("aria-selected", String(active)); }); void renderArtifact(); }));
  frameContent.addEventListener("click", async (event) => {
    const fileButton = event.target.closest("[data-code-path]");
    if (fileButton && activeArtifact) { activeCodePath = fileButton.dataset.codePath; renderCode(activeArtifact); return; }
    if (!event.target.closest("[data-copy-code]") || !activeArtifact) return;
    const activeFile = codeFiles(activeArtifact).find((file) => file.path === activeCodePath);
    if (!activeFile) return;
    try { await navigator.clipboard.writeText(activeFile.content); showToast(`${activeFile.path} copied`); } catch { showToast("Copy is unavailable in this browser"); }
  });
  element.querySelector("[data-refresh-preview]").addEventListener("click", () => { frame.classList.add("refreshing"); void renderArtifact().finally(() => setTimeout(() => frame.classList.remove("refreshing"), 300)); });
  element.querySelector("[data-download]").addEventListener("click", async () => { if (!activeArtifact) return; try { await download(activeArtifact); showToast("Download started"); } catch (error) { showToast(error.message); } });
  element.querySelector("[data-open-preview]").addEventListener("click", async () => { if (!activeArtifact) return; try { await openPreview(activeArtifact); } catch (error) { showToast(error.message); } });
  element.querySelector("[data-studio-credit]").addEventListener("click", () => window.location.assign("/settings#usage"));
  element.querySelector("[data-backend]").addEventListener("click", showBackendDialog);
  element.querySelector("[data-publish]").addEventListener("click", (event) => { event.stopPropagation(); const menu = element.querySelector("[data-publish-menu]"); const openState = !menu.classList.contains("open"); closeMenus(); menu.classList.toggle("open", openState); element.querySelector("[data-publish]").setAttribute("aria-expanded", String(openState)); });
  element.querySelector("[data-publish-open]").addEventListener("click", async () => { closeMenus(); if (!activeArtifact) return showToast("Generate a project before sharing"); try { await openPreview(activeArtifact); showToast("Share preview opened in a new tab"); } catch (error) { showToast(error.message); } });
  element.querySelector("[data-publish-download]").addEventListener("click", async () => { closeMenus(); if (!activeArtifact) return showToast("Generate a project before downloading"); try { await download(activeArtifact); showToast("Download started"); } catch (error) { showToast(error.message); } });
  element.querySelector("[data-publish-copy]").addEventListener("click", async () => { closeMenus(); await copyPreviewSource(activeArtifact); });
  element.querySelector("[data-publish-github]").addEventListener("click", showGithubDialog);
  element.querySelector("[data-preview-toggle]").addEventListener("click", (event) => { event.stopPropagation(); const menu = element.querySelector("[data-preview-menu]"); const openState = !menu.classList.contains("open"); closeMenus(); menu.classList.toggle("open", openState); element.querySelector("[data-preview-toggle]").setAttribute("aria-expanded", String(openState)); });
  element.querySelector("[data-preview-fullscreen]").addEventListener("click", async () => { closeMenus(); try { if (!document.fullscreenElement) await canvas.requestFullscreen?.(); else await document.exitFullscreen?.(); } catch { showToast("Fullscreen is unavailable in this browser"); } });
  element.querySelector("[data-preview-copy]").addEventListener("click", async () => { closeMenus(); await copyPreviewSource(activeArtifact); });
  element.querySelector("[data-preview-reset]").addEventListener("click", () => { closeMenus(); void renderArtifact(); showToast("Preview reset"); });
  element.querySelector("[data-project-toggle]").addEventListener("click", (event) => { event.stopPropagation(); const menu = element.querySelector("[data-project-menu]"); const openState = !menu.classList.contains("open"); closeMenus(); menu.classList.toggle("open", openState); element.querySelector("[data-project-toggle]").setAttribute("aria-expanded", String(openState)); if (openState) void renderRecentProjects(); });
  element.querySelector("[data-project-rename]").addEventListener("click", showRenameDialog);
  element.querySelector("[data-rename-cancel]").addEventListener("click", () => { renameDialog.hidden = true; });
  renameDialog.addEventListener("click", (event) => { if (event.target === renameDialog) renameDialog.hidden = true; });
  renameDialog.querySelector("form").addEventListener("submit", async (event) => { event.preventDefault(); const title = renameInput.value.trim(); if (!title) return renameInput.focus(); if (projectThread) { try { await workspaceService.renameThread(projectThread.id, title); projectThread.title = title; } catch (error) { return showToast(error.message); } } element.querySelector("[data-project-title]").textContent = title; renameDialog.hidden = true; showToast("Project renamed"); });
  element.querySelector("[data-project-new]").addEventListener("click", showCreateDialog);
  createDialog.querySelector("[data-create-cancel]").addEventListener("click", () => { createDialog.hidden = true; });
  createDialog.addEventListener("click", (event) => { if (event.target === createDialog) createDialog.hidden = true; });
  createDialog.querySelector(".studio-create-project__types").addEventListener("click", (event) => { const button = event.target.closest("[data-create-kind]"); if (!button) return; pendingProjectKind = button.dataset.createKind; syncCreateDialog(); });
  createDialog.querySelector("form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (studioEntitlementLoading || studioEntitlement?.can_create !== true) return;
    const createSubmit = createDialog.querySelector("[data-create-submit]");
    createSubmit.disabled = true;
    createSubmit.textContent = "Creating...";
    try {
      const kind = PROJECT_KINDS.find((item) => item.id === pendingProjectKind) || PROJECT_KINDS[1];
      const createdThread = await workspaceService.createStudioProject(`Studio · Untitled ${kind.label.toLowerCase()}`, "Wynsa 0.1");
      const projectCount = Number(studioEntitlement.project_count || 0) + 1;
      studioEntitlement = { ...studioEntitlement, project_count: projectCount, can_create: studioEntitlement.project_limit === null || projectCount < studioEntitlement.project_limit };
      createDialog.hidden = true;
      resetProject(pendingProjectKind, createdThread);
    } catch (error) {
      const code = `${error?.code || ""} ${error?.message || ""}`;
      showToast(code.includes("PLAN_STUDIO_PROJECT_LIMIT_REACHED") ? "Your plan has reached its Studio project limit. Upgrade to create another project." : error.message);
      await refreshStudioEntitlement();
    } finally {
      createSubmit.textContent = "Create project";
      syncCreateEntitlement();
    }
  });
  githubDialog.querySelector("[data-github-cancel]").addEventListener("click", () => { githubDialog.hidden = true; });
  githubDialog.addEventListener("click", (event) => { if (event.target === githubDialog) githubDialog.hidden = true; const target = event.target.closest("[data-github-target]"); if (target) { githubTarget = target.dataset.githubTarget; syncGithubTarget(); } });
  githubDialog.querySelector("[data-github-connect]").addEventListener("click", async (event) => {
    event.currentTarget.disabled = true;
    try { const callback = new URL(location.href); callback.searchParams.set("github", "returned"); const request = await integrationService.connect("github", callback.href); sessionStorage.setItem("mythmind.pending-github", request.id); location.assign(request.redirectUrl); }
    catch (error) { event.currentTarget.disabled = false; showToast(error.message); }
  });
  githubDialog.querySelector("form").addEventListener("submit", async (event) => {
    event.preventDefault(); if (!activeArtifact) return;
    const submitButton = githubDialog.querySelector("[data-github-submit]"); submitButton.disabled = true; submitButton.textContent = "Pushing...";
    try {
      const selection = githubRepositories.find((repository) => repository.fullName === githubDialog.querySelector("[data-github-repository]").value);
      const result = await integrationService.githubPublish({ target: githubTarget, repoName: githubDialog.querySelector("[data-github-name]").value, owner: selection?.owner, repository: selection?.name, branch: selection?.defaultBranch, private: githubDialog.querySelector("[data-github-private] input").checked, commitMessage: githubDialog.querySelector("[data-github-message]").value, description: activeArtifact.summary, files: codeFiles(activeArtifact) });
      githubDialog.hidden = true; showToast(`${result.publishedFiles} file${result.publishedFiles === 1 ? "" : "s"} pushed to ${result.owner}/${result.repository}`); open(result.url, "_blank", "noopener,noreferrer");
    } catch (error) { showToast(error.message); }
    finally { submitButton.textContent = "Push code"; syncGithubTarget(); }
  });
  backendDialog.querySelector("[data-backend-cancel]").addEventListener("click", () => { backendDialog.hidden = true; });
  backendDialog.addEventListener("click", (event) => { if (event.target === backendDialog) backendDialog.hidden = true; });
  backendDialog.querySelector("[data-backend-connect-button]").addEventListener("click", async (event) => {
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.disabled = true;
    event.currentTarget.textContent = "Opening Supabase...";
    try {
      const callback = new URL(location.href);
      callback.searchParams.set("supabase", "returned");
      const request = await integrationService.supabaseConnect(`${callback.pathname}${callback.search}${callback.hash}`);
      location.assign(request.redirectUrl);
    } catch (error) {
      event.currentTarget.disabled = false;
      event.currentTarget.textContent = "Connect Supabase with OAuth";
      backendDialog.querySelector("[data-backend-description]").textContent = "Supabase connection could not be started.";
      backendDialog.querySelector("[data-backend-error-text]").textContent = error.message || "The OAuth request failed.";
      backendDialog.querySelector("[data-backend-error]").hidden = false;
      showToast(error.message);
    }
  });
  backendDialog.querySelector("[data-backend-retry]").addEventListener("click", (event) => { event.preventDefault(); event.stopPropagation(); void loadBackendDialog(); });
  backendDialog.querySelector("[data-backend-refresh]").addEventListener("click", (event) => { event.preventDefault(); event.stopPropagation(); void loadBackendDialog(); });
  backendDialog.querySelector("[data-backend-show-create]").addEventListener("click", (event) => { event.preventDefault(); event.stopPropagation(); void showBackendCreate(); });
  backendDialog.querySelector("[data-backend-create-cancel]").addEventListener("click", (event) => { event.preventDefault(); hideBackendCreate(); });
  backendDialog.querySelector("[data-backend-create-submit]").addEventListener("click", async (event) => {
    event.preventDefault();
    const createButton = event.currentTarget;
    const payload = {
      organizationId: backendDialog.querySelector("[data-backend-organization]").value,
      name: backendDialog.querySelector("[data-backend-name]").value.trim(),
      region: backendDialog.querySelector("[data-backend-region]").value,
      databasePassword: backendDialog.querySelector("[data-backend-password]").value
    };
    if (!payload.organizationId || !payload.name || payload.databasePassword.length < 16) {
      backendDialog.querySelector("[data-backend-description]").textContent = "Enter a project name and a database password of at least 16 characters.";
      return;
    }
    createButton.disabled = true; createButton.textContent = "Creating...";
    try {
      const result = await integrationService.supabaseCreateProject(payload);
      backendDialog.querySelector("[data-backend-password]").value = "";
      let projectVisible = false;
      for (let attempt = 0; attempt < 3 && !projectVisible; attempt += 1) {
        if (attempt) await new Promise((resolve) => setTimeout(resolve, 1200));
        await loadBackendDialog();
        const projectSelect = backendDialog.querySelector("[data-backend-project]");
        projectVisible = Boolean(result.project?.ref && [...projectSelect.options].some((option) => option.value === result.project.ref));
        if (projectVisible) projectSelect.value = result.project.ref;
      }
      if (projectVisible) {
        showToast(`${result.project.name} is provisioning`);
      } else showToast(result.message || "Supabase project creation started. Refresh shortly.");
    } catch (error) {
      backendDialog.querySelector("[data-backend-description]").textContent = "The Supabase project could not be created.";
      backendDialog.querySelector("[data-backend-error-text]").textContent = error.message || "Project creation failed.";
      backendDialog.querySelector("[data-backend-error]").hidden = false;
    } finally {
      backendDialog.querySelector("[data-backend-password]").value = "";
      createButton.disabled = !supabaseOrganizations.length; createButton.textContent = "Create project";
    }
  });
  backendDialog.querySelector("form").addEventListener("submit", async (event) => { event.preventDefault(); const ref = backendDialog.querySelector("[data-backend-project]").value; if (!ref) return; const button = backendDialog.querySelector("[data-backend-save]"); button.disabled = true; button.textContent = "Checking project..."; try { const { project } = await integrationService.supabaseProject(ref); const activeThread = await ensureThread("Full-stack project"); selectedBackend = { provider: "supabase", projectRef: project.ref, projectName: project.name }; await workspaceService.bindStudioBackend(activeThread.id, selectedBackend); backendDialog.hidden = true; showToast(`${project.name} backend selected`); } catch (error) { backendDialog.querySelector("[data-backend-description]").textContent = "That Supabase project could not be selected."; backendDialog.querySelector("[data-backend-error-text]").textContent = error.message || "The project request failed."; backendDialog.querySelector("[data-backend-error]").hidden = false; showToast(error.message); } finally { button.disabled = false; button.textContent = "Use project"; } });
  backendDialog.querySelector("[data-backend-confirm]").addEventListener("change", (event) => { backendDialog.querySelector("[data-backend-apply]").disabled = !event.target.checked; });
  backendDialog.querySelector("[data-backend-apply]").addEventListener("click", async (event) => { const migration = migrationFile(); if (!migration || !selectedBackend || !backendDialog.querySelector("[data-backend-confirm]").checked) return; event.currentTarget.disabled = true; event.currentTarget.textContent = "Applying..."; try { await integrationService.supabaseApplyMigration({ projectRef: selectedBackend.projectRef, query: migration.content, name: `${githubRepositoryName()}_schema`, idempotencyKey: activeArtifact.id, confirmed: true }); backendDialog.hidden = true; showToast("Supabase schema applied"); } catch (error) { showToast(error.message); } finally { event.currentTarget.textContent = "Apply schema"; backendDialog.querySelector("[data-backend-confirm]").checked = false; } });
  iterations.addEventListener("click", (event) => { const item = event.target.closest("[data-artifact-id]"); const artifact = artifacts.find((value) => value.id === item?.dataset.artifactId); if (artifact) void renderArtifact(artifact); });
  element.querySelector("[data-close-panel]").addEventListener("click", () => element.classList.add("panel-collapsed"));
  element.querySelector("[data-open-panel]").addEventListener("click", () => element.classList.remove("panel-collapsed"));
  element.querySelector("[data-attach]").addEventListener("click", () => element.querySelector("[data-file-input]").click());
  element.querySelector("[data-file-input]").addEventListener("change", async (event) => { files = [...event.target.files].slice(0, 3); status.textContent = files.length ? `${files.length} reference file${files.length === 1 ? "" : "s"} attached` : "Wynsa 0.1"; });
  document.addEventListener("click", (event) => { if (!event.target.closest(".studio-type-picker") && !event.target.closest("[data-project-menu]") && !event.target.closest("[data-publish-menu]") && !event.target.closest("[data-preview-menu]")) closeMenus(); }, { signal: listenerController.signal });
  syncType();

  const requestedThread = new URLSearchParams(location.search).get("thread");
  if (requestedThread) {
    try { await loadProject(requestedThread); } catch (error) { updateProjectUrl(null); status.textContent = error.message; previewStatus.textContent = "Load failed"; showToast(error.message); }
  }
  if (new URLSearchParams(location.search).get("github") === "returned") { const url = new URL(location.href); url.searchParams.delete("github"); history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`); sessionStorage.removeItem("mythmind.pending-github"); githubDialog.hidden = false; try { await loadGithubDialog(); showToast("GitHub connected"); } catch (error) { githubDialog.hidden = true; showToast(error.message); } }
  if (new URLSearchParams(location.search).get("supabase") === "returned") { const url = new URL(location.href); url.searchParams.delete("supabase"); history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`); backendDialog.hidden = false; await loadBackendDialog(); showToast("Supabase connected"); }
  if (new URLSearchParams(location.search).get("supabase") === "error") { const params = new URLSearchParams(location.search); const reason = params.get("reason") || "Supabase connection failed."; const url = new URL(location.href); url.searchParams.delete("supabase"); url.searchParams.delete("reason"); history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`); showToast(reason); }

  try {
    const access = await teamService.access(["send_chat_messages"]);
    if (access.workspace && !access.permissions.send_chat_messages) { input.disabled = true; submit.disabled = true; input.placeholder = "You have read-only access to this workspace."; status.textContent = "Read-only workspace"; }
  } catch { status.textContent = "Workspace access unavailable"; }

  try {
    renderCredits(await creditService.getSummary());
    unsubscribeCredits = await creditService.subscribe(renderCredits);
  } catch (error) { renderCredits(null, error); }
  void refreshStudioEntitlement();

  return {
    element,
    title: "Studio · mythmind",
    destroy() { clearTimeout(toastTimer); listenerController.abort(); unsubscribeCredits(); revokePreview(); }
  };
}