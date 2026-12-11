interface Props {
    label: string;
    options: [string, string][];
    selected: readonly string[];
    onSelect: (value: string) => void;
    disabled?: boolean;
    note?: string;
}

export function ControlChoices({ label, options, selected, onSelect, disabled, note }: Props) {
    return <fieldset disabled={disabled} className="min-w-0 w-full space-y-2">
        <legend className="text-xs font-medium text-white/75">{label}</legend>
        <div className="flex flex-wrap gap-1.5">
            {options.map(([value, text]) => <button key={value} type="button" aria-pressed={selected.includes(value)}
                onClick={() => onSelect(value)}
                className="min-h-8 max-w-full break-words rounded-lg border border-white/15 px-2.5 py-1 text-xs text-white/75 hover:bg-white/10 aria-pressed:border-red-400/60 aria-pressed:bg-red-500/15 aria-pressed:text-red-200 disabled:opacity-50">
                {text}
            </button>)}
        </div>
        {note && <p className="text-xs text-white/55">{note}</p>}
    </fieldset>;
}
