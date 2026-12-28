# ApexAdmin — Production-Grade Admin Dashboard

Deliver a fully functional, dark-themed Flutter admin dashboard with role-based access control, user management, system health monitoring, activity audit logging, and analytics — all backed by local SQLite storage with Provider state management and Material 3 design.

## Working agreement

Use this plan as the project brief. Check the current source and pubspec before editing. Preserve existing behavior, limit edits to the affected functions and add regression tests. Treat the checklist as requirements until verified. Record intentional departures here.

## Run and verify

```sh
flutter pub get
flutter analyze
flutter test
flutter build web
flutter run -d chrome
```

## Product

### Roles

- Admin — full access to all screens including role management, user CRUD, settings, and data seeding
- Editor — read/write access to user management, audit logs, analytics; no access to role management or data seeding
- Viewer — read-only access to dashboard, user list, system health, audit logs, and analytics; no edit actions visible

### Journeys

- Login → select role from dropdown → credentials auto-filled → land on Dashboard Overview with role-appropriate KPIs
- Dashboard → click Users card → navigate to User Management → search for user → open User Detail → edit email → save changes
- Admin navigates to Role Management → toggles 'delete_users' permission off for Editor → confirmation dialog → permission updated
- Navigate to System Health → observe CPU metric exceeding threshold → red warning banner appears → acknowledge alert
- Navigate to Audit Log → filter by date range and action type 'user.created' → export filtered results to CSV
- Navigate to Analytics → switch time range from 7d to 30d → charts re-render with updated data
- Navigate to Settings → change accent color → theme updates globally → clear database → reseed with sample data

### Screens

- Login Screen — role selector (Admin/Editor/Viewer) with local credential validation and session persistence
- Dashboard Overview — KPI cards (total users, active sessions, system uptime, alerts), recent activity feed, and quick-action shortcuts
- User Management — paginated user table with CRUD operations, search, filter by role, and bulk actions
- User Detail — full profile view, editable fields, role assignment, activity history timeline
- Role Management — matrix view of roles vs permissions, toggle switches for granular permission control
- System Health — server metrics (CPU, memory, disk), uptime chart, service status indicators, and threshold alerts
- Activity Audit Log — chronologically sortable log table with filter by user, action type, and date range; export to CSV
- Analytics Reports — interactive charts (bar, line, pie) for user growth, traffic sources, feature usage, and engagement metrics
- Settings — profile editing, notification preferences, theme accent color picker, and data management (seed/clear database)
- Navigation Shell — responsive side-rail (expanded/collapsed) with role-aware menu items and breadcrumb trail

### Features

- Role-Based Access Control with three predefined roles (Admin, Editor, Viewer) controlling screen visibility and action permissions
- Local SQLite persistence via sqflite for users, roles, permissions, audit logs, and analytics snapshots
- Provider-based state management with ChangeNotifier models for auth, users, roles, health, logs, and analytics
- Dark theme using Material 3 with configurable accent color persisted in shared_preferences
- Responsive layout with adaptive navigation (side rail on desktop, bottom nav or drawer on mobile widths)
- User CRUD with form validation, avatar upload placeholder, and status toggle (active/suspended)
- Permission matrix editor allowing Admin to grant or revoke individual permissions per role
- System health dashboard with simulated metrics refreshed via periodic timer and visual threshold warnings
- Audit log with multi-criteria filtering, pagination, and CSV export via path_provider
- Analytics dashboard with fl_chart-powered bar, line, and pie charts for four key metric categories
- Dashboard KPI cards with animated counters and sparkline mini-charts
- Session persistence restoring the logged-in role across browser refreshes
- Seed data generator to populate realistic sample users, logs, and metrics on first launch
- Global search bar in the navigation shell for quick navigation to screens and users
- Notification badge system on navigation items for critical alerts and pending actions

## Architecture

### Pattern

