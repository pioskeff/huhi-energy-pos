import { WorkspaceHeader } from "@/components/workspace-header";

export function WorkerHeader({ name, active }: { name: string; active: string }) {
  return <WorkspaceHeader name={name} active={active} owner={false} />;
}
