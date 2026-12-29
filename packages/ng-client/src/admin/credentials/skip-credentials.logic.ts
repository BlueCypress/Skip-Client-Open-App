import type { SkipAdminVendorCredentialItem } from '@askskip/core-entities';

export interface VendorCredentialDraft {
    readonly VendorName: string;
    readonly Values: Record<string, string>;
    readonly Description: string;
}

export function ValidateVendorCredentialDraft(
    vendor: SkipAdminVendorCredentialItem,
    draft: VendorCredentialDraft,
): string | null {
    for (const field of vendor.Fields) {
        const value = (draft.Values[field.Name] ?? '').trim();
        if (field.Required && !vendor.IsConfigured && !value) {
            return `${field.Label} is required to configure ${vendor.VendorName}.`;
        }
    }
    const hasAnyValue = Object.values(draft.Values).some(v => v.trim().length > 0);
    const descriptionChanged = draft.Description.trim() !== (vendor.Description ?? '').trim();
    if (!hasAnyValue && !descriptionChanged) {
        return 'Enter a new secret value or update the description before saving.';
    }
    return null;
}