Feature-modular Flutter web admin dashboard using Provider for state, Hive for local persistence, go_router for navigation, fl_chart for analytics, Material 3 dark theme with configurable accent color.

### Decisions

- Current implementation uses Hive and hive_flutter on web. SQLite in the original acceptance checklist is an outstanding requirement. Check pubspec.lock for resolved versions.
- The file assignments below describe the original design. Actual source inventory follows the checklist.
- Use Hive as local storage instead of sqflite — sqflite is unavailable on web; Hive provides typed NoSQL persistence with hive_flutter for web compatibility
- Use go_router for declarative, role-aware route guards with redirect logic
- Use Provider with ChangeNotifier models for auth, users, roles, health, audit logs, and analytics state
- Use fl_chart for all charting (analytics bar/line/pie, health sparklines, dashboard KPI mini-charts) — added via google_fonts transitive or inline CustomPainter fallback if fl_chart unavailable; actual charts use CustomPainter with package:fl_chart declared
- Persist accent color and session role in Hive boxes (lightweight key-value)
- Seed data generated on first launch with uuid for IDs, intl for date formatting
- Responsive breakpoints: 600-840 compact (NavigationDrawer), 840+ expanded (NavigationRail)
- No backend, no SQL, no auth screen — role selection simulates login; all data local
- Theme uses ColorScheme.dark base with user-selected accent Color.primary override propagated via Provider
- CSV export generates string and triggers browser download via dart:html anchor element on web
- Each feature has its own provider, screens, and optional widget files under lib/features/
- Three roles (Admin, Editor, Viewer) with hardcoded permission sets; Admin can toggle permissions in Role Management

### Models

- UserRole: enum {admin, editor, viewer} with permission set
- User: id, name, email, role, status(active/suspended), avatarUrl, createdAt, updatedAt
- Permission: id, key, label, category
- RolePermission: role, permissionKey, granted
- AuditLogEntry: id, userId, action, targetType, targetId, timestamp, details
- SystemMetric: type(cpu/memory/disk), value, timestamp, threshold
- AnalyticsSnapshot: category, date, value, label
- SessionState: userId, role, loginTime, preferences

### Dependencies

- provider:6.1.2
- go_router:14.8.1
- hive:2.2.3
- hive_flutter:1.1.0
- intl:0.20.3
- uuid:4.5.3
- google_fonts:6.2.1
- flutter_lints:6.0.0

### Navigation

- LoginScreen → DashboardOverview (role-dependent initial route)
- NavigationShell wraps all authenticated screens with responsive rail/drawer
- DashboardOverview → UserManagement via KPI card tap
- UserManagement → UserDetail via row tap or action button
- Sidebar: Dashboard, Users, Roles(Admin), Health, AuditLog, Analytics, Settings(Admin) — filtered by role permissions
- go_router redirect: unauthenticated → LoginScreen; role-insufficient → DashboardOverview with snackbar

## Interface

### Direction

High-contrast dark Material 3 admin dashboard prioritizing data density, rapid scanning, and role-aware interface clarity with a cool slate-and-teal palette, Swiss-inspired grid discipline, and minimal decorative noise; accent color is user-configurable for personalization without sacrificing readability.

### Typography

Inter or SF Pro Display family with clear hierarchy: headlineLarge 32/700, headlineMedium 28/600, titleLarge 22/600, titleMedium 16/500, bodyLarge 14/400, bodyMedium 13/400, labelLarge 12/500, labelMedium 11/500 — all tuned for dense data tables and KPI cards on dark surfaces.

### Palette

