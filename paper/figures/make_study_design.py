"""Generate the study-design figure for the FlutterForge paper."""
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch

plt.rcParams.update({
    "font.size": 8,
    "pdf.fonttype": 42,
    "text.color": "#182f45",
})

BLUE = "#174465"
GREEN = "#00796b"
GREY = "#53677b"
LIGHT = "#e8eef3"


def box(ax, x, y, w, h, label, color, text_color="white", size=7.4):
    ax.add_patch(FancyBboxPatch(
        (x, y), w, h,
        boxstyle="round,pad=0.03,rounding_size=0.08",
        facecolor=color, edgecolor="none"))
    ax.text(x + w / 2, y + h / 2, label, ha="center", va="center",
            color=text_color, fontsize=size, linespacing=1.25)


def arrow(ax, x1, y1, x2, y2):
    ax.annotate("", (x2, y2), (x1, y1),
                arrowprops=dict(arrowstyle="-|>", lw=0.9, color=BLUE,
                                shrinkA=1.5, shrinkB=1.5))


fig, ax = plt.subplots(figsize=(7.1, 3.55))
ax.axis("off")
ax.set(xlim=(0, 10), ylim=(0, 5))

# Lane 1: paired source experiment
ax.text(0.05, 4.78, "Paired source experiment (RQ1)", fontsize=8.2,
        color=BLUE, weight="bold")
box(ax, 0.05, 3.55, 2.25, 0.85,
    "FlutterForgeBench v1.0.0\n150 tasks · 30 families\n50 per tier", BLUE)
box(ax, 2.75, 3.55, 2.25, 0.85,
    "Two conditions\nfull description\nvs name-only control", BLUE)
box(ax, 5.45, 3.55, 2.25, 0.85,
    "5 repetitions each\n1,500 timed emissions\n300 audit emissions", BLUE)
box(ax, 8.15, 3.55, 1.8, 0.85,
    "Paired outcomes\nterm indicator\nSHA-256 digests", GREEN)
arrow(ax, 2.3, 3.975, 2.75, 3.975)
arrow(ax, 5.0, 3.975, 5.45, 3.975)
arrow(ax, 7.7, 3.975, 8.15, 3.975)

# Lane 2: executable and delivery evidence
ax.text(0.05, 3.13, "Selected-artifact evidence (RQ2–RQ4)", fontsize=8.2,
        color=BLUE, weight="bold")
box(ax, 0.05, 1.95, 2.25, 0.8,
    "4 retained projects\nB001 · I001 · A001\nhistorical agent B001", GREY)
box(ax, 2.75, 2.5, 2.25, 0.72,
    "Offline web build\nanalyze · test · build", BLUE)
box(ax, 2.75, 1.55, 2.25, 0.72,
    "4 trees × 6 exports\n24 archives · 666 readbacks", BLUE)
box(ax, 5.45, 2.5, 2.25, 0.72,
    "Headless widget probe\nmounted cues at launch", GREEN)
box(ax, 5.45, 1.55, 2.25, 0.72,
    "CRC-enabled ZIP readback\npaths and decoded strings", GREEN)
box(ax, 8.15, 1.95, 1.8, 0.8,
    "Acceptance-oracle audit\ngeneric predicates\nvs required behavior", GREY)
arrow(ax, 2.3, 2.35, 2.75, 2.72)
arrow(ax, 2.3, 2.35, 2.75, 2.05)
arrow(ax, 5.0, 2.86, 5.45, 2.86)
arrow(ax, 5.0, 1.91, 5.45, 1.91)
arrow(ax, 7.7, 2.86, 8.15, 2.4)
arrow(ax, 7.7, 1.91, 8.15, 2.2)

# Lane 3: interpretation
ax.text(0.05, 1.1, "Interpretation", fontsize=8.2, color=BLUE, weight="bold")
box(ax, 0.05, 0.12, 9.9, 0.68,
    "Separate lexical coverage, executable behavior and delivery fidelity  ·  "
    "family-cluster bootstrap for the paired contrast  ·  no population success rate claimed",
    LIGHT, text_color="#182f45", size=7.3)

fig.savefig("study_design.pdf", bbox_inches="tight", pad_inches=0.03)
print("wrote study_design.pdf")
