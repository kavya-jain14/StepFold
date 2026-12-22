import type { Metadata } from "next";
import { createBrowserToolRegistry } from "../../tools/registry";
import { toolCatalog } from "../../features/tools/catalog";
import { CatalogSearch } from "./catalog-search";
export const metadata: Metadata = { title: "Local file tools — STEPFOLD", description: "Find implemented image, basic PDF, rename and ZIP tools that process files locally in your browser." };
export default function ToolsPage() {
  return <main><h1>Tools</h1>
    <p>Development interface for functional testing. Files are processed locally in your browser.</p>
    <CatalogSearch tools={toolCatalog(createBrowserToolRegistry())} />
  </main>;
}
