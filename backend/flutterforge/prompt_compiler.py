"""Intelligent prompt compiler and immutable strict engineering contract for FlutterForge.

Turns short, vague prompts (e.g. "create a eccomerce") into complete, testable Flutter
build briefs without inventing unrequested external integrations, and provides the
shared STRICT_CODE_CONTRACT injected into coding/repair system prompts.
"""
from __future__ import annotations

import re
from dataclasses import dataclass

STRICT_CODE_CONTRACT = (
    "STRICT ENGINEERING CONTRACT:\n"
    "1. Complete, runnable code only: zero TODOs, zero placeholder handlers, zero stubbed screens, "
    "zero truncated files, and zero dead buttons.\n"
    "2. Correct runtime state wiring: mount every InheritedWidget, ChangeNotifier, or Provider ancestor "
    "above all consuming routes/tabs in lib/main.dart so lookups never throw null-check or ancestor errors.\n"
    "3. Flutter SDK & offline package lock: use only packages already in pubspec.yaml or default_worker_packages "
    "and current Flutter APIs (CardThemeData, DialogThemeData, TabBarThemeData, initialValue on "
    "DropdownButtonFormField, createState() => _FooState()). For SDK-only apps, NEVER use "
    "ChangeNotifierProvider, Consumer, context.watch, context.read, or package:provider — use built-in "
    "ChangeNotifier with InheritedNotifier, ListenableBuilder, or AnimatedBuilder.\n"
    "4. Responsive & overflow-safe layouts: design every screen, row, toolbar, and card to render cleanly at "
    "320px, 390px, and 1280px using Wrap, Expanded, Flexible, ListView, or SingleChildScrollView.\n"
    "5. Realistic states: include meaningful seeded sample data, polished empty states, clear form validation "
    "messages, and immediate visible feedback after every user action.\n"
    "6. Honest, deterministic widget tests: derive finders from the real implementation source. When labels "
    "repeat across AppBar/header and TabBar, use scoped finders (e.g. find.descendant(of: find.byType(TabBar), ...)).\n"
    "7. Verify before reporting done: run formatting, analysis, tests, and build checks where available and "
    "fix every concrete failure before finishing."
)

# Already-structured wizard envelopes carry explicit sections and shouldn't be rewritten.
_STRUCTURED_MARKERS = re.compile(r"(?m)^(?:Description|Platform|Backend|Acceptance|Screens|Features):\s+")


@dataclass(frozen=True)
class Archetype:
    name: str
    title: str
    pattern: re.Pattern[str]
    objective: str
    screens: tuple[str, ...]
    features: tuple[str, ...]
    data_models: tuple[str, ...]
    acceptance: tuple[str, ...]


