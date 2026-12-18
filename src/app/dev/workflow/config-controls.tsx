"use client";

import { z } from "zod";
import type { JsonValue, RegisteredTool } from "../../../core";

/** Development-only generic controls derived from the registered validation schema. */
export function ConfigControls({ tool, config, disabled, onChange }: {
  tool: RegisteredTool;
  config: JsonValue;
  disabled: boolean;
  onChange: (value: JsonValue) => void;
}) {
  const schema = z.toJSONSchema(tool.schema, { io: "input", unrepresentable: "any" });
  const values = config && typeof config === "object" && !Array.isArray(config) ? config : {};
  const properties = schema.properties ?? {};
  const change = (key: string, value: JsonValue) => onChange({ ...values, [key]: value });

  return <fieldset disabled={disabled}>
    <legend>Configuration</legend>
    {Object.entries(properties).map(([key, raw]) => {
      if (typeof raw === "boolean") return null;
      const field = raw;
      const label = typeof field.description === "string" ? field.description : key;
      const value = values[key];
      if (field.type === "boolean") {
        return <p key={key}><label><input type="checkbox" checked={value === true} onChange={(event) => change(key, event.target.checked)} /> {label}</label></p>;
      }
      if (field.type === "number" || field.type === "integer") {
        return <p key={key}><label>{label} <input
          type="number" value={typeof value === "number" ? value : ""}
          min={field.minimum} max={field.maximum} step={field.type === "integer" ? 1 : "any"}
          onChange={(event) => change(key, event.target.value === "" ? null : Number(event.target.value))}
        /></label></p>;
      }
      if (field.type === "string" && Array.isArray(field.enum) && field.enum.every((option) => typeof option === "string")) {
        return <p key={key}><label>{label} <select value={typeof value === "string" ? value : ""} onChange={(event) => change(key, event.target.value)}>
          <option value="" disabled>Select</option>
          {field.enum.map((option) => <option value={option} key={option}>{option}</option>)}
        </select></label></p>;
      }
      if (field.type === "string") {
        return <p key={key}><label>{label} <input value={typeof value === "string" ? value : ""} maxLength={field.maxLength} onChange={(event) => change(key, event.target.value)} /></label></p>;
      }
      return <p key={key}>{label}: use the session configuration API for this field.</p>;
    })}
  </fieldset>;
}
