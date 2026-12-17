# Skip Admin Setup & Bootstrapping

The **Skip Admin** application lets authorized administrators configure Skip AI data access, role permissions, exposed query categories, and client settings without editing `skip.config.cjs` or restarting MJAPI.

## Bootstrapping the First Skip Administrator

The **`Skip Administrator`** role is **never assigned automatically at install time**.

1. Sign in to MemberJunction Explorer as a user with permission to manage users and roles (e.g., an MJ Administrator).
2. Open **Admin → Users** and select the user who should administer Skip.
3. Add the **`Skip Administrator`** role to their **User Roles** (it is a supplementary role, held alongside their normal MJ roles such as `UI`).
4. Because Skip Admin sets `DefaultForNewUser = 0`, existing users do not receive a `UserApplication` row automatically. On next sign-in or metadata refresh, add **Skip Admin** from the MJ Explorer app switcher or navigate directly to `/app/skip-admin`.

## Minimum Grants & Security Model

| Surface | `Skip Administrator` Grant | Other Roles (`UI`, `Developer`, `Integration`) |
| :--- | :--- | :--- |
| `skip_client.*` entities | Full CRUD (`CanCreate`, `CanRead`, `CanUpdate`, `CanDelete`) | **None** (`PermissionDefaults` grants only Skip Administrator and Skip Service read) |
| **Skip Admin** MJ Application | `CanAccess = 1`, `CanAdmin = 0` | **None** (`DefaultForNewUser = 0`) |
| MJ core tables (`MJ: Queries`, `MJ: Query Permissions`, `MJ: Query SQLs`, `MJ: AI Agents`, `MJ: Roles`, `MJ: AI Agent Permissions`) | None granted by this role — pages rely on the user's existing MJ roles | Unchanged |
| Using Skip chat | Not implied (controlled by agent role permissions) | Controlled by agent role permissions |

### MJ Core Entity Permissions Needed by Individual Pages

Because `Skip Administrator` intentionally restricts its own grants to `skip_client.*` tables (avoiding broad write grants on core MJ tables), pair it with an appropriate MJ role for the pages that manage MJ core records:

- **Data Access** and **Settings**: work with `Skip Administrator` alone (`skip_client.*` tables only).
- **Access**: requires `Read` on `MJ: AI Agents`, `MJ: Roles`, and `MJ: AI Agent Permissions` to view (e.g., `UI`), plus `Create`, `Update`, and `Delete` on `MJ: AI Agent Permissions` to edit (e.g., `Developer`). Without write permissions the page opens in read-only mode.
- **Queries**:
  - *Category Exposure* works with `Skip Administrator` alone (`skip_client.ExposedQueryCategory`).
  - *Exposed Queries* and *Skip/\* Review Queue* require `Read` on `MJ: Queries` to browse; `Create` on `MJ: Queries`, `MJ: Query Permissions`, and `MJ: Query SQLs` to promote (copy) queries; `Delete` on `MJ: Queries` to delete; and `Update` on `MJ: Queries` plus an MJ `Owner` account to approve immediately.

Server-side code (`@askskip/server`) reads `skip_client.*` tables as the **Skip service account** (`skip-service@skip.internal`, Skip Service role) with a short-TTL cache, so non-admin users never need direct read permissions on `skip_client` tables.

## Client Package Architecture (`@askskip/ng-client`)

This Open App uses a **single Angular client package (`@askskip/ng-client`)** registered under `mj-app.json` (`packages.client`) with decoupled feature directories and subpath exports:

- `src/shared/` — shared constants, role checks, and UI primitives
- `src/admin/` (`@askskip/ng-client/admin`) — the **Skip Admin** application (`Data Access`, `Access`, `Queries`, `Settings`)
- `src/chat/` (`@askskip/ng-client/chat`, reserved) — future enterprise Skip Chat app built on MJ Chat

Keeping one package with clean subpath exports matches MJ Explorer's dynamic client package loader while allowing `admin` and `chat` to evolve independently (or split into separate packages later if needed).