ARCHETYPES: tuple[Archetype, ...] = (
    Archetype(
        name="ecommerce",
        title="E-Commerce Storefront",
        pattern=re.compile(
            r"\b(e[- ]?com+er+c+e?|eccom+er+c+e?|shop+|store(?:front)?|marketplace|retail|cart|checkout|catalog|boutique)\b",
            re.I,
        ),
        objective="Build a polished, responsive multi-screen shopping app with browsing, search, product details, cart management, and checkout confirmation using clean local state.",
        screens=(
            "Catalog (search bar, category filter chips, responsive product grid/list with prices and quick-add)",
            "Product Detail (gallery/icon banner, variant/size selector, quantity picker, description, Add to Cart action)",
            "Cart & Checkout (line items, quantity +/- controls, remove item, subtotal/tax/total breakdown, empty state, checkout form with validation, order confirmation state)",
            "Orders (recent placed orders stored in memory with status badge and order summary)",
        ),
        features=(
            "Seed 8 realistic products across 4 categories with names, prices, descriptions, ratings, and available variants.",
            "Support live search, category filtering, variant selection, adding to cart, incrementing/decrementing quantity, removing items, and placing an order.",
            "Show a cart item badge on navigation and a clear empty-cart state with a CTA back to Catalog.",
            "Validate customer name, email/phone, and shipping address before confirming checkout, then move items into Orders and clear the cart.",
        ),
        data_models=(
            "Product(id, name, category, price, rating, description, variants, accentColor)",
            "CartItem(product, variant, quantity)",
            "Order(id, items, total, customerName, address, createdAt, status)",
        ),
        acceptance=(
            "Filtering by category and searching by product name update the visible catalog immediately.",
            "Selecting a variant and tapping Add to Cart increments the cart badge and adds the item to Cart.",
            "Updating quantity, removing an item, and emptying the cart update totals accurately and render the empty state.",
            "Submitting checkout with valid inputs records an order in Orders, clears the cart, and shows confirmation.",
            "Layouts remain overflow-free at 320px, 390px, and 1280px, and widget tests verify navigation and cart total updates.",
        ),
    ),
    Archetype(
        name="todo",
        title="Task Planner",
        pattern=re.compile(r"\b(to[- ]?do|tasks?|checklist|reminders?|kanban|habits?)\b", re.I),
        objective="Build a fast, responsive task manager with filtering, completion toggles, task creation, editing, deletion, and empty states using local in-memory state.",
        screens=(
            "Tasks (summary counters, filter chips for All/Active/Done, task list with completion toggle and delete action, empty state)",
            "Task Editor (modal sheet or form screen for adding/editing title, notes, priority, and due date with validation)",
        ),
        features=(
            "Seed realistic sample tasks across priorities and completion states.",
            "Allow creating, editing, toggling completion (with strikethrough), filtering, and deleting tasks.",
            "Display an empty state when a filter has zero matching tasks and a quick action to add a task.",
        ),
        data_models=(
            "TaskItem(id, title, notes, priority, dueDate, isDone)",
        ),
        acceptance=(
            "Adding a task validates a non-empty title and displays it immediately.",
            "Toggling completion updates the strikethrough style and summary counters.",
            "Filtering and deleting tasks update the list cleanly and show an empty state when none remain.",
            "Layouts fit cleanly at 320px without overflow, and widget tests cover adding and completing a task.",
        ),
    ),
    Archetype(
        name="dashboard",
        title="Analytics Dashboard",
        pattern=re.compile(r"\b(dashboard|analytics|admin\s+panel|crm|metrics?|kpi|saas)\b", re.I),
        objective="Build a clean, responsive analytics dashboard with KPI summary cards, filterable activity tables, custom-drawn charts using Flutter CustomPaint, and detail views.",
        screens=(
            "Overview (KPI cards, timeframe filter chips, custom-drawn trend chart, recent activity list)",
            "Records (searchable, filterable table/card list with status pills and empty state)",
        ),
        features=(
            "Use Flutter CustomPaint or basic widgets for charts—no unseeded external chart packages.",
            "Support switching timeframe filters to dynamically update KPIs and chart data.",
            "Keep cards and data tables responsive across 320px stacked mobile and 1280px multi-column desktop.",
        ),
        data_models=(
            "MetricCard(label, value, delta, trend)",
            "ActivityRecord(id, title, category, amount, status, date)",
        ),
        acceptance=(
            "Changing the timeframe updates KPI values and visual chart bars immediately.",
            "Search and status filters narrow the records list and show an empty state when no results match.",
            "Zero RenderFlex overflows at 320px, 390px, and 1280px, verified by widget tests.",
        ),
    ),
    Archetype(
        name="finance",
        title="Expense Tracker",
        pattern=re.compile(r"\b(expenses?|budgets?|finance|wallets?|money|spending|billing|invoices?)\b", re.I),
        objective="Build a responsive personal finance tracker with balance summaries, category breakdowns, transaction entry, filtering, and validation using in-memory state.",
        screens=(
            "Summary (net balance, income/expense totals, category breakdown bars, recent transactions)",
            "Transactions (search/category filter, add/edit/delete transaction sheet, empty state)",
        ),
        features=(
            "Seed realistic income and expense transactions across categories.",
            "Validate positive numeric amounts and non-empty titles on entry.",
            "Recompute balance, totals, and category bars immediately after adding or deleting transactions.",
        ),
        data_models=(
            "Transaction(id, title, amount, category, isIncome, date)",
        ),
        acceptance=(
            "Adding an expense updates the total spent and net balance immediately.",
            "Deleting a transaction recalculates totals and shows the empty state when all items are removed.",
            "Widget tests verify adding a transaction and confirming updated totals at 320px width.",
        ),
    ),
    Archetype(
        name="booking",
        title="Booking & Scheduler",
        pattern=re.compile(r"\b(book(?:ing)?|appoint\w*|reserv\w*|salon|clinic|doctor|calendar|schedul\w*)\b", re.I),
        objective="Build a responsive scheduling and booking app with slot discovery, booking confirmation, upcoming reservations management, and empty states.",
        screens=(
            "Explore/Schedule (date/day selector, available slots or class cards with times and status)",
            "Bookings (confirmed items list with cancel/reschedule actions, validation form, empty state)",
        ),
        features=(
            "Seed realistic days, time slots, and sample upcoming entries.",
            "Allow creating a new entry with validation, marking status, and cancelling/deleting entries.",
        ),
        data_models=(
            "BookingSlot(id, title, dateLabel, timeRange, location, status)",
        ),
        acceptance=(
            "Switching tabs/days updates visible items accurately.",
            "Creating and cancelling a booking updates the list and displays an empty state when empty.",
            "Zero overflows at 320px and passing widget tests for switching views and updating state.",
        ),
    ),
    Archetype(
        name="chat",
        title="Messaging App",
        pattern=re.compile(r"\b(chat|messag\w*|inbox|dm|conversations?)\b", re.I),
        objective="Build a responsive messaging app with a conversation list, live message thread view, composer validation, and simulated local replies using in-memory state.",
        screens=(
            "Threads (searchable list of conversations with preview snippet, timestamp, unread badge, empty state)",
            "Conversation (scrollable message bubbles, timestamp grouping, message input bar with send action)",
        ),
        features=(
            "Seed realistic sample threads and messages.",
            "Allow sending messages, clearing unread counts when opening a thread, and searching threads.",
        ),
        data_models=(
            "ChatThread(id, contactName, unreadCount, messages)",
            "ChatMessage(id, text, isMe, timestamp)",
        ),
        acceptance=(
            "Sending a non-empty message appends it immediately and scrolls cleanly into view.",
            "Filtering threads shows matching contacts or an empty state.",
            "Responsive at 320px with passing widget tests for opening a thread and sending a message.",
        ),
    ),
)