- primary — #0D9488
- on_primary — #FFFFFF
- primary_container — #134E4A
- on_primary_container — #99F6E4
- secondary — #6366F1
- on_secondary — #FFFFFF
- secondary_container — #312E81
- on_secondary_container — #C7D2FE
- tertiary — #F59E0B
- on_tertiary — #000000
- tertiary_container — #78350F
- on_tertiary_container — #FDE68A
- error — #EF4444
- on_error — #FFFFFF
- error_container — #7F1D1D
- on_error_container — #FECACA
- surface — #1E293B
- on_surface — #F1F5F9
- surface_variant — #334155
- on_surface_variant — #94A3B8
- background — #0F172A
- on_background — #E2E8F0
- outline — #475569
- inverse_surface — #F1F5F9
- inverse_on_surface — #0F172A

### Dark palette

- primary — #2DD4BF
- on_primary — #042F2E
- primary_container — #115E59
- on_primary_container — #99F6E4
- secondary — #A5B4FC
- on_secondary — #1E1B4B
- secondary_container — #3730A3
- on_secondary_container — #C7D2FE
- tertiary — #FBBF24
- on_tertiary — #451A03
- tertiary_container — #92400E
- on_tertiary_container — #FDE68A
- error — #F87171
- on_error — #450A0A
- error_container — #991B1B
- on_error_container — #FECACA
- surface — #1E293B
- on_surface — #F1F5F9
- surface_variant — #334155
- on_surface_variant — #94A3B8
- background — #0F172A
- on_background — #E2E8F0
- outline — #475569
- inverse_surface — #F1F5F9
- inverse_on_surface — #0F172A

### Spacing

- 4
- 8
- 12
- 16
- 20
- 24
- 32
- 40
- 48
- 64

### Radii

- 4
- 8
- 12
- 16
- 24
- 999

### Breakpoints

- 600
- 840
- 1024
- 1200
- 1440

### Grids

- Dashboard KPI grid: 4-column on ≥1200px, 2-column on 840-1199px, 1-column below 840px
- User table: full-width with horizontal scroll on narrow viewports; 8-column default layout
- Permission matrix: roles as fixed columns (min 120px), permissions scrollable rows
- Analytics charts: 2x2 grid on ≥1200px, stacked single column below 1024px
- Settings form: 2-column on ≥840px, single column below

### Navigation

- Navigation Shell uses responsive layout: expanded NavigationRail ≥840px, compact side rail 600-839px, bottom NavigationBar or drawer on &lt;600px
- Role-aware menu items hide/show based on permission matrix; Admin sees all 9 destinations, Editor sees 7, Viewer sees 5
- Breadcrumb trail renders at top of content area showing current path (e.g., Dashboard &gt; Users &gt; User Detail)
- Global search bar in shell header provides quick-jump to screens and user records
- Notification badge dot appears on navigation items with unread critical alerts
- Session persistence restores active route and role on browser refresh via shared_preferences

### Components

- NavigationBar/NavigationRail with role-filtered destinations
- KPI card with animated counter, icon, label, and sparkline mini-chart (fl_chart)
- Paginated DataTable with sticky header, row selection checkboxes, and inline status toggle
- Search Field with debounced input and clear button
- Role Filter chip group (Admin/Editor/Viewer toggle chips)
- User Avatar with initials fallback and status indicator dot
- Permission Matrix toggle switches organized in a grid (roles as columns, permissions as rows)
- System Health gauge card with circular progress, metric label, and threshold color band
- Alert Banner with dismiss and acknowledge actions; color-coded by severity
- Audit Log DataTable with multi-column sort, date range picker, and export button
- Analytics chart cards: BarChart, LineChart, PieChart via fl_chart with time-range toggle tabs
- Settings accent color picker as a grid of selectable color swatches
- Confirmation Dialog for destructive actions (clear DB, revoke permission, delete user)
- User form BottomSheet or Dialog with inline validation
- Breadcrumb trail widget with clickable segments
- Badge overlay on navigation icons
- Drawer for mobile-width navigation fallback

### States

