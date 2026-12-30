/**
 * Modul perhitungan statistik spasial real-time (luas geodesik, panjang jalan, klasifikasi)
 * dan pemformatan atribut dari data GeoJSON asli.
 */
window.WebGISStats = (function () {
  const cfg = window.WEBGIS_CONFIG;

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatNumber(num, decimals = 2) {
    return Number(num).toLocaleString('id-ID', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    });
  }

  function formatInt(num) {
    return Number(num).toLocaleString('id-ID');
  }

  function getGeometryAreaSqM(geometry) {
    if (!geometry) return 0;
    const type = geometry.getType();
    if (type === 'Polygon' || type === 'MultiPolygon') {
      return Math.abs(ol.sphere.getArea(geometry, { projection: 'EPSG:3857' }));
    }
    return 0;
  }

  function getGeometryLengthM(geometry) {
    if (!geometry) return 0;
    const type = geometry.getType();
    if (type === 'LineString' || type === 'MultiLineString') {
      return Math.abs(ol.sphere.getLength(geometry, { projection: 'EPSG:3857' }));
    }
    return 0;
  }

  function getFeatureTitle(feature, layerCfg) {
    const props = feature.getProperties();
    if (layerCfg.isPoiLayer) {
      return props.nama_poi || props.name || layerCfg.displayName;
    }
    if (layerCfg.id === 'garis_batas_kelurahan') {
      return props.wilayah_berbatasan || props.nama || layerCfg.displayName;
    }
    if (layerCfg.group === 'admin' || layerCfg.group === 'boundary') {
      return props.nama || props.kel_desa || layerCfg.displayName;
    }
    if (layerCfg.id === 'line_highway_pwt_selatan') {
      const hwLabel = props.highway ? `Jalan (${props.highway})` : 'Ruas Jalan';
      return props.name || props.alt_name || props.int_name || hwLabel;
    }
    if (props.name && !/^\d+$/.test(String(props.name).trim())) {
      return props.name;
    }
    if (props.amenity) return `Fasilitas (${props.amenity})`;
    if (props.shop) return `Toko / Usaha (${props.shop})`;
    if (props.office) return `Perkantoran (${props.office})`;
    if (props.building && props.building !== 'yes') {
      return `Bangunan (${props.building})`;
    }
    return `Objek Bangunan #${props.osm_id || props.full_id || ''}`;
  }

  function getFeatureSubtitle(feature, layerCfg) {
    const props = feature.getProperties();
    if (layerCfg.isPoiLayer) {
      const parts = [];
      if (props.kategori_poi) parts.push(props.kategori_poi);
      if (props.kelurahan_wilayah) parts.push(props.kelurahan_wilayah);
      return parts.join(' · ') || layerCfg.displayName;
    }
    if (layerCfg.id === 'garis_batas_kelurahan') {
      return `${props.jenis_batas || 'Batas Wilayah'} · Kode ${props.kode_wilayah || '-'}`;
    }
    if (layerCfg.id === 'batas_kecamatan_pwt_selatan') {
      return `Kabupaten ${props.kab_kota || 'Banyumas'} · Kode ${props.kode_kec || '33.02.24'}`;
    }
    if (layerCfg.group === 'admin' || layerCfg.group === 'boundary') {
      return `${props.kecamata || 'Purwokerto Selatan'} · Kode ${props.kode_kd || '-'}`;
    }
    if (layerCfg.id === 'line_highway_pwt_selatan') {
      const parts = [];
      if (props.highway) parts.push(`Kelas: ${props.highway}`);
      if (props.surface) parts.push(`Permukaan: ${props.surface}`);
      if (props.osm_id) parts.push(`OSM #${props.osm_id}`);
      return parts.join(' · ') || layerCfg.qgisName;
    }
    const parts = [];
    if (props.building) parts.push(`building: ${props.building}`);
    if (props.amenity) parts.push(`amenity: ${props.amenity}`);
    if (props.addr_stree) parts.push(props.addr_stree);
    if (props.osm_id) parts.push(`OSM #${props.osm_id}`);
    return parts.join(' · ') || layerCfg.qgisName;
  }

  function extractDisplayAttributes(feature, layerCfg, forPopup) {
    const raw = feature.getProperties();
    const keys = Object.keys(raw).filter(k => {
      if (k === 'geometry') return false;
      const val = raw[k];
      if (val === undefined || val === null || String(val).trim() === '') return false;
      if (forPopup && cfg.hiddenInPopup.has(k)) return false;
      return true;
    });

    // Urutkan berdasarkan priorityFields lalu sisanya alfabetis
    keys.sort((a, b) => {
      const ia = cfg.priorityFields.indexOf(a);
      const ib = cfg.priorityFields.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b);
    });

    const limited = forPopup ? keys.slice(0, 8) : keys;
    return limited.map(k => ({
      key: k,
      label: cfg.fieldLabels[k] || k,
      value: String(raw[k])
    }));
  }

  function computeLayerStats(layersMap) {
    const kelurahanStats = [];
    let totalAreaSqM = 0;

    for (const lcfg of cfg.layers) {
      if (lcfg.group !== 'admin') continue;
      const entry = layersMap.get(lcfg.id);
      if (!entry) continue;
      const features = entry.source.getFeatures();
      if (!features.length) continue;
      const f = features[0];
      const props = f.getProperties();
      const areaSqM = getGeometryAreaSqM(f.getGeometry());
      totalAreaSqM += areaSqM;
      kelurahanStats.push({
        id: lcfg.id,
        qgisName: lcfg.qgisName,
        nama: props.nama || lcfg.displayName,
        kelDesa: props.kel_desa || lcfg.displayName,
        kodeKd: props.kode_kd || '-',
        jenisKd: props.jenis_kd || 'Kelurahan',
        kecamata: props.kecamata || 'Purwokerto Selatan',
        kabKota: props.kab_kota || 'Banyumas',
        provinsi: props.provinsi || 'Jawa Tengah',
        fillColor: lcfg.fillColor,
        areaSqM,
        areaKm2: areaSqM / 1e6,
        areaHa: areaSqM / 1e4,
        feature: f
      });
    }

    kelurahanStats.sort((a, b) => b.areaSqM - a.areaSqM);

    // Hitung statistik jalan
    const roadEntry = layersMap.get('line_highway_pwt_selatan');
    const roadFeatures = roadEntry ? roadEntry.source.getFeatures() : [];
    let totalRoadM = 0;
    const roadByClass = new Map();
    const namedRoads = new Set();

    for (const f of roadFeatures) {
      const len = getGeometryLengthM(f.getGeometry());
      totalRoadM += len;
      const hw = f.get('highway') || 'lainnya';
      const cur = roadByClass.get(hw) || { count: 0, lengthM: 0 };
      cur.count += 1;
      cur.lengthM += len;
      roadByClass.set(hw, cur);
      const rname = f.get('name');
      if (rname) namedRoads.add(rname);
    }

    const highwaySummary = [...roadByClass.entries()]
      .map(([type, info]) => ({ type, count: info.count, lengthKm: info.lengthM / 1000 }))
      .sort((a, b) => b.lengthKm - a.lengthKm);

    // Hitung statistik bangunan / poligon
    const bldEntry = layersMap.get('clip_pwt_selatan');
    const bldFeatures = bldEntry ? bldEntry.source.getFeatures() : [];
    let totalBldAreaSqM = 0;
    let namedBuildings = 0;
    const amenityCounts = new Map();
    const specialBuildingCounts = new Map();

    for (const f of bldFeatures) {
      totalBldAreaSqM += getGeometryAreaSqM(f.getGeometry());
      const nm = f.get('name');
      if (nm && String(nm).trim() !== '') namedBuildings++;
      const am = f.get('amenity');
      if (am) amenityCounts.set(am, (amenityCounts.get(am) || 0) + 1);
      const bt = f.get('building');
      if (bt && bt !== 'yes') {
        specialBuildingCounts.set(bt, (specialBuildingCounts.get(bt) || 0) + 1);
      }
    }

    return {
      kelurahanStats,
      totalAreaSqM,
      totalAreaKm2: totalAreaSqM / 1e6,
      totalAreaHa: totalAreaSqM / 1e4,
      roadCount: roadFeatures.length,
      totalRoadKm: totalRoadM / 1000,
      uniqueRoadNames: namedRoads.size,
      highwaySummary,
      buildingCount: bldFeatures.length,
      buildingAreaKm2: totalBldAreaSqM / 1e6,
      namedBuildings,
      amenityCounts: [...amenityCounts.entries()].sort((a, b) => b[1] - a[1]),
      specialBuildingCounts: [...specialBuildingCounts.entries()].sort((a, b) => b[1] - a[1])
    };
  }

  return {
    escapeHtml,
    formatNumber,
    formatInt,
    getGeometryAreaSqM,
    getGeometryLengthM,
    getFeatureTitle,
    getFeatureSubtitle,
    extractDisplayAttributes,
    computeLayerStats
  };
})();
