/**
 * Modul indeks & pencarian atribut spasial (kelurahan, jaringan jalan, bangunan/fasilitas).
 * Mengarahkan peta otomatis ke objek yang dipilih pengguna.
 */
window.WebGISSearch = (function () {
  const statsUtil = window.WebGISStats;
  let searchItems = [];

  function buildIndex(layersMap) {
    const items = [];

    // 0. Batas Kecamatan Purwokerto Selatan
    const kecEntry = layersMap.get('batas_kecamatan_pwt_selatan');
    if (kecEntry) {
      for (const f of kecEntry.source.getFeatures()) {
        items.push({
          category: 'Kecamatan',
          priority: 0,
          title: f.get('nama') || 'Kecamatan Purwokerto Selatan',
          subtitle: `Batas Luar Kecamatan · Kode ${f.get('kode_kec') || '33.02.24'}`,
          searchText: 'kecamatan purwokerto selatan 33.02.24 banyumas batas luar',
          layerCfg: kecEntry.config,
          primaryFeature: f,
          features: [f],
          extent: f.getGeometry().getExtent(),
          maxZoom: 15
        });
      }
    }

    // 0b. Indeks Fasilitas & Lokasi Penting (POI)
    for (const entry of layersMap.values()) {
      if (!entry.config.isPoiLayer) continue;
      for (const f of entry.source.getFeatures()) {
        const title = f.get('nama_poi') || f.get('name') || entry.config.displayName;
        const kat = f.get('kategori_poi') || entry.config.displayName;
        const kel = f.get('kelurahan_wilayah') || '';
        const street = f.get('addr_stree') || '';
        const amenity = f.get('amenity') || '';
        const shop = f.get('shop') || '';
        const osmId = String(f.get('osm_id') || '');
        const sub = [kat, kel, street].filter(Boolean).join(' · ');
        items.push({
          category: entry.config.displayName.split(' ')[0] === 'Tempat'
            ? (entry.config.poiCategory === 'makan' ? 'Makan' : entry.config.poiCategory === 'ibadah' ? 'Ibadah' : 'Umum')
            : entry.config.displayName.split(' ')[0],
          priority: 1,
          title,
          subtitle: sub,
          searchText: `${title} ${kat} ${kel} ${street} ${amenity} ${shop} ${osmId} ${entry.config.poiCategory}`.toLowerCase(),
          layerCfg: entry.config,
          primaryFeature: f,
          features: [f],
          extent: f.getGeometry().getExtent(),
          maxZoom: 18
        });
      }
    }

    // 1. Indeks 7 Kelurahan (prioritas teratas)
    for (const entry of layersMap.values()) {
      if (entry.config.group !== 'admin') continue;
      for (const f of entry.source.getFeatures()) {
        const nama = f.get('nama') || entry.config.displayName;
        const kode = f.get('kode_kd') || '';
        const kel = f.get('kel_desa') || '';
        items.push({
          category: 'Kelurahan',
          priority: 1,
          title: nama,
          subtitle: `Kode ${kode} · Kec. Purwokerto Selatan`,
          searchText: `${nama} ${kel} ${kode} kelurahan`.toLowerCase(),
          layerCfg: entry.config,
          primaryFeature: f,
          features: [f],
          extent: f.getGeometry().getExtent(),
          maxZoom: 16
        });
      }
    }

    // 2. Indeks Ruas Jalan Bernama (dikelompokkan per nama jalan & kelas agar rapi)
    const roadEntry = layersMap.get('line_highway_pwt_selatan');
    if (roadEntry) {
      const groupedRoads = new Map();
      for (const f of roadEntry.source.getFeatures()) {
        const name = (f.get('name') || '').trim();
        const altName = (f.get('alt_name') || '').trim();
        const intName = (f.get('int_name') || '').trim();
        const hw = (f.get('highway') || '').trim();
        const osmId = (f.get('osm_id') || '').trim();

        const displayName = name || altName || intName;
        if (displayName) {
          const groupKey = `${displayName.toLowerCase()}||${hw}`;
          if (!groupedRoads.has(groupKey)) {
            groupedRoads.set(groupKey, {
              title: displayName,
              alt: [altName, intName].filter(Boolean).join(' / '),
              hw,
              features: [],
              extent: ol.extent.createEmpty()
            });
          }
          const grp = groupedRoads.get(groupKey);
          grp.features.push(f);
          ol.extent.extend(grp.extent, f.getGeometry().getExtent());
        } else if (osmId) {
          items.push({
            category: 'Jalan',
            priority: 4,
            title: `Ruas ${hw || 'jalan'} #${osmId}`,
            subtitle: `OSM ID ${osmId} · Kelas: ${hw || '-'}`,
            searchText: `osm ${osmId} ${hw}`.toLowerCase(),
            layerCfg: roadEntry.config,
            primaryFeature: f,
            features: [f],
            extent: f.getGeometry().getExtent(),
            maxZoom: 18
          });
        }
      }

      for (const grp of groupedRoads.values()) {
        items.push({
          category: 'Jalan',
          priority: 2,
          title: grp.title,
          subtitle: `Kelas: ${grp.hw || '-'} (${grp.features.length} segmen)`,
          searchText: `${grp.title} ${grp.alt} ${grp.hw} jalan`.toLowerCase(),
          layerCfg: roadEntry.config,
          primaryFeature: grp.features[0],
          features: grp.features,
          extent: grp.extent,
          maxZoom: 17
        });
      }
    }

    // 3. Indeks Bangunan / Fasilitas Bernama & Khusus
    const bldEntry = layersMap.get('clip_pwt_selatan');
    if (bldEntry) {
      for (const f of bldEntry.source.getFeatures()) {
        const name = (f.get('name') || '').trim();
        const amenity = (f.get('amenity') || '').trim();
        const shop = (f.get('shop') || '').trim();
        const office = (f.get('office') || '').trim();
        const building = (f.get('building') || '').trim();
        const street = (f.get('addr_stree') || '').trim();
        const subdi = (f.get('addr_subdi') || '').trim();
        const postc = (f.get('addr_postc') || '').trim();
        const brand = (f.get('brand') || '').trim();
        const operator = (f.get('operator') || '').trim();
        const osmId = (f.get('osm_id') || '').trim();

        const hasMeaningfulName = name && !/^\d+$/.test(name);
        if (hasMeaningfulName || amenity || shop || office || (building && building !== 'yes')) {
          const title = statsUtil.getFeatureTitle(f, bldEntry.config);
          const subParts = [amenity || shop || office || building, street, subdi, osmId ? `#${osmId}` : ''].filter(Boolean);
          items.push({
            category: amenity || (building && building !== 'yes') ? 'Fasilitas' : 'Bangunan',
            priority: hasMeaningfulName ? 2 : 3,
            title,
            subtitle: subParts.join(' · '),
            searchText: `${title} ${name} ${amenity} ${shop} ${office} ${building} ${street} ${subdi} ${postc} ${brand} ${operator} ${osmId}`.toLowerCase(),
            layerCfg: bldEntry.config,
            primaryFeature: f,
            features: [f],
            extent: f.getGeometry().getExtent(),
            maxZoom: 18
          });
        }
      }
    }

    searchItems = items;
    return searchItems.length;
  }

  function query(text, limit = 12) {
    const q = (text || '').trim().toLowerCase();
    if (!q) return [];
    const tokens = q.split(/\s+/).filter(Boolean);

    const matches = [];
    for (const item of searchItems) {
      let ok = true;
      for (const tk of tokens) {
        if (!item.searchText.includes(tk)) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;

      // Skor relevansi: kecocokan awal judul lebih diutamakan
      const startsBonus = item.title.toLowerCase().startsWith(q) ? 0 : 1;
      matches.push({ item, score: item.priority * 10 + startsBonus });
    }

    matches.sort((a, b) => a.score - b.score || a.item.title.localeCompare(b.item.title));
    return matches.slice(0, limit).map(m => m.item);
  }

  // Pencarian cepat khusus OSM ID yang tidak berada di indeks bernama
  function findExactByOsmId(queryText) {
    const clean = (queryText || '').trim().replace(/^#/, '').toLowerCase();
    if (!/^\d{5,}$/.test(clean)) return [];
    const mapMod = window.WebGISMap;
    const layersMap = mapMod.getLayersMap();
    const extra = [];

    for (const entry of layersMap.values()) {
      if (entry.config.group === 'admin' || entry.config.isBoundaryOutline) continue;
      for (const f of entry.source.getFeatures()) {
        if (String(f.get('osm_id') || '') === clean) {
          extra.push({
            category: entry.config.id === 'line_highway_pwt_selatan' ? 'Jalan' : 'Bangunan',
            title: statsUtil.getFeatureTitle(f, entry.config),
            subtitle: `OSM ID ${clean} · ${entry.config.displayName}`,
            layerCfg: entry.config,
            primaryFeature: f,
            features: [f],
            extent: f.getGeometry().getExtent(),
            maxZoom: 19
          });
          if (extra.length >= 5) return extra;
        }
      }
    }
    return extra;
  }

  return {
    buildIndex,
    query,
    findExactByOsmId
  };
})();
