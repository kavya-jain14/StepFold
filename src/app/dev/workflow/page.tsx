import { notFound } from "next/navigation";
import WorkflowEditor from "../../../components/functional/workflow-editor";

export const dynamic = "force-dynamic";

export default function WorkflowPage() {
  if (process.env.STEPFOLD_WORKFLOW_SMOKE !== "1") notFound();
  return <WorkflowEditor customizeInitiallyOpen />;
}
