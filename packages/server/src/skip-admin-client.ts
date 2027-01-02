/**
 * HTTP client for calling Skip Brain `/admin/v1/*` organization administration endpoints
 * from `@askskip/server` Remote Operations and membership lifecycle hooks.
 *
 * Every request carries:
 *  - `X-API-Key`: the organization's Skip API key (`resolveSkipApiKey`)
 *  - `x-skip-admin-token`: a short-lived ES256 JWT (`iss: 'askskip-admin'`, `aud: apiKeyID`) signed
 *    by this client's P-256 private key (`C4`, `3.10`).
 *
 * Signing public keys are registered exclusively through `POST /callback/v1/register` (`3.1`, `3.2`);
 * if `/admin/v1` responds `428` (`missing_signing_key`), this client runs
 * {@link EnsureSkipCallbackRegistered} and retries once.
 */
import { UserCache } from '@memberjunction/sqlserver-dataprovider';
import type { UserInfo } from '@memberjunction/core';
import { DEFAULT_SKIP_BASE_URL, getSkipConfig, resolveSkipApiKey } from '@askskip/core';
import {
    SKIP_ADMIN_TOKEN_HEADER,
    SkipErrorCode,
    type SkipAdminAIConfigurationResponse,
    type SkipAdminActingUser,
    type SkipAdminChangeKnowledgeNoteStatusRequest,
    type SkipAdminChangeKnowledgeNoteStatusResponse,
    type SkipAdminCreateAPIKeyRequest,
    type SkipAdminCreateAPIKeyResponse,
    type SkipAdminDeactivateMemberResponse,
    type SkipAdminDeleteCredentialRequest,
    type SkipAdminDeleteKnowledgeNoteRequest,
    type SkipAdminDeleteKnowledgeNoteResponse,
    type SkipAdminKnowledgeSnapshotResponse,
    type SkipAdminListAPIKeysResponse,
    type SkipAdminListCredentialsResponse,
    type SkipAdminListMembersResponse,
    type SkipAdminReconcileRequest,
    type SkipAdminReconcileResponse,
    type SkipAdminRevokeAPIKeyRequest,
    type SkipAdminRevokeAPIKeyResponse,
    type SkipAdminSaveKnowledgeNoteRequest,
    type SkipAdminSaveKnowledgeNoteResponse,
    type SkipAdminSetAdministratorResponse,
    type SkipAdminUpdateAIConfigurationRequest,
    type SkipAdminUpsertCredentialRequest,
    type SkipAdminVendorCredentialStatus,
} from '@askskip/types';
import { EnsureSkipCallbackRegistered } from './skip-callback-registration.js';
import { GetRegisteredSkipApiKeyID, MintSkipAdminToken } from './skip-callback-tokens.js';
import { AssertSafeSkipURL } from './skip-url-guard.js';

export class SkipAdminAPIError extends Error {
    public readonly StatusCode: number;
    public readonly Code?: string;
    public readonly Details?: Record<string, unknown>;

    constructor(message: string, statusCode: number, code?: string, details?: Record<string, unknown>) {
        super(message);
        this.name = 'SkipAdminAPIError';
        this.StatusCode = statusCode;
        this.Code = code;
        this.Details = details;
    }
}

export interface SkipAdminRequestOptions {
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    path: string;
    body?: unknown;
    actingUser?: SkipAdminActingUser;
    apiKeyOverride?: string;
    systemUser?: UserInfo;
}

export async function CallSkipAdminAPI<TResponse>(options: SkipAdminRequestOptions): Promise<TResponse> {
    const sysUser = options.systemUser ?? UserCache.Instance.GetSystemUser();
    const apiKey = options.apiKeyOverride ?? await resolveConfiguredApiKey(sysUser);
    if (!apiKey) {
        throw new SkipAdminAPIError(
            'Skip API key is not configured on this MemberJunction server. Configure "Skip API Key" in MJ Credentials or ASK_SKIP_API_KEY.',
            401,
            SkipErrorCode.invalid_api_key,
        );
    }

    const baseUrl = (getSkipConfig().skipURL || DEFAULT_SKIP_BASE_URL).replace(/\/+$/, '');
    AssertSafeSkipURL(baseUrl);

    let apiKeyID = GetRegisteredSkipApiKeyID(apiKey);
    if (!apiKeyID) {
        apiKeyID = await EnsureSkipCallbackRegistered({
            skipURL: baseUrl,
            apiKey,
            systemUser: sysUser,
        });
    }

    try {
        return await sendOnce<TResponse>(options, baseUrl, apiKey, apiKeyID, sysUser);
    } catch (error: unknown) {
        if (error instanceof SkipAdminAPIError && (error.StatusCode === 428 || error.Code === SkipErrorCode.missing_signing_key)) {
            const refreshedApiKeyID = await EnsureSkipCallbackRegistered({
                skipURL: baseUrl,
                apiKey,
                systemUser: sysUser,
                forceRefresh: true,
            });
            return sendOnce<TResponse>(options, baseUrl, apiKey, refreshedApiKeyID, sysUser);
        }
        throw error;
    }
}

