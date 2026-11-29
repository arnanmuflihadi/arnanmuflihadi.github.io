"""Render portfolio covers from checked-in research data and map outputs.

Run with Python 3, Pillow and NumPy. The case studies retain the full maps,
legends, methods and source credits. These covers are cropped for discovery.
"""
from bisect import bisect_right
import json
from math import sqrt
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "assets/img/editorial/studies"
WIDTH, HEIGHT = 1280, 720
X, Y = np.meshgrid(np.linspace(-1, 1, WIDTH), np.linspace(-1, 1, HEIGHT))
LANCZOS = Image.Resampling.LANCZOS


def read(relative_path):
    return json.loads((ROOT / relative_path).read_text())


def features(relative_path):
    return read(relative_path)["features"]


def raster(relative_path):
    with Image.open(ROOT / relative_path) as image:
        return image.convert("RGB")


def plate(edge, center, grid):
    weight = np.clip(1 - (X * X * .78 + Y * Y * .62), 0, 1)[..., None]
    image = Image.fromarray((np.array(edge) + weight * (np.array(center) - edge)).astype(np.uint8))
    draw = ImageDraw.Draw(image)
    for x in range(40, WIDTH, 72):
        for y in range(36, HEIGHT, 72):
            draw.point((x, y), fill=grid)
    return image


def polygon_groups(geometry):
    if geometry["type"] == "Polygon":
        return [geometry["coordinates"]]
    return geometry["coordinates"]


def bounds(items):
    points = [point for row in items for polygon in polygon_groups(row["geometry"])
              for point in polygon[0]]
    longitudes, latitudes = zip(*[(point[0], point[1]) for point in points])
    return min(longitudes), min(latitudes), max(longitudes), max(latitudes)


def projection(extent, box):
    west, south, east, north = extent
    x0, y0, x1, y1 = box
    scale = min((x1 - x0) / (east - west), (y1 - y0) / (north - south))
    x0 += (x1 - x0 - (east - west) * scale) / 2
    y0 += (y1 - y0 - (north - south) * scale) / 2

    def project(point):
        return x0 + (point[0] - west) * scale, y0 + (north - point[1]) * scale

    return project


def polygons(draw, geometry, project, fill, stroke=None):
    for shell, *holes in polygon_groups(geometry):
        draw.polygon([project(point) for point in shell], fill=fill, outline=stroke)
        if holes:
            for hole in holes:
                draw.line([project(point) for point in hole], fill=stroke or fill)


def lines(draw, items, project, paint, width):
    for row in items:
        geometry = row["geometry"]
        coordinates = geometry["coordinates"]
        parts = [coordinates] if geometry["type"] == "LineString" else coordinates
        for part in parts:
            if len(part) > 1:
                draw.line([project(point) for point in part], fill=paint, width=width, joint="curve")


def point(draw, center, radius, fill, outline=None, width=1):
    x, y = center
    draw.ellipse((x-radius, y-radius, x+radius, y+radius), fill=fill, outline=outline, width=width)


def transit():
    areas = features("maps/data/transit/kelurahan.geojson")
    records = read("maps/data/transit/kelurahan_accessibility_60m.json")["records"]
    scores = {}
    for record in records:
        for name in [record["kelurahan"], record["kelurahan_source"], *record["aliases"]]:
            scores[name.upper()] = record["skor_B"]
    palette = ["#4395b7", "#89bbc5", "#f2d76b", "#ee9c29", "#db4a33", "#a1173c"]
    project = projection(bounds(areas), (220, 52, 1060, 679))
    image = plate((13, 19, 26), (31, 43, 51), "#4b5a61")
    draw = ImageDraw.Draw(image)
    for row in areas:
        geometry = row["geometry"]
        score = scores[row["properties"]["kel"].upper()]
        fill = palette[bisect_right([10, 20, 40, 60, 75], score)]
        polygons(draw, geometry, project, fill, "#4c514d")
    # Draw the locally supplied rail geometry, using only lines/stops inside the cover.
    rail = {"LRT", "MRT"}
    routes = [row for row in features("maps/data/transit/transit_lines.geojson")
              if row["properties"]["mode"] in rail]
    lines(draw, routes, project, "#622f28", 6)
    lines(draw, routes, project, "#fff8d0", 2)
    stations = features("maps/data/transit/transit_stops.geojson")
    for row in stations:
        if row["properties"]["mode"] in rail:
            point(draw, project(row["geometry"]["coordinates"]), 4, "#252222", "#fff5d5", 2)
    return image


def rice():
    districts = features("maps/data/pangan/pangan_kabkota.geojson")
    paddies = features("maps/data/pangan/pangan_sawah.geojson")
    roads = features("maps/data/pangan/pangan_roads.geojson")
    priority = features("maps/data/pangan/pangan_priority.geojson")
    extent = bounds(districts)
    project = projection(extent, (100, 30, 1180, 690))
    image = plate((13, 23, 19), (26, 43, 31), "#4a6352")
    draw = ImageDraw.Draw(image)
    for row in districts:
        polygons(draw, row["geometry"], project, "#223b2b", "#607464")
    for row in paddies:
        polygons(draw, row["geometry"], project, "#446847")
    lines(draw, roads, project, "#74846a", 1)
    # The priority layer comes from the case dashboard. Line weight is uniform.
    lines(draw, priority, project, "#654b26", 8)
    lines(draw, priority, project, "#f0bd55", 4)
    lines(draw, priority, project, "#fff0b0", 1)
    return image


