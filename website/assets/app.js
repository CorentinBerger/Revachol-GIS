// OpenLayers map in the native projected QGIS coordinate system (meters).
const projDef='+proj=tmerc +lat_0=0 +lon_0=9 +k=1 +x_0=3500000 +y_0=0 +ellps=bessel +towgs84=598.1,73.7,418.2,0.202,0.045,-2.455,6.7 +units=m +no_defs +type=crs';
proj4.defs('EPSG:31467',projDef);
ol.proj.proj4.register(proj4);
const projection=ol.proj.get('EPSG:31467');
projection.setExtent([2500000,0,4500000,8000000]);
const layerList=document.getElementById('layer-list'),featureInfo=document.getElementById('feature-info'),errorBox=document.getElementById('map-error');
function safe(v){return String(v??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;','\'':'&#39;'}[c]));}
function showFeature(props,title){document.getElementById('feature-section').hidden=false;const entries=Object.entries(props||{}).filter(([k,v])=>v!==null&&v!==''&&v!==undefined);featureInfo.innerHTML='<div class="section-kicker">'+safe(title)+'</div><dl>'+entries.map(([k,v])=>'<dt>'+safe(k.replaceAll('_',' '))+'</dt><dd>'+safe(typeof v==='object'?JSON.stringify(v):v)+'</dd>').join('')+'</dl>';}
function raster(file,extent,opacity){return new ol.layer.Image({source:new ol.source.ImageStatic({url:'./data/'+file+'?v=labels-removed-after-render-fix-2',imageExtent:extent,projection}),opacity});}
function toggle(title,layers){const label=document.createElement('label');label.className='layer-toggle';label.innerHTML='<input type="checkbox" checked><span>'+safe(title)+'</span>';label.querySelector('input').addEventListener('change',e=>layers.forEach(layer=>layer.setVisible(e.target.checked)));layerList.appendChild(label);}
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
 layerList.innerHTML='';
 // DEM and hillshade are permanent base layers, not optional choices.

 const renderedLayers=new Map();
 const controlGroups={district:[],contour:[],transport:[],poi:[]};
 function controlKind(title,source=''){const t=(title+' '+source).toLowerCase();if(/district of revachol|subdistrict of revachol/.test(t))return 'district';if(/contour/.test(t))return 'contour';if(/transport|infrastructure/.test(t))return 'transport';if(/point of interest|\\bpoi\\b/.test(t))return 'poi';return null;}
 const renderedBySource=new Map();
 const filteredEntries={poi:[],transport:[]};
 for(const item of config.vector_layers||[]){
   const image=raster(item.file,extent,1);image.set('title',item.title);map.addLayer(image);
   renderedLayers.set(item.title,image);
   if(item.source){const key=item.source.toLowerCase();if(!renderedBySource.has(key))renderedBySource.set(key,[]);renderedBySource.get(key).push({image,item});}
   const group=controlKind(item.title,item.source);
   if(group)controlGroups[group].push(image);
   if(item.filter_group&&filteredEntries[item.filter_group])filteredEntries[item.filter_group].push({image,item});
 }
 for(const [kind,title] of [['district','District of Revachol'],['contour','Contour'],['transport','Transport & infrastructure'],['poi','Point of interest']]){
   if(!controlGroups[kind].length)continue;
   if(!filteredEntries[kind]?.length){toggle(title,controlGroups[kind]);continue;}
   const group=filteredEntries[kind];
   const parent=document.createElement('label');
   parent.className='layer-toggle';
   parent.innerHTML='<input type="checkbox" checked><span>'+safe(title)+'</span>';
   layerList.appendChild(parent);
   const main=parent.querySelector('input');
   const choices=document.createElement('div');
   choices.style.cssText='padding-left:22px;display:grid;gap:7px;margin:2px 0 10px';
   layerList.appendChild(choices);
   const selections=new Map();
   const values=[...new Set(group.map(x=>String(x.item.filter_value)))].sort((a,b)=>a.localeCompare(b,'fr'));
   function isOfficial(value){return /^(1|true|t|yes|oui)$/i.test(String(value));}
   function refresh(){
     for(const entry of group){
       const visible=main.checked&&selections.get(String(entry.item.filter_value))?.checked;
       entry.image.setVisible(Boolean(visible));
     }
     for(const layer of map.getLayers().getArray())if(layer instanceof ol.layer.Vector)layer.changed();
     map.render();
   }
   function transportCategory(value){
     const normalized=String(value).trim().toLowerCase().replace(/[_-]+/g,' ').replace(/\s+/g,' ');
     if(normalized==='canal'||normalized==='canal tunnel')return 'Canals';
     if(normalized==='road'||normalized==='highway'||normalized==='tunnel')return 'Roads';
     if(normalized==='levee'||normalized==='dam')return 'Others';
     return String(value);
   }
   const displayGroups=new Map();
   for(const value of values){
     const display=kind==='poi'?(isOfficial(value)?'Official':'Unofficial'):transportCategory(value);
     if(!displayGroups.has(display))displayGroups.set(display,[]);
     displayGroups.get(display).push(value);
   }
   const order=kind==='transport'?['Canals','Roads','Others']:kind==='poi'?['Official','Unofficial']:[];
   const orderedGroups=[...displayGroups].sort((a,b)=>{const ia=order.indexOf(a[0]),ib=order.indexOf(b[0]);return (ia<0?order.length:ia)-(ib<0?order.length:ib)||a[0].localeCompare(b[0],'en');});
   for(const [display,groupValues] of orderedGroups){
     const label=document.createElement('label');label.className='layer-toggle';
     label.innerHTML='<input type="checkbox" checked><span>'+safe(display)+'</span>';
     const input=label.querySelector('input');input.addEventListener('change',refresh);
     for(const value of groupValues)selections.set(value,input);
     choices.appendChild(label);
   }
   main.addEventListener('change',refresh);
   // Labels and click targets use the same category selection as the images.
   filteredEntries[kind].refresh=refresh;
   filteredEntries[kind].isSelected=value=>{
     const key=kind==='poi'?(isOfficial(value)?values.find(isOfficial):values.find(v=>!isOfficial(v))):String(value);
     return main.checked&&Boolean(selections.get(key)?.checked);
   };
 }
 // QGIS-like label rules. Scale denominators use OpenLayers' 0.28 mm/pixel.
 // This controls text only: never change the EPSG:31467 view or raster symbology.
 const labelStyles=new Map();
 function labelKind(title){
   const t=title.toLowerCase().replace(/[_-]/g,' ');
   if(/waterbody.?names?/.test(t))return 'water';
   if(/sub.?district|sub.?quarter|neighbou?rhood|sous.?quartier/.test(t))return 'subdistrict';
   if(/district/.test(t))return 'district';
   if(/\bpoi\b|point.?of.?interest/.test(t))return 'poi';
   if(/\bpeak\b|summit|mountain.?top/.test(t))return 'peak';
   return null; // No transport, infrastructure or other incidental labels.
 }
 function labelField(source,preferred,kind){
   const features=source.getFeatures();
   if(!features.length)return null;
   const keys=[...new Set(features.slice(0,30).flatMap(f=>f.getKeys()))];
   // GeoPackage naming fields are not necessarily called "name".
   const wanted=[preferred,'name','nom','label','title',
     kind==='district'?'district_name':null,
     kind==='subdistrict'?'subdistrict_name':null,
     kind==='district'?'district':null,
     kind==='subdistrict'?'subdistrict':null].filter(Boolean);
   const usable=key=>features.some(f=>{const v=f.get(key);return typeof v==='string'&&v.trim().length>0;});
   for(const name of wanted){
     const key=keys.find(k=>k.toLowerCase()===name.toLowerCase());
     if(key&&usable(key))return key;
   }
   const candidates=keys.filter(k=>/name|nom|label|district|quarter|quartier|title/i.test(k)&&usable(k));
   return candidates[0]||null;
 }
 const scaleFromResolution=resolution=>resolution/0.00028;
 function dynamicLabel(feature,resolution,field,kind){
   const value=feature.get(field);
   if(value===null||value===undefined||String(value).trim()==='')return null;
   const scale=scaleFromResolution(resolution);
   // Districts give way to subdistricts, then POI names.
   // 1:300000 is the POI lower-zoom limit; 1:1000 is the close-zoom limit.
   if(kind==='district'&&scale<300000)return null;
   if(kind==='subdistrict'&&(scale>=300000||scale<75000))return null;
   if((kind==='poi'||kind==='grih')&&(scale>300000||scale<1000))return null;
   if(kind==='water'&&scale<1000)return null;
   const name=String(value).replace(/\s+/g,' ').trim();
   // 8 pt and 5 pt at 96 CSS dpi, corresponding to QGIS font sizes.
   const size=(kind==='poi'||kind==='grih'||kind==='peak')?6.67:10.67;
   const key=kind+'|'+name;
   if(!labelStyles.has(key)){
     const isWater=kind==='water';
     const options={
       text:name,
       font:(isWater?'400 10.67px "OCR A Extended","OCR A Std",monospace':
         '400 '+size+'px RussoOne,Impact,sans-serif'),
       fill:new ol.style.Fill({color:isWater?'#24648e':'#22292b'}),
       // White QGIS-style text buffers: 1 mm for water, 0.4 mm for districts.
       stroke:new ol.style.Stroke({color:'#fff',width:isWater?3.78:(kind==='district'||kind==='subdistrict'?1.51:0)}),
       overflow:false
     };
     if(kind==='poi'||kind==='grih'){
       options.textAlign='center';
       options.textBaseline='top';
       options.offsetY=12;
     }
     labelStyles.set(key,new ol.style.Style({text:new ol.style.Text(options)}));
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
  const match=candidates.find(x=>x.item.title.toLowerCase().replace(/[^a-z0-9]/g,'')===item.title.toLowerCase().replace(/[^a-z0-9]/g,''))||candidates[0]||null;
  const matching=match?.image||renderedLayers.get(item.title);
  const kind=labelKind(item.title)||labelKind(match?.item.title||'')||(/grih/i.test(item.title+' '+(item.source||''))?'grih':null);
  const filterGroup=candidates.find(x=>x.item.filter_group)?.item.filter_group;
  const filterField=candidates.find(x=>x.item.filter_field)?.item.filter_field;
  const grihTransport=filterGroup==='transport';
  const field=labelField(source,match?.item.label_field,kind|| (grihTransport?'grih':null));
  const selected=feature=>!filterGroup||!filteredEntries[filterGroup]?.isSelected||
    filteredEntries[filterGroup].isSelected(feature.get(filterField));
  if((kind||grihTransport)&&(field||grihTransport)){
    const labelLayer=new ol.layer.Vector({
      source,declutter:true,
      style:(feature,resolution)=>{
        if(!selected(feature))return null;
        if(grihTransport&&!kind){
          const props=feature.getProperties();
          const isTerminal=Object.entries(props).some(([key,value])=>/type_infrastructure|type|category|name|nom|label/i.test(key)&&/grih[\\s_-]*terminal/i.test(String(value??'')));
          if(!isTerminal)return null;
          const nameField=field||Object.keys(props).find(key=>/name|nom|label|title/i.test(key)&&typeof props[key]==='string'&&props[key].trim());
          if(nameField)return dynamicLabel(feature,resolution,nameField,'grih');
          const scale=scaleFromResolution(resolution);
          return scale<=300000&&scale>=1000?new ol.style.Style({text:new ol.style.Text({text:'GRIH terminal',font:'400 6.67px RussoOne,Impact,sans-serif',fill:new ol.style.Fill({color:'#22292b'}),textAlign:'center',textBaseline:'top',offsetY:12})}):null;
        }
        return dynamicLabel(feature,resolution,field,kind);
      },
      visible:filterGroup?true:(matching?matching.getVisible():true)
    });
    map.addLayer(labelLayer);
    if(!filterGroup&&matching)matching.on('change:visible',()=>labelLayer.setVisible(matching.getVisible()));
  }
  const hit=new ol.layer.Vector({source,style:feature=>selected(feature)?hitStyle:null,visible:filterGroup?true:(matching?matching.getVisible():false)});hit.set('title',item.title);map.addLayer(hit);
  if(!filterGroup&&matching)matching.on('change:visible',()=>hit.setVisible(matching.getVisible()));
 }));
 map.on('singleclick',e=>{let found=false;map.forEachFeatureAtPixel(e.pixel,(feature,layer)=>{if(found)return true;found=true;showFeature(feature.getProperties(),layer?.get('title')||'Objet');return true;},{hitTolerance:6});});
 // Requested initial extent and maximum zoom-out are enforced by the view.
 // Keep the entire viewport within the requested EPSG:31467 bounds.
 map.updateSize();
 map.getView().setCenter(referenceCenter);
 map.getView().setResolution(maxOpeningResolution);
 console.info('EPSG:31467 exact initial and maximum zoom-out extent',requestedExtent,'raster extent',extent);

}catch(e){errorBox.hidden=false;errorBox.textContent=e.message;console.error(e);}}
init();