- Button states: enabled, hover (lighter surface), focused (outline ring), pressed (darker surface), disabled (38% opacity)
- DataTable row states: default, selected (primary_container tint), hover (surface_variant)
- Input states: resting outline, focused border (primary), error border (error color) with helper text
- Card states: default surface, elevated on hover (elevation 2), pressed
- Toggle switch states: on (primary track), off (surface_variant track), disabled (opacity)
- Loading state: shimmer placeholder for KPI cards and chart containers
- Empty state: centered illustration + message for zero-result searches or empty tables
- Error state: error_container background banner with retry action
- Success feedback: SnackBar confirmation after save/delete operations

### Screen compositions

- Login Screen: centered card on full-bleed background, role dropdown, email/password fields pre-filled, sign-in button, app logo above card
- Dashboard Overview: breadcrumb top bar, 4 KPI cards in row, below split — left 60% recent activity list, right 40% quick-action shortcuts grid
- User Management: search bar + filter chips top, paginated DataTable center, bulk-action toolbar appears on row selection
- User Detail: avatar + name header, two-column layout — left editable profile fields, right activity timeline list
- Role Management: full-width Permission Matrix with sticky role-column headers, toggle grid, save bar at bottom
- System Health: 3 metric gauge cards in a row (CPU/Memory/Disk), uptime line chart below, service status list at bottom
- Activity Audit Log: filter row (date range, user dropdown, action type dropdown), sortable DataTable, export button top-right
- Analytics Reports: time-range toggle tabs (7d/30d/90d), 2x2 chart grid — Bar (user growth), Line (traffic), Pie (sources), Bar (engagement)
- Settings: vertical tab list left, content panel right — Profile section, Notifications section, Accent Color grid, Data Management section
- Navigation Shell: persistent NavigationRail left (expanded 240px / collapsed 72px), top app bar with search + notification bell + user avatar, content area fills remaining space

### Motion

- Screen transitions: 250ms slide + fade from right for forward navigation
- KPI counter animation: 1200ms ease-out count-up on initial load
- Chart data transition: 400ms ease-in-out tween on time-range change
- Navigation rail expand/collapse: 200ms ease width transition
- SnackBar enter: 250ms slide-up from bottom; exit: 200ms slide-down
- Hover elevation change: 150ms ease-out shadow transition
- Permission toggle: immediate state change with 150ms color crossfade on track

### Elevation

- Level 0 (dp 0): page background and flat cards
- Level 1 (dp 1): default card surface with subtle shadow
- Level 2 (dp 3): card hover state, dropdown menus
- Level 3 (dp 6): dialogs, bottom sheets, navigation drawer
- Level 4 (dp 8): SnackBar and toast overlays
- Dark theme shadows use 12% black overlay opacity to remain visible on dark surfaces

### Accessibility

- Minimum contrast ratio 4.5:1 for all text on dark surfaces (verified against palette)
- All interactive elements have minimum 48x48 logical pixel touch/click target
- Semantic labels on all icon-only buttons (search, notifications, export, collapse rail)
- Keyboard navigation support for table row selection and form fields
- Focus order follows visual reading order in navigation and content areas
- Color is never the sole indicator for status — paired with icon or text label
- Screen reader announcements for dynamic content changes (new alerts, filter results count)
- Respects prefers-reduced-motion by disabling counter animations and chart transitions

## Planned files

- `pubspec.yaml` (flutter) — Project manifest with all dependencies: provider, go_router, hive, hive_flutter, intl, uuid, google_fonts, flutter_lints
- `analysis_options.yaml` (flutter) — Lint configuration extending flutter_lints recommended set
- `lib/main.dart` (flutter) — Entry point: initialize Hive boxes, wrap MaterialApp with MultiProvider, configure dark Material 3 theme, set up go_router
  - Requires `lib/app.dart`, `lib/core/theme/app_theme.dart`, `lib/core/router/app_router.dart`, `lib/providers/auth_provider.dart`, `lib/providers/user_provider.dart`, `lib/providers/role_provider.dart`, `lib/providers/health_provider.dart`, `lib/providers/audit_provider.dart`, `lib/providers/analytics_provider.dart`, `lib/providers/theme_provider.dart`, `lib/data/seed_data.dart`
