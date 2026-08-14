const INLINE_PATTERN = /(?:\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s]+|`[^`\n]+`|\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*|_[^_\n]+_)/g;

const appendInline = (target, text) => {
  let cursor = 0;
  for (const match of String(text || "").matchAll(INLINE_PATTERN)) {
    target.append(document.createTextNode(text.slice(cursor, match.index)));
    const value = match[0];
    const markdownLink = value.match(/^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/);
    if (markdownLink) {
      const link = document.createElement("a");
      link.href = markdownLink[2];
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = markdownLink[1];
      target.append(link);
    } else if (value.startsWith("http")) {
      const trailing = value.match(/[),.;:!?]+$/)?.[0] || "";
      const href = trailing ? value.slice(0, -trailing.length) : value;
      const link = document.createElement("a");
      link.href = href;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = href;
      target.append(link, document.createTextNode(trailing));
    } else {
      const code = value.startsWith("`");
      const strong = value.startsWith("**") || value.startsWith("__");
      const node = document.createElement(code ? "code" : strong ? "strong" : "em");
      node.textContent = value.slice(code ? 1 : strong ? 2 : 1, code ? -1 : strong ? -2 : -1);
      target.append(node);
    }
    cursor = match.index + value.length;
  }
  target.append(document.createTextNode(String(text || "").slice(cursor)));
};

