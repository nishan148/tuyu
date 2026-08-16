import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import pptxgen from "pptxgenjs";
import JSZip from "jszip";
import { createChatCompletion } from "./ai-completion-service.js";

const TYPES = new Set(["image", "website", "code", "file", "pdf", "pptx"]);
const PROJECT_KINDS = new Set(["app", "website", "web-game"]);
const STYLES = new Set(["professional", "minimal", "aesthetic", "bold", "editorial", "playful"]);
const MAX_PROMPT = 8_000;
const MAX_JSON = 220_000;
const MAX_HTML = 160_000;
const MAX_PROJECT_CONTEXT = 100_000;
const MAX_SLIDES = 24;
const MAX_PAGES = 30;

const palettes = Object.freeze({
  professional: { background: "F4F0E8", surface: "FFFFFF", ink: "1E292D", muted: "657276", accent: "A45444", accent2: "728E84" },
  minimal: { background: "F7F7F4", surface: "FFFFFF", ink: "20211F", muted: "6E716C", accent: "323734", accent2: "A7ABA4" },
  aesthetic: { background: "F5EDE7", surface: "FFFDFC", ink: "352F36", muted: "776C76", accent: "A85D75", accent2: "6D8E8A" },
  bold: { background: "121419", surface: "20242C", ink: "F8F4E9", muted: "B8BBC4", accent: "F15A3C", accent2: "73D6C1" },
  editorial: { background: "F1E9DD", surface: "FAF7F0", ink: "201D1A", muted: "756B61", accent: "8D302A", accent2: "385D63" },
  playful: { background: "FFF3D8", surface: "FFFDF7", ink: "27313C", muted: "65717D", accent: "F26B5E", accent2: "41A6A0" }
});