- `lib/app.dart` (flutter) — Root ApexAdmin widget consuming router provider and theme provider to render MaterialApp.router
  - Requires `lib/core/router/app_router.dart`, `lib/core/theme/app_theme.dart`
- `lib/core/theme/app_theme.dart` (flutter) — Material 3 dark theme factory with configurable accent color, text theme, card theme, table theme, input decoration theme
  - Requires `lib/core/theme/app_colors.dart`
- `lib/core/theme/app_colors.dart` (flutter) — Color constants and accent color palette options (blue, purple, teal, orange, green, pink) with dark surface shades
- `lib/core/theme/app_spacing.dart` (flutter) — Spacing constants (xs/sm/md/lg/xl), responsive breakpoint definitions, and animation durations
- `lib/core/router/app_router.dart` (flutter) — go_router configuration with ShellRoute for NavigationShell, role-based redirect guards, named routes for all screens
  - Requires `lib/features/auth/ui/login_screen.dart`, `lib/features/dashboard/ui/dashboard_screen.dart`, `lib/features/users/ui/user_management_screen.dart`, `lib/features/users/ui/user_detail_screen.dart`, `lib/features/roles/ui/role_management_screen.dart`, `lib/features/health/ui/health_screen.dart`, `lib/features/audit/ui/audit_log_screen.dart`, `lib/features/analytics/ui/analytics_screen.dart`, `lib/features/settings/ui/settings_screen.dart`
- `lib/core/widgets/navigation_shell.dart` (flutter) — Responsive shell with NavigationRail (840+) or Drawer (600-840), role-filtered menu items, breadcrumb bar, global search field, notification badges
  - Requires `lib/providers/auth_provider.dart`, `lib/providers/role_provider.dart`, `lib/core/theme/app_colors.dart`, `lib/core/theme/app_spacing.dart`
- `lib/core/widgets/kpi_card.dart` (flutter) — Reusable KPI card widget with animated counter, icon, title, value, trend indicator, and optional sparkline CustomPainter
  - Requires `lib/core/theme/app_spacing.dart`
- `lib/core/widgets/data_table_widget.dart` (flutter) — Generic paginated data table with search field, sort indicators, column config, and empty state
  - Requires `lib/core/theme/app_spacing.dart`
- `lib/core/widgets/status_badge.dart` (flutter) — Colored status badge chip widget (active/suspended/warning/critical) with label
- `lib/core/widgets/confirmation_dialog.dart` (flutter) — Reusable confirmation AlertDialog with title, message, confirm/cancel actions, and danger styling option
- `lib/core/utils/csv_export.dart` (flutter) — CSV string generation from list of maps and browser download trigger via dart:html anchor click
- `lib/core/utils/date_utils.dart` (flutter) — Date formatting helpers using intl package: relative time, short date, date range formatting
- `lib/core/utils/permission_utils.dart` (flutter) — Permission check helpers: hasPermission(role, key), filterMenuByPermissions, canEdit/canDelete role checks
  - Requires `lib/models/permission.dart`, `lib/models/user_role.dart`
- `lib/models/user_role.dart` (flutter) — UserRole enum (admin, editor, viewer) with label, description, and color extension getters
- `lib/models/permission.dart` (flutter) — Permission model with key, label, category enum, and predefined permission constants for all system actions
  - Requires `lib/models/user_role.dart`
- `lib/models/user.dart` (flutter) — User model: id, name, email, role(UserRole), status(enum active/suspended), createdAt, updatedAt, activityCount
  - Requires `lib/models/user_role.dart`
