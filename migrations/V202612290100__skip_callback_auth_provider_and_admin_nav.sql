-- ============================================================================
-- Skip Client Open App — User-token callback Authentication Provider, Admin tabs,
--                        and Skip Service Account UI-role removal (v1.0.0)
--
-- Part of Skip-Client-Open-App#65 (Callback User Tokens), #63 (Client Admin),
-- and Part 3 security hardening (item 3.8).
--
--   1. Seeds the `Skip Callback` row in `MJ: Authentication Providers`
--      (`DriverClass = 'skip-callback'`, `Issuer = 'askskip-callback'`,
--      `ClientVisible = 0` so it never appears on the browser login screen,
--      and a placeholder HTTPS `JWKSUri` required by MJ 6.2.2 BaseAuthProvider).
--      Callback registration populates `Audience = apiKeyID` at runtime.
--   2. Expands `DefaultNavItems` on the `Skip Admin` application to include the
--      four organization administration tabs: AI Configuration, Credentials,
--      API Keys, and Members.
--   3. Removes MJ's broad `UI` role from the `Skip Service Account`
--      (`0199FC9E-1468-57FC-8A4E-EF1131DA76EB`) now that all data-reading
--      callbacks execute under the requesting user's identity (`3.8`).
--
-- Literal GUIDs only (no DECLARE variables) so `npm run mj:migrate:convert`
-- generates a 0-gap PostgreSQL twin cleanly.
-- ============================================================================

-- ── 1. Skip Callback Authentication Provider (`ClientVisible = 0`) ──────────
IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[AuthenticationProvider] WHERE [ID] = 'A5FEBB36-2D1E-4456-A8A2-E1FE95DD2A48')
BEGIN
    INSERT INTO [${mjSchema}].[AuthenticationProvider] (
        [ID],
        [Name],
        [Description],
        [DriverClass],
        [Issuer],
        [Audience],
        [JWKSUri],
        [Status],
        [IsDefault],
        [ClientVisible],
        [Sequence]
    )
    VALUES (
        'A5FEBB36-2D1E-4456-A8A2-E1FE95DD2A48',
        N'Skip Callback',
        N'Verifies per-request ES256 user callback JWTs minted by the Skip Client Open App.',
        N'skip-callback',
        N'askskip-callback',
        N'unregistered-skip-callback-audience',
        N'https://callback.askskip.invalid/.well-known/jwks.json',
        N'Active',
        0,
        0,
        999
    );
END
GO

-- ── 2. Add AI Configuration, Credentials, API Keys & Members to Skip Admin ──
UPDATE [${mjSchema}].[Application]
SET [DefaultNavItems] = N'[{"Label":"Data Access","Icon":"fa-solid fa-database","ResourceType":"Custom","DriverClass":"SkipAdminDataAccessResource","Status":"Active","isDefault":true},{"Label":"Access","Icon":"fa-solid fa-user-shield","ResourceType":"Custom","DriverClass":"SkipAdminAccessResource","Status":"Active"},{"Label":"Queries","Icon":"fa-solid fa-code","ResourceType":"Custom","DriverClass":"SkipAdminQueriesResource","Status":"Active"},{"Label":"Settings","Icon":"fa-solid fa-gear","ResourceType":"Custom","DriverClass":"SkipAdminSettingsResource","Status":"Active"},{"Label":"AI Configuration","Icon":"fa-solid fa-sliders","ResourceType":"Custom","DriverClass":"SkipAdminAIConfigResource","Status":"Active"},{"Label":"Credentials","Icon":"fa-solid fa-key","ResourceType":"Custom","DriverClass":"SkipAdminCredentialsResource","Status":"Active"},{"Label":"API Keys","Icon":"fa-solid fa-shield-halved","ResourceType":"Custom","DriverClass":"SkipAdminAPIKeysResource","Status":"Active"},{"Label":"Members","Icon":"fa-solid fa-users","ResourceType":"Custom","DriverClass":"SkipAdminMembersResource","Status":"Active"}]'
WHERE [ID] = 'B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20'
  AND [DefaultNavItems] NOT LIKE N'%"DriverClass":"SkipAdminAIConfigResource"%';
GO

-- ── 3. Remove MJ UI role from Skip Service Account (`3.8`) ──────────────────
DELETE FROM [${mjSchema}].[UserRole]
WHERE [ID] = '65BC9077-D7B9-49BE-B610-90CA037217DC'
   OR (
       [UserID] = '0199FC9E-1468-57FC-8A4E-EF1131DA76EB'
       AND [RoleID] IN (SELECT [ID] FROM [${mjSchema}].[Role] WHERE [Name] = N'UI')
   );
GO