const cleanText = (value, max = 4_000) => [...String(value || "")].filter((character) => { const code = character.charCodeAt(0); return code === 9 || code === 10 || code === 13 || code >= 32; }).join("").trim().slice(0, max);
const safeName = (value, fallback) => cleanText(value, 80).replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase() || fallback;
const stripFence = (value) => String(value || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
const hex = (value, fallback) => /^[A-F0-9]{6}$/i.test(String(value || "").replace(/^#/, "")) ? String(value).replace(/^#/, "").toUpperCase() : fallback;
const color = (value) => { const normalized = hex(value, "20211F"); return rgb(Number.parseInt(normalized.slice(0, 2), 16) / 255, Number.parseInt(normalized.slice(2, 4), 16) / 255, Number.parseInt(normalized.slice(4, 6), 16) / 255); };
const escapeHtml = (value) => String(value || "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
const pdfText = (value, max = 4_000) => [...cleanText(value, max).normalize("NFKD")].map((character) => ({ "‘": "'", "’": "'", "“": '"', "”": '"', "–": "-", "—": "-", "…": "...", "•": "-", "©": "(c)", "®": "(R)", "™": "TM" })[character] || (character.charCodeAt(0) >= 32 && character.charCodeAt(0) <= 126 ? character : "")).join("");

const parseJson = (value) => {
  const source = stripFence(value);
  if (source.length > MAX_JSON) throw new Error("The generated artifact exceeded the safe size limit.");
  try { return JSON.parse(source); } catch {
    const start = source.indexOf("{"); const end = source.lastIndexOf("}");
    if (start < 0 || end <= start) throw new Error("The design model did not return a valid artifact.");
    return JSON.parse(source.slice(start, end + 1));
  }
};

const responseFormat = (type, backend) => type === "website" || type === "code"
  ? `Return only JSON with this shape: {"title":"...","summary":"...","previewHtml":"<!doctype html>...","migrationSql":"optional SQL","files":[{"path":"src/main.js","content":"..."},{"path":"src/styles.css","content":"..."}]}. Build a production-oriented Vite application, not a standalone index.html artifact. Return 2-12 authored files under src/ plus optional public/ assets; MythMind adds package.json, index.html, the Supabase client, environment files, and documentation. previewHtml must be a polished self-contained representation that runs in a network-disabled iframe. The authored application may import { supabase } from "./lib/supabase.js" and use Supabase Auth and database APIs. ${backend ? "A Supabase backend is selected, so include complete authenticated workflows and idempotent, RLS-first migrationSql for any required public tables. Every user-owned table must reference auth.users(id), enable row level security, and define authenticated policies using auth.uid()." : "No backend is selected, so keep data flows local and do not invent network endpoints."} Do not include service_role keys, secrets, CDNs, remote fonts, remote images, cookies, popups, or parent-window access. Use semantic HTML, accessible contrast, keyboard focus states, responsive layouts, complete primary workflows, and original copy. Keep total output under 140000 characters.`
    : type === "file"
      ? `Return only JSON with this shape: {"title":"...","summary":"...","fileName":"descriptive-name.md","format":"md","content":"..."}. Create a complete, professionally structured file in one of these formats: md, txt, csv, or json. Choose the format that best fits the request unless the user specified one. JSON must be valid JSON and CSV must include a header row. Keep content under 120000 characters.`
  : type === "pdf"
    ? `Return only JSON with this shape: {"title":"...","subtitle":"...","summary":"...","pages":[{"title":"...","eyebrow":"...","body":["paragraph or bullet", "..."],"quote":"optional","footer":"optional"}]}. Create a complete, coherent designed document with at most ${MAX_PAGES} pages. Body entries must be concise enough to fit a page. Do not use markdown.`
    : `Return only JSON with this shape: {"title":"...","subtitle":"...","summary":"...","slides":[{"title":"...","eyebrow":"...","body":["concise point","..."],"stat":"optional short metric","note":"optional speaker note"}]}. Create a persuasive presentation with at most ${MAX_SLIDES} slides, a strong opening, clear narrative, varied pacing, and a decisive close. Do not use markdown.`;

const projectKindDirection = (projectKind) => projectKind === "web-game"
  ? "Build a complete, playable web game with clear goals, responsive controls, score and game-over states, restart behavior, and polished visual feedback."
  : projectKind === "app"
    ? "Build a functional browser app with complete primary workflows, useful controls, empty and populated states, and responsive behavior."
    : projectKind === "website"
      ? "Build a complete responsive website with coherent navigation, purposeful sections, and a clear primary action."
      : "";

const currentProjectPrompt = (currentProject) => {
  if (!currentProject?.sourceFiles?.length) return "";
  const files = currentProject.sourceFiles.map((file) => `FILE: ${file.path}\n${file.content}\nEND FILE`).join("\n\n");
  return `\n\nCURRENT PROJECT SNAPSHOT:\nTitle: ${currentProject.title || "Untitled"}\nSummary: ${currentProject.summary || ""}\n${files}\n\nRevise this existing project according to the user's latest brief. Preserve working features and files unless the brief asks to change or remove them. Return a complete replacement project, not a patch or partial response.`;
};

const artifactPrompt = ({ type, projectKind, prompt, style, backend, currentProject }) => `You are MythMind Studio, an elite digital product designer, editorial designer, presentation designer, and full-stack engineer.
Create the requested ${projectKind || type} artifact from the user's brief. ${projectKindDirection(projectKind)} Use a ${style} design direction with strong hierarchy, thoughtful spacing, restrained typography, excellent composition, and production-ready content. Never add vague filler, lorem ipsum, unsupported claims, or fake citations. If details are missing, make tasteful, clearly generic choices rather than asking questions.

USER BRIEF:
${cleanText(prompt, MAX_PROMPT)}${currentProjectPrompt(currentProject)}

${responseFormat(type, backend)}`;

const previewPolicy = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; connect-src 'none'; form-action 'none'; frame-src 'none'; img-src data: blob:; media-src data: blob:; font-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">`;
const securedHtml = (source, title) => {
  let html = cleanText(source, MAX_HTML);
  if (!/^\s*<!doctype html>/i.test(html) && !/^\s*<html/i.test(html)) html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title || "MythMind creation")}</title></head><body>${html}</body></html>`;
  html = /<head[^>]*>/i.test(html) ? html.replace(/<head([^>]*)>/i, `<head$1>${previewPolicy}`) : html.replace(/<html([^>]*)>/i, `<html$1><head>${previewPolicy}<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title || "MythMind creation")}</title></head>`);
  const lower = html.toLowerCase();
  if (lower.includes("<iframe") || lower.includes("<object") || lower.includes("<embed") || lower.includes("http-equiv=\"refresh\"") || lower.includes("http-equiv='refresh'") || lower.includes("window.parent") || lower.includes("window.top") || lower.includes("localstorage") || lower.includes("sessionstorage")) throw new Error("The generated preview used capabilities that are not allowed in the secure sandbox.");
  return html;
};

const safePath = (value, index) => cleanText(value, 120).replace(/\\/g, "/").split("/").filter((part) => part && part !== "." && part !== "..").map((part) => part.replace(/[^a-zA-Z0-9._-]/g, "-")).join("/") || `file-${index + 1}.txt`;
const projectScaffold = (spec, backend) => {
  const packageJson = JSON.stringify({
    name: safeName(spec.title, "mythmind-project"), private: true, version: "0.1.0", type: "module",
    scripts: { dev: "vite", build: "vite build", preview: "vite preview" },
    dependencies: { "@supabase/supabase-js": "^2.57.4" }, devDependencies: { vite: "^7.1.3" }
  }, null, 2);
  const indexHtml = `<!doctype html>\n<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(spec.title || "MythMind project")}</title></head><body><div id="app"></div><script type="module" src="/src/main.js"></script></body></html>\n`;
  const supabaseClient = `import { createClient } from "@supabase/supabase-js";\n\nconst url = import.meta.env.VITE_SUPABASE_URL;\nconst key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;\n\nexport const supabase = url && key ? createClient(url, key) : null;\n`;
  const env = `VITE_SUPABASE_URL=${backend?.url || "https://your-project.supabase.co"}\nVITE_SUPABASE_PUBLISHABLE_KEY=${backend?.publishableKey || "your-publishable-key"}\n`;
  return [
    { path: "package.json", content: `${packageJson}\n` },
    { path: "index.html", content: indexHtml },
    { path: ".env.example", content: env },
    { path: "src/lib/supabase.js", content: supabaseClient }
  ];
};

const makeFullStackArtifact = async (spec, request) => {
  const authored = (Array.isArray(spec.files) ? spec.files : []).slice(0, 12).map((file, index) => ({ path: safePath(file?.path, index), content: cleanText(file?.content, MAX_HTML) })).filter((file) => file.content && file.path.startsWith("src/"));
  if (!authored.some((file) => file.path === "src/main.js")) throw new Error("The design model did not return src/main.js for the full-stack project.");
  const migrationSql = cleanText(spec.migrationSql, 60_000);
  const files = [...projectScaffold(spec, request.backend), ...authored];
  if (migrationSql) files.push({ path: "supabase/migrations/001_studio_schema.sql", content: `${migrationSql}\n` });
  files.push({ path: "README.md", content: `# ${cleanText(spec.title, 100) || "MythMind project"}\n\n${cleanText(spec.summary, 500)}\n\n## Run\n\n1. Copy .env.example to .env.local.\n2. Run npm install.\n3. Run npm run dev.\n\n${request.backend ? `Backend: ${request.backend.name} (${request.backend.ref}). OAuth credentials remain encrypted on MythMind's server; only the Supabase publishable key is included here.\n` : "Connect a Supabase project in MythMind Studio to enable the backend.\n"}` });
  const previewHtml = securedHtml(spec.previewHtml, spec.title);
  const archive = new JSZip(); files.forEach((file) => archive.file(file.path, file.content));
  const bytes = await archive.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 7 } });
  return { id: crypto.randomUUID(), type: request.type, title: cleanText(spec.title, 100) || "Generated full-stack project", summary: cleanText(spec.summary, 240) || "A Vite and Supabase project generated in MythMind Studio.", style: request.style, fileName: `${safeName(spec.title, "mythmind-project")}.zip`, mimeType: "application/zip", contentBase64: bytes.toString("base64"), previewHtml, sourceFiles: files, entry: "src/main.js", size: bytes.length, fileCount: files.length, backend: request.backend ? { provider: "supabase", projectRef: request.backend.ref, projectName: request.backend.name } : null };
};

