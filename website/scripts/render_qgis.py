#!/usr/bin/env python3
"""Render QGIS layers with their original symbology for the static Leaflet site."""
import json
import os
from PIL import Image
from pathlib import Path
from qgis.core import (
    QgsApplication, QgsProject, QgsCoordinateReferenceSystem,
    QgsCoordinateTransform, QgsRectangle, QgsMapSettings,
    QgsMapRendererSequentialJob, QgsLayerTreeLayer, QgsNullSymbolRenderer
)
from qgis.PyQt.QtCore import QSize, Qt
from qgis.PyQt.QtGui import QColor

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "website" / "data"
OUT.mkdir(parents=True, exist_ok=True)
app = QgsApplication([], False)
app.initQgis()
project = QgsProject.instance()
if not project.read(str(ROOT / "disco_elysium_revachol_GIS.qgz")):
    raise RuntimeError("Unable to open QGIS project")
target = QgsCoordinateReferenceSystem("EPSG:31467")
tree = project.layerTreeRoot()
EXCLUDED_RASTERS = {"revachol_mapmax.tif", "revachol_west-jamrock_zaum.tif"}
nodes = [n for n in tree.findLayers() if n.layer() and n.layer().isValid() and Path(n.layer().source().split("|")[0]).name.lower() not in EXCLUDED_RASTERS]
if not nodes:
    raise RuntimeError("No valid layers in QGIS project. Check source paths.")
# Compute the city extent from visible vector geometries, not large raster footprints.
extent = QgsRectangle()
for node in nodes:
    layer = node.layer()
    if not node.isVisible() or layer.type() == layer.RasterLayer or layer.name() == "OSM Standard":
        continue
    try:
        tr = QgsCoordinateTransform(layer.crs(), target, project)
        r = tr.transformBoundingBox(layer.extent())
        if not r.isEmpty() and all(abs(v) < 1e7 for v in (r.xMinimum(), r.xMaximum(), r.yMinimum(), r.yMaximum())):
            extent.combineExtentWith(r)
    except Exception as e:
        print("Skipping extent", layer.name(), e)
if extent.isEmpty():
    raise RuntimeError("No usable map extent")
print("Vector city extent:", extent.toString(), flush=True)
pad = max(extent.width(), extent.height()) * .035
extent.grow(pad)
# Fixed aspect ratio for consistent pixel alignment of all rendered layers.
width = 3400
height = max(900, min(3900, round(width * extent.height() / max(extent.width(), 1e-9))))
settings = QgsMapSettings()
settings.setDestinationCrs(target)
settings.setExtent(extent)
settings.setOutputSize(QSize(width, height))
settings.setOutputDpi(260)
settings.setBackgroundColor(QColor(0, 0, 0, 0))
settings.setFlag(QgsMapSettings.Antialiasing, True)
actual = settings.visibleExtent()
bounds = [[actual.xMinimum(), actual.yMinimum()], [actual.xMaximum(), actual.yMaximum()]]
# Raster backgrounds are rendered separately from vector labels and symbols.
# This prevents the opaque DEM from obscuring the hillshade or waterbody text.
visible = [n.layer() for n in nodes if n.isVisible() and n.layer().name() != "OSM Standard"]
rasters = {Path(l.source().split("|")[0]).name.lower(): l for l in visible if l.type() == l.RasterLayer}
required = ("revachol_dem.tif", "revachol_hillshade.tif")
if any(name not in rasters for name in required):
    raise RuntimeError("Required DEM and hillshade missing from QGIS project")

def render(filename, layers):
    settings.setLayers(layers)
    job = QgsMapRendererSequentialJob(settings)
    job.start()
    job.waitForFinished()
    png = OUT / (Path(filename).stem + ".png")
    if not job.renderedImage().save(str(png), "PNG"):
        raise RuntimeError("Failed to save " + filename)
    with Image.open(png) as img:
        img.save(OUT / filename, "WEBP", quality=86, method=5)
    png.unlink()

# Raster appearance is taken from the original QGIS raster renderers.
render("revachol_dem.webp", [rasters[required[0]]])
render("revachol_hillshade.webp", [rasters[required[1]]])
# Export each vector separately with its original QGIS symbology and labels.
# The OpenLayers controls then toggle the real QGIS rendering for each layer.
# The QGIS layer tree is top-first; reverse it for bottom-to-top display.
vector_layers = [n.layer() for n in reversed(nodes)
                 if n.layer().type() != n.layer().RasterLayer
                 and n.layer().name() != "OSM Standard"
                 and (n.isVisible() or n.layer().name() == "District of Revachol")]
vector_manifest = []
for i, layer in enumerate(vector_layers):
    if layer.name().casefold() == "waterbody names":
        # Preserve label configuration, but render absolutely no feature symbols.
        layer.setRenderer(QgsNullSymbolRenderer())
    label_field = None
    if layer.labelsEnabled() and layer.labeling():
        try:
            label_settings = layer.labeling().settings()
            if label_settings.fieldName and not label_settings.isExpression:
                label_field = label_settings.fieldName
        except Exception as e:
            print("Unable to read label field", layer.name(), e, flush=True)
    # Keep every static vector image free of baked labels, including
    # District, Subdistrict and Peak. Text is handled by OpenLayers.
    if layer.labelsEnabled():
        layer.setLabelsEnabled(False)
    source_name = Path(layer.source().split("|")[0]).name.lower()
    filter_group = ("poi" if "revachol_poi" in source_name else
                    "transport" if "revachol_transport-infrastructure" in source_name else None)
    wanted_field = "official" if filter_group == "poi" else "type_infrastructure"
    field_name = next((f.name() for f in layer.fields() if f.name().casefold() == wanted_field), None) if filter_group else None
    if filter_group and field_name:
        original_subset = layer.subsetString()
        values = sorted({str(int(f[field_name])) if filter_group == "poi" and isinstance(f[field_name], bool) else str(f[field_name]) for f in layer.getFeatures() if f[field_name] is not None}, key=str.casefold)
        for j, value in enumerate(values):
            escaped = value.replace("'", "''")
            condition = '"' + field_name.replace('"', '""') + '" = ' + (escaped if filter_group == "poi" and escaped in ("0", "1") else "'" + escaped + "'")
            combined = "(" + original_subset + ") AND (" + condition + ")" if original_subset else condition
            if not layer.setSubsetString(combined):
                raise RuntimeError("Unable to filter " + layer.name() + " by " + field_name)
            filename = f"qgis_vector_{i:02d}_filter_{j:02d}.webp"
            render(filename, [layer])
            vector_manifest.append({"title": layer.name(), "file": filename,
                                    "source": Path(layer.source().split("|")[0]).name,
                                    "label_field": label_field,
                                    "filter_group": filter_group,
                                    "filter_field": field_name, "filter_value": value})
        layer.setSubsetString(original_subset)
    else:
        filename = f"qgis_vector_{i:02d}.webp"
        render(filename, [layer])
        vector_manifest.append({"title": layer.name(), "file": filename,
                                "source": Path(layer.source().split("|")[0]).name,
                                "label_field": label_field})
    print("Rendered QGIS vector", layer.name(), "->", filename, flush=True)
manifest = {"bounds": bounds, "crs": "EPSG:31467", "dem": "revachol_dem.webp",
            "hillshade": "revachol_hillshade.webp", "vector_layers": vector_manifest,
            "layers": [l.name() for l in visible],
            "excluded": sorted(EXCLUDED_RASTERS) + ["OSM Standard"]}
(OUT / "qgis_composite.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
print("Rendered independent QGIS styled vector layers and DEM/hillshade", flush=True)
os._exit(0)
