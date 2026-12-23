-- ============================================================================
-- Skip Client Open App — Activate Skip Admin Access tab
--
-- Part of Skip-Client-Open-App#80 (#63 / #66).
--
-- Flips the Access navigation item (`SkipAdminAccessResource`) in the Skip
-- Admin application's `DefaultNavItems` from `"Status":"Pending"` to
-- `"Status":"Active"` now that `SkipAdminAccessResourceComponent` ships in
-- `@askskip/ng-client`.
--
-- Literal GUIDs only (no DECLARE variables) so `npm run mj:migrate:convert`
-- generates a 0-gap PostgreSQL twin cleanly.
-- ============================================================================

UPDATE [${mjSchema}].[Application]
SET [DefaultNavItems] = REPLACE(
    [DefaultNavItems],
    N'"DriverClass":"SkipAdminAccessResource","Status":"Pending"',
    N'"DriverClass":"SkipAdminAccessResource","Status":"Active"'
)
WHERE [ID] = 'B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20'
  AND [DefaultNavItems] LIKE N'%"DriverClass":"SkipAdminAccessResource","Status":"Pending"%';
GO