const makeFileArtifact = (spec, style) => {
  const formats = { md: "text/markdown;charset=utf-8", txt: "text/plain;charset=utf-8", csv: "text/csv;charset=utf-8", json: "application/json;charset=utf-8" }; const format = Object.hasOwn(formats, spec.format) ? spec.format : "md";
  let content = cleanText(spec.content, 120_000); if (format === "json") { const parsed = JSON.parse(content); content = `${JSON.stringify(parsed, null, 2)}\n`; }
  const fallback = `${safeName(spec.title, "mythmind-file")}.${format}`; const requested = safeName(spec.fileName, fallback); const fileName = requested.endsWith(`.${format}`) ? requested : `${requested}.${format}`; const bytes = Buffer.from(content, "utf8");
  return { id: crypto.randomUUID(), type: "file", title: cleanText(spec.title, 100) || "Generated file", summary: cleanText(spec.summary, 240) || `A ready-to-use ${format.toUpperCase()} file.`, style, fileName, mimeType: formats[format], contentBase64: bytes.toString("base64"), previewText: content.slice(0, 16_000), size: bytes.length, format };
};

const wrapLines = (text, maxCharacters = 84) => {
  const words = pdfText(text, 3_000).split(/\s+/).filter(Boolean); const lines = []; let line = "";
  words.forEach((word) => { const candidate = line ? `${line} ${word}` : word; if (candidate.length > maxCharacters && line) { lines.push(line); line = word; } else line = candidate; });
  if (line) lines.push(line); return lines;
};

