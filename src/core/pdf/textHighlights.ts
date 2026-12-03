import type { TextLayer } from "pdfjs-dist";

export function highlightTextLayer(layer: TextLayer, query: string): void {
  const { textDivs, textContentItemsStr } = layer;
  const words = query.trim().split(/\s+/).filter(Boolean);
  const pattern = words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+");
  const textParts = textContentItemsStr.map((text, index) => (
    textDivs[index].nextElementSibling?.tagName === "BR" ? `${text}\n` : text
  ));
  const matches = pattern ? textParts.join("").matchAll(new RegExp(pattern, "giu")) : null;
  let match = matches?.next().value;
  let offset = 0;

  for (const [index, span] of textDivs.entries()) {
    const text = textContentItemsStr[index];
    const end = offset + text.length;
    let fragment: DocumentFragment | undefined;
    let cursor = 0;

    while (match && match.index < end) {
      const matchEnd = match.index + match[0].length;
      const from = Math.max(0, match.index - offset);
      const to = Math.min(text.length, matchEnd - offset);
      if (to > from) {
        fragment ??= span.ownerDocument.createDocumentFragment();
        const mark = span.ownerDocument.createElement("mark");
        mark.textContent = text.slice(from, to);
        fragment.append(text.slice(cursor, from), mark);
        cursor = to;
      }
      if (matchEnd > end) break;
      match = matches?.next().value;
    }

    if (fragment) {
      fragment.append(text.slice(cursor));
      span.replaceChildren(fragment);
    } else if (span.firstElementChild?.tagName === "MARK") {
      span.textContent = text;
    }

    offset += textParts[index].length;
  }
}