def business():
    provinces = features("assets/data/editorial/southeast-asia-natural-earth.geojson")
    memberships = {row["province"]: row["island"]
                   for row in read("assets/data/cbd/indonesia_cbd.json")}
    clusters = read("assets/data/cbd/indonesia_all_clusters.json")
    colors = {
        "Sumatera": "#ff8364", "Jawa": "#ffd379", "Kalimantan": "#81bba0",
        "Sulawesi": "#79b8de", "Bali & Nusa": "#e7a668", "Maluku": "#ba9beb",
        "Papua": "#f195ae",
    }
    project = projection((94.3, -10.2, 140.6, 6.5), (105, 150, 1175, 570))
    image = plate((20, 17, 29), (54, 37, 58), "#6c576d")
    draw = ImageDraw.Draw(image)
    for row in provinces:
        is_indonesia = row["properties"]["iso_a3"] == "IDN"
        fill, stroke = ("#66556b", "#98879e") if is_indonesia else ("#383040", "#524659")
        polygons(draw, row["geometry"], project, fill, stroke)
    maximum = max(row["n_poi"] for row in clusters)
    for row in sorted(clusters, key=lambda row: row["n_poi"], reverse=True):
        center = project((row["center_lon"], row["center_lat"]))
        radius = 21 * sqrt(row["n_poi"] / maximum)
        point(draw, center, radius, colors[memberships[row["province"]]], "#382239", 1)
    return image


def paddy():
    image = plate((17, 28, 20), (38, 61, 43), "#526a53")
    draw = ImageDraw.Draw(image)
    draw.line((640, 144, 640, 578), fill="#83a080", width=1)
    font = ImageFont.load_default(size=26)
    for year, x in ((2017, 116), (2024, 674)):
        source = raster(f"assets/img/derived/alphaearth/paddy-screen-{year}-jawa-barat-960.webp")
        rgb = np.asarray(source)
        # The checked-in previews encode nodata as solid black.
        mask = Image.fromarray(np.where(rgb.max(axis=2) > 12, 255, 0).astype(np.uint8))
        source.putalpha(mask)
        source.thumbnail((494, 405), LANCZOS)
        image.paste(source, (x + (494-source.width)//2, 174), source)
        draw.text((x + 4, 138), str(year), font=font, fill="#d7edcc")
    return image


def crop_white_figure(path, box, size):
    source = raster(path).crop(box)
    rgb = np.asarray(source)
    # Remove the bright chart-paper margin while preserving the source classes.
    mask = Image.fromarray(np.clip((254 - rgb.min(axis=2).astype(np.int16)) * 9, 0, 255).astype(np.uint8))
    source.putalpha(mask)
    return ImageOps.contain(source, size, LANCZOS)


def community():
    image = plate((27, 22, 35), (67, 44, 65), "#795b6c")
    path = "assets/img/mbr/map_categories.jpg"
    extent = (946, 104, 1648, 824)
    detail = (1130, 299, 1434, 603)
    main_origin = (672, 66)
    inset_origin = (170, 191)
    full = crop_white_figure(path, extent, (552, 590))
    inset = crop_white_figure(path, detail, (340, 340))
    image.paste(full, main_origin, full)
    image.paste(inset, inset_origin, inset)

    scale = full.width / (extent[2] - extent[0])
    left, top, right, bottom = [
        (coordinate - extent[index % 2]) * scale + main_origin[index % 2]
        for index, coordinate in enumerate(detail)
    ]
    draw = ImageDraw.Draw(image)
    rule = "#cfacbd"
    draw.rectangle((left, top, right, bottom), outline=rule, width=2)
    x, y = inset_origin
    draw.rectangle((x, y, x + inset.width, y + inset.height), outline=rule, width=2)
    draw.line((x + inset.width, y + inset.height / 2, left - 105, (top + bottom) / 2,
               left, (top + bottom) / 2), fill=rule, width=2)
    return image

def bandung():
    # Use the recorded shortlist map and leave dashboard controls out of the crop.
    source = raster("assets/img/bandung/map-dark.webp")
    return ImageOps.fit(source.crop((520, 137, 1372, 744)), (WIDTH, HEIGHT), LANCZOS, centering=(.51, .46))


if __name__ == "__main__":
    OUTPUT.mkdir(parents=True, exist_ok=True)
    renderers = {
        "transit": transit, "pangan": rice, "cbd": business,
        "alphaearth-food": paddy, "mbr": community, "bandung-cafe": bandung,
    }
    for study, render in renderers.items():
        image = render()
        image.save(OUTPUT / f"{study}.webp", quality=88, method=6)
        image.resize((640, 360), LANCZOS).save(OUTPUT / f"{study}-640.webp", quality=86, method=6)
