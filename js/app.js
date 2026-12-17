(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const status = (message) => { $("status").textContent = message; };
  const tehsilSelect = $("tehsil");
  const villageSelect = $("villageSelect");
  const villageManual = $("villageManual");
  const gataInput = $("gata");
  let allFeatures = [];
  let loadedLabel = "";
  let parcelLayer = null;
  let markerLayer = null;

  if (typeof L === "undefined") {
    status("Leaflet load नहीं हुआ। Internet connection जाँचें और page reload करें।");
    return;
  }

  const map = L.map("map", { center:[25.3176,82.9739], zoom:12, scrollWheelZoom:true });
  markerLayer = L.layerGroup();
  const street = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom:19,
    attribution:'&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>'
  });
  const satellite = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {
    maxZoom:19,
    attribution:'Tiles &copy; <a href="https://www.esri.com/" target="_blank" rel="noopener noreferrer">Esri</a> and its imagery providers'
  });
  street.addTo(map);
  L.control.layers(
    {"Street (OpenStreetMap)":street,"Satellite (Esri)":satellite},
    null,{collapsed:false,position:"topright"}
  ).addTo(map);
  map.on("baselayerchange",e=>{
    $("mapMode").textContent = e.layer === satellite ? "Esri Satellite View" : "OpenStreetMap Street View";
  });
  markerLayer.addTo(map);

  function safeText(v){return String(v == null ? "" : v);}
  function norm(v){return safeText(v).toLowerCase().trim().replace(/\s+/g,"");}
  function keyNorm(v){return safeText(v).toLowerCase().replace(/[^a-z0-9]/g,"");}
  function findProp(props, names){
    if(!props || typeof props !== "object") return null;
    const wanted=names.map(keyNorm);
    for(const key of Object.keys(props)) if(wanted.includes(keyNorm(key))) return props[key];
    return null;
  }
  function getGata(p){return findProp(p,["gata","gata_no","gata_number","khasra","khasra_no","plot_no","plotnumber","parcel_id"]);}
  function getVillage(p){return findProp(p,["village","village_name","mauza","mauza_name","revenue_village"]);}
  function getVillageCode(p){return findProp(p,["village_code","lgd_code","census_code","villagecode"]);}
  function escapeHtml(v){return safeText(v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[c]));}

  async function loadVillageDirectory(){
    const files={
      sadar:"data/varanasi/directory/sadar.json",
      pindra:"data/varanasi/directory/pindra.json",
      rajatalab:"data/varanasi/directory/rajatalab.json"
    };
    const file=files[tehsilSelect.value];
    villageSelect.innerHTML='<option value="">Village list load हो रही है...</option>';
    try{
      const response=await fetch(file);
      if(!response.ok) throw new Error("directory file not found");
      const rows=await response.json();
      villageSelect.innerHTML='<option value="">गाँव चुनें</option>';
      rows.forEach(row=>{
        const option=document.createElement("option");
        const villageName = row.name_hi || row.name || row.village || "";
        const villageCode = row.village_code == null ? "" : String(row.village_code);
        option.value = villageCode || villageName;
        option.textContent = villageName + (villageCode ? " (" + villageCode + ")" : "");
        option.dataset.name = villageName;
        option.dataset.code = villageCode;
        villageSelect.appendChild(option);
      });
      $("villageDirectoryStatus").textContent = rows.length
        ? rows.length + " official directory records loaded."
        : "Official report में गाँवों की सूची उपलब्ध है, लेकिन JSON directory में अभी import pending है। नीचे manually गाँव लिख सकते हैं।";
    }catch(err){
      villageSelect.innerHTML='<option value="">Directory उपलब्ध नहीं</option>';
      $("villageDirectoryStatus").textContent="Village directory file load नहीं हुई। GitHub Pages पर data files upload हैं या नहीं, जाँचें।";
    }
  }
  tehsilSelect.addEventListener("change",loadVillageDirectory);
  villageSelect.addEventListener("change",()=>{
    const option=villageSelect.options[villageSelect.selectedIndex];
    if(option && option.dataset.name) villageManual.value=option.dataset.name;
  });
  loadVillageDirectory();

  function renderMatches(features,label){
    if(parcelLayer) map.removeLayer(parcelLayer);
    markerLayer.clearLayers();
    const requestedGata=norm(gataInput.value);
    const requestedVillage=norm(villageManual.value);
    const selectedVillageCode=villageSelect.value;
    const matches=[];
    let hasVillageFields=false;

    features.forEach(feature=>{
      if(!feature || !feature.geometry) return;
      const props=feature.properties || {};
      const plotNo=getGata(props);
      const village=getVillage(props);
      const villageCode=getVillageCode(props);
      if(village!==null || villageCode!==null) hasVillageFields=true;
      const gataOK=norm(plotNo)===requestedGata;
      const villageNameOK=!requestedVillage || village===null || norm(village)===requestedVillage;
      const villageCodeOK=!selectedVillageCode || villageCode===null || safeText(villageCode)===selectedVillageCode;
      if(gataOK && villageNameOK && villageCodeOK) matches.push(feature);
    });

    if(!matches.length){
      status("Matching parcel नहीं मिला। Gata number और GeoJSON properties (gata/khasra/plot_no, village/village_code) जाँचें।");
      if(requestedVillage && !hasVillageFields) status("इस GeoJSON में village field नहीं है; गाँव का exact matching verify नहीं किया जा सकता। Gata search से match नहीं मिला।");
      return;
    }

    parcelLayer=L.geoJSON(matches,{
      style:{color:"#e58b00",weight:3,fillColor:"#ffdf55",fillOpacity:.32},
      onEachFeature:(feature,layer)=>{
        const p=feature.properties||{};
        layer.bindPopup(
          "<b>गाटा / खसरा:</b> "+escapeHtml(getGata(p))+
          "<br><b>गाँव:</b> "+escapeHtml(getVillage(p) || "डेटा में नहीं")+
          "<br><b>Village code:</b> "+escapeHtml(getVillageCode(p) || "डेटा में नहीं")+
          "<br><small>Source: "+escapeHtml(label)+"</small>"
        );
      }
    }).addTo(map);
    const bounds=parcelLayer.getBounds();
    if(bounds.isValid()) map.fitBounds(bounds.pad(.2),{maxZoom:19});
    $("dataStatus").textContent="GIS data: "+features.length+" features";
    status(matches.length+" parcel match मिले। यह uploaded GIS dataset है; सरकारी सत्यापन/source अलग से जाँचें।");
  }

  $("searchBtn").addEventListener("click",()=>{
    if(!villageManual.value.trim()){status("पहले गाँव / मौजा का नाम चुनें या लिखें।");return;}
    if(!gataInput.value.trim()){status("गाटा / खसरा नंबर भरें।");return;}
    if(!allFeatures.length){status("अभी GIS parcel dataset लोड नहीं है। Authorized GeoJSON file चुनें।");return;}
    renderMatches(allFeatures,loadedLabel || "Uploaded GeoJSON");
  });
  gataInput.addEventListener("keydown",e=>{if(e.key==="Enter") $("searchBtn").click();});

  $("geoFile").addEventListener("change",async e=>{
    const file=e.target.files && e.target.files[0];
    if(!file)return;
    try{
      const data=JSON.parse(await file.text());
      const list=data.type==="Feature" ? [data] : data.type==="FeatureCollection" && Array.isArray(data.features) ? data.features : null;
      if(!list) throw new Error("Valid GeoJSON Feature या FeatureCollection नहीं है।");
      allFeatures=list.filter(f=>f && f.type==="Feature" && f.geometry);
      if(!allFeatures.length) throw new Error("इस file में geometry वाला feature नहीं मिला।");
      loadedLabel=file.name;
      $("dataStatus").textContent="GIS data: "+allFeatures.length+" features";
      if(parcelLayer) map.removeLayer(parcelLayer);
      status(file.name+" लोड हुई: "+allFeatures.length+" features. अब गाँव और Gata डालकर खोजें।");
    }catch(err){
      allFeatures=[];loadedLabel="";
      $("dataStatus").textContent="GIS data: invalid";
      status("GeoJSON error: "+err.message);
      $("geoFile").value="";
    }
  });

  $("clearBtn").addEventListener("click",()=>{
    allFeatures=[];loadedLabel="";
    if(parcelLayer){map.removeLayer(parcelLayer);parcelLayer=null;}
    markerLayer.clearLayers();
    $("geoFile").value="";gataInput.value="";
    $("dataStatus").textContent="GIS data: not loaded";
    status("Search result और selected GIS data साफ कर दिया गया।");
  });

  map.whenReady(()=>{setTimeout(()=>map.invalidateSize(),150);});
  window.addEventListener("resize",()=>map.invalidateSize());
  status("Map तैयार है। Layer control से Street / Satellite चुनें। GIS boundary दिखाने के लिए authorized GeoJSON जरूरी है।");
})();