-- ============================================================================
-- Skip Client Open App — Activate Skip Admin Queries tab
--
-- Part of Skip-Client-Open-App#80 (#63 / #68).
--
-- Flips the Queries navigation item (`SkipAdminQueriesResource`) in the Skip
-- Admin application's `DefaultNavItems` from `"Status":"Pending"` to
-- `"Status":"Active"` now that `SkipAdminQueriesResourceComponent` ships in
-- `@askskip/ng-client`.
--
-- Literal GUIDs only (no DECLARE variables) so `npm run mj:migrate:convert`
-- generates a 0-gap PostgreSQL twin cleanly.
-- ============================================================================

UPDATE [${mjSchema}].[Application]
SET [DefaultNavItems] = REPLACE(
    [DefaultNavItems],
    N'"DriverClass":"SkipAdminQueriesResource","Status":"Pending"',
    N'"DriverClass":"SkipAdminQueriesResource","Status":"Active"'
)
WHERE [ID] = 'B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20'
  AND [DefaultNavItems] LIKE N'%"DriverClass":"SkipAdminQueriesResource","Status":"Pending"%';
GO
