"""Writes the DTCG token files next to this script. Run: python3 design/tokens/gen.py"""

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent

# name: (dark, light)
COLORS = {
    "bg/base": ("#09090B", "#FAFAFA"),
    "bg/surface": ("#111113", "#FFFFFF"),
    "bg/raised": ("#18181B", "#F4F4F5"),
    "bg/hover": ("#1F1F23", "#EFEFF1"),
    "bg/inset": ("#0C0C0E", "#F4F4F5"),
    "border/default": ("#232327", "#E4E4E7"),
    "border/strong": ("#34343A", "#D4D4D8"),
    "text/default": ("#FAFAFA", "#09090B"),
    "text/muted": ("#A1A1AA", "#52525B"),
    "text/subtle": ("#8B8B94", "#6B6B74"),
    "action/primary": ("#FAFAFA", "#18181B"),
    "action/primary-hover": ("#E4E4E7", "#27272A"),
    "action/on-primary": ("#09090B", "#FAFAFA"),
    "brand/orange": ("#FE8B01", "#FE8B01"),
    "brand/orange-text": ("#FF9A1F", "#C2410C"),
    "brand/orange-subtle": ("#2A1A08", "#FFF4E6"),
    "focus/ring": ("#FE8B01", "#E07000"),
    "status/success": ("#4ADE80", "#15803D"),
    "status/success-subtle": ("#0D2417", "#ECFDF3"),
    "status/warning": ("#FACC15", "#854D0E"),
    "status/warning-subtle": ("#2A2306", "#FEFAE8"),
    "status/danger": ("#F87171", "#B91C1C"),
    "status/danger-subtle": ("#2E1111", "#FEF2F2"),
    "status/info": ("#60A5FA", "#1D4ED8"),
    "status/info-subtle": ("#0E1C2F", "#EFF6FF"),
    "chart/highlight": ("#FE8B01", "#E07000"),
    "chart/context": ("#52525B", "#A1A1AA"),
    "chart/context-soft": ("#2E2E33", "#E4E4E7"),
    "chart/series-2": ("#60A5FA", "#2563EB"),
    "chart/series-3": ("#2DD4BF", "#0F766E"),
    "chart/grid": ("#1C1C20", "#F0F0F2"),
    "chart/axis": ("#8B8B94", "#6B6B74"),
}

SCALE = {
    "radius": {"sm": 6, "md": 8, "lg": 12, "full": 9999},
    "space": {str(n): n for n in [4, 8, 12, 16, 20, 24, 32, 40, 48, 64]},
}


def color_tree(mode):
    out = {}
    for name, values in COLORS.items():
        group, key = name.split("/")
        out.setdefault(group, {})[key] = {"$type": "color", "$value": values[mode]}
    return out


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2) + "\n")


if __name__ == "__main__":
    write(HERE / "Theme" / "Dark.json", color_tree(0))
    write(HERE / "Theme" / "Light.json", color_tree(1))
    write(
        HERE / "Scale" / "Default.json",
        {g: {k: {"$type": "number", "$value": v} for k, v in d.items()} for g, d in SCALE.items()},
    )