const makePdfArtifact = async (spec, style) => {
  const palette = palettes[style]; const document = await PDFDocument.create();
  const regular = await document.embedFont(StandardFonts.Helvetica); const bold = await document.embedFont(StandardFonts.HelveticaBold);
  const pages = Array.isArray(spec.pages) ? spec.pages.slice(0, MAX_PAGES) : [];
  const sourcePages = pages.length ? pages : [{ title: spec.title || "MythMind document", body: [spec.summary || "Created with MythMind Studio."] }];
  sourcePages.forEach((entry, index) => {
    const page = document.addPage([595.28, 841.89]); const { width, height } = page.getSize();
    page.drawRectangle({ x: 0, y: 0, width, height, color: color(palette.background) });
    page.drawRectangle({ x: 0, y: height - 12, width, height: 12, color: color(palette.accent) });
    page.drawText(pdfText(entry.eyebrow || (index === 0 ? spec.subtitle : `PAGE ${index + 1}`), 70).toUpperCase(), { x: 54, y: height - 72, size: 8, font: bold, color: color(palette.accent), characterSpacing: 1.2 });
    const titleLines = wrapLines(entry.title || spec.title || "Untitled", 35).slice(0, 3); let y = height - 116;
    titleLines.forEach((line) => { page.drawText(line, { x: 54, y, size: index === 0 ? 30 : 25, font: bold, color: color(palette.ink) }); y -= index === 0 ? 37 : 32; });
    page.drawLine({ start: { x: 54, y: y - 4 }, end: { x: 118, y: y - 4 }, thickness: 3, color: color(palette.accent2) }); y -= 35;
    const body = Array.isArray(entry.body) ? entry.body.slice(0, 12) : [entry.body].filter(Boolean);
    body.forEach((item) => { const lines = wrapLines(item, 76).slice(0, 8); if (y - lines.length * 17 < 86) return; page.drawCircle({ x: 60, y: y + 4, size: 2.2, color: color(palette.accent) }); lines.forEach((line, lineIndex) => page.drawText(line, { x: 72, y: y - lineIndex * 17, size: 10.5, font: regular, color: color(palette.ink) })); y -= lines.length * 17 + 13; });
    if (entry.quote && y > 150) { const quoteLines = wrapLines(entry.quote, 58).slice(0, 5); page.drawRectangle({ x: 54, y: y - quoteLines.length * 20 - 18, width: width - 108, height: quoteLines.length * 20 + 30, color: color(palette.surface), opacity: .78 }); quoteLines.forEach((line, lineIndex) => page.drawText(line, { x: 76, y: y - 8 - lineIndex * 20, size: 13, font: bold, color: color(palette.accent2) })); }
    page.drawText(pdfText(entry.footer || spec.title || "MythMind Studio", 80), { x: 54, y: 36, size: 7.5, font: regular, color: color(palette.muted) });
    page.drawText(String(index + 1).padStart(2, "0"), { x: width - 70, y: 36, size: 8, font: bold, color: color(palette.muted) });
  });
  document.setTitle(cleanText(spec.title, 100) || "MythMind document"); document.setCreator("MythMind Studio");
  const bytes = Buffer.from(await document.save());
  return { id: crypto.randomUUID(), type: "pdf", title: cleanText(spec.title, 100) || "Designed PDF", summary: cleanText(spec.summary, 240) || `${sourcePages.length}-page designed PDF.`, style, fileName: `${safeName(spec.title, "mythmind-document")}.pdf`, mimeType: "application/pdf", contentBase64: bytes.toString("base64"), size: bytes.length, pageCount: sourcePages.length };
};

