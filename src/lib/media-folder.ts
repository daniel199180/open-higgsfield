// Virtual folder: the original company, file paths and task IDs stay intact.
export const OPEN_UNCENSORED = "openuncensored";
export const OPEN_UNCENSORED_LABEL = "Open Uncensored";

export function isOpenUncensored(provider?: string, modelId?: string): boolean {
    return provider === OPEN_UNCENSORED || !!modelId?.startsWith(OPEN_UNCENSORED + ":");
}

export function isOpenUncensoredTask(task?: { provider_id?: string; model_id: string }): boolean {
    return isOpenUncensored(task?.provider_id, task?.model_id);
}

export function inMediaFolder(special: boolean, folder?: string | null): boolean {
    return special === (folder === OPEN_UNCENSORED);
}
