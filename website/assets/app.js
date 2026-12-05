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
 // Exact QGIS reference extent: initial view and maximum zoom-out.
 const requestedExtent=[3209343.055,5372437.509,3362817.455,5532037.411];
 const referenceCenter=ol.extent.getCenter(requestedExtent);
 const mapElement=document.getElementById('map');
 const initialWidth=Math.max(1,mapElement.clientWidth),initialHeight=Math.max(1,mapElement.clientHeight);
 const maxOpeningResolution=Math.min(ol.extent.getWidth(requestedExtent)/initialWidth,ol.extent.getHeight(requestedExtent)/initialHeight);
 const dem=raster(config.dem,extent,1),hillshade=raster(config.hillshade,extent,.45);
 const map=new ol.Map({target:'map',layers:[dem,hillshade],view:new ol.View({projection,extent:requestedExtent,center:referenceCenter,resolution:maxOpeningResolution,maxResolution:maxOpeningResolution,enableRotation:false}),controls:new ol.Collection([new ol.control.Zoom()])});
 // A single initial fit is performed after vector extents are known; no postrender reset.
 window.addEventListener('resize',()=>map.updateSize());
 layerList.innerHTML='<div class="section-kicker">EPSG:31467 · COUCHES QGIS</div>';
 // DEM and hillshade are permanent base layers, not optional choices.
 const vectorHeading=document.createElement('div');vectorHeading.className='section-kicker';vectorHeading.textContent='VECTEURS · SYMBOLOGIE QGIS';layerList.appendChild(vectorHeading);
 const renderedLayers=new Map();
 const renderedBySource=new Map();
 for(const item of config.vector_layers||[]){
   const image=raster(item.file,extent,1);image.set('title',item.title);map.addLayer(image);
   renderedLayers.set(item.title,image);
   if(item.source){const key=item.source.toLowerCase();if(!renderedBySource.has(key))renderedBySource.set(key,[]);renderedBySource.get(key).push({image,item});}
   // Surface water/land is a permanent base layer, not a user toggle.
   if(!item.title.toLowerCase().replace(/[^a-z]/g,'').includes('surfacewaterland'))toggle(item.title,image);
 }
 const note=document.createElement('p');note.className='muted';note.textContent='Styles et étiquettes QGIS · projection EPSG:31467 · sans OSM';layerList.appendChild(note);
 // Cartographic label hierarchy: district -> subdistrict -> POI.
 // Water names stay visible throughout; labels never affect map extent.
 const labelStyles=new Map();
 function labelKind(title){
   const t=title.toLowerCase();
   if(/waterbody|river|stream|ocean|hydro|water.?name/.test(t))return 'water';
   if(/sub.?district|sub.?quarter|neighbou?rhood|sous.?quartier|quartier/.test(t))return 'subdistrict';
   if(/district/.test(t))return 'district';
   if(/poi|point.?of.?interest|place|location|landmark/.test(t))return 'poi';
   return 'other';
 }
 function labelField(source,preferred){
   const features=source.getFeatures();
   const fields=[preferred,'name','Name','NAME','nom','Nom','NOM','label','Label','title','Title','district','subdistrict'].filter(Boolean);
   return fields.find(field=>features.some(f=>{const v=f.get(field);return typeof v==='string'&&v.trim().length>0;}))||null;
 }
 function dynamicLabel(feature,resolution,field,kind){
   const value=feature.get(field);
   if(value===null||value===undefined||String(value).trim()==='')return null;
   const ratio=maxOpeningResolution/Math.max(resolution,0.001);
   // Exact same QGIS extent and zoom limit; only the names switch.
   if(kind==='district'&&ratio>=2.6)return null;
   if(kind==='subdistrict'&&(ratio<2.6||ratio>=9))return null;
   if(kind==='poi'&&ratio<9)return null;
   if(kind==='other'&&ratio<3.5)return null;
   const isWater=kind==='water';
   // A restrained typographic scale: POIs stay smaller than neighborhoods.
   const factor=Math.max(1,Math.min(1.3,Math.pow(ratio,.09)));
   const size=Math.round((isWater?15:kind==='district'?17:kind==='subdistrict'?14:kind==='poi'?11:12)*factor);
   const name=String(value).replace(/\s+/g,' ').trim();
   const key=kind+'|'+size+'|'+name;
   if(!labelStyles.has(key)){
     // Consistent cartographic family, with italic maritime names.
     const font=(isWater?'italic ':'')+(kind==='district'?'600 ':'500 ')+size+'px Georgia, serif';
     const color=isWater?'#f0f8fb':'#293334';
     const textOptions={
       text:name,font,overflow:false,
       fill:new ol.style.Fill({color}),
       stroke:new ol.style.Stroke({color:isWater?'#557f94':'rgba(250,246,233,.88)',width:isWater?2.5:2})
     };
     if(kind==='poi'){
       // Anchor the caption beneath the symbol, never over it.
       textOptions.textAlign='center';
       textOptions.textBaseline='top';
       textOptions.offsetY=12;
       textOptions.padding=[2,2,2,2];
     }
     labelStyles.set(key,new ol.style.Style({text:new ol.style.Text(textOptions)}));
   }
   return labelStyles.get(key);
 }
 let vectorExtent=ol.extent.createEmpty();
 const rr=await fetch('./data/layers.json');if(!rr.ok)throw Error('GeoJSON absents');const layers=await rr.json();let total=0;
 const hitStyle=new ol.style.Style({stroke:new ol.style.Stroke({color:'rgba(0,0,0,0.001)',width:9}),fill:new ol.style.Fill({color:'rgba(0,0,0,0.001)'}),image:new ol.style.Circle({radius:9,fill:new ol.style.Fill({color:'rgba(0,0,0,0.001)'})})});
 await Promise.all(layers.map(async item=>{const res=await fetch('./data/'+item.file);if(!res.ok)return;const geo=await res.json();total+=geo.features?.length||0;
  const source=new ol.source.Vector({features:new ol.format.GeoJSON().readFeatures(geo,{dataProjection:'EPSG:4326',featureProjection:projection})});
  if(source.getFeatures().length)ol.extent.extend(vectorExtent,source.getExtent());
  const candidates=renderedBySource.get((item.source||'').toLowerCase())||[];
  const match=candidates.find(x=>x.item.title.toLowerCase().replace(/[^a-z0-9]/g,'')===item.title.toLowerCase().replace(/[^a-z0-9]/g,''))||(candidates.length===1?candidates[0]:null);
  const matching=match?.image||renderedLayers.get(item.title);
  const kind=labelKind(item.title);
  const field=labelField(source,match?.item.label_field);
  if(field){
    const labelLayer=new ol.layer.Vector({
      source,declutter:true,
      style:(feature,resolution)=>dynamicLabel(feature,resolution,field,kind),
      visible:matching?matching.getVisible():true
    });
    map.addLayer(labelLayer);
    if(matching)matching.on('change:visible',()=>labelLayer.setVisible(matching.getVisible()));
  }
  const hit=new ol.layer.Vector({source,style:hitStyle,visible:matching?matching.getVisible():false});hit.set('title',item.title);map.addLayer(hit);
  if(matching)matching.on('change:visible',()=>hit.setVisible(matching.getVisible()));
 }));
 map.on('singleclick',e=>{let found=false;map.forEachFeatureAtPixel(e.pixel,(feature,layer)=>{if(found)return true;found=true;showFeature(feature.getProperties(),layer?.get('title')||'Objet');return true;},{hitTolerance:6});});
 // Requested initial extent and maximum zoom-out are enforced by the view.
 // Keep the entire viewport within the requested EPSG:31467 bounds.
 map.updateSize();
 map.getView().setCenter(referenceCenter);
 map.getView().setResolution(maxOpeningResolution);
 console.info('EPSG:31467 exact initial and maximum zoom-out extent',requestedExtent,'raster extent',extent);
 status.textContent=total.toLocaleString('fr-FR')+' OBJETS · '+renderedLayers.size+' COUCHES QGIS · EPSG:31467';
}catch(e){errorBox.hidden=false;errorBox.textContent=e.message;status.textContent='CARTE INDISPONIBLE';console.error(e);}}
init();
