import type { Metadata } from "next";
import Link from "next/link";
import { createBrowserToolRegistry } from "../../tools/registry";
import { toolCatalog } from "../../features/tools/catalog";
import { CatalogSearch } from "./catalog-search";
export const metadata: Metadata = { title: "Local file tools — STEPFOLD", description: "Find implemented image, basic PDF, rename and ZIP tools that process files locally in your browser." };
export default function ToolsPage() {
  return <main><h1>Tools</h1>
    <p><Link href="/">Build a multi-tool workflow</Link></p>
    <p>Run a single tool here, or combine tools in the workflow editor. Files are processed locally in your browser.</p>
    <CatalogSearch tools={toolCatalog(createBrowserToolRegistry())} />
  </main>;
}
