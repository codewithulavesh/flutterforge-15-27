"""Architecture figure for the FlutterForge paper.

Shows the two execution paths (interactive single engineer and multi-agent
team runs), the deterministic check roster, the shared tool registry and the
isolated Flutter worker.
"""
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch

plt.rcParams.update({"font.size": 7.4, "pdf.fonttype": 42, "text.color": "#182f45"})

BLUE = "#174465"
GREEN = "#00796b"
GREY = "#53677b"
LIGHT = "#e8eef3"


def box(ax, x, y, w, h, label, color, text_color="white", size=7.0):
    ax.add_patch(FancyBboxPatch(
        (x, y), w, h,
        boxstyle="round,pad=0.025,rounding_size=0.07",
        facecolor=color, edgecolor="none"))
    ax.text(x + w / 2, y + h / 2, label, ha="center", va="center",
            color=text_color, fontsize=size, linespacing=1.28)


def arrow(ax, x1, y1, x2, y2, dashed=False):
    ax.annotate("", (x2, y2), (x1, y1),
                arrowprops=dict(arrowstyle="-|>", lw=0.85, color=BLUE,
                                shrinkA=1.5, shrinkB=1.5,
                                linestyle="--" if dashed else "-"))


fig, ax = plt.subplots(figsize=(7.2, 4.15))
ax.axis("off")
ax.set(xlim=(0, 10), ylim=(0, 5.6))

# Top row: client and platform boundary
box(ax, 0.10, 4.78, 1.45, 0.62, "Prompt", BLUE)
box(ax, 1.80, 4.78, 2.55, 0.62, "React studio +\nElectron shell", BLUE)
box(ax, 4.60, 4.78, 3.15, 0.62, "Platform API\nidentity · projects · admission · metering", BLUE, size=6.7)
box(ax, 8.00, 4.78, 1.90, 0.62, "State\ncheckpoints · events · revisions", BLUE, size=6.6)
arrow(ax, 1.55, 5.09, 1.80, 5.09)
arrow(ax, 4.35, 5.09, 4.60, 5.09)
arrow(ax, 7.75, 5.09, 8.00, 5.09)

# Execution paths
box(ax, 0.10, 3.18, 4.55, 1.10,
    "Interactive engineer (single reasoning loop)\n"
    "reason $\\rightleftarrows$ tools · approval · verify\n"
    "repair (bounded) · checkpoint · resume", GREEN)
box(ax, 4.95, 3.18, 4.95, 1.10,
    "Multi-agent team runs (scheduler + ACP)\n"
    "role assignments · dependencies · write scopes\n"
    "agent inboxes · leases · fencing · checkpoints\n"
    "patch integration · tenant admission", GREEN, size=6.7)
arrow(ax, 3.00, 4.78, 2.38, 4.28)
arrow(ax, 6.20, 4.78, 7.43, 4.28)
arrow(ax, 8.95, 4.78, 8.30, 4.28, dashed=True)

# Shared tools and deterministic checks
box(ax, 0.10, 2.02, 6.00, 0.72,
    "Shared tool registry: files · commands · Flutter · git · preview\n"
    "browser · database · memory · product spec · MCP connectors", BLUE, size=6.8)
box(ax, 6.40, 2.02, 3.50, 0.72,
    "Deterministic check roster\n20 specialist checks · 6 departments", GREY, size=6.8)
arrow(ax, 2.38, 3.18, 2.38, 2.74)
arrow(ax, 7.43, 3.18, 7.43, 2.74)
arrow(ax, 6.10, 2.38, 6.40, 2.38)

# Lower row: generation, execution and delivery
box(ax, 0.10, 0.82, 2.55, 0.72,
    "Deterministic compiler\nspec + emitters (B4 lane)", GREY)
box(ax, 3.00, 0.82, 3.10, 0.72,
    "Docker-isolated Flutter worker\npub get · analyze · test · build web", GREEN)
box(ax, 6.45, 0.82, 3.45, 0.72,
    "Preview · publish · ZIP export\nrevision-bound artifacts", BLUE)
arrow(ax, 3.10, 2.02, 4.55, 1.54)
arrow(ax, 2.65, 1.18, 3.00, 1.18)
arrow(ax, 6.10, 1.18, 6.45, 1.18)
arrow(ax, 8.90, 2.02, 8.18, 1.54)

# Caption strip inside the figure
box(ax, 0.10, 0.10, 9.80, 0.42,
    "One project root per run  ·  every command executes in the worker, never on the host  ·  "
    "a passing check is evidence about a property, not a certificate of the requested behavior",
    LIGHT, text_color="#182f45", size=6.5)

fig.savefig("architecture.pdf", bbox_inches="tight", pad_inches=0.03)
print("wrote architecture.pdf")
