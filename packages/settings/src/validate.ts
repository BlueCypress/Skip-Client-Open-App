import { FindSkipClientSettingDefinition, type SkipClientSettingDefinition } from './definitions.js';

/**
 * Checks one `skip_client.Setting` row before it is saved. Returns what is wrong, or null when the row is fine.
 *
 * Stricter than the parser on purpose: the parser has to cope with whatever is already stored, while a new
 * write should have one spelling. The key must be a known setting written exactly as defined, and the value
 * must be the exact form the Settings page writes. A null value is allowed and means the default.
 */
export function ValidateSkipClientSettingRow(key: string | null | undefined, value: string | null | undefined): string | null {
    const trimmedKey = key?.trim() ?? '';
    const definition = FindSkipClientSettingDefinition(trimmedKey);
    if (!definition) {
        return `"${trimmedKey}" is not a Skip Client setting.`;
    }
    if (key !== definition.Key) {
        return `Setting key "${key}" must be written exactly as "${definition.Key}".`;
    }
    if (value === null || value === undefined) return null;
    return validateValue(definition, value);
}

function validateValue(definition: SkipClientSettingDefinition, value: string): string | null {
    switch (definition.Type) {
        case 'enum':
            return definition.AllowedValues.includes(value)
                ? null
                : `${definition.Key} must be one of: ${definition.AllowedValues.join(', ')}.`;
        case 'boolean':
            return value === 'true' || value === 'false' ? null : `${definition.Key} must be "true" or "false".`;
        case 'number':
            return isIntegerWithin(value, definition.Min, definition.Max)
                ? null
                : `${definition.Key} must be a whole number between ${definition.Min} and ${definition.Max}.`;
    }
}

function isIntegerWithin(value: string, min: number, max: number): boolean {
    if (!/^\d+$/.test(value)) return false;
    const parsed = Number.parseInt(value, 10);
    return parsed >= min && parsed <= max;
}