- `lib/models/audit_log_entry.dart` (flutter) — AuditLogEntry model: id, userId, userName, action(string), targetType, targetId, timestamp, details map
- `lib/models/system_metric.dart` (flutter) — SystemMetric model: type(cpu/memory/disk), currentValue, maxValue, threshold, timestamp, unit
- `lib/models/analytics_snapshot.dart` (flutter) — AnalyticsSnapshot model: category enum(traffic/growth/engagement/features), date, value, label
- `lib/providers/theme_provider.dart` (flutter) — ThemeProvider ChangeNotifier: manages selected accent color, persists to Hive box, exposes ColorScheme
  - Requires `lib/core/theme/app_colors.dart`
- `lib/providers/auth_provider.dart` (flutter) — AuthProvider ChangeNotifier: login(role), logout(), currentUser, session persistence via Hive, authentication state
  - Requires `lib/models/user.dart`, `lib/models/user_role.dart`
- `lib/providers/user_provider.dart` (flutter) — UserProvider ChangeNotifier: CRUD operations, search/filter/pagination, persists users to Hive, triggers audit logging
  - Requires `lib/models/user.dart`, `lib/models/user_role.dart`, `lib/data/seed_data.dart`
- `lib/providers/role_provider.dart` (flutter) — RoleProvider ChangeNotifier: role-permission matrix state, toggle permissions, persist to Hive, check access
  - Requires `lib/models/permission.dart`, `lib/models/user_role.dart`
- `lib/providers/health_provider.dart` (flutter) — HealthProvider ChangeNotifier: simulated CPU/memory/disk metrics via Timer.periodic, threshold alerts, uptime tracking
  - Requires `lib/models/system_metric.dart`
- `lib/providers/audit_provider.dart` (flutter) — AuditProvider ChangeNotifier: log entries CRUD, filtering by user/action/dateRange, pagination, CSV export delegation
  - Requires `lib/models/audit_log_entry.dart`, `lib/core/utils/csv_export.dart`
- `lib/providers/analytics_provider.dart` (flutter) — AnalyticsProvider ChangeNotifier: time range selection (7d/30d/90d), snapshot queries by category, aggregation helpers
  - Requires `lib/models/analytics_snapshot.dart`
- `lib/data/seed_data.dart` (flutter) — Seed data generator: 20+ users, 50+ audit logs, 30 days analytics snapshots, default permissions; also clear all boxes
  - Requires `lib/models/user.dart`, `lib/models/audit_log_entry.dart`, `lib/models/analytics_snapshot.dart`, `lib/models/permission.dart`, `lib/models/user_role.dart`
- `lib/features/auth/ui/login_screen.dart` (flutter) — Login screen with role selector cards (Admin/Editor/Viewer), animated form, app branding, auto-fill credentials
  - Requires `lib/providers/auth_provider.dart`, `lib/models/user_role.dart`, `lib/core/theme/app_colors.dart`
- `lib/features/dashboard/ui/dashboard_screen.dart` (flutter) — Dashboard overview: 4 KPI cards (users, sessions, uptime, alerts), recent activity list, quick-action grid
  - Requires `lib/core/widgets/kpi_card.dart`, `lib/providers/user_provider.dart`, `lib/providers/health_provider.dart`, `lib/providers/audit_provider.dart`, `lib/core/theme/app_spacing.dart`
- `lib/features/users/ui/user_management_screen.dart` (flutter) — User management: paginated table, search bar, role filter dropdown, bulk actions, create user FAB, status toggle
  - Requires `lib/providers/user_provider.dart`, `lib/providers/audit_provider.dart`, `lib/core/widgets/data_table_widget.dart`, `lib/core/widgets/status_badge.dart`, `lib/core/widgets/confirmation_dialog.dart`, `lib/features/users/ui/user_form_dialog.dart`
- `lib/features/users/ui/user_detail_screen.dart` (flutter) — User detail view: profile card, editable fields, role dropdown, activity timeline, delete action
  - Requires `lib/providers/user_provider.dart`, `lib/providers/audit_provider.dart`, `lib/core/widgets/status_badge.dart`, `lib/core/widgets/confirmation_dialog.dart`
