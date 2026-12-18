import { z } from "zod";
import { ARTIFACT_KINDS, type Artifact, type ArtifactDraft, type ArtifactKind } from "./artifacts";
import { WorkflowError } from "./errors";

export type JsonValue = z.infer<ReturnType<typeof z.json>>;

export const TOOL_ID = /^[a-z][a-z0-9-]{0,63}$/;

export interface ToolMetadata {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly accepts: "*" | readonly ArtifactKind[];
  readonly produces: "preserve" | readonly ArtifactKind[];
}

export interface ToolContext {
  readonly signal: AbortSignal;
  /** Only current step input IDs may be read. */
  read(id: string): Blob;
  /** Fraction in [0, 1]. Invalid updates are ignored. */
  reportProgress(fraction: number): void;
}

export interface ToolDefinition<Config> extends ToolMetadata {
  readonly schema: z.ZodType<Config>;
  /** Valid initial configuration for editors. Optional for non-editor adapters. */
  readonly defaultConfig?: JsonValue;
  execute(inputs: readonly Artifact[], config: Config, context: ToolContext): Promise<readonly ArtifactDraft[]>;
}

export interface PreparedTool {
  readonly metadata: ToolMetadata;
  execute(inputs: readonly Artifact[], context: ToolContext): Promise<readonly ArtifactDraft[]>;
}

export interface RegisteredTool {
  readonly metadata: ToolMetadata;
  readonly schema: z.ZodType<unknown>;
  createDefaultConfig(): JsonValue;
  prepare(config: unknown): PreparedTool;
}

const KINDS = new Set<ArtifactKind>(ARTIFACT_KINDS);

function validateKinds(values: readonly ArtifactKind[]): void {
  if (values.length === 0 || new Set(values).size !== values.length || values.some((value) => !KINDS.has(value))) {
    throw new TypeError("Tool types must be nonempty, unique and supported.");
  }
}

/** Schema/execute types are paired in a closure; heterogeneous storage needs no any. */
export class ToolRegistry {
  private readonly byId = new Map<string, RegisteredTool>();

  register<Config>(definition: ToolDefinition<Config>): void {
    if (!TOOL_ID.test(definition.id) || !definition.name.trim() || !definition.description.trim()) {
      throw new TypeError("Invalid tool metadata.");
    }
    if (this.byId.has(definition.id)) throw new TypeError(`Duplicate tool ID: ${definition.id}`);
    if (definition.accepts !== "*") validateKinds(definition.accepts);
    if (definition.produces !== "preserve") validateKinds(definition.produces);
    const metadata: ToolMetadata = Object.freeze({
      id: definition.id, name: definition.name, description: definition.description,
      accepts: definition.accepts === "*" ? "*" : Object.freeze([...definition.accepts]),
      produces: definition.produces === "preserve" ? "preserve" : Object.freeze([...definition.produces]),
    });
    const { schema, execute } = definition;
    // Capture a private JSON snapshot so consumer mutations cannot change editor defaults.
    let initialConfig: JsonValue | undefined;
    if (definition.defaultConfig !== undefined) {
      const raw = z.json().parse(definition.defaultConfig);
      const parsed = schema.safeParse(raw);
      if (!parsed.success) throw new TypeError(`Invalid default configuration for ${metadata.id}.`);
      initialConfig = raw;
    }
    this.byId.set(metadata.id, Object.freeze({
      metadata,
      schema,
      createDefaultConfig(): JsonValue {
        if (initialConfig !== undefined) return structuredClone(initialConfig);
        const parsed = schema.safeParse({});
        if (!parsed.success) throw new WorkflowError("INVALID_CONFIG", `No initial configuration for ${metadata.name}.`);
        // Defaults are schema INPUT, not transformed output: preparation may transform it later.
        return {};
      },
      prepare(raw: unknown): PreparedTool {
        const parsed = schema.safeParse(raw);
        if (!parsed.success) {
          const detail = parsed.error.issues.map((issue) => `${issue.path.join(".") || "config"}: ${issue.message}`).join("; ");
          throw new WorkflowError("INVALID_CONFIG", `Invalid configuration for ${metadata.name}: ${detail}`);
        }
        return { metadata, execute: (inputs, context) => execute(inputs, parsed.data, context) };
      },
    }));
  }

  get(id: string): RegisteredTool {
    const tool = this.byId.get(id);
    if (!tool) throw new WorkflowError("UNKNOWN_TOOL", `Unknown or unavailable tool: ${id}`);
    return tool;
  }

  list(): readonly RegisteredTool[] { return [...this.byId.values()]; }
}

/** Empty framework-independent registry. The browser composition root registers concrete tools. */
export function createToolRegistry(): ToolRegistry { return new ToolRegistry(); }