const makePptxArtifact = async (spec, style) => {
  const palette = palettes[style]; const presentation = new pptxgen(); presentation.layout = "LAYOUT_WIDE"; presentation.author = "MythMind Studio"; presentation.subject = cleanText(spec.summary, 200); presentation.title = cleanText(spec.title, 100); presentation.company = "MythMind"; presentation.lang = "en-US"; presentation.theme = { headFontFace: "Aptos Display", bodyFontFace: "Aptos", lang: "en-US" };
  const slides = (Array.isArray(spec.slides) && spec.slides.length ? spec.slides : [{ title: spec.title, body: [spec.summary] }]).slice(0, MAX_SLIDES);
  slides.forEach((entry, index) => {
    const slide = presentation.addSlide(); slide.background = { color: palette.background };
    slide.addShape(presentation.ShapeType.rect, { x: 0, y: 0, w: .14, h: 7.5, line: { color: palette.accent }, fill: { color: palette.accent } });
    slide.addText(cleanText(entry.eyebrow || (index === 0 ? spec.subtitle : `MYTHMIND / ${String(index + 1).padStart(2, "0")}`), 80).toUpperCase(), { x: .72, y: .52, w: 7.8, h: .25, fontFace: "Aptos", fontSize: 8, bold: true, color: palette.accent, charSpacing: 1.5, margin: 0 });
    slide.addText(cleanText(entry.title || spec.title, 120), { x: .72, y: 1.05, w: entry.stat ? 8.2 : 11.8, h: 1.35, fontFace: "Aptos Display", fontSize: index === 0 ? 31 : 27, bold: true, color: palette.ink, breakLine: false, margin: 0, valign: "mid", fit: "shrink" });
    slide.addShape(presentation.ShapeType.line, { x: .72, y: 2.55, w: .85, h: 0, line: { color: palette.accent2, width: 3 } });
    const body = Array.isArray(entry.body) ? entry.body.slice(0, 8) : [entry.body].filter(Boolean);
    if (body.length) slide.addText(body.map((item) => ({ text: cleanText(item, 260), options: { bullet: { indent: 14 }, breakLine: true } })), { x: .78, y: 2.88, w: entry.stat ? 8.1 : 11.45, h: 3.35, fontFace: "Aptos", fontSize: 16, color: palette.ink, breakLine: true, paraSpaceAfterPt: 13, margin: 0, valign: "top", fit: "shrink" });
    if (entry.stat) { slide.addShape(presentation.ShapeType.roundRect, { x: 9.45, y: 2.35, w: 3.15, h: 2.45, rectRadius: .08, line: { color: palette.accent2, transparency: 65 }, fill: { color: palette.surface, transparency: 8 } }); slide.addText(cleanText(entry.stat, 70), { x: 9.75, y: 2.62, w: 2.55, h: 1.9, fontFace: "Aptos Display", fontSize: 27, bold: true, color: palette.accent, align: "center", valign: "mid", margin: .05, fit: "shrink" }); }
    slide.addText(cleanText(spec.title || "MythMind Studio", 70), { x: .72, y: 7.08, w: 5.5, h: .16, fontSize: 7, color: palette.muted, margin: 0 });
    slide.addText(String(index + 1).padStart(2, "0"), { x: 12.15, y: 7.05, w: .45, h: .18, fontSize: 8, bold: true, color: palette.muted, align: "right", margin: 0 });
    if (entry.note) slide.addNotes(cleanText(entry.note, 2_000));
  });
  const output = await presentation.write({ outputType: "nodebuffer" }); const bytes = Buffer.isBuffer(output) ? output : Buffer.from(output);
  return { id: crypto.randomUUID(), type: "pptx", title: cleanText(spec.title, 100) || "Designed presentation", summary: cleanText(spec.summary, 240) || `${slides.length}-slide presentation.`, style, fileName: `${safeName(spec.title, "mythmind-presentation")}.pptx`, mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation", contentBase64: bytes.toString("base64"), size: bytes.length, slideCount: slides.length, previewSlides: slides.map((slide) => ({ title: cleanText(slide.title, 120), eyebrow: cleanText(slide.eyebrow, 80), body: (Array.isArray(slide.body) ? slide.body : [slide.body]).filter(Boolean).slice(0, 8).map((item) => cleanText(item, 260)), stat: cleanText(slide.stat, 70) })) };
};

export const normalizeArtifactRequest = (artifact) => {
  if (!artifact || typeof artifact !== "object") return null;
  const type = TYPES.has(artifact.type) ? artifact.type : null; if (!type) throw Object.assign(new Error("Choose image, website, code, file, PDF, or PowerPoint."), { statusCode: 400 });
  const prompt = cleanText(artifact.prompt, MAX_PROMPT); if (!prompt) throw Object.assign(new Error("Describe what you want MythMind Studio to create."), { statusCode: 400 });
  const style = STYLES.has(artifact.style) ? artifact.style : "professional";
  const requestedProjectKind = PROJECT_KINDS.has(artifact.projectKind) ? artifact.projectKind : null;
  const projectKind = type === "website" ? "website" : type === "code" && requestedProjectKind === "web-game" ? "web-game" : type === "code" ? "app" : null;
  const backend = artifact.backend?.ref && artifact.backend?.url && artifact.backend?.publishableKey ? artifact.backend : null;
  let remaining = MAX_PROJECT_CONTEXT;
  const sourceFiles = (Array.isArray(artifact.currentProject?.sourceFiles) ? artifact.currentProject.sourceFiles : []).slice(0, 12).map((file, index) => {
    const content = cleanText(file?.content, remaining);
    remaining -= content.length;
    return { path: safePath(file?.path, index), content };
  }).filter((file) => file.content);
  const currentProject = sourceFiles.length ? { title: cleanText(artifact.currentProject?.title, 100), summary: cleanText(artifact.currentProject?.summary, 500), sourceFiles } : null;
  return { type, projectKind, prompt, style, backend, currentProject };
};

export async function buildArtifactFromSpec(spec, request) {
  if (request.type === "website" || request.type === "code") return makeFullStackArtifact(spec, request);
  if (request.type === "file") return makeFileArtifact(spec, request.style);
  if (request.type === "pdf") return makePdfArtifact(spec, request.style);
  return makePptxArtifact(spec, request.style);
}

export async function generateArtifact(request) {
  const response = await createChatCompletion({ messages: [{ role: "system", content: "Follow the requested artifact schema exactly. Return JSON only, with no markdown fences or commentary." }, { role: "user", content: artifactPrompt(request) }], tools: [], temperature: .45, maxTokens: request.type === "website" || request.type === "code" || request.type === "file" ? 8_000 : 5_500 });
  return buildArtifactFromSpec(parseJson(response.content), request);
}