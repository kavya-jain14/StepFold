"use client";
import { useState } from "react";
import Link from "next/link";
import type { ToolMetadata } from "../../core";
import { searchTools } from "../../features/tools/catalog";
export function CatalogSearch({ tools }: { tools: readonly ToolMetadata[] }) {
  const [query, setQuery] = useState("");
  const results = searchTools(tools, query);
  return <section aria-label="Tool catalog">
    <label>Search tools <input type="search" value={query} maxLength={120} onChange={(event) => setQuery(event.target.value)} /></label>
    <p role="status">{results.length} tools found</p>
    <ul>{results.map((tool) => <li key={tool.id}>
      <Link href={`/tools/${tool.id}`}>{tool.name}</Link><p>{tool.description}</p>
    </li>)}</ul>
    {!results.length && <p>No supported tools match your search.</p>}
  </section>;
}