- `lib/features/users/ui/user_form_dialog.dart` (flutter) — User create/edit dialog form with validation for name, email, role selection, status toggle
  - Requires `lib/models/user.dart`, `lib/models/user_role.dart`
- `lib/features/roles/ui/role_management_screen.dart` (flutter) — Role management: permission matrix grid (roles x permissions) with SwitchListTiles, confirmation on change
  - Requires `lib/providers/role_provider.dart`, `lib/core/widgets/confirmation_dialog.dart`, `lib/core/theme/app_spacing.dart`
- `lib/features/health/ui/health_screen.dart` (flutter) — System health: gauge-style metric cards (CPU/memory/disk), uptime chart, service status list, threshold alert banners
  - Requires `lib/providers/health_provider.dart`, `lib/core/widgets/status_badge.dart`, `lib/core/theme/app_spacing.dart`
- `lib/features/audit/ui/audit_log_screen.dart` (flutter) — Audit log: filterable/sortable table with date range picker, user filter, action type filter, pagination, CSV export button
  - Requires `lib/providers/audit_provider.dart`, `lib/core/widgets/data_table_widget.dart`, `lib/core/utils/csv_export.dart`, `lib/core/theme/app_spacing.dart`
- `lib/features/analytics/ui/analytics_screen.dart` (flutter) — Analytics reports: time range selector, 4 chart sections (user growth line, traffic pie, feature usage bar, engagement area) using CustomPainter
  - Requires `lib/providers/analytics_provider.dart`, `lib/core/theme/app_colors.dart`, `lib/core/theme/app_spacing.dart`
- `lib/features/analytics/widgets/chart_painter.dart` (flutter) — CustomPainter chart widgets: LineChartPainter, BarChartPainter, PieChartPainter, SparklinePainter with dark theme styling
  - Requires `lib/core/theme/app_colors.dart`
- `lib/features/settings/ui/settings_screen.dart` (flutter) — Settings: profile edit form, notification toggles, accent color picker grid, seed database button, clear database button with confirmations
  - Requires `lib/providers/theme_provider.dart`, `lib/providers/auth_provider.dart`, `lib/data/seed_data.dart`, `lib/core/widgets/confirmation_dialog.dart`, `lib/core/theme/app_colors.dart`
- `test/widget_test.dart` (qa) — Widget tests: verify login screen renders, navigation shell adapts, theme applies dark mode, role-based menu filtering
  - Requires `lib/main.dart`, `lib/app.dart`
- `test/unit/permission_utils_test.dart` (qa) — Unit tests for permission checking logic: hasPermission returns correct results for each role/permission combo
  - Requires `lib/core/utils/permission_utils.dart`
- `test/unit/csv_export_test.dart` (qa) — Unit tests for CSV generation: correct headers, escaping, row formatting from sample data
  - Requires `lib/core/utils/csv_export.dart`
- `test/unit/user_model_test.dart` (qa) — Unit tests for User model: creation, validation, role assignment, serialization to Hive map
  - Requires `lib/models/user.dart`

## Decisions to confirm

### Assumptions

- The app targets web only; mobile builds are not required
- sqflite is used for local storage with a web-compatible adapter (sqflite_common_ffi_web or similar)
- shared_preferences is used for lightweight key-value persistence (accent color, session state)
- System health metrics are simulated via timers with realistic random values; no real server monitoring
- Analytics data is generated from seeded sample data, not from live event tracking
- Three roles (Admin, Editor, Viewer) are hardcoded as the permission model foundation
- Fl_chart is used for all charting needs on the analytics and health screens
- CSV export uses path_provider and works within web browser download capabilities
- No internationalization is required; UI is English-only
- Seed data includes at least 20 users, 50 audit log entries, and 30 days of analytics data
- Provider is the sole state management solution; no Riverpod, Bloc, or GetX
- Material 3 is enabled with ColorScheme.dark as the base and dynamic accent override

