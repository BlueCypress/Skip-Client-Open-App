/**
 * @askskip/ng-client — Skip Client Open App Angular UI package (#64).
 *
 * Package architecture decision (#64):
 * Single Angular client package with cleanly separated feature directories and subpath exports:
 *   - `shared/` — constants, role guards, and shared UI primitives
 *   - `admin/`  — Skip Admin MJ Application (`@askskip/ng-client/admin`)
 *   - `chat/`   — reserved for the planned enterprise Skip Chat app (`@askskip/ng-client/chat`)
 *
 * Keeping one client package registered under `mj-app.json` (`packages.client`) matches
 * MJ Explorer's single-entry dynamic package loader while keeping `admin` and `chat` decoupled
 * enough to split into separate packages later if needed.
 */
export * from './shared/skip-client-ui.constants.js';
export * from './admin/index.js';
