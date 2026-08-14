export class DashboardStore extends EventTarget {
  #state = { id: null, model: "Wynsa 0.1", thread: "Untitled thread", messages: [], runningAgents: ["wynsa"], attachments: [] };
  get snapshot() { return structuredClone(this.#state); }
  setModel(model) { this.#state.model = model; this.#emit(); }
  loadThread(thread) { this.#state.id = thread?.id || null; this.#state.thread = thread?.title || "Untitled thread"; this.#state.model = thread?.model || this.#state.model; this.#state.messages = thread?.messages || []; this.#state.attachments = []; this.#emit(); }
  newThread(title = "Untitled thread") { this.#state.id = null; this.#state.thread = title; this.#state.messages = []; this.#state.runningAgents = ["wynsa"]; this.#state.attachments = []; this.#emit(); }
  setThreadTitle(title) { if (title?.trim()) { this.#state.thread = title.trim(); this.#emit(); } }
  addMessage(role, content, attachments = [], id = crypto.randomUUID(), metadata = {}) { this.#state.messages.push({ id, role, content, metadata, message_attachments: attachments }); this.#emit(); }
  setAgents(agents) { this.#state.runningAgents = agents; this.#emit(); }
  setAttachments(attachments) { this.#state.attachments = attachments; this.#emit(); }
  #emit() { this.dispatchEvent(new CustomEvent("change", { detail: this.snapshot })); }
}