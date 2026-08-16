import { basicSetup } from "codemirror";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { javascript } from "@codemirror/lang-javascript";
import { oneDark } from "@codemirror/theme-one-dark";
import JSZip from "jszip";

const PREVIEW_POLICY = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; connect-src 'none'; form-action 'none'; frame-src 'none'; img-src data: blob:; media-src data: blob:; font-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">`;
const localPath = (value) => String(value || "").replace(/[?#].*$/, "").replace(/^\.\//, "").replace(/^\//, "");

const languageForPath = (path) => {
  if (/\.html?$/i.test(path)) return html();
  if (/\.css$/i.test(path)) return css();
  if (/\.(?:js|mjs|cjs|jsx|json)$/i.test(path)) return javascript({ jsx: /\.jsx$/i.test(path) });
  return [];
};

const bytesToBase64 = (bytes) => {
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  return btoa(binary);
};

export const safeStudioPath = (value, fallback = "untitled.txt") => String(value || "")
  .trim().replace(/\\/g, "/").split("/").filter((part) => part && part !== "." && part !== "..")
  .map((part) => part.replace(/[^a-zA-Z0-9._-]/g, "-")).join("/").slice(0, 180) || fallback;

export const compileStudioPreview = (files, entry = "index.html") => {
  const fileMap = new Map(files.map((file) => [localPath(file.path), String(file.content || "")]));
  let source = fileMap.get(localPath(entry)) || fileMap.get("index.html") || files.find((file) => /\.html?$/i.test(file.path))?.content || "";
  source = source.replace(/<link\b([^>]*?)href=["']([^"']+)["']([^>]*)>/gi, (match, _before, href) => fileMap.has(localPath(href)) ? `<style>${fileMap.get(localPath(href))}</style>` : match);
  source = source.replace(/<script\b([^>]*?)src=["']([^"']+)["']([^>]*)><\/script>/gi, (match, _before, src) => fileMap.has(localPath(src)) ? `<script>${fileMap.get(localPath(src))}</script>` : match);
  if (!source.trim()) return "";
  if (!/^\s*<!doctype html>/i.test(source) && !/^\s*<html/i.test(source)) source = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>${source}</body></html>`;
  return /<head[^>]*>/i.test(source) ? source.replace(/<head([^>]*)>/i, `<head$1>${PREVIEW_POLICY}`) : source.replace(/<html([^>]*)>/i, `<html$1><head>${PREVIEW_POLICY}</head>`);
};

export const buildEditableArtifact = async (baseArtifact, files) => {
  const sourceFiles = files.map((file) => ({ path: safeStudioPath(file.path), content: String(file.content || "") }));
  const entry = sourceFiles.some((file) => file.path === baseArtifact.entry) ? baseArtifact.entry : sourceFiles.find((file) => /\.html?$/i.test(file.path))?.path || sourceFiles[0].path;
  const previewHtml = compileStudioPreview(sourceFiles, entry);
  if (baseArtifact.type === "website" && sourceFiles.length === 1) {
    const bytes = new TextEncoder().encode(sourceFiles[0].content);
    return { ...baseArtifact, id: crypto.randomUUID(), sourceFiles, entry, previewHtml, fileName: sourceFiles[0].path.split("/").at(-1), mimeType: "text/html;charset=utf-8", contentBase64: bytesToBase64(bytes), size: bytes.length, fileCount: 1, summary: "Code edits saved in MythMind Studio." };
  }
  const archive = new JSZip();
  sourceFiles.forEach((file) => archive.file(file.path, file.content));
  const bytes = await archive.generateAsync({ type: "uint8array", compression: "DEFLATE", compressionOptions: { level: 7 } });
  const baseName = String(baseArtifact.title || "mythmind-project").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "mythmind-project";
  return { ...baseArtifact, id: crypto.randomUUID(), type: "code", sourceFiles, entry, previewHtml, fileName: `${baseName}.zip`, mimeType: "application/zip", contentBase64: bytesToBase64(bytes), size: bytes.length, fileCount: sourceFiles.length, summary: `Code edits saved across ${sourceFiles.length} file${sourceFiles.length === 1 ? "" : "s"}.` };
};

export const createStudioCodeEditor = ({ parent, path, content, onChange, onSave }) => {
  const saveBinding = keymap.of([{ key: "Mod-s", preventDefault: true, run: () => { void onSave(); return true; } }]);
  const state = EditorState.create({
    doc: content,
    extensions: [basicSetup, oneDark, languageForPath(path), saveBinding, EditorView.lineWrapping, EditorView.updateListener.of((update) => { if (update.docChanged) onChange(update.state.doc.toString()); })]
  });
  const view = new EditorView({ state, parent });
  return { focus: () => view.focus(), value: () => view.state.doc.toString(), destroy: () => view.destroy() };
};