import { notFound } from "next/navigation";
import PipelineSmoke from "./pipeline-smoke";

export const dynamic = "force-dynamic";

export default function PipelinePage() {
  if (process.env.STEPFOLD_PIPELINE_SMOKE !== "1") notFound();
  return <PipelineSmoke />;
}