_GENERIC_ARCHETYPE = Archetype(
    name="generic",
    title="Flutter Application",
    pattern=re.compile(r"."),
    objective="Build a polished, complete, responsive Flutter Material 3 application that fulfills every detail of the user's request using clean in-memory state unless backend services are explicitly requested.",
    screens=(
        "Primary screen (clear header, summary/filter controls, interactive content list/grid, empty state)",
        "Detail / Action flow (create, inspect, update, and delete items with validation and feedback)",
    ),
    features=(
        "Seed realistic sample data matching the requested domain.",
        "Support full interactive CRUD/state updates in memory with immediate visual feedback and empty states.",
        "Use clean Material 3 theming, strong contrast, accessible labels, and responsive layouts from 320px to 1280px.",
    ),
    data_models=(
        "DomainItem(id, title, subtitle, category, status, createdAt)",
    ),
    acceptance=(
        "Every requested screen, control, and user interaction works end-to-end with zero dead buttons.",
        "Layouts render without overflow at 320px, 390px, and 1280px.",
        "Widget tests cover primary navigation and a core state-changing user interaction.",
    ),
)


@dataclass(frozen=True)
class CompiledPrompt:
    original: str
    compiled: str
    enhanced: bool
    archetype: str


def match_archetype(prompt: str) -> Archetype:
    for archetype in ARCHETYPES:
        if archetype.pattern.search(prompt):
            return archetype
    return _GENERIC_ARCHETYPE


def needs_enhancement(prompt: str) -> bool:
    """Enhance short or underspecified build prompts; leave rich specs intact."""
    text = prompt.strip()
    if not text:
        return False
    if _STRUCTURED_MARKERS.search(text):
        return False
    # If the prompt is already detailed (> 320 chars with multiple sentences/constraints), keep it verbatim.
    if len(text) >= 320:
        return False
    words = text.split()
    has_screens = bool(re.search(r"\b(screens?|tabs?|pages?|views?)\b", text, re.I))
    has_tests = bool(re.search(r"\b(widget tests?|unit tests?|acceptance|responsive|320px)\b", text, re.I))
    return len(words) < 40 or not (has_screens and has_tests)


def compile_build_prompt(prompt: str, *, auto_enhance: bool = True) -> CompiledPrompt:
    """Compile a short user request into a strict, complete Flutter engineering brief."""
    raw = prompt.strip()
    if not auto_enhance or not needs_enhancement(raw):
        return CompiledPrompt(original=raw, compiled=raw, enhanced=False, archetype=match_archetype(raw).name)

    archetype = match_archetype(raw)
    lines = [
        f"Project: {archetype.title}",
        f"Description: {raw}",
        f"Goal: {archetype.objective}",
        "Platform: Flutter (Web & Mobile responsive at 320px, 390px, 1280px)",
        "Backend: None (use clean in-memory state and realistic seeded data unless explicitly requested)",
        "",
        "Screens:",
        *(f"- {screen}" for screen in archetype.screens),
        "",
        "Core Features:",
        *(f"- {feature}" for feature in archetype.features),
        "",
        "Data Models:",
        *(f"- {model}" for model in archetype.data_models),
        "",
        "Technical & Design Constraints:",
        "- Flutter SDK only unless a package is already in default_worker_packages.",
        "- Light Material 3 theme with cohesive color hierarchy, accessible contrast (>= 4.5:1), and 48dp touch targets.",
        "- Wrap all action rows, chips, and headers cleanly so zero RenderFlex overflows occur at 320px.",
        "- Mount shared state (ChangeNotifier/InheritedWidget/Provider) above MaterialApp or all consuming tabs/routes in lib/main.dart.",
        "- Write focused, honest widget tests using scoped finders matching actual rendered widgets.",
        "",
        "Acceptance Criteria:",
        *(f"- {check}" for check in archetype.acceptance),
    ]
    return CompiledPrompt(
        original=raw,
        compiled="\n".join(lines),
        enhanced=True,
        archetype=archetype.name,
    )