const cleanText = (value) => String(value || "")
  .replace(/^\s*[#$]+\s*/g, "")
  .replace(/\s*[#$]+\s*$/g, "")
  .replace(/\*{3,}|_{3,}/g, "")
  .trim();

const paragraph = (text, clean = true) => {
  const node = document.createElement("p");
  const value = clean ? cleanText(text) : String(text || "").trim();
  appendInline(node, value.replace(/\n+/g, " "));
  return node;
};

const renderTable = (lines) => {
  const wrapper = document.createElement("div");
  wrapper.className = "answer-table";
  const table = document.createElement("table");
  lines.forEach((line, rowIndex) => {
    if (rowIndex === 1) return;
    const row = document.createElement("tr");
    line.replace(/^\s*\||\|\s*$/g, "").split("|").forEach((cell) => {
      const node = document.createElement(rowIndex === 0 ? "th" : "td");
      appendInline(node, cleanText(cell));
      row.append(node);
    });
    table.append(row);
  });
  wrapper.append(table);
  return wrapper;
};

const renderList = (lines) => {
  const ordered = /^\s*\d+[.)]\s+/.test(lines[0]);
  const list = document.createElement(ordered ? "ol" : "ul");
  lines.forEach((line) => {
    const item = document.createElement("li");
    const checked = line.match(/^\s*[-*+]\s+\[([ xX])\]\s+(.+)$/);
    if (checked) {
      item.className = "answer-check";
      item.dataset.checked = String(checked[1].toLowerCase() === "x");
      const marker = document.createElement("span");
      marker.setAttribute("aria-hidden", "true");
      appendInline(item, cleanText(checked[2]));
      item.prepend(marker);
    } else appendInline(item, cleanText(line.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, "")));
    list.append(item);
  });
  return list;
};

const renderDetails = (lines) => {
  const details = document.createElement("dl");
  details.className = "answer-details";
  lines.forEach((line) => {
    const match = line.match(/^\s*\*{0,2}([^:]{2,45})\*{0,2}:\s+(.+)$/);
    if (!match) return;
    const term = document.createElement("dt");
    const description = document.createElement("dd");
    appendInline(term, cleanText(match[1]));
    appendInline(description, cleanText(match[2]));
    details.append(term, description);
  });
  return details;
};

const isTable = (lines) => lines.length >= 2
  && lines[0].includes("|")
  && /^\s*\|?\s*:?-{2,}/.test(lines[1]);
const isListLine = (line) => /^\s*(?:[-*+]\s+|\d+[.)]\s+)/.test(line);
const isDetailLine = (line) => /^\s*\*{0,2}[^:]{2,45}\*{0,2}:\s+\S/.test(line);
const isQaLine = (line) => /^\s*(?:Q(?:uestion)?|A(?:nswer)?)\s*:\s+\S/i.test(line);

const renderQa = (lines) => {
  const wrapper = document.createElement("div");
  wrapper.className = "answer-qa";
  for (let index = 0; index < lines.length; index += 2) {
    const question = lines[index]?.replace(/^\s*(?:Q|Question)\s*:\s*/i, "") || "";
    const answer = lines[index + 1]?.replace(/^\s*(?:A|Answer)\s*:\s*/i, "") || "";
    const item = document.createElement("article");
    const heading = document.createElement("h5");
    appendInline(heading, cleanText(question));
    item.append(heading, paragraph(answer));
    wrapper.append(item);
  }
  return wrapper;
};

const renderSources = (lines) => {
  const section = document.createElement("section");
  section.className = "answer-sources";
  const heading = document.createElement("h4");
  heading.textContent = "Sources";
  const list = document.createElement("ol");
  lines.slice(1).forEach((line) => {
    if (/^(Retrieved|Verification):/i.test(line)) {
      const meta = document.createElement("small");
      appendInline(meta, cleanText(line));
      section.append(meta);
      return;
    }
    const item = document.createElement("li");
    appendInline(item, cleanText(line.replace(/^\s*\[\d+\]\s*/, "")));
    list.append(item);
  });
  section.prepend(heading, list);
  return section;
};

const renderTextBlock = (target, value) => {
  const lines = value.split("\n").map((line) => line.trimEnd()).filter((line) => line.trim());
  if (!lines.length) return;
  if (lines.every((line) => /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line))) return;

  const heading = lines[0].match(/^\s*(#{1,4})\s+(.+)$/);
  if (heading) {
    const node = document.createElement(heading[1].length === 1 ? "h3" : "h4");
    appendInline(node, cleanText(heading[2]));
    target.append(node);
    if (lines.length > 1) renderTextBlock(target, lines.slice(1).join("\n"));
    return;
  }
  if (isTable(lines)) {
    target.append(renderTable(lines));
    return;
  }
  if (/^sources:?$/i.test(lines[0].trim()) && lines.length > 1) {
    target.append(renderSources(lines));
    return;
  }
  if (lines.length >= 2 && lines.length % 2 === 0 && lines.every(isQaLine)) {
    target.append(renderQa(lines));
    return;
  }
  if (lines.every(isListLine)) {
    target.append(renderList(lines));
    return;
  }
  if (lines.length >= 2 && lines.every(isDetailLine)) {
    target.append(renderDetails(lines));
    return;
  }
  if (lines.every((line) => /^\s*>/.test(line))) {
    const quote = document.createElement("blockquote");
    appendInline(quote, cleanText(lines.map((line) => line.replace(/^\s*>\s?/, "")).join(" ")));
    target.append(quote);
    return;
  }
  const callout = lines[0].match(/^\s*(Note|Important|Warning|Result|Answer|Summary|Recommendation|Next step):\s*(.*)$/i);
  if (callout) {
    const aside = document.createElement("aside");
    aside.className = `answer-callout answer-callout--${callout[1].toLowerCase().replace(" ", "-")}`;
    const label = document.createElement("strong");
    label.textContent = callout[1];
    aside.append(label, paragraph([callout[2], ...lines.slice(1)].filter(Boolean).join(" ")));
    target.append(aside);
    return;
  }
  target.append(paragraph(lines.join("\n")));
};

const renderStructured = (target, content) => {
  const chunks = String(content || "").split(/(```[\s\S]*?```)/g);
  chunks.forEach((chunk) => {
    if (!chunk.trim()) return;
    if (chunk.startsWith("```")) {
      const firstBreak = chunk.indexOf("\n");
      const language = firstBreak > 3 ? chunk.slice(3, firstBreak).trim() : "";
      const codeText = chunk.slice(firstBreak > 3 ? firstBreak + 1 : 3, -3).trimEnd();
      const figure = document.createElement("figure");
      figure.className = "answer-code";
      if (language) {
        const caption = document.createElement("figcaption");
        caption.textContent = language;
        figure.append(caption);
      }
      const pre = document.createElement("pre");
      const code = document.createElement("code");
      code.textContent = codeText;
      pre.append(code);
      figure.append(pre);
      target.append(figure);
      return;
    }
    chunk.split(/\n\s*\n/).forEach((block) => renderTextBlock(target, block));
  });
};

export function renderMessageContent(target, content, role) {
  target.replaceChildren();
  if (role === "assistant") renderStructured(target, content);
  else {
    const node = document.createElement("p");
    node.textContent = String(content || "");
    target.append(node);
  }
}