/**
 * Mesin Peta OpenLayers v10 untuk WebGIS Kecamatan Purwokerto Selatan.
 * Mengelola basemap, layer vektor QGIS, popup interaktif, highlight objek, dan kontrol navigasi.
 */
window.WebGISMap = (function () {
  const cfg = window.WEBGIS_CONFIG;
  const statsUtil = window.WebGISStats;

  let map = null;
  let popupOverlay = null;
  let highlightSource = null;
  let hoverSource = null;
  let borderHoverSource = null;
  let kelurahanLabelLayer = null;
  let kelurahanLabelSource = null;
  let lastHoveredFeature = null;
  let lastBorderSignature = '';
  let adminLayersLoadedCount = 0;

  const poiIconCache = new Map();

  const basemapLayers = new Map();
  const vectorLayersMap = new Map(); // id -> { config, layer, source, loaded }

  const callbacks = {
    onLoadProgress: null,
    onCoreReady: null,
    onAllLoaded: null,
    onPoiUpdated: null,
    onFeatureSelect: null,
    onSelectionClear: null,
    onLayersChanged: null
  };

  function getPoiIconDataUri(cat) {
    if (poiIconCache.has(cat)) return poiIconCache.get(cat);
    const meta = (cfg.poiIcons && cfg.poiIcons[cat]) || (cfg.poiIcons && cfg.poiIcons.umum);
    const uri = meta ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(meta.svg)}` : '';
    poiIconCache.set(cat, uri);
    return uri;
  }

  function createPoiStyleFunction(lcfg) {
    const iconSrc = getPoiIconDataUri(lcfg.poiCategory);
    const accent = lcfg.strokeColor || '#0d9488';
    const baseIcon = new ol.style.Icon({
      src: iconSrc,
      scale: 0.88,
      anchor: [0.5, 0.5]
    });

    return function (feature, resolution) {
      const showLabel = resolution <= 4.8; // Sekitar zoom 15+
      const rawName = String(feature.get('nama_poi') || feature.get('name') || '');
      const shortName = rawName.length > 26 ? `${rawName.slice(0, 24)}…` : rawName;

      return new ol.style.Style({
        image: baseIcon,
        text: showLabel && shortName
          ? new ol.style.Text({
              text: shortName,
              font: '600 11px Inter, Poppins, sans-serif',
              offsetY: 20,
              fill: new ol.style.Fill({ color: '#0f172a' }),
              stroke: new ol.style.Stroke({ color: 'rgba(255,255,255,0.96)', width: 3.5 })
            })
          : undefined,
        zIndex: accent ? 1 : 0
      });
    };
  }

  function createQgisStyle(lcfg) {
    if (lcfg.isPoiLayer) {
      return createPoiStyleFunction(lcfg);
    }
    if (lcfg.geomType === 'boundary-kec') {
      return [
        new ol.style.Style({
          stroke: new ol.style.Stroke({
            color: lcfg.haloColor || 'rgba(255,255,255,0.96)',
            width: lcfg.strokeWidth + 3.0,
            lineJoin: 'round',
            lineCap: 'round'
          })
        }),
        new ol.style.Style({
          stroke: new ol.style.Stroke({
            color: lcfg.strokeColor,
            width: lcfg.strokeWidth,
            lineDash: [12, 6],
            lineJoin: 'round',
            lineCap: 'round'
          })
        })
      ];
    }
    if (lcfg.geomType === 'boundary-kel') {
      return [
        new ol.style.Style({
          stroke: new ol.style.Stroke({
            color: lcfg.haloColor || 'rgba(255,255,255,0.85)',
            width: lcfg.strokeWidth + 2.0,
            lineJoin: 'round',
            lineCap: 'round'
          })
        }),
        new ol.style.Style({
          stroke: new ol.style.Stroke({
            color: lcfg.strokeColor,
            width: lcfg.strokeWidth,
            lineJoin: 'round',
            lineCap: 'round'
          })
        })
      ];
    }
    if (lcfg.geomType === 'line') {
      return new ol.style.Style({
        stroke: new ol.style.Stroke({
          color: lcfg.strokeColor,
          width: lcfg.strokeWidth
        })
      });
    }
    return new ol.style.Style({
      fill: new ol.style.Fill({
        color: lcfg.fillColor
      }),
      stroke: new ol.style.Stroke({
        color: lcfg.strokeColor,
        width: lcfg.strokeWidth
      })
    });
  }

  function createBasemaps() {
    const list = [];
    for (const bm of cfg.basemaps) {
      if (bm.type === 'none') continue;
      const source = new ol.source.XYZ({
        url: bm.url,
        attributions: bm.attributions,
        maxZoom: 20
      });
      const tileLayer = new ol.layer.Tile({
        source,
        visible: bm.id === 'google',
        zIndex: 0
      });
      tileLayer.set('basemapId', bm.id);
      basemapLayers.set(bm.id, tileLayer);
      list.push(tileLayer);
    }
    return list;
  }

  function chainBoundaryEdges(edges) {
    // Rangkai segmen tepi menjadi polyline bersambung agar garis putus-putus tampil mulus
    const adj = new Map();
    const used = new Array(edges.length).fill(false);

    edges.forEach((e, idx) => {
      if (!adj.has(e.ka)) adj.set(e.ka, []);
      if (!adj.has(e.kb)) adj.set(e.kb, []);
      adj.get(e.ka).push({ idx, toKey: e.kb, coord: e.b });
      adj.get(e.kb).push({ idx, toKey: e.ka, coord: e.a });
    });

    const chains = [];
    for (let i = 0; i < edges.length; i++) {
      if (used[i]) continue;
      used[i] = true;
      const start = edges[i];
      const line = [start.a, start.b];

      // Perpanjang ke depan dari ujung kanan
      let currKey = start.kb;
      while (true) {
        const next = (adj.get(currKey) || []).find(n => !used[n.idx]);
        if (!next) break;
        used[next.idx] = true;
        line.push(next.coord);
        currKey = next.toKey;
      }

      // Perpanjang ke belakang dari ujung kiri
      currKey = start.ka;
      while (true) {
        const prev = (adj.get(currKey) || []).find(n => !used[n.idx]);
        if (!prev) break;
        used[prev.idx] = true;
        line.unshift(prev.coord);
        currKey = prev.toKey;
      }

      chains.push(line);
    }
    return chains;
  }

  function buildKelurahanBorderSegments() {
    const outlineEntry = vectorLayersMap.get('garis_batas_kelurahan');
    if (!outlineEntry) return;

    const edgeMap = new Map();
    const kelMetaMap = new Map();

    const vKey = c => `${Math.round(c[0] * 10)},${Math.round(c[1] * 10)}`;

    for (const entry of vectorLayersMap.values()) {
      if (entry.config.group !== 'admin') continue;
      const feats = entry.source.getFeatures();
      if (!feats.length) continue;
      const f = feats[0];
      const id = entry.config.id;
      kelMetaMap.set(id, {
        id,
        nama: f.get('nama') || entry.config.displayName,
        kel: f.get('kel_desa') || entry.config.displayName,
        kode: f.get('kode_kd') || '-'
      });

      const geom = f.getGeometry();
      const polys = geom.getType() === 'Polygon' ? [geom.getCoordinates()] : geom.getCoordinates();
      for (const poly of polys) {
        for (const ring of poly) {
          for (let i = 0; i < ring.length - 1; i++) {
            const a = ring[i];
            const b = ring[i + 1];
            const ka = vKey(a);
            const kb = vKey(b);
            if (ka === kb) continue;
            const uk = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
            let rec = edgeMap.get(uk);
            if (!rec) {
              rec = { ka, kb, a, b, owners: new Set() };
              edgeMap.set(uk, rec);
            }
            rec.owners.add(id);
          }
        }
      }
    }

    const grouped = new Map();
    for (const rec of edgeMap.values()) {
      const ownersArr = [...rec.owners].sort();
      const gkey = ownersArr.join('|');
      if (!grouped.has(gkey)) {
        grouped.set(gkey, { ownersArr, edges: [] });
      }
      grouped.get(gkey).edges.push(rec);
    }

    const segmentFeatures = [];
    for (const { ownersArr, edges } of grouped.values()) {
      const chains = chainBoundaryEdges(edges);
      const metas = ownersArr.map(id => kelMetaMap.get(id)).filter(Boolean);
      const isShared = metas.length >= 2;
      const wilayahStr = metas.map(m => m.nama).join(' ↔ ');
      const kodeStr = metas.map(m => m.kode).join(' ↔ ');

      const feat = new ol.Feature({
        geometry: new ol.geom.MultiLineString(chains),
        border_type: isShared ? 'shared' : 'outer',
        jenis_batas: isShared ? 'Perbatasan Antar Kelurahan' : 'Batas Luar Kecamatan Purwokerto Selatan',
        wilayah_berbatasan: isShared ? wilayahStr : `${wilayahStr} (Batas Luar)`,
        kode_wilayah: kodeStr,
        kecamata: 'Purwokerto Selatan',
        kab_kota: 'Banyumas',
        provinsi: 'Jawa Tengah',
        nama: isShared ? `Perbatasan ${metas.map(m => m.kel).join(' - ')}` : `Batas Luar ${metas[0]?.nama || ''}`
      });
      segmentFeatures.push(feat);
    }

    outlineEntry.source.clear();
    outlineEntry.source.addFeatures(segmentFeatures);
  }

  function buildKelurahanLabels() {
    if (!kelurahanLabelSource) return;
    const labelFeatures = [];
    for (const entry of vectorLayersMap.values()) {
      if (entry.config.group !== 'admin') continue;
      const feats = entry.source.getFeatures();
      if (!feats.length) continue;
      const f = feats[0];
      const geom = f.getGeometry();
      let point = null;
      if (geom.getType() === 'Polygon') {
        point = geom.getInteriorPoint();
      } else if (geom.getType() === 'MultiPolygon') {
        const pts = geom.getInteriorPoints();
        point = pts.getPoint(0);
      } else {
        point = new ol.geom.Point(ol.extent.getCenter(geom.getExtent()));
      }
      const rawName = f.get('kel_desa') || f.get('ori_name') || entry.config.displayName;
      labelFeatures.push(
        new ol.Feature({
          geometry: point,
          labelText: String(rawName).replace(/^Kelurahan\s+/i, '')
        })
      );
    }
    kelurahanLabelSource.clear();
    kelurahanLabelSource.addFeatures(labelFeatures);
  }

  function findKelurahanNameAtCoord(coord3857) {
    for (const entry of vectorLayersMap.values()) {
      if (entry.config.group !== 'admin') continue;
      const feats = entry.source.getFeaturesAtCoordinate(coord3857);
      if (feats && feats.length) {
        return feats[0].get('nama') || entry.config.displayName;
      }
    }
    return null;
  }

  async function loadBundledPoiData() {
    const existingOsmIds = new Set();
    try {
      let geojson = window.WEBGIS_INLINE_DATA && window.WEBGIS_INLINE_DATA.poi_fasilitas;
      if (!geojson) {
        const resp = await fetch('data/poi_fasilitas.geojson');
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        geojson = await resp.json();
      }
      const fmt = new ol.format.GeoJSON({
        dataProjection: 'EPSG:4326',
        featureProjection: 'EPSG:3857'
      });
      const feats = fmt.readFeatures(geojson);
      for (const f of feats) {
        const cat = f.get('poi_category') || 'umum';
        const layerId = `poi_${cat}`;
        const entry = vectorLayersMap.get(layerId);
        if (entry) {
          entry.source.addFeature(f);
          const oid = f.get('osm_id');
          if (oid) existingOsmIds.add(String(oid));
        }
      }
      if (callbacks.onPoiUpdated) callbacks.onPoiUpdated('bundled');
    } catch (err) {
      console.warn('Gagal memuat poi_fasilitas:', err);
    }
    return existingOsmIds;
  }

  function classifyOverpassElement(tags) {
    const amenity = (tags.amenity || '').toLowerCase();
    const shop = (tags.shop || '').toLowerCase();
    const highway = (tags.highway || '').toLowerCase();
    const pt = (tags.public_transport || '').toLowerCase();
    const office = (tags.office || '').toLowerCase();
    const leisure = (tags.leisure || '').toLowerCase();

    if (['restaurant', 'cafe', 'fast_food', 'food_court', 'ice_cream'].includes(amenity) || ['bakery', 'pastry'].includes(shop)) {
      return { cat: 'makan', label: 'Tempat Makan & Kuliner' };
    }
    if (amenity === 'place_of_worship') {
      return { cat: 'ibadah', label: 'Tempat Ibadah' };
    }
    if (['school', 'kindergarten', 'college', 'university'].includes(amenity)) {
      return { cat: 'sekolah', label: 'Sekolah & Pendidikan' };
    }
    if (highway === 'bus_stop' || amenity === 'bus_station' || pt === 'platform' || pt === 'stop_position') {
      return { cat: 'halte', label: 'Halte & Terminal' };
    }
    if (
      ['hospital', 'clinic', 'doctors', 'dentist', 'pharmacy', 'bank', 'post_office', 'police', 'townhall', 'community_centre', 'marketplace', 'fuel'].includes(amenity) ||
      Boolean(office) ||
      ['park', 'stadium', 'playground'].includes(leisure)
    ) {
      return { cat: 'umum', label: 'Tempat Umum & Layanan' };
    }
    return null;
  }

  async function enrichPoisFromOverpass(existingOsmIds) {
    // Query bbox Kecamatan Purwokerto Selatan
    const [xmin, ymin, xmax, ymax] = cfg.kecamatanFullExtent;
    const bbox = `${ymin},${xmin},${ymax},${xmax}`;
    const query = `
      [out:json][timeout:18];
      (
        nwr["amenity"~"restaurant|cafe|fast_food|food_court|place_of_worship|school|kindergarten|college|university|bus_station|hospital|clinic|pharmacy|bank|post_office|police|townhall|community_centre|marketplace|fuel"](${bbox});
        node["highway"="bus_stop"](${bbox});
        node["public_transport"~"platform|stop_position"]["bus"="yes"](${bbox});
        nwr["shop"~"bakery|supermarket"](${bbox});
        nwr["leisure"="park"]["name"](${bbox});
      );
      out center 250;
    `;

    try {
      const resp = await fetch('https://overpass-api.de/api/interpreter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: `data=${encodeURIComponent(query)}`
      });
      if (!resp.ok) return;
      const data = await resp.json();
      if (!data || !Array.isArray(data.elements)) return;

      let added = 0;
      for (const el of data.elements) {
        const oid = String(el.id || '');
        if (!oid || existingOsmIds.has(oid)) continue;
        const tags = el.tags || {};
        const cls = classifyOverpassElement(tags);
        if (!cls) continue;

        const lat = el.type === 'node' ? el.lat : el.center?.lat;
        const lon = el.type === 'node' ? el.lon : el.center?.lon;
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

        const coord3857 = ol.proj.fromLonLat([lon, lat]);
        const kelName = findKelurahanNameAtCoord(coord3857);
        if (!kelName) continue; // Pastikan titik benar-benar di dalam 7 kelurahan Purwokerto Selatan

        const title = tags.name || tags.brand || (cls.cat === 'halte' ? 'Halte Bus' : cls.label);
        const feat = new ol.Feature({
          geometry: new ol.geom.Point(coord3857),
          osm_id: oid,
          osm_type: el.type,
          name: tags.name || '',
          nama_poi: title,
          poi_category: cls.cat,
          kategori_poi: cls.label,
          kelurahan_wilayah: kelName,
          amenity: tags.amenity || '',
          shop: tags.shop || '',
          religion: tags.religion || '',
          operator: tags.operator || '',
          addr_stree: tags['addr:street'] || '',
          addr_hou_1: tags['addr:housenumber'] || '',
          phone: tags.phone || '',
          website: tags.website || '',
          sumber_poi: 'OpenStreetMap (Overpass Live)'
        });

        const entry = vectorLayersMap.get(`poi_${cls.cat}`);
        if (entry) {
          entry.source.addFeature(feat);
          existingOsmIds.add(oid);
          added++;
        }
      }

      if (added > 0 && callbacks.onPoiUpdated) {
        callbacks.onPoiUpdated('overpass', added);
      }
    } catch (err) {
      // Tetap gunakan titik POI lokal jika offline atau Overpass sibuk
      console.warn('Enrichment Overpass dilewati (menggunakan data POI lokal):', err);
    }
  }

  function createQgisVectorLayers() {
    const list = [];
    const inlineStore = window.WEBGIS_INLINE_DATA || {};
    const geojsonFmt = new ol.format.GeoJSON({
      dataProjection: 'EPSG:4326',
      featureProjection: 'EPSG:3857'
    });

    const totalAdminCount = cfg.layers.filter(l => l.group === 'admin').length;
    const remoteLayers = cfg.layers.filter(l => Boolean(l.url) && !inlineStore[l.id]);
    const totalRemote = remoteLayers.length;
    let loadedRemote = 0;

    for (const lcfg of cfg.layers) {
      const inlineGeoJson = inlineStore[lcfg.id];
      let source;
      let isInline = false;

      if (inlineGeoJson) {
        isInline = true;
        const feats = geojsonFmt.readFeatures(inlineGeoJson);
        source = new ol.source.Vector({ features: feats });
        if (lcfg.group === 'admin') adminLayersLoadedCount++;
      } else if (lcfg.url) {
        source = new ol.source.Vector({
          url: lcfg.url,
          format: geojsonFmt
        });
      } else {
        source = new ol.source.Vector();
      }

      const LayerClass = lcfg.renderMode === 'vectorImage' ? ol.layer.VectorImage : ol.layer.Vector;
      const layer = new LayerClass({
        source,
        style: createQgisStyle(lcfg),
        opacity: lcfg.opacity,
        visible: lcfg.visible,
        zIndex: lcfg.zIndex
      });
      layer.set('layerId', lcfg.id);
      layer.set('layerConfig', lcfg);

      const entry = {
        config: { ...lcfg },
        layer,
        source,
        loaded: isInline || !lcfg.url
      };
      vectorLayersMap.set(lcfg.id, entry);
      list.push(layer);

      if (isInline || !lcfg.url) continue;

      source.once('featuresloadend', () => {
        entry.loaded = true;
        if (lcfg.group === 'admin') {
          adminLayersLoadedCount++;
          if (adminLayersLoadedCount === totalAdminCount) {
            finalizeAdminDerivedLayers();
          }
        }
        loadedRemote++;
        if (callbacks.onLoadProgress) {
          callbacks.onLoadProgress(loadedRemote, totalRemote, entry, false);
        }
        if (loadedRemote === totalRemote && callbacks.onAllLoaded) {
          callbacks.onAllLoaded(vectorLayersMap, false);
        }
      });

      source.once('featuresloaderror', () => {
        entry.loaded = true;
        loadedRemote++;
        if (callbacks.onLoadProgress) {
          callbacks.onLoadProgress(loadedRemote, totalRemote, entry, true);
        }
        if (loadedRemote === totalRemote && callbacks.onAllLoaded) {
          callbacks.onAllLoaded(vectorLayersMap, true);
        }
      });
    }

    return { list, totalRemote, totalAdminCount };
  }

  let derivedBuilt = false;
  function finalizeAdminDerivedLayers() {
    if (derivedBuilt) return;
    derivedBuilt = true;
    buildKelurahanBorderSegments();
    buildKelurahanLabels();
    loadBundledPoiData().then(ids => enrichPoisFromOverpass(ids));
    if (callbacks.onCoreReady) callbacks.onCoreReady(vectorLayersMap);
  }

  function highlightStyleFunction(feature) {
    const gtype = feature.getGeometry().getType();
    if (gtype === 'Point') {
      return [
        new ol.style.Style({
          image: new ol.style.Circle({
            radius: 20,
            fill: new ol.style.Fill({ color: 'rgba(13, 148, 136, 0.22)' }),
            stroke: new ol.style.Stroke({ color: '#0d9488', width: 3 })
          })
        })
      ];
    }
    if (gtype === 'LineString' || gtype === 'MultiLineString') {
      return [
        new ol.style.Style({
          stroke: new ol.style.Stroke({ color: '#ffffff', width: 7 })
        }),
        new ol.style.Style({
          stroke: new ol.style.Stroke({ color: '#0d9488', width: 4 })
        })
      ];
    }
    return [
      new ol.style.Style({
        fill: new ol.style.Fill({ color: 'rgba(20, 184, 166, 0.28)' }),
        stroke: new ol.style.Stroke({ color: '#ffffff', width: 4.5 })
      }),
      new ol.style.Style({
        stroke: new ol.style.Stroke({ color: '#0d9488', width: 2.5 })
      })
    ];
  }

  function hoverStyleFunction(feature) {
    const gtype = feature.getGeometry().getType();
    if (gtype === 'Point') {
      return new ol.style.Style({
        image: new ol.style.Circle({
          radius: 17,
          fill: new ol.style.Fill({ color: 'rgba(20, 184, 166, 0.14)' }),
          stroke: new ol.style.Stroke({ color: '#0d9488', width: 2 })
        })
      });
    }
    if (gtype === 'LineString' || gtype === 'MultiLineString') {
      return new ol.style.Style({
        stroke: new ol.style.Stroke({ color: '#14b8a6', width: 3.5 })
      });
    }
    return new ol.style.Style({
      fill: new ol.style.Fill({ color: 'rgba(20, 184, 166, 0.12)' }),
      stroke: new ol.style.Stroke({ color: '#0d9488', width: 2 })
    });
  }

  function borderHoverStyleFunction(feature) {
    const isOuter = feature.get('border_type') === 'outer' || Boolean(feature.get('kode_kec'));
    const mainColor = isOuter ? '#e11d48' : '#0284c7';
    return [
      new ol.style.Style({
        stroke: new ol.style.Stroke({
          color: 'rgba(255, 255, 255, 0.96)',
          width: 8
        })
      }),
      new ol.style.Style({
        stroke: new ol.style.Stroke({
          color: mainColor,
          width: 4.5
        })
      })
    ];
  }

  function init(options = {}) {
    Object.assign(callbacks, options);

    const basemaps = createBasemaps();
    const { list: vectors, totalRemote, totalAdminCount } = createQgisVectorLayers();

    hoverSource = new ol.source.Vector();
    const hoverLayer = new ol.layer.Vector({
      source: hoverSource,
      style: hoverStyleFunction,
      zIndex: 990
    });
    hoverLayer.set('isSystemLayer', true);

    borderHoverSource = new ol.source.Vector();
    const borderHoverLayer = new ol.layer.Vector({
      source: borderHoverSource,
      style: borderHoverStyleFunction,
      zIndex: 995
    });
    borderHoverLayer.set('isSystemLayer', true);

    kelurahanLabelSource = new ol.source.Vector();
    kelurahanLabelLayer = new ol.layer.Vector({
      source: kelurahanLabelSource,
      style: feature => new ol.style.Style({
        text: new ol.style.Text({
          text: feature.get('labelText') || '',
          font: '700 12.5px Poppins, Inter, sans-serif',
          fill: new ol.style.Fill({ color: '#0f172a' }),
          stroke: new ol.style.Stroke({ color: 'rgba(255, 255, 255, 0.96)', width: 4 })
        })
      }),
      zIndex: 102,
      declutter: false
    });
    kelurahanLabelLayer.set('isSystemLayer', true);

    highlightSource = new ol.source.Vector();
    const highlightLayer = new ol.layer.Vector({
      source: highlightSource,
      style: highlightStyleFunction,
      zIndex: 999
    });
    highlightLayer.set('isSystemLayer', true);

    const popupEl = document.getElementById('map-popup');
    popupOverlay = new ol.Overlay({
      element: popupEl,
      autoPan: {
        animation: { duration: 220 }
      }
    });

    const initialExtent3857 = ol.proj.transformExtent(
      cfg.qgisCanvasExtent,
      'EPSG:4326',
      'EPSG:3857'
    );

    const scaleControl = new ol.control.ScaleLine({
      units: 'metric',
      target: document.getElementById('map-scale-container')
    });

    const googleOverview = new ol.source.XYZ({
      url: 'https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}'
    });

    const overviewControl = new ol.control.OverviewMap({
      className: 'ol-overviewmap ol-custom-overviewmap',
      layers: [
        new ol.layer.Tile({
          source: googleOverview
        })
      ],
      collapseLabel: '\u00BB',
      label: '\u00AB',
      collapsed: window.innerWidth < 900,
      tipLabel: 'Peta Ikhtisar Wilayah'
    });

    map = new ol.Map({
      target: 'map',
      layers: [...basemaps, ...vectors, kelurahanLabelLayer, hoverLayer, borderHoverLayer, highlightLayer],
      overlays: [popupOverlay],
      controls: ol.control.defaults.defaults({
        zoom: false,
        attributionOptions: { collapsible: true }
      }).extend([scaleControl, overviewControl]),
      view: new ol.View({
        projection: 'EPSG:3857',
        center: ol.proj.fromLonLat([109.23795, -7.44276]),
        zoom: 14,
        minZoom: 11,
        maxZoom: 20
      })
    });

    map.getView().fit(initialExtent3857, {
      padding: [20, 20, 20, 20]
    });

    setupMapEvents();

    // Jika ke-7 kelurahan dimuat instan dari data JS inline, langsung bangun garis batas, label & POI
    if (adminLayersLoadedCount === totalAdminCount) {
      finalizeAdminDerivedLayers();
    }
    if (totalRemote === 0 && callbacks.onAllLoaded) {
      callbacks.onAllLoaded(vectorLayersMap, false);
    }

    return map;
  }

  function detectKelurahanAtCoordinate(coordinate) {
    const matches = [];
    for (const entry of vectorLayersMap.values()) {
      if (entry.config.group !== 'admin') continue;
      const feats = entry.source.getFeaturesAtCoordinate(coordinate);
      if (feats && feats.length) {
        matches.push(feats[0]);
      }
    }
    return matches;
  }

  function updateBorderTooltip(pixel, info) {
    const tooltip = document.getElementById('border-hover-tooltip');
    const badgeEl = document.getElementById('border-tooltip-badge');
    const textEl = document.getElementById('border-tooltip-text');
    const subEl = document.getElementById('border-tooltip-sub');
    const viewport = document.querySelector('.map-viewport-wrap');
    if (!tooltip || !viewport) return;

    if (!info) {
      tooltip.hidden = true;
      return;
    }

    badgeEl.textContent = info.badge;
    badgeEl.className = `border-tooltip-badge ${info.isOuter ? 'is-outer' : 'is-shared'}`;
    textEl.textContent = info.text;
    subEl.textContent = info.sub || '';
    tooltip.hidden = false;

    const vw = viewport.clientWidth;
    const vh = viewport.clientHeight;
    const tw = tooltip.offsetWidth || 240;
    const th = tooltip.offsetHeight || 64;
    const left = Math.min(Math.max(10, pixel[0] + 16), Math.max(10, vw - tw - 12));
    const top = pixel[1] + 16 + th > vh - 12
      ? Math.max(10, pixel[1] - th - 14)
      : Math.max(10, pixel[1] + 16);

    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${top}px`;
  }

  function setupMapEvents() {
    const coordEl = document.getElementById('coord-readout');
    const regionEl = document.getElementById('region-readout');
    const popupCloser = document.getElementById('popup-closer');

    popupCloser.addEventListener('click', () => {
      closePopup();
    });

    map.getViewport().addEventListener('mouseleave', () => {
      updateBorderTooltip(null, null);
      if (borderHoverSource) borderHoverSource.clear();
      if (hoverSource) hoverSource.clear();
      lastHoveredFeature = null;
      lastBorderSignature = '';
    });

    // Koordinat kursor real-time, deteksi wilayah, & deteksi garis perbatasan
    map.on('pointermove', evt => {
      if (evt.dragging) return;
      const lonLat = ol.proj.toLonLat(evt.coordinate);
      if (coordEl) {
        coordEl.innerHTML =
          `<span>Lat: ${lonLat[1].toFixed(5)}</span> &middot; ` +
          `<span>Lon: ${lonLat[0].toFixed(5)}</span> &middot; <span>EPSG:4326</span>`;
      }

      const insideKels = detectKelurahanAtCoordinate(evt.coordinate);

      // Prioritaskan deteksi ikon fasilitas (POI) di bawah kursor agar mudah di-hover/diklik
      const poiHit = map.forEachFeatureAtPixel(
        evt.pixel,
        (feature, layer) => {
          if (!layer || layer.get('isSystemLayer')) return null;
          if (layer.get('layerConfig')?.isPoiLayer) return { feature, layer };
          return null;
        },
        { hitTolerance: 8 }
      );

      if (poiHit) {
        if (lastBorderSignature !== '') {
          lastBorderSignature = '';
          borderHoverSource.clear();
        }
        updateBorderTooltip(null, null);
        if (regionEl) {
          regionEl.classList.remove('is-border-active');
          const kelName = poiHit.feature.get('kelurahan_wilayah') || (insideKels[0]?.get('kel_desa')) || '';
          regionEl.textContent = `POI: ${poiHit.feature.get('nama_poi') || poiHit.layer.get('layerConfig').displayName}${kelName ? ` (${kelName.replace(/^Kelurahan\s+/i, '')})` : ''}`;
        }
        map.getTargetElement().style.cursor = 'pointer';
        if (poiHit.feature !== lastHoveredFeature) {
          lastHoveredFeature = poiHit.feature;
          hoverSource.clear();
          hoverSource.addFeature(poiHit.feature.clone());
        }
        return;
      }

      // Kumpulkan deteksi batas wilayah (hitTolerance lebih lebar agar mudah dideteksi kursor)
      const boundarySegHits = [];
      let outerBoundaryHit = null;

      map.forEachFeatureAtPixel(
        evt.pixel,
        (feature, layer) => {
          if (!layer || layer.get('isSystemLayer')) return;
          const layerId = layer.get('layerId');
          const lcfg = layer.get('layerConfig');
          if (!lcfg) return;
          if (layerId === 'batas_kecamatan_pwt_selatan') {
            if (!outerBoundaryHit) outerBoundaryHit = feature;
          } else if (layerId === 'garis_batas_kelurahan') {
            if (!boundarySegHits.includes(feature)) boundarySegHits.push(feature);
          }
        },
        { hitTolerance: 10 }
      );

      if (boundarySegHits.length > 0 || outerBoundaryHit) {
        // Prioritaskan highlight garis perbatasan
        if (lastHoveredFeature !== null) {
          lastHoveredFeature = null;
          hoverSource.clear();
        }

        const sharedHits = boundarySegHits.filter(f => f.get('border_type') === 'shared');
        const outerSegHits = boundarySegHits.filter(f => f.get('border_type') === 'outer');

        let highlightTargets = [];
        let tooltipInfo = null;
        let regionStatus = '';

        if (sharedHits.length > 0) {
          highlightTargets = sharedHits;
          // Gabungkan nama kelurahan unik jika berada di titik pertemuan beberapa perbatasan
          const allNames = [];
          const allCodes = [];
          for (const sf of sharedHits) {
            const parts = String(sf.get('wilayah_berbatasan') || '').split(' ↔ ');
            const codes = String(sf.get('kode_wilayah') || '').split(' ↔ ');
            parts.forEach(p => { if (p && !allNames.includes(p)) allNames.push(p); });
            codes.forEach(c => { if (c && !allCodes.includes(c)) allCodes.push(c); });
          }
          const joinedNames = allNames.join(' ↔ ');
          tooltipInfo = {
            isOuter: false,
            badge: 'Perbatasan Kelurahan',
            text: joinedNames,
            sub: `Kode ${allCodes.join(' · ')}`
          };
          regionStatus = `Perbatasan: ${allNames.map(n => n.replace(/^Kelurahan\s+/i, '')).join(' ↔ ')}`;
        } else {
          highlightTargets = outerSegHits.length > 0 ? outerSegHits : [outerBoundaryHit];
          const outerKelNames = outerSegHits
            .map(f => String(f.get('wilayah_berbatasan') || '').replace(/\s*\(Batas Luar\)\s*$/i, ''))
            .filter(Boolean);
          const kelText = outerKelNames.length
            ? outerKelNames.join(' / ')
            : (insideKels[0] ? insideKels[0].get('nama') : 'Kecamatan Purwokerto Selatan');
          tooltipInfo = {
            isOuter: true,
            badge: 'Batas Luar Kec. Purwokerto Selatan',
            text: kelText,
            sub: 'Kode Kecamatan 33.02.24 · Kabupaten Banyumas'
          };
          regionStatus = `Batas Luar: ${kelText.replace(/^Kelurahan\s+/i, 'Kel. ')}`;
        }

        const sig = highlightTargets.map(f => ol.util.getUid(f)).join(',');
        if (sig !== lastBorderSignature) {
          lastBorderSignature = sig;
          borderHoverSource.clear();
          highlightTargets.forEach(f => borderHoverSource.addFeature(f.clone()));
        }

        if (regionEl) {
          regionEl.textContent = regionStatus;
          regionEl.classList.add('is-border-active');
        }
        updateBorderTooltip(evt.pixel, tooltipInfo);
        map.getTargetElement().style.cursor = 'pointer';
        return;
      }

      // Tidak berada pada garis perbatasan
      if (lastBorderSignature !== '') {
        lastBorderSignature = '';
        borderHoverSource.clear();
      }
      updateBorderTooltip(null, null);

      if (regionEl) {
        regionEl.classList.remove('is-border-active');
        if (insideKels.length > 0) {
          regionEl.textContent = `Wilayah: ${insideKels.map(f => f.get('kel_desa') || f.get('nama')).join(' / ')}`;
        } else {
          regionEl.textContent = 'Wilayah: Luar Kec. Pwt Selatan';
        }
      }

      // Cek fitur non-batas tepat di bawah kursor (toleransi normal 5px)
      const exactHit = map.forEachFeatureAtPixel(
        evt.pixel,
        (feature, layer) => {
          if (!layer || layer.get('isSystemLayer') || layer.get('layerConfig')?.isBoundaryOutline) return null;
          return { feature, layer };
        },
        { hitTolerance: 5 }
      );

      map.getTargetElement().style.cursor = exactHit ? 'pointer' : '';
      const hitFeature = exactHit ? exactHit.feature : null;
      if (hitFeature !== lastHoveredFeature) {
        lastHoveredFeature = hitFeature;
        hoverSource.clear();
        if (hitFeature) {
          hoverSource.addFeature(hitFeature.clone());
        }
      }
    });

    // Klik objek pada peta -> kumpulkan semua objek pada piksel (top-to-bottom)
    map.on('singleclick', evt => {
      const hits = [];
      const seen = new Set();

      map.forEachFeatureAtPixel(
        evt.pixel,
        (feature, layer) => {
          if (!layer || layer.get('isSystemLayer')) return;
          const layerId = layer.get('layerId');
          const lcfg = layer.get('layerConfig');
          if (!layerId || !lcfg) return;
          // Hindari duplikasi fitur yang sama pada satu layer
          const key = `${layerId}:${ol.util.getUid(feature)}`;
          if (seen.has(key)) return;
          seen.add(key);
          hits.push({ feature, layerCfg: lcfg, layer });
        },
        { hitTolerance: 6 }
      );

      if (hits.length === 0) {
        clearSelection();
        return;
      }

      // Urutkan berdasarkan zIndex layer tertinggi (topmost)
      hits.sort((a, b) => (b.layer.getZIndex() || 0) - (a.layer.getZIndex() || 0));
      selectFeatures(hits[0].feature, hits[0].layerCfg, evt.coordinate, hits);
    });
  }

  function showPopup(feature, layerCfg, coordinate) {
    const popupEl = document.getElementById('map-popup');
    const badgeEl = document.getElementById('popup-layer-badge');
    const titleEl = document.getElementById('popup-title');
    const contentEl = document.getElementById('popup-content');

    badgeEl.textContent = layerCfg.displayName;
    titleEl.textContent = statsUtil.getFeatureTitle(feature, layerCfg);

    const attrs = statsUtil.extractDisplayAttributes(feature, layerCfg, true);
    if (attrs.length === 0) {
      contentEl.innerHTML = '<p class="side-muted">Tidak ada atribut tambahan pada objek ini.</p>';
    } else {
      const rows = attrs.map(item => {
        const val = item.value;
        const safeVal = /^https?:\/\//i.test(val)
          ? `<a href="${statsUtil.escapeHtml(val)}" target="_blank" rel="noopener noreferrer" style="color:#0f766e;text-decoration:underline;">${statsUtil.escapeHtml(val)}</a>`
          : statsUtil.escapeHtml(val);
        return `<tr><td>${statsUtil.escapeHtml(item.label)}</td><td>${safeVal}</td></tr>`;
      }).join('');
      contentEl.innerHTML = `<table class="popup-table"><tbody>${rows}</tbody></table>`;
    }

    popupEl.hidden = false;
    popupOverlay.setPosition(coordinate);
  }

  function closePopup() {
    const popupEl = document.getElementById('map-popup');
    popupEl.hidden = true;
    if (popupOverlay) popupOverlay.setPosition(undefined);
  }

  function selectFeatures(primaryFeature, layerCfg, coordinate, overlapHits = [], extraHighlightFeatures = null) {
    highlightSource.clear();
    const toHighlight = extraHighlightFeatures && extraHighlightFeatures.length
      ? extraHighlightFeatures
      : [primaryFeature];

    for (const f of toHighlight) {
      highlightSource.addFeature(f.clone());
    }

    const anchorCoord = coordinate || ol.extent.getCenter(primaryFeature.getGeometry().getExtent());
    showPopup(primaryFeature, layerCfg, anchorCoord);

    if (callbacks.onFeatureSelect) {
      callbacks.onFeatureSelect({
        feature: primaryFeature,
        layerCfg,
        overlapHits,
        highlightFeatures: toHighlight
      });
    }
  }

  function clearSelection() {
    highlightSource.clear();
    closePopup();
    if (callbacks.onSelectionClear) {
      callbacks.onSelectionClear();
    }
  }

  function zoomToExtent(extent3857, maxZoom = 18) {
    if (!map || !extent3857 || ol.extent.isEmpty(extent3857)) return;
    map.getView().fit(extent3857, {
      padding: [56, 56, 56, 56],
      maxZoom,
      duration: 450
    });
  }

  function zoomToFeature(feature, maxZoom = 18) {
    if (!feature || !feature.getGeometry()) return;
    zoomToExtent(feature.getGeometry().getExtent(), maxZoom);
  }

  function fitQgisInitialExtent() {
    const ext = ol.proj.transformExtent(cfg.qgisCanvasExtent, 'EPSG:4326', 'EPSG:3857');
    zoomToExtent(ext, 16);
  }

  function fitKecamatanExtent() {
    const ext = ol.proj.transformExtent(cfg.kecamatanFullExtent, 'EPSG:4326', 'EPSG:3857');
    zoomToExtent(ext, 16);
  }

  function setBasemap(basemapId) {
    for (const [id, tileLayer] of basemapLayers.entries()) {
      tileLayer.setVisible(id === basemapId);
    }
  }

  function setLayerVisibility(layerId, visible) {
    const entry = vectorLayersMap.get(layerId);
    if (!entry) return;
    entry.config.visible = visible;
    entry.layer.setVisible(visible);
    if (callbacks.onLayersChanged) callbacks.onLayersChanged();
  }

  function setLayerOpacity(layerId, opacity) {
    const entry = vectorLayersMap.get(layerId);
    if (!entry) return;
    entry.config.opacity = opacity;
    entry.layer.setOpacity(opacity);
  }

  function setKelurahanLabelsVisible(visible) {
    if (kelurahanLabelLayer) {
      kelurahanLabelLayer.setVisible(Boolean(visible));
    }
  }

  function swapLayerOrder(layerId, direction) {
    const ordered = getLayersOrderedDesc();
    const idx = ordered.findIndex(item => item.config.id === layerId);
    if (idx === -1) return false;
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= ordered.length) return false;

    const current = ordered[idx];
    const target = ordered[targetIdx];
    const zCur = current.layer.getZIndex();
    const zTar = target.layer.getZIndex();

    current.layer.setZIndex(zTar);
    current.config.zIndex = zTar;
    target.layer.setZIndex(zCur);
    target.config.zIndex = zCur;

    if (callbacks.onLayersChanged) callbacks.onLayersChanged();
    return true;
  }

  function getLayersOrderedDesc() {
    return [...vectorLayersMap.values()].sort(
      (a, b) => (b.layer.getZIndex() || 0) - (a.layer.getZIndex() || 0)
    );
  }

  function zoomIn() {
    const view = map.getView();
    view.animate({ zoom: view.getZoom() + 1, duration: 220 });
  }

  function zoomOut() {
    const view = map.getView();
    view.animate({ zoom: view.getZoom() - 1, duration: 220 });
  }

  function updateSize() {
    if (map) {
      setTimeout(() => map.updateSize(), 60);
    }
  }

  return {
    init,
    getMap: () => map,
    getLayersMap: () => vectorLayersMap,
    getLayersOrderedDesc,
    setBasemap,
    setLayerVisibility,
    setLayerOpacity,
    setKelurahanLabelsVisible,
    swapLayerOrder,
    selectFeatures,
    clearSelection,
    zoomToExtent,
    zoomToFeature,
    fitQgisInitialExtent,
    fitKecamatanExtent,
    zoomIn,
    zoomOut,
    updateSize
  };
})();
