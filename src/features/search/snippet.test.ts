import { render } from "@testing-library/react";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { HighlightedSnippet, parseSnippet } from "./snippet";

describe("FTS snippets", () => {
  it("parses separate highlights, plain text, and empty snippets", () => {
    expect(parseSnippet("A <mark>citation</mark> and <mark>another</mark>.")).toEqual([
      { text: "A ", highlighted: false },
      { text: "citation", highlighted: true },
      { text: " and ", highlighted: false },
      { text: "another", highlighted: true },
      { text: ".", highlighted: false },
    ]);
    expect(parseSnippet("Missing <mark>end")).toEqual([{ text: "Missing <mark>end", highlighted: false }]);
    expect(parseSnippet("")).toEqual([]);
  });

  it("decodes supported HTML entities once, including inside marks", () => {
    expect(parseSnippet("&lt;x&gt; <mark>&quot;M&amp;A&#39;s&#x27;&quot;</mark> &amp;lt;")).toEqual([
      { text: "<x> ", highlighted: false },
      { text: `"M&A's'"`, highlighted: true },
      { text: " &lt;", highlighted: false },
    ]);
  });

  it("renders literal markup as text and only creates marks for the FTS markers", () => {
    const attack = '<img src=x onerror="alert(1)">';
    const { container } = render(createElement(HighlightedSnippet, {
      snippet: `${attack}<mark>&lt;script&gt;alert(2)&lt;/script&gt;</mark><mark onclick="alert(3)">x</mark>`,
    }));
    expect(container.querySelector("img,script,[onclick],[onerror]")).toBeNull();
    expect(container.querySelectorAll("mark")).toHaveLength(1);
    expect(container.querySelector("mark")?.textContent).toBe("<script>alert(2)</script>");
    expect(container.textContent).toContain(attack);
    expect(container.textContent).toContain('<mark onclick="alert(3)">x</mark>');
  });
});
