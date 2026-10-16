import {Construction} from "lucide-react";
import {EmptyState, Panel} from "@/components/studio/primitives";

export default function MotionWorkspace() {
  return (
    <Panel className="flex-1">
      <EmptyState icon={Construction} title="MotionWorkspace" description="This workspace is being built." />
    </Panel>
  );
}