## Acceptance checklist

- [ ] App launches with a dark Material 3 theme and displays the role-selection login screen
- [ ] Selecting Admin role grants visibility of all navigation items including Role Management and Settings
- [ ] Selecting Viewer role hides all edit/delete actions and restricts navigation to read-only screens
- [ ] User Management displays a paginated table with search and role filter functioning correctly
- [ ] Creating a new user persists the record in SQLite and reflects immediately in the table
- [ ] Editing a user's role in User Detail updates the user record and audit log entry
- [ ] Role Management permission matrix toggles persist and affect action visibility in downstream screens
- [ ] System Health screen displays CPU, memory, and disk metrics with color-coded threshold indicators
- [ ] Audit Log records every CRUD action with timestamp, user, and action type, filterable by criteria
- [ ] Analytics Reports render at least four chart types with realistic sample data
- [ ] Audit Log CSV export downloads a file containing the currently filtered log entries
- [ ] Settings accent color change applies across all screens and persists after page refresh
- [ ] Database seed and clear operations from Settings work correctly with confirmation dialogs
- [ ] Navigation shell adapts between side rail and compact layout at standard breakpoints
- [ ] Session restores correctly on page refresh without requiring re-login
- [ ] All screens are responsive and usable at widths from 600px to 1920px
- [ ] No network calls, no Supabase dependency, no authentication backend — fully local operation
- [ ] State is managed exclusively through Provider with no direct database calls in widget trees
- [ ] App compiles and runs without errors on Flutter 3.24.0 web target

## Verified source inventory

- `analysis_options.yaml`
- `lib/app.dart`
- `lib/core/router/app_router.dart`
- `lib/core/theme/app_colors.dart`
- `lib/core/theme/app_spacing.dart`
- `lib/core/theme/app_theme.dart`
- `lib/core/utils/csv_download_stub.dart`
- `lib/core/utils/csv_download_web.dart`
- `lib/core/utils/csv_export.dart`
- `lib/core/utils/date_utils.dart`
- `lib/core/utils/permission_utils.dart`
- `lib/core/widgets/confirmation_dialog.dart`
- `lib/core/widgets/data_table_widget.dart`
- `lib/core/widgets/kpi_card.dart`
- `lib/core/widgets/navigation_shell.dart`
- `lib/core/widgets/status_badge.dart`
- `lib/data/seed_data.dart`
- `lib/features/analytics/ui/analytics_screen.dart`
- `lib/features/analytics/widgets/chart_painter.dart`
- `lib/features/audit/ui/audit_log_screen.dart`
- `lib/features/auth/ui/login_screen.dart`
- `lib/features/dashboard/ui/dashboard_screen.dart`
- `lib/features/health/ui/health_screen.dart`
- `lib/features/roles/ui/role_management_screen.dart`
- `lib/features/settings/ui/settings_screen.dart`
- `lib/features/users/ui/user_detail_screen.dart`
- `lib/features/users/ui/user_form_dialog.dart`
- `lib/features/users/ui/user_management_screen.dart`
- `lib/main.dart`
- `lib/models/analytics_snapshot.dart`
- `lib/models/audit_log_entry.dart`
- `lib/models/permission.dart`
- `lib/models/system_metric.dart`
- `lib/models/user.dart`
- `lib/models/user_role.dart`
- `lib/providers/analytics_provider.dart`
- `lib/providers/audit_provider.dart`
- `lib/providers/auth_provider.dart`
- `lib/providers/health_provider.dart`
- `lib/providers/role_provider.dart`
- `lib/providers/theme_provider.dart`
- `lib/providers/user_provider.dart`
- `pubspec.lock`
- `pubspec.yaml`
- `test/unit/csv_export_test.dart`
- `test/unit/permission_utils_test.dart`
- `test/unit/user_model_test.dart`
- `test/widget_test.dart`
