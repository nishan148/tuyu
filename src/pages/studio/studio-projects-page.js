import "../conversations/conversations-page.css";
import "./studio-projects-page.css";
import { workspaceService } from "../../services/workspace-service.js";

const dateLabel = (value) => new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(new Date(value));
const dayKey = (value) => new Date(value).toISOString().slice(0, 10);
const escapeHtml = (value) => String(value || "").replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[character]);
const projectTitle = (value) => String(value || "Untitled project").replace(/^Studio ·\s*/, "");

export async function createPage() {
  const element = document.createElement("main");
  element.className = "conversations-page studio-projects-page";
  element.innerHTML = `<header class="conversations-page__header"><a href="/studio" data-route class="conversations-page__brand"><i>m</i>mythmind studio</a><a href="/studio" data-route class="conversations-page__back">Back to Studio</a></header><section class="conversations-page__content"><div class="conversations-page__intro"><div><small>Studio workspace</small><h1>All projects</h1></div><a href="/studio" data-route>New project</a></div><div class="conversations-page__tools"><label><span class="sr-only">Search Studio projects</span><input data-search type="search" placeholder="Search project titles and prompts"></label><label><span>From</span><input data-from type="date"></label><label><span>To</span><input data-to type="date"></label><button data-clear type="button">Clear</button></div><p class="conversations-page__count" data-count></p><div class="conversations-page__list" data-list></div></section>`;
  const list = element.querySelector("[data-list]"); const count = element.querySelector("[data-count]"); const search = element.querySelector("[data-search]"); const from = element.querySelector("[data-from]"); const to = element.querySelector("[data-to]");
  let records = [];
  const render = () => {
    const query = search.value.trim().toLowerCase(); const fromValue = from.value; const toValue = to.value;
    const filtered = records.filter((project) => (!fromValue || dayKey(project.updated_at) >= fromValue) && (!toValue || dayKey(project.updated_at) <= toValue) && (!query || `${project.title} ${project.preview}`.toLowerCase().includes(query)));
    count.textContent = `${filtered.length} ${filtered.length === 1 ? "project" : "projects"}`;
    list.innerHTML = filtered.length ? filtered.map((project) => `<article><div><small>${dateLabel(project.updated_at)} · ${project.messageCount} ${project.messageCount === 1 ? "message" : "messages"}</small><h2>${escapeHtml(projectTitle(project.title))}</h2><p>${escapeHtml(project.preview || "No project prompt yet.")}</p></div><a href="/studio?thread=${encodeURIComponent(project.id)}" data-route>Open in Studio</a></article>`).join("") : `<div class="conversations-page__empty"><h2>No Studio projects found</h2><p>Create a project in Studio or adjust the filters.</p></div>`;
  };
  try { records = await workspaceService.listStudioProjects(); render(); } catch (error) { list.innerHTML = `<div class="conversations-page__empty"><h2>Projects unavailable</h2><p>${escapeHtml(error.message)}</p></div>`; }
  [search, from, to].forEach((input) => input.addEventListener("input", render));
  element.querySelector("[data-clear]").addEventListener("click", () => { search.value = ""; from.value = ""; to.value = ""; render(); search.focus(); });
  return { element, title: "Studio projects · mythmind" };
}