export interface SnippetSegment {
  text: string;
  highlighted: boolean;
}

const entities: Readonly<Record<string, string>> = {
  "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&#x27;": "'",
};

function decode(text: string): string {
  return text.replace(/&(?:amp|lt|gt|quot|#39|#x27);/g, (entity) => entities[entity]);
}

export function parseSnippet(snippet: string): SnippetSegment[] {
  const segments: SnippetSegment[] = [];
  let cursor = 0;
  for (const match of snippet.matchAll(/<mark>(.*?)<\/mark>/gs)) {
    if (match.index > cursor) {
      segments.push({ text: decode(snippet.slice(cursor, match.index)), highlighted: false });
    }
    if (match[1]) segments.push({ text: decode(match[1]), highlighted: true });
    cursor = match.index + match[0].length;
  }
  if (cursor < snippet.length) segments.push({ text: decode(snippet.slice(cursor)), highlighted: false });
  return segments;
}

export function HighlightedSnippet({ snippet }: { snippet: string }) {
  return <>{parseSnippet(snippet).map(({ text, highlighted }, index) =>
    highlighted ? <mark key={index} className="rounded-sm bg-accent/18 px-0.5 font-semibold text-foreground">{text}</mark> : text,
  )}</>;
}
