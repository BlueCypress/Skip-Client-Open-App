import { describe, it, expect } from 'vitest';
import {
    BuildAIConfigViewState,
    CanRevokeAPIKeyItem,
    CanToggleMemberAdminRole,
    DescribeMemberSource,
    FilterAddableLocalAdmins,
    FilterAllowedGrantableScopes,
    ValidateVendorCredentialDraft,
} from '../../src/public-api.js';

describe('Skip Admin organization management page logic (#63)', () => {
    it('tracks AI configuration selection and pending state cleanly', () => {
        const state = BuildAIConfigViewState(
            {
                AvailableConfigurations: [
                    { ID: 'c1', Name: 'Default', Description: null, Status: 'Active', MinimumPlanLevel: 0, IsCurrentlyAvailable: true },
                    { ID: 'c2', Name: 'Fast', Description: null, Status: 'Active', MinimumPlanLevel: 0, IsCurrentlyAvailable: true },
                ],
                ActiveConfigurationID: 'c1',
                UpdatedAt: '2026-12-29T00:00:00Z',
                Readiness: null,
            },
            'c2',
        );
        expect(state.HasPendingChange).toBe(true);
        expect(state.SelectedConfigurationID).toBe('c2');
    });

    it('validates write-only vendor credential drafts', () => {
        const vendor = {
            VendorName: 'Anthropic',
            CredentialUseID: 'u1',
            CredentialTypeName: 'API Key',
            Fields: [{ Name: 'apiKey', Label: 'API Key', IsSecret: true, Required: true }],
            IsConfigured: false,
            OrgCredentialID: null,
            Description: null,
            UpdatedAt: null,
            LastUsedAt: null,
            ExpiresAt: null,
        };
        expect(ValidateVendorCredentialDraft(vendor, { VendorName: 'Anthropic', Values: { apiKey: '' }, Description: '' })).toContain(
            'API Key is required',
        );
        expect(
            ValidateVendorCredentialDraft(vendor, { VendorName: 'Anthropic', Values: { apiKey: 'sk-ant-123' }, Description: '' }),
        ).toBeNull();
    });

    it('caps grantable scopes to caller scopes and prevents revoking the active server key', () => {
        const scopes = [
            { ID: '1', ScopePath: 'skip:agent:run', DisplayName: 'Run Skip', Description: null, AccessLevel: 'Execute' },
            { ID: '2', ScopePath: 'skip:eval:run', DisplayName: 'Run Evals', Description: null, AccessLevel: 'Execute' },
        ];
        expect(FilterAllowedGrantableScopes(scopes, ['skip:agent:run']).map(s => s.ScopePath)).toEqual(['skip:agent:run']);
        expect(
            CanRevokeAPIKeyItem({
                APIKeyID: 'k1',
                Label: 'Server',
                Description: null,
                Status: 'Active',
                CreatedAt: '2026-12-29T00:00:00Z',
                LastUsedAt: null,
                ExpiresAt: null,
                ScopePaths: [],
                IsCurrentKey: true,
            }),
        ).toBe(false);
    });

    it('locks Owner and portal-added members while allowing client member admin toggles', () => {
        const portalAdmin = {
            PersonID: 'p1',
            Email: 'consultant@partner.com',
            Name: 'Consultant',
            Role: 'Admin' as const,
            ManagedBy: 'Portal' as const,
            LastSeenAt: null,
            AddedAt: '2026-12-29T00:00:00Z',
            LocalMJUserID: 'u1',
            LocalIsActive: true,
            LocalIsSkipAdministrator: false,
        };
        const clientMember = {
            ...portalAdmin,
            PersonID: 'p2',
            Email: 'alice@acme.org',
            Role: 'Member' as const,
            ManagedBy: 'Client' as const,
        };
        expect(DescribeMemberSource(portalAdmin)).toBe('Added in the Skip portal');
        expect(CanToggleMemberAdminRole(portalAdmin)).toBe(false);
        expect(DescribeMemberSource(clientMember)).toBe('Managed by Skip Client');
        expect(CanToggleMemberAdminRole(clientMember)).toBe(true);
        expect(
            FilterAddableLocalAdmins([
                { UserID: 'u1', Email: 'a@acme.org', Name: 'A', IsActive: true, IsSkipAdministrator: false },
                { UserID: 'u2', Email: 'b@acme.org', Name: 'B', IsActive: true, IsSkipAdministrator: true },
                { UserID: 'u3', Email: 'c@acme.org', Name: 'C', IsActive: false, IsSkipAdministrator: false },
            ]).map(u => u.UserID),
        ).toEqual(['u1']);
    });
});
