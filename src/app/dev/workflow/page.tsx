import { notFound } from "next/navigation";
import WorkflowSmoke from "./workflow-smoke";

export const dynamic = "force-dynamic";

export default function WorkflowPage() {
  if (process.env.STEPFOLD_WORKFLOW_SMOKE !== "1") notFound();
  return <WorkflowSmoke />;
}
