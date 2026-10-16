import {Construction} from "lucide-react";
import {EmptyState, Panel} from "@/components/studio/primitives";

export default function ShipWorkspace() {
  return (
    <Panel className="flex-1">
      <EmptyState icon={Construction} title="ShipWorkspace" description="This workspace is being built." />
    </Panel>
  );
}
