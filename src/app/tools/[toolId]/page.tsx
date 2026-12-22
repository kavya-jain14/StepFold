import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createBrowserToolRegistry } from "../../../tools/registry";
import { standaloneWorkflow, toolCatalog } from "../../../features/tools/catalog";
import { ToolRunner } from "./tool-runner";

const registry = createBrowserToolRegistry();
export const dynamicParams = false;
export function generateStaticParams() { return toolCatalog(registry).map(({ id }) => ({ toolId: id })); }
function lookup(id: string) { return registry.list().find(({ metadata }) => metadata.id === id) ?? notFound(); }
export async function generateMetadata({ params }: { params: Promise<{ toolId: string }> }): Promise<Metadata> {
  const { metadata } = lookup((await params).toolId);
  return { title: `${metadata.name} — STEPFOLD`, description: metadata.description };
}
export default async function ToolPage({ params }: { params: Promise<{ toolId: string }> }) {
  const tool = lookup((await params).toolId);
  return <main>
    <Link href="/tools">All tools</Link>
    <h1>{tool.metadata.name}</h1><p>{tool.metadata.description}</p>
    <p>Files stay in this browser. Temporary controls are provided for development verification.</p>
    <p>Input categories: {tool.metadata.accepts === "*" ? "any file category" : tool.metadata.accepts.join(", ")}.
      {" "}Output: {tool.metadata.produces === "preserve" ? "original categories" : tool.metadata.produces.join(", ")}.</p>
    <ToolRunner initialWorkflow={standaloneWorkflow(registry, tool.metadata.id)} />
  </main>;
}