async function sendOnce<TResponse>(
    options: SkipAdminRequestOptions,
    baseUrl: string,
    apiKey: string,
    apiKeyID: string,
    sysUser: UserInfo | undefined,
): Promise<TResponse> {
    const normalizedPath = options.path.startsWith('/') ? options.path : `/${options.path}`;
    const url = `${baseUrl}/admin/v1${normalizedPath}`;

    const adminToken = await MintSkipAdminToken({
        actingUser: options.actingUser,
        apiKeyID,
        systemUser: sysUser,
    });

    const headers: Record<string, string> = {
        'X-API-Key': apiKey,
        [SKIP_ADMIN_TOKEN_HEADER]: adminToken,
        Accept: 'application/json',
    };
    if (options.body !== undefined) {
        headers['Content-Type'] = 'application/json';
    }

    const response = await fetch(url, {
        method: options.method,
        headers,
        ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
        signal: AbortSignal.timeout(30_000),
    });

    const rawText = await response.text();
    const parsed = parseJsonSafe(rawText);

    if (!response.ok) {
        const code = typeof parsed?.['code'] === 'string'
            ? parsed['code']
            : typeof parsed?.['error'] === 'string'
                ? parsed['error']
                : undefined;
        if (response.status === 409 && code !== 'self_revoke_forbidden') {
            const msg = typeof parsed?.['message'] === 'string' && parsed['message'].trim()
                ? parsed['message']
                : 'This was changed elsewhere. Reload to see the latest.';
            throw new SkipAdminAPIError(msg, 409, code, parsed ?? undefined);
        }
        const message = typeof parsed?.['message'] === 'string' && parsed['message'].trim()
            ? parsed['message']
            : typeof parsed?.['error'] === 'string' && parsed['error'].trim()
                ? parsed['error']
                : `Skip Admin API returned HTTP ${response.status}${rawText ? `: ${rawText.slice(0, 200)}` : ''}`;
        throw new SkipAdminAPIError(message, response.status, code, parsed ?? undefined);
    }

    return (parsed ?? ({} as Record<string, unknown>)) as TResponse;
}

async function resolveConfiguredApiKey(sysUser: UserInfo | undefined): Promise<string | undefined> {
    const config = getSkipConfig();
    if (config.apiKey?.trim()) return config.apiKey.trim();
    if (sysUser) {
        return resolveSkipApiKey(sysUser);
    }
    return undefined;
}

function parseJsonSafe(raw: string): Record<string, unknown> | null {
    if (!raw.trim()) return null;
    try {
        const val = JSON.parse(raw) as unknown;
        return val && typeof val === 'object' && !Array.isArray(val) ? (val as Record<string, unknown>) : null;
    } catch {
        return null;
    }
}

// ── Typed Endpoint Wrappers ──────────────────────────────────────────────────

export function AdminSetMemberAdministrator(
    email: string,
    isSkipAdministrator: boolean,
    systemUser?: UserInfo,
): Promise<SkipAdminSetAdministratorResponse> {
    return CallSkipAdminAPI({
        method: 'PUT',
        path: `/members/${encodeURIComponent(email)}/administrator`,
        body: { isSkipAdministrator },
        systemUser,
    });
}

export function AdminDeactivateMember(
    email: string,
    systemUser?: UserInfo,
): Promise<SkipAdminDeactivateMemberResponse> {
    return CallSkipAdminAPI({
        method: 'POST',
        path: '/members/deactivate',
        body: { email },
        systemUser,
    });
}

export function AdminReconcileAdministrators(
    body: SkipAdminReconcileRequest,
    systemUser?: UserInfo,
): Promise<SkipAdminReconcileResponse> {
    return CallSkipAdminAPI({
        method: 'POST',
        path: '/members/administrators/reconcile',
        body,
        systemUser,
    });
}

export function AdminListMembers(
    actingUser: SkipAdminActingUser,
    systemUser?: UserInfo,
): Promise<SkipAdminListMembersResponse> {
    return CallSkipAdminAPI({
        method: 'GET',
        path: '/members',
        actingUser,
        systemUser,
    });
}

export function AdminGetAIConfiguration(
    actingUser: SkipAdminActingUser,
    systemUser?: UserInfo,
): Promise<SkipAdminAIConfigurationResponse> {
    return CallSkipAdminAPI({
        method: 'GET',
        path: '/ai-configuration',
        actingUser,
        systemUser,
    });
}

