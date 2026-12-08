import type { NodeRun, WorkflowRun } from "./types";
import { angleKey } from "./sales-angles";

function nodeAssets(node: NodeRun): string[] {
    return [...(node.value?.assetIds ?? []), ...Object.values(node.angles ?? {}).flatMap(nodeAssets), ...Object.values(node.formats ?? {}).flatMap(nodeAssets)];
}

export function hiddenWorkflowAssetIds(runs: WorkflowRun[]): Set<string> {
    const hidden = new Set<string>();
    for (const run of runs) for (const [nodeId, output] of Object.entries(run.nodes)) {
        if (run.capabilities[nodeId]?.provider === "openuncensored" || run.capabilities[nodeId]?.id.startsWith("openuncensored:")) {
            for (const id of nodeAssets(output)) hidden.add(id);
        }
        for (const [angleId, angle] of Object.entries(output.angles ?? {})) {
            const cap = run.capabilities[angleKey(nodeId, angleId)];
            if (cap?.provider === "openuncensored" || cap?.id.startsWith("openuncensored:")) for (const id of nodeAssets(angle)) hidden.add(id);
        }
    }
    return hidden;
}
