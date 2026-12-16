/** Native image sizes shared by generation and editing. */
export const OPENAI_IMAGE_SIZES: Readonly<Record<string, string>> = {
    auto: "auto", "1:1": "1024x1024", "3:2": "1536x1024", "2:3": "1024x1536",
    "4:5": "1024x1280", "5:4": "1280x1024", "9:16": "864x1536", "16:9": "1536x864",
};
export const OPENAI_EDIT_MODELS = [
    { id: "gpt-image-2.6-sunburst", label: "GPT Image 2.6 Sunburst" },
    { id: "gpt-image-2.6-flare", label: "GPT Image 2.6 Flare" },
    { id: "gpt-image-2.5-sunburst", label: "GPT Image 2.5 Sunburst" },
    { id: "gpt-image-2.5-flare", label: "GPT Image 2.5 Flare" },
] as const;

export const DEFAULT_OPENAI_EDIT_MODEL = "gpt-image-2.5-sunburst";

export function isOpenAIEditModel(value: string): value is (typeof OPENAI_EDIT_MODELS)[number]["id"] {
    return OPENAI_EDIT_MODELS.some((model) => model.id === value);
}
