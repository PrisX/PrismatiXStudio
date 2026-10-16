import {Construction} from "lucide-react";
import {EmptyState, Panel} from "@/components/studio/primitives";

export default function StoryWorkspace() {
  return (
    <Panel className="flex-1">
      <EmptyState icon={Construction} title="StoryWorkspace" description="This workspace is being built." />
    </Panel>
  );
}