export function AdminUpdateAIConfiguration(
    body: SkipAdminUpdateAIConfigurationRequest,
    systemUser?: UserInfo,
): Promise<SkipAdminAIConfigurationResponse> {
    return CallSkipAdminAPI({
        method: 'PUT',
        path: '/ai-configuration',
        body,
        actingUser: body.actingUser,
        systemUser,
    });
}

export function AdminListCredentials(
    actingUser: SkipAdminActingUser,
    systemUser?: UserInfo,
): Promise<SkipAdminListCredentialsResponse> {
    return CallSkipAdminAPI({
        method: 'GET',
        path: '/credentials',
        actingUser,
        systemUser,
    });
}

export function AdminUpsertCredential(
    vendorName: string,
    body: SkipAdminUpsertCredentialRequest,
    systemUser?: UserInfo,
): Promise<{ vendor: SkipAdminVendorCredentialStatus }> {
    return CallSkipAdminAPI({
        method: 'PUT',
        path: `/credentials/${encodeURIComponent(vendorName)}`,
        body,
        actingUser: body.actingUser,
        systemUser,
    });
}

export function AdminDeleteCredential(
    vendorName: string,
    body: SkipAdminDeleteCredentialRequest,
    systemUser?: UserInfo,
): Promise<{ deleted: boolean }> {
    return CallSkipAdminAPI({
        method: 'DELETE',
        path: `/credentials/${encodeURIComponent(vendorName)}`,
        body,
        actingUser: body.actingUser,
        systemUser,
    });
}

export function AdminListAPIKeys(
    actingUser: SkipAdminActingUser,
    systemUser?: UserInfo,
    apiKeyOverride?: string,
): Promise<SkipAdminListAPIKeysResponse> {
    return CallSkipAdminAPI({
        method: 'GET',
        path: '/api-keys',
        actingUser,
        systemUser,
        apiKeyOverride,
    });
}

export function AdminCreateAPIKey(
    body: SkipAdminCreateAPIKeyRequest,
    systemUser?: UserInfo,
): Promise<SkipAdminCreateAPIKeyResponse> {
    return CallSkipAdminAPI({
        method: 'POST',
        path: '/api-keys',
        body,
        actingUser: body.actingUser,
        systemUser,
    });
}

export function AdminRevokeAPIKey(
    apiKeyID: string,
    body: SkipAdminRevokeAPIKeyRequest,
    systemUser?: UserInfo,
    apiKeyOverride?: string,
): Promise<SkipAdminRevokeAPIKeyResponse> {
    return CallSkipAdminAPI({
        method: 'DELETE',
        path: `/api-keys/${encodeURIComponent(apiKeyID)}`,
        body,
        actingUser: body.actingUser,
        systemUser,
        apiKeyOverride,
    });
}

export function AdminListKnowledgeNotes(
    actingUser: SkipAdminActingUser,
    systemUser?: UserInfo,
): Promise<SkipAdminKnowledgeSnapshotResponse> {
    return CallSkipAdminAPI({
        method: 'GET',
        path: '/knowledge-notes',
        actingUser,
        systemUser,
    });
}

export function AdminCreateKnowledgeNote(
    body: SkipAdminSaveKnowledgeNoteRequest,
    systemUser?: UserInfo,
): Promise<SkipAdminSaveKnowledgeNoteResponse> {
    return CallSkipAdminAPI({
        method: 'POST',
        path: '/knowledge-notes',
        body,
        actingUser: body.actingUser,
        systemUser,
    });
}

export function AdminUpdateKnowledgeNote(
    noteID: string,
    body: SkipAdminSaveKnowledgeNoteRequest,
    systemUser?: UserInfo,
): Promise<SkipAdminSaveKnowledgeNoteResponse> {
    return CallSkipAdminAPI({
        method: 'PUT',
        path: `/knowledge-notes/${encodeURIComponent(noteID)}`,
        body,
        actingUser: body.actingUser,
        systemUser,
    });
}

export function AdminChangeKnowledgeNoteStatus(
    noteID: string,
    body: SkipAdminChangeKnowledgeNoteStatusRequest,
    systemUser?: UserInfo,
): Promise<SkipAdminChangeKnowledgeNoteStatusResponse> {
    return CallSkipAdminAPI({
        method: 'PATCH',
        path: `/knowledge-notes/${encodeURIComponent(noteID)}/status`,
        body,
        actingUser: body.actingUser,
        systemUser,
    });
}

export function AdminDeleteKnowledgeNote(
    noteID: string,
    body: SkipAdminDeleteKnowledgeNoteRequest,
    systemUser?: UserInfo,
): Promise<SkipAdminDeleteKnowledgeNoteResponse> {
    return CallSkipAdminAPI({
        method: 'DELETE',
        path: `/knowledge-notes/${encodeURIComponent(noteID)}`,
        body,
        actingUser: body.actingUser,
        systemUser,
    });
}
