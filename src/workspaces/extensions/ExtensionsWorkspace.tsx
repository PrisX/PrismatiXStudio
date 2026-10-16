import {Construction} from "lucide-react";
import {EmptyState, Panel} from "@/components/studio/primitives";

export default function ExtensionsWorkspace() {
  return (
    <Panel className="flex-1">
      <EmptyState icon={Construction} title="ExtensionsWorkspace" description="This workspace is being built." />
    </Panel>
  );
}
