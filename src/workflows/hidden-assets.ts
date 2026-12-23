import { isOpenUncensored, OPEN_UNCENSORED } from "@/lib/media-folder";
import type { Asset, NodeRun, WorkflowRun } from "./types";
import { angleKey } from "./sales-angles";

function nodeAssets(node: NodeRun): string[] {
    return [...(node.value?.assetIds ?? []), ...Object.values(node.angles ?? {}).flatMap(nodeAssets), ...Object.values(node.formats ?? {}).flatMap(nodeAssets)];
}

export function hiddenWorkflowAssetIds(runs: WorkflowRun[], assets: Asset[] = []): Set<string> {
    const hidden = new Set(assets.filter(asset => asset.provider === OPEN_UNCENSORED).map(asset => asset.id));
    for (const run of runs) for (const [nodeId, output] of Object.entries(run.nodes)) {
        const capability = run.capabilities[nodeId];
        if (isOpenUncensored(capability?.provider, capability?.id)) {
            for (const id of nodeAssets(output)) hidden.add(id);
        }
        for (const [angleId, angle] of Object.entries(output.angles ?? {})) {
            const cap = run.capabilities[angleKey(nodeId, angleId)];
            if (isOpenUncensored(cap?.provider, cap?.id)) for (const id of nodeAssets(angle)) hidden.add(id);
        }
    }
    return hidden;
}
