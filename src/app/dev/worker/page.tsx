import { notFound } from "next/navigation";
import WorkerSmoke from "./worker-smoke";

export const dynamic = "force-dynamic";

export default function WorkerSmokePage() {
  if (process.env.STEPFOLD_WORKER_SMOKE !== "1") notFound();
  return <WorkerSmoke />;
}
