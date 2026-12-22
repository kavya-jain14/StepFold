import { validateReusableWorkflow } from "../workflow-library/serialization";
import type { ToolRegistry, WorkflowDefinition } from "../../core";

export interface WorkflowTemplate { readonly id: string; readonly name: string; readonly description: string; readonly workflow: WorkflowDefinition }
const specifications = [
  { id: "web-images", name: "Web images ZIP", description: "Fit images within 800 × 800, convert to WebP and collect them in one ZIP.", tools: ["image-resize", "image-convert", "create-zip"] },
  { id: "image-document", name: "Images to PDF ZIP", description: "Make one A4 PDF from your images and package it in a ZIP.", tools: ["images-to-pdf", "create-zip"] },
  { id: "pdf-pages", name: "PDF pages ZIP", description: "Split basic PDFs into individual pages and collect them in a ZIP (up to 50 outputs).", tools: ["pdf-split", "create-zip"] },
  { id: "numbered-files", name: "Numbered files ZIP", description: "Add a sequence number to filenames, keeping extensions, and export one ZIP.", tools: ["file-rename", "create-zip"] },
] as const;

/** Trusted, declarative recipes. Every call returns fresh validated JSON, never user code. */
export function getWorkflowTemplates(registry: ToolRegistry): readonly WorkflowTemplate[] {
  return specifications.map(({ id, name, description, tools }) => ({ id, name, description,
    workflow: validateReusableWorkflow({ version: 1, name, steps: tools.map((toolId, i) => ({ id: `step-${i + 1}`, toolId, config: registry.get(toolId).createDefaultConfig() })) }, registry),
  }));
}
