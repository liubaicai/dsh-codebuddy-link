import { isCodeBuddyEffort } from "./config.js";
export function modelEfforts(catalog, model) {
    if (model === 'default' || !Object.hasOwn(catalog, model))
        return [];
    return catalog[model].supportedEfforts.filter((id) => isCodeBuddyEffort(id) && id !== 'auto' && id !== 'ultracode');
}
/** An explicit auto uses the CLI default; omission inherits the plugin default. */
export function resolveEffort(value, fallback) {
    const selected = value === undefined ? fallback : value;
    if (selected === 'auto')
        return undefined;
    if (!isCodeBuddyEffort(selected))
        throw new Error('Unsupported reasoning effort');
    return selected;
}
/** A stale saved preference falls back to auto. Explicit overrides must be supported. */
export function resolveModelEffort(config, model, value, fallback = config.reasoningEffort) {
    const selected = resolveEffort(value, fallback);
    if (!selected)
        return undefined;
    const levels = modelEfforts(config.modelReasoning, model);
    const match = levels.find(id => id === selected);
    if (match)
        return match;
    if (value !== undefined)
        throw new Error(`Unsupported reasoning effort for this model. Available: ${['auto', ...levels].join(', ')}`);
    return undefined;
}
//# sourceMappingURL=effort.js.map