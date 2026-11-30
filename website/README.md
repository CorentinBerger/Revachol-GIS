# Revachol — site web

Cette version web est isolée dans `website/`. Les fichiers sources de QGIS, les GeoPackages et les rasters à la racine du dépôt ne sont jamais modifiés.

## Fonctionnement actuel

- OpenLayers affiche les fonds MNT et ombrage dans la projection native **EPSG:31467**.
- `scripts/render_qgis.py` produit aussi `revachol_vectors.png` avec les styles et étiquettes QGIS. Cette image est désormais affichée dans le site comme couche « Rendu cartographique QGIS ».
- `scripts/build_geojson.py` écrit des copies GeoJSON uniquement dans `website/data/`.
- Les couches GeoJSON individuelles sont activables/désactivables ; cliquer sur leurs objets permet de consulter les attributs.
- Les couches GeoJSON sont désactivées par défaut pour ne pas masquer ou dénaturer le rendu QGIS.

**Limitation actuelle :** le rendu QGIS est une seule image composite. Masquer une couche GeoJSON individuelle ne retire pas ses symboles de cette image. Pour voir et interroger les objets individuellement, activer la couche GeoJSON correspondante. Une prochaine étape consistera à rendre les couches QGIS séparément afin de synchroniser la visibilité et les attributs avec le rendu original.

## Développement local

Installer GDAL et QGIS Python, puis lancer depuis la racine du dépôt :

```bash
python3 website/scripts/build_geojson.py
QT_QPA_PLATFORM=offscreen /usr/bin/python3 website/scripts/render_qgis.py
python3 -m http.server 8000 --directory website
```

Ouvrir ensuite http://localhost:8000.

Le site utilise OpenLayers et Proj4 depuis des CDN. La police Russo One est fournie avec le dépôt.
