import "./conversations-page.css";
import { workspaceService } from "../../services/workspace-service.js";

const dateLabel = (value) => new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(new Date(value));
const dayKey = (value) => new Date(value).toISOString().slice(0, 10);
const escapeHtml = (value) => String(value || "").replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[character]);

export async function createPage() {
  const element = document.createElement("main");
  element.className = "conversations-page";
  element.innerHTML = `<header class="conversations-page__header"><a href="/dashboard" data-route class="conversations-page__brand"><i>m</i>mythmind</a><a href="/dashboard" data-route class="conversations-page__back">Back to chat</a></header><section class="conversations-page__content"><div class="conversations-page__intro"><div><small>Workspace archive</small><h1>All conversations</h1></div><a href="/dashboard?new=1" data-route>New conversation</a></div><div class="conversations-page__tools"><label><span class="sr-only">Search conversations</span><input data-search type="search" placeholder="Search titles and conversation text"></label><label><span>From</span><input data-from type="date"></label><label><span>To</span><input data-to type="date"></label><button data-clear type="button">Clear</button></div><p class="conversations-page__count" data-count></p><div class="conversations-page__list" data-list></div></section>`;
  const list = element.querySelector("[data-list]"); const count = element.querySelector("[data-count]"); const search = element.querySelector("[data-search]"); const from = element.querySelector("[data-from]"); const to = element.querySelector("[data-to]");
  let records = [];
  const render = () => {
    const query = search.value.trim().toLowerCase(); const fromValue = from.value; const toValue = to.value;
    const filtered = records.filter((thread) => (!fromValue || dayKey(thread.updated_at) >= fromValue) && (!toValue || dayKey(thread.updated_at) <= toValue) && (!query || `${thread.title} ${thread.preview}`.toLowerCase().includes(query)));
    count.textContent = `${filtered.length} ${filtered.length === 1 ? "conversation" : "conversations"}`;
    list.innerHTML = filtered.length ? filtered.map((thread) => `<article><div><small>${dateLabel(thread.updated_at)} · ${thread.messageCount} ${thread.messageCount === 1 ? "message" : "messages"}</small><h2>${escapeHtml(thread.title)}</h2><p>${escapeHtml(thread.preview || "No messages yet.")}</p></div><a href="/dashboard?thread=${encodeURIComponent(thread.id)}" data-route>Open</a></article>`).join("") : `<div class="conversations-page__empty"><h2>No conversations found</h2><p>Try another search or adjust the date range.</p></div>`;
  };
  try {
    records = await workspaceService.listThreadArchive();
    render();
  } catch (error) { list.innerHTML = `<div class="conversations-page__empty"><h2>Archive unavailable</h2><p>${escapeHtml(error.message)}</p></div>`; }
  [search, from, to].forEach((input) => input.addEventListener("input", render));
  element.querySelector("[data-clear]").addEventListener("click", () => { search.value = ""; from.value = ""; to.value = ""; render(); search.focus(); });
  return { element, title: "Conversations · mythmind" };
}