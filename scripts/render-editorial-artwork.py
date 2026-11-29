"""Generate the editorial maps and Atlas artwork from the checked-in source data.

Run with Python 3, Pillow, NumPy and SciPy. The map base is a clipped extract
of the QGIS world-map countries layer, based on public-domain Natural Earth
Admin 0 and Admin 1 (1:10m source scale). Its original longitudes and
latitudes are shared by both themes. The study points derive from
OpenStreetMap contributors (ODbL) and the portfolio's provincial DBSCAN runs.
"""
from collections import Counter
from html import escape
import json
from math import sqrt
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter, ImageOps
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "assets/img/editorial"

REGION_COLORS = {
    "Sumatera": "#a75a44",
    "Jawa": "#d37b46",
    "Kalimantan": "#579786",
    "Sulawesi": "#527d9f",
    "Bali & Nusa": "#a38340",
    "Maluku": "#786b9b",
    "Papua": "#ba6679",
}
REGION_LABELS = (
    ("Sumatra", 96.3, -2.8),
    ("Java", 108.8, -10.7),
    ("Kalimantan", 113.4, 2.4),
    ("Sulawesi", 121.4, 2.9),
    ("Bali & Nusa Tenggara", 119.5, -11.5),
    ("Maluku", 128.5, 4.7),
    ("Papua", 137.4, -0.3),
)

MAP_THEMES = {
    "light": {
        "land": "#ddd9ca", "context": "#e9e5db", "coast": "#aaa496",
        "context_edge": "#c9c4b8", "name": "#55534a", "grid": "#bdb8aa",
        "frame": "#a8a294", "point_edge": "#fcf9f0",
    },
    "dark": {
        "land": "#3a413d", "context": "#262c2a", "coast": "#737f76",
        "context_edge": "#4c5550", "name": "#cacfc4", "grid": "#5b6660",
        "frame": "#778279", "point_edge": "#191c1b",
    },
}


def read_json(relative_path):
    return json.loads((ROOT / relative_path).read_text())


def project(longitude, latitude):
    """Equirectangular close to the equator, with an identical x/y scale."""
    return 18 + (longitude - 91) * 16, 24 + (10 - latitude) * 16


def polygon_path(geometry):
    coordinates = geometry["coordinates"]
    polygons = coordinates if geometry["type"] == "MultiPolygon" else [coordinates]
    rings = (ring for polygon in polygons for ring in polygon)
    return "".join(
        "M" + "L".join(f"{x:.2f},{y:.2f}" for x, y in (project(*p) for p in ring)) + "Z"
        for ring in rings
    )


def render_maps():
    features = read_json("assets/data/editorial/southeast-asia-natural-earth.geojson")["features"]
    provincial = read_json("assets/data/cbd/indonesia_cbd.json")
    memberships = {row["province"]: row["island"] for row in provincial}
    clusters = read_json("assets/data/cbd/indonesia_all_clusters.json")
    assert len(provincial) == len(memberships)
    assert Counter(row["cbd_rank"] for row in clusters)[1] == len(provincial)
    assert set(memberships.values()) == set(REGION_COLORS)

    maximum_poi_count = max(row["n_poi"] for row in clusters)
    for theme, colors in MAP_THEMES.items():
        lines = [
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 432" role="img" aria-labelledby="map-title map-description">',
            '<title id="map-title">Commercial clusters across Indonesia</title>',
            f'<desc id="map-description">The {len(clusters)} retained provincial DBSCAN clusters. Circle area represents the number of mapped commercial points of interest in each cluster. Color identifies island groups. Sources: OpenStreetMap contributors and Natural Earth.</desc>',
            '<defs><clipPath id="map-extent"><rect x="18" y="24" width="864" height="384"/></clipPath></defs>',
            '<g clip-path="url(#map-extent)">',
        ]
        for feature in features:
            indonesia = feature["properties"]["iso_a3"] == "IDN"
            land = colors["land" if indonesia else "context"]
            edge = colors["coast" if indonesia else "context_edge"]
            width = 0.8 if indonesia else 0.5
            lines.append(
                f'<path d="{polygon_path(feature["geometry"])}" fill="{land}" '
                f'fill-rule="evenodd" stroke="{edge}" stroke-width="{width}"/>'
            )

        lines.append(f'<g fill="none" stroke="{colors["grid"]}" stroke-width=".55" opacity=".65" stroke-dasharray="2 5">')
        for longitude in range(95, 145, 10):
            x, _ = project(longitude, 0)
            lines.append(f'<path d="M{x},24V408"/>')
        for latitude in (-10, -5, 0, 5):
            _, y = project(95, latitude)
            lines.append(f'<path d="M18,{y}H882"/>')
        lines.append("</g>")

        for cluster in sorted(clusters, key=lambda datum: datum["n_poi"], reverse=True):
            x, y = project(cluster["center_lon"], cluster["center_lat"])
            radius = 14 * sqrt(cluster["n_poi"] / maximum_poi_count)
            region = memberships[cluster["province"]]
            name = escape(f'{cluster["province"]} · Rank {cluster["cbd_rank"]} · {cluster["n_poi"]:,} POIs')
            lines.append(
                f'<circle cx="{x:.2f}" cy="{y:.2f}" r="{radius:.2f}" '
                f'fill="{REGION_COLORS[region]}" fill-opacity=".88" stroke="{colors["point_edge"]}" stroke-width=".65">'
                f'<title>{name}</title></circle>'
            )

        lines.append(f'<g fill="{colors["name"]}" font-family="system-ui,sans-serif" font-size="11.5">')
        for name, longitude, latitude in REGION_LABELS:
            x, y = project(longitude, latitude)
            lines.append(f'<text x="{x:.1f}" y="{y:.1f}">{escape(name)}</text>')
        lines.append("</g></g>")

        lines.append(f'<path d="M18,24H882V408H18Z" fill="none" stroke="{colors["frame"]}" stroke-width=".65"/>')
        lines.append(f'<g fill="{colors["name"]}" font-family="monospace" font-size="9">')
        for longitude in range(95, 145, 10):
            x, _ = project(longitude, 0)
            lines.append(f'<text x="{x}" y="421" text-anchor="middle">{longitude}° E</text>')
        for latitude in (-10, -5, 0, 5):
            _, y = project(95, latitude)
            suffix = "N" if latitude > 0 else "S" if latitude < 0 else ""
            lines.append(f'<text x="23" y="{y - 4}">{abs(latitude)}° {suffix}</text>')
        lines.append("</g></svg>")
        (OUTPUT / f"indonesia-{theme}.svg").write_text("\n".join(lines) + "\n")


def render_atlas():
    """Separate the main island from the render and apply monochrome engraving."""
    source = ROOT / "assets/img/floating-atlas/landscape-detail-poster.webp"
    image = Image.open(source).convert("RGB")
    if image.size != (1728, 874):
        raise ValueError("The island cutout is calibrated to the original 1728×874 render.")

    crop = image.crop((445, 105, 1295, 827))
    rgb = np.asarray(crop, dtype=np.int16)
    red, green, blue = (rgb[..., i] for i in range(3))
    candidate = (green > blue + 4) | (red > blue + 3) | (blue < 96)
    pieces, _ = ndimage.label(ndimage.binary_closing(candidate, iterations=2))
    sizes = np.bincount(pieces.ravel())
    sizes[0] = 0
    island = ndimage.binary_fill_holes(pieces == sizes.argmax())
    alpha = Image.fromarray(island.astype(np.uint8) * 255).filter(ImageFilter.GaussianBlur(0.65))
    extent = alpha.getbbox()
    if extent is None or alpha.getextrema() != (0, 255):
        raise ValueError("The Atlas poster contains no detectable island silhouette.")

    alpha = alpha.crop(extent)
    crop = crop.crop(extent)
    tone = ImageOps.autocontrast(ImageOps.grayscale(crop), cutoff=1)
    normalized = np.asarray(tone, dtype=float) / 255
    y, x = np.indices(normalized.shape)
    # Fine diagonal screen reduces the photographic look without moving scene features.
    lines = (x + y) % 6 < 1
    relief = np.asarray(tone.filter(ImageFilter.FIND_EDGES), dtype=float) / 255

    variants = {
        "light": (np.array([41, 44, 42]), np.array([239, 236, 225]), 0.88),
        "dark": (np.array([46, 50, 48]), np.array([202, 207, 197]), 0.82),
    }
    for theme, (shadow, highlight, gamma) in variants.items():
        screened = np.clip(normalized ** gamma - lines * 0.075 - relief * 0.12, 0, 1)
        inks = shadow + (highlight - shadow) * screened[..., None]
        artwork = Image.fromarray(inks.astype(np.uint8)).convert("RGBA")
        artwork.putalpha(alpha)
        artwork.save(OUTPUT / f"atlas-{theme}.webp", quality=87, method=6)


if __name__ == "__main__":
    OUTPUT.mkdir(parents=True, exist_ok=True)
    render_maps()
    render_atlas()
