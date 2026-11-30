// OpenLayers map in the native projected QGIS coordinate system (meters).
const projDef='+proj=tmerc +lat_0=0 +lon_0=9 +k=1 +x_0=3500000 +y_0=0 +ellps=bessel +towgs84=598.1,73.7,418.2,0.202,0.045,-2.455,6.7 +units=m +no_defs +type=crs';
proj4.defs('EPSG:31467',projDef);
ol.proj.proj4.register(proj4);
const projection=ol.proj.get('EPSG:31467');
projection.setExtent([2500000,0,4500000,8000000]);
const layerList=document.getElementById('layer-list'),featureInfo=document.getElementById('feature-info'),status=document.getElementById('map-status'),errorBox=document.getElementById('map-error');
function safe(v){return String(v??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;','\'':'&#39;'}[c]));}
function showFeature(props,title){const entries=Object.entries(props||{}).filter(([k,v])=>v!==null&&v!==''&&v!==undefined);featureInfo.innerHTML='<div class="section-kicker">'+safe(title)+'</div><dl>'+entries.map(([k,v])=>'<dt>'+safe(k.replaceAll('_',' '))+'</dt><dd>'+safe(typeof v==='object'?JSON.stringify(v):v)+'</dd>').join('')+'</dl>';}
function raster(file,extent,opacity){return new ol.layer.Image({source:new ol.source.ImageStatic({url:'./data/'+file,imageExtent:extent,projection}),opacity});}
function toggle(title,layer){const label=document.createElement('label');label.className='layer-toggle';label.innerHTML='<input type="checkbox" checked><span>'+safe(title)+'</span>';label.querySelector('input').addEventListener('change',e=>layer.setVisible(e.target.checked));layerList.appendChild(label);}
async function init(){try{
 const response=await fetch('./data/qgis_composite.json');if(!response.ok)throw Error('Manifeste QGIS absent');
 const config=await response.json();if(config.crs!=='EPSG:31467')throw Error('EPSG:31467 attendu');
 const [[xmin,ymin],[xmax,ymax]]=config.bounds;const extent=[xmin,ymin,xmax,ymax];
 if(!extent.every(Number.isFinite)||xmax<=xmin||ymax<=ymin)throw Error('Emprise EPSG:31467 invalide');
 const dem=raster(config.dem,extent,1),hillshade=raster(config.hillshade,extent,.45);
 const map=new ol.Map({target:'map',layers:[dem,hillshade],view:new ol.View({projection,center:ol.extent.getCenter(extent),resolution:Math.max((xmax-xmin)/850,(ymax-ymin)/600),enableRotation:false}),controls:new ol.Collection([new ol.control.Zoom()])});
 // A single initial fit is performed after vector extents are known; no postrender reset.
 window.addEventListener('resize',()=>map.updateSize());
 layerList.innerHTML='<div class="section-kicker">EPSG:31467 · COUCHES QGIS</div>';
 const backgroundLabel=document.createElement('label');backgroundLabel.className='layer-toggle';backgroundLabel.innerHTML='<input type="checkbox" checked><span>MNT + ombrage</span>';backgroundLabel.querySelector('input').addEventListener('change',e=>{dem.setVisible(e.target.checked);hillshade.setVisible(e.target.checked);});layerList.appendChild(backgroundLabel);
 const vectorHeading=document.createElement('div');vectorHeading.className='section-kicker';vectorHeading.textContent='VECTEURS · SYMBOLOGIE QGIS';layerList.appendChild(vectorHeading);
 const renderedLayers=new Map();
 for(const item of config.vector_layers||[]){
   const image=raster(item.file,extent,1);image.set('title',item.title);map.addLayer(image);
   renderedLayers.set(item.title,image);toggle(item.title,image);
 }
 const note=document.createElement('p');note.className='muted';note.textContent='Styles et étiquettes QGIS · projection EPSG:31467 · sans OSM';layerList.appendChild(note);
 let vectorExtent=ol.extent.createEmpty();
 const rr=await fetch('./data/layers.json');if(!rr.ok)throw Error('GeoJSON absents');const layers=await rr.json();let total=0;
 const hitStyle=new ol.style.Style({stroke:new ol.style.Stroke({color:'rgba(0,0,0,0.001)',width:9}),fill:new ol.style.Fill({color:'rgba(0,0,0,0.001)'}),image:new ol.style.Circle({radius:9,fill:new ol.style.Fill({color:'rgba(0,0,0,0.001)'})})});
 await Promise.all(layers.map(async item=>{const res=await fetch('./data/'+item.file);if(!res.ok)return;const geo=await res.json();total+=geo.features?.length||0;
  const source=new ol.source.Vector({features:new ol.format.GeoJSON().readFeatures(geo,{dataProjection:'EPSG:4326',featureProjection:projection})});
  if(source.getFeatures().length)ol.extent.extend(vectorExtent,source.getExtent());
  const matching=renderedLayers.get(item.title);
  const hit=new ol.layer.Vector({source,style:hitStyle,visible:matching?matching.getVisible():false});hit.set('title',item.title);map.addLayer(hit);
  if(matching)matching.on('change:visible',()=>hit.setVisible(matching.getVisible()));
 }));
 map.on('singleclick',e=>{let found=false;map.forEachFeatureAtPixel(e.pixel,(feature,layer)=>{if(found)return true;found=true;showFeature(feature.getProperties(),layer?.get('title')||'Objet');return true;},{hitTolerance:6});});
 // Reference map: centered, close-up city view on the first frame.
 // Fit the visible city geometries once, after all vector data have loaded.
 map.updateSize();
 const cityExtent=!ol.extent.isEmpty(vectorExtent)?vectorExtent:extent;
 const cityWidth=ol.extent.getWidth(cityExtent),cityHeight=ol.extent.getHeight(cityExtent);
 if(cityWidth>0&&cityHeight>0){
   // Define the opening geographic extent around the city's center, rather
   // than changing the zoom control or applying an extra resolution multiplier.
   const center=ol.extent.getCenter(cityExtent);
   const openingWidth=cityWidth*(0.18/1.1)*4;
   const openingHeight=cityHeight*(0.18/1.1)*4;
   const openingExtent=[center[0]-openingWidth/2,center[1]-openingHeight/2,
                        center[0]+openingWidth/2,center[1]+openingHeight/2];
   map.getView().fit(openingExtent,{size:map.getSize(),padding:[16,16,16,16],nearest:false});
 }
 console.info('EPSG:31467 city framing',cityExtent,'raster extent',extent);
 status.textContent=total.toLocaleString('fr-FR')+' OBJETS · '+renderedLayers.size+' COUCHES QGIS · EPSG:31467';
}catch(e){errorBox.hidden=false;errorBox.textContent=e.message;status.textContent='CARTE INDISPONIBLE';console.error(e);}}
init();
