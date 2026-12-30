/**
 * Kontroler utama UI Portal WebGIS Kecamatan Purwokerto Selatan.
 * Menghubungkan peta OpenLayers, panel layer, pencarian, dashboard statistik, dan tabel informasi.
 */
(function () {
  const cfg = window.WEBGIS_CONFIG;
  const statsUtil = window.WebGISStats;
  const mapMod = window.WebGISMap;
  const searchMod = window.WebGISSearch;

  let currentSelected = null;
  let currentStats = null;

  document.addEventListener('DOMContentLoaded', () => {
    initThemeToggle();
    initNavigation();
    initToolbarAndSidebars();
    initInfoTabs();
    initMapEngine();
  });

  function initThemeToggle() {
    const btn = document.getElementById('btn-theme-toggle');
    if (!btn) return;
    const labelEl = btn.querySelector('.theme-label');

    function syncButton(isDark) {
      btn.setAttribute('aria-pressed', String(isDark));
      btn.setAttribute('aria-label', isDark ? 'Ganti ke mode terang' : 'Ganti ke mode gelap');
      if (labelEl) labelEl.textContent = isDark ? 'Terang' : 'Gelap';
    }

    syncButton(document.documentElement.getAttribute('data-theme') === 'dark');

    btn.addEventListener('click', () => {
      const currentlyDark = document.documentElement.getAttribute('data-theme') === 'dark';
      const nextDark = !currentlyDark;
      if (nextDark) {
        document.documentElement.setAttribute('data-theme', 'dark');
      } else {
        document.documentElement.removeAttribute('data-theme');
      }
      try {
        localStorage.setItem('webgis_pwt_theme', nextDark ? 'dark' : 'light');
      } catch (e) {}
      syncButton(nextDark);
    });
  }

  function initNavigation() {
    const navToggle = document.getElementById('nav-toggle');
    const mainNav = document.getElementById('main-nav');
    const navLinks = [...document.querySelectorAll('.main-nav .nav-link')];

    navToggle.addEventListener('click', () => {
      const open = mainNav.classList.toggle('open');
      navToggle.setAttribute('aria-expanded', String(open));
    });

    for (const link of navLinks) {
      link.addEventListener('click', () => {
        navLinks.forEach(l => l.classList.remove('active'));
        link.classList.add('active');
        mainNav.classList.remove('open');
        navToggle.setAttribute('aria-expanded', 'false');
      });
    }

    // Highlight active section on scroll
    const sections = ['beranda', 'peta-interaktif', 'informasi', 'tentang']
      .map(id => document.getElementById(id))
      .filter(Boolean);

    const observer = new IntersectionObserver(
      entries => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const id = entry.target.id;
            navLinks.forEach(l => {
              l.classList.toggle('active', l.dataset.section === id);
            });
          }
        }
      },
      { rootMargin: '-35% 0px -55% 0px' }
    );
    sections.forEach(sec => observer.observe(sec));
  }

  function initToolbarAndSidebars() {
    const gisBody = document.querySelector('.gis-body');
    const btnToggleLayers = document.getElementById('btn-toggle-layers');
    const btnToggleInfo = document.getElementById('btn-toggle-info');
    const btnCloseLayers = document.getElementById('btn-close-layers');
    const btnCloseInfo = document.getElementById('btn-close-info');

    // Pada tablet/mobile (<1200px), panel kanan/kiri default tersembunyi agar peta lega
    if (window.innerWidth <= 1200) {
      gisBody.classList.add('hide-right');
      btnToggleInfo.classList.remove('active');
      btnToggleInfo.setAttribute('aria-expanded', 'false');
    }
    if (window.innerWidth <= 940) {
      gisBody.classList.add('hide-left');
      btnToggleLayers.classList.remove('active');
      btnToggleLayers.setAttribute('aria-expanded', 'false');
    }

    function setLeftOpen(open) {
      gisBody.classList.toggle('hide-left', !open);
      btnToggleLayers.classList.toggle('active', open);
      btnToggleLayers.setAttribute('aria-expanded', String(open));
      mapMod.updateSize();
    }

    function setRightOpen(open) {
      gisBody.classList.toggle('hide-right', !open);
      btnToggleInfo.classList.toggle('active', open);
      btnToggleInfo.setAttribute('aria-expanded', String(open));
      mapMod.updateSize();
    }

    btnToggleLayers.addEventListener('click', () => {
      const isHidden = gisBody.classList.contains('hide-left');
      setLeftOpen(isHidden);
    });

    btnToggleInfo.addEventListener('click', () => {
      const isHidden = gisBody.classList.contains('hide-right');
      setRightOpen(isHidden);
    });

    if (btnCloseLayers) btnCloseLayers.addEventListener('click', () => setLeftOpen(false));
    if (btnCloseInfo) btnCloseInfo.addEventListener('click', () => setRightOpen(false));

    // Tombol kontrol navigasi peta
    document.getElementById('ctrl-zoom-in').addEventListener('click', () => mapMod.zoomIn());
    document.getElementById('ctrl-zoom-out').addEventListener('click', () => mapMod.zoomOut());
    document.getElementById('ctrl-home-extent').addEventListener('click', () => mapMod.fitQgisInitialExtent());
    document.getElementById('ctrl-fit-all').addEventListener('click', () => mapMod.fitKecamatanExtent());
    document.getElementById('ctrl-clear-select').addEventListener('click', () => mapMod.clearSelection());
    document.getElementById('btn-reset-extent').addEventListener('click', () => mapMod.fitQgisInitialExtent());
    document.getElementById('btn-fit-kecamatan').addEventListener('click', () => mapMod.fitKecamatanExtent());

    // Fullscreen
    const workspace = document.getElementById('gis-workspace');
    const btnFullscreen = document.getElementById('btn-fullscreen');
    btnFullscreen.addEventListener('click', () => {
      if (!document.fullscreenElement) {
        if (workspace.requestFullscreen) workspace.requestFullscreen();
      } else {
        if (document.exitFullscreen) document.exitFullscreen();
      }
    });
    document.addEventListener('fullscreenchange', () => {
      const active = Boolean(document.fullscreenElement);
      btnFullscreen.classList.toggle('active', active);
      mapMod.updateSize();
    });

    // Basemap switcher sinkron antara dropdown toolbar dan kartu sidebar
    const basemapSelect = document.getElementById('basemap-select');
    const basemapCards = [...document.querySelectorAll('#basemap-cards .basemap-card')];

    function syncBasemap(id) {
      mapMod.setBasemap(id);
      basemapSelect.value = id;
      basemapCards.forEach(card => {
        card.classList.toggle('active', card.dataset.basemap === id);
      });
    }

    basemapSelect.addEventListener('change', e => syncBasemap(e.target.value));
    basemapCards.forEach(card => {
      card.addEventListener('click', () => syncBasemap(card.dataset.basemap));
    });

    // Quick layer actions
    document.getElementById('btn-layers-all-on').addEventListener('click', () => {
      for (const lcfg of cfg.layers) {
        mapMod.setLayerVisibility(lcfg.id, true);
      }
      renderLayerControl();
      renderLegend();
    });

    document.getElementById('btn-layers-only-admin').addEventListener('click', () => {
      for (const lcfg of cfg.layers) {
        mapMod.setLayerVisibility(lcfg.id, lcfg.group === 'admin' || lcfg.group === 'boundary');
      }
      renderLayerControl();
      renderLegend();
    });

    const btnOnlyPoi = document.getElementById('btn-layers-only-poi');
    if (btnOnlyPoi) {
      btnOnlyPoi.addEventListener('click', () => {
        for (const lcfg of cfg.layers) {
          mapMod.setLayerVisibility(
            lcfg.id,
            lcfg.group === 'poi' || lcfg.group === 'boundary' || lcfg.group === 'admin'
          );
        }
        renderLayerControl();
        renderLegend();
      });
    }

    const labelToggle = document.getElementById('toggle-kel-labels');
    if (labelToggle) {
      labelToggle.addEventListener('change', e => {
        mapMod.setKelurahanLabelsVisible(e.target.checked);
      });
    }

    // Detail panel actions
    document.getElementById('popup-open-detail').addEventListener('click', () => {
      setRightOpen(true);
      activateInfoTab('detail');
    });

    document.getElementById('btn-clear-selection-panel').addEventListener('click', () => {
      mapMod.clearSelection();
    });

    document.getElementById('btn-zoom-selected').addEventListener('click', () => {
      if (!currentSelected) return;
      const ext = ol.extent.createEmpty();
      const list = currentSelected.highlightFeatures || [currentSelected.feature];
      for (const f of list) {
        ol.extent.extend(ext, f.getGeometry().getExtent());
      }
      mapMod.zoomToExtent(ext, 18);
    });

    initSearchBox();
  }

  function initInfoTabs() {
    const tabs = [...document.querySelectorAll('.info-tab')];
    tabs.forEach(btn => {
      btn.addEventListener('click', () => activateInfoTab(btn.dataset.tab));
    });
  }

  function activateInfoTab(tabId) {
    document.querySelectorAll('.info-tab').forEach(btn => {
      const isMatch = btn.dataset.tab === tabId;
      btn.classList.toggle('active', isMatch);
      btn.setAttribute('aria-selected', String(isMatch));
    });
    document.querySelectorAll('.tab-panel').forEach(panel => {
      panel.classList.toggle('active', panel.id === `tab-${tabId}`);
    });
  }

  function initSearchBox() {
    const input = document.getElementById('search-input');
    const clearBtn = document.getElementById('search-clear');
    const dropdown = document.getElementById('search-results');

    function renderDropdown(results) {
      if (!input.value.trim()) {
        dropdown.hidden = true;
        return;
      }
      if (results.length === 0) {
        dropdown.innerHTML = '<div class="search-empty">Tidak ditemukan objek yang cocok pada data QGIS.</div>';
        dropdown.hidden = false;
        return;
      }
      dropdown.innerHTML = results.map((res, idx) => `
        <button type="button" class="search-item" data-idx="${idx}" role="option">
          <span class="search-item-main">
            <span class="search-item-title">${statsUtil.escapeHtml(res.title)}</span>
            <span class="search-item-sub">${statsUtil.escapeHtml(res.subtitle)}</span>
          </span>
          <span class="search-item-tag">${statsUtil.escapeHtml(res.category)}</span>
        </button>
      `).join('');
      dropdown.hidden = false;

      dropdown.querySelectorAll('.search-item').forEach(btn => {
        btn.addEventListener('click', () => {
          const item = results[Number(btn.dataset.idx)];
          if (item) selectSearchResult(item);
        });
      });
    }

    function selectSearchResult(item) {
      mapMod.setLayerVisibility(item.layerCfg.id, true);
      renderLayerControl();
      renderLegend();

      mapMod.zoomToExtent(item.extent, item.maxZoom || 17);
      const center = ol.extent.getCenter(item.extent);
      mapMod.selectFeatures(item.primaryFeature, item.layerCfg, center, [], item.features);
      dropdown.hidden = true;
    }

    function getMatches(val) {
      let results = searchMod.query(val, 14);
      if (results.length === 0) {
        results = searchMod.findExactByOsmId(val);
      }
      return results;
    }

    input.addEventListener('input', () => {
      const val = input.value;
      clearBtn.hidden = val.length === 0;
      renderDropdown(getMatches(val));
    });

    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const results = getMatches(input.value);
        if (results.length > 0) selectSearchResult(results[0]);
      } else if (e.key === 'Escape') {
        dropdown.hidden = true;
      }
    });

    input.addEventListener('focus', () => {
      if (input.value.trim()) {
        renderDropdown(getMatches(input.value));
      }
    });

    clearBtn.addEventListener('click', () => {
      input.value = '';
      clearBtn.hidden = true;
      dropdown.hidden = true;
      input.focus();
    });

    document.addEventListener('click', evt => {
      if (!document.getElementById('map-search-box').contains(evt.target)) {
        dropdown.hidden = true;
      }
    });
  }

  function initMapEngine() {
    const loadingPill = document.getElementById('map-loading-pill');
    const loadingText = document.getElementById('map-loading-text');

    mapMod.init({
      onCoreReady: layersMap => {
        refreshDashboardAndTables();
        const indexedCount = searchMod.buildIndex(layersMap);
        const searchInput = document.getElementById('search-input');
        if (searchInput) {
          searchInput.placeholder =
            `Cari dari ${statsUtil.formatInt(indexedCount)} indeks lokasi, kelurahan & jalan...`;
        }
        loadingText.textContent = 'Memuat poligon bangunan (23.280 fitur)...';
      },
      onLoadProgress: (loaded, total, entry, isError) => {
        if (!isError) {
          loadingText.textContent = `Memuat layer ${loaded}/${total}: ${entry.config.displayName}`;
        }
        if (entry.config.group === 'admin' || entry.config.id === 'line_highway_pwt_selatan') {
          refreshDashboardAndTables();
        }
      },
      onAllLoaded: (layersMap, hasError) => {
        refreshDashboardAndTables();
        const indexedCount = searchMod.buildIndex(layersMap);
        const searchInput = document.getElementById('search-input');
        if (searchInput) {
          searchInput.placeholder =
            `Cari dari ${statsUtil.formatInt(indexedCount)} indeks lokasi, kelurahan & jalan...`;
        }
        if (hasError && window.location.protocol === 'file:') {
          const spinner = loadingPill.querySelector('.spinner');
          if (spinner) spinner.style.display = 'none';
          loadingText.textContent = 'Batas wilayah, jalan & POI aktif (buka via Live Server untuk 23.280 poligon bangunan).';
          loadingPill.hidden = false;
          setTimeout(() => { loadingPill.hidden = true; }, 6500);
        } else {
          loadingPill.hidden = true;
        }
      },
      onPoiUpdated: () => {
        renderLayerControl();
        renderLegend();
        if (currentStats) {
          renderInfoTables(currentStats, mapMod.getLayersMap());
        }
        const indexedCount = searchMod.buildIndex(mapMod.getLayersMap());
        const searchInput = document.getElementById('search-input');
        if (searchInput) {
          searchInput.placeholder =
            `Cari dari ${statsUtil.formatInt(indexedCount)} indeks lokasi, kelurahan & jalan...`;
        }
      },
      onFeatureSelect: selection => {
        currentSelected = selection;
        renderDetailPanel(selection);
      },
      onSelectionClear: () => {
        currentSelected = null;
        document.getElementById('detail-empty-state').hidden = false;
        document.getElementById('detail-populated-state').hidden = true;
      },
      onLayersChanged: () => {
        updateActiveLayerSummary();
        renderLegend();
      }
    });

    renderLayerControl();
    renderLegend();
    updateActiveLayerSummary();
  }

  function renderLayerSwatchHtml(c, isLegend = false) {
    if (c.isPoiLayer && cfg.poiIcons && cfg.poiIcons[c.poiCategory]) {
      const size = isLegend ? 22 : 20;
      const uri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(cfg.poiIcons[c.poiCategory].svg)}`;
      return `<img class="layer-swatch-poi" src="${uri}" alt="" width="${size}" height="${size}">`;
    }
    const h = isLegend ? 'height:14px;' : '';
    const w = isLegend ? 'width:20px;' : '';
    if (c.geomType === 'boundary-kec') {
      return `<span class="layer-swatch ${c.geomType}" style="${w}background:transparent;border:2px dashed ${c.strokeColor};${h}"></span>`;
    }
    if (c.geomType === 'boundary-kel') {
      return `<span class="layer-swatch ${c.geomType}" style="${w}background:transparent;border:2px solid ${c.strokeColor};${h}"></span>`;
    }
    if (c.geomType === 'line') {
      return `<span class="layer-swatch ${c.geomType}" style="${w}background:${c.strokeColor};${isLegend ? 'height:5px;' : ''}"></span>`;
    }
    return `<span class="layer-swatch ${c.geomType}" style="${w}background:${c.fillColor};border:1.5px solid ${c.strokeColor};${h}"></span>`;
  }

  function renderLayerControl() {
    const container = document.getElementById('layer-control-list');
    const ordered = mapMod.getLayersOrderedDesc();

    // Pertahankan status collapse grup jika sudah ada
    const collapsedGroups = new Set();
    container.querySelectorAll('.layer-group.collapsed').forEach(el => {
      collapsedGroups.add(el.dataset.group);
    });

    container.innerHTML = cfg.layerGroups.map(grp => {
      const grpLayers = ordered.filter(item => item.config.group === grp.id);
      const isCollapsed = collapsedGroups.has(grp.id);
      const itemsHtml = grpLayers.map(item => {
        const c = item.config;
        const swatchHtml = renderLayerSwatchHtml(c, false);
        const featCount = item.source.getFeatures().length;
        const countBadge = featCount > 0 ? `${statsUtil.formatInt(featCount)} ${c.isPoiLayer ? 'titik' : 'fitur'}` : c.geomLabel;

        return `
          <div class="layer-item" data-layer-id="${c.id}">
            <div class="layer-item-top">
              <label class="layer-check-label" title="${statsUtil.escapeHtml(c.qgisName)}">
                <input type="checkbox" class="layer-visibility-cb" data-id="${c.id}" ${c.visible ? 'checked' : ''}>
                ${swatchHtml}
                <span class="layer-name-wrap">
                  <span class="layer-name">${statsUtil.escapeHtml(c.displayName)}</span>
                  <span class="layer-qgis-id">${statsUtil.escapeHtml(c.qgisName)} &middot; ${countBadge}</span>
                </span>
              </label>
              <div class="layer-item-actions">
                <button type="button" class="mini-icon-btn btn-layer-zoom" data-id="${c.id}" title="Zoom ke layer">&#8982;</button>
                <button type="button" class="mini-icon-btn btn-layer-up" data-id="${c.id}" title="Naikkan urutan layer">&#9650;</button>
                <button type="button" class="mini-icon-btn btn-layer-down" data-id="${c.id}" title="Turunkan urutan layer">&#9660;</button>
              </div>
            </div>
            <div class="layer-opacity-row">
              <input type="range" min="10" max="100" value="${Math.round(c.opacity * 100)}" class="layer-opacity-slider" data-id="${c.id}" aria-label="Opasitas ${statsUtil.escapeHtml(c.displayName)}">
              <span>${Math.round(c.opacity * 100)}%</span>
            </div>
          </div>
        `;
      }).join('');

      return `
        <div class="layer-group ${isCollapsed ? 'collapsed' : ''}" data-group="${grp.id}">
          <button type="button" class="layer-group-head">
            <span>${statsUtil.escapeHtml(grp.title)}</span>
            <span class="chev">&#9662;</span>
          </button>
          <div class="layer-group-body">${itemsHtml}</div>
        </div>
      `;
    }).join('');

    // Wire events
    container.querySelectorAll('.layer-group-head').forEach(head => {
      head.addEventListener('click', () => {
        head.closest('.layer-group').classList.toggle('collapsed');
      });
    });

    container.querySelectorAll('.layer-visibility-cb').forEach(cb => {
      cb.addEventListener('change', e => {
        mapMod.setLayerVisibility(e.target.dataset.id, e.target.checked);
      });
    });

    container.querySelectorAll('.layer-opacity-slider').forEach(slider => {
      slider.addEventListener('input', e => {
        const val = Number(e.target.value);
        e.target.nextElementSibling.textContent = `${val}%`;
        mapMod.setLayerOpacity(e.target.dataset.id, val / 100);
      });
    });

    container.querySelectorAll('.btn-layer-zoom').forEach(btn => {
      btn.addEventListener('click', () => {
        const entry = mapMod.getLayersMap().get(btn.dataset.id);
        if (!entry) return;
        const ext = entry.source.getExtent();
        if (ext && !ol.extent.isEmpty(ext)) {
          mapMod.setLayerVisibility(btn.dataset.id, true);
          renderLayerControl();
          mapMod.zoomToExtent(ext, 17);
        }
      });
    });

    container.querySelectorAll('.btn-layer-up').forEach(btn => {
      btn.addEventListener('click', () => {
        if (mapMod.swapLayerOrder(btn.dataset.id, 'up')) {
          renderLayerControl();
        }
      });
    });

    container.querySelectorAll('.btn-layer-down').forEach(btn => {
      btn.addEventListener('click', () => {
        if (mapMod.swapLayerOrder(btn.dataset.id, 'down')) {
          renderLayerControl();
        }
      });
    });
  }

  function renderLegend() {
    const legendList = document.getElementById('legend-list');
    const ordered = mapMod.getLayersOrderedDesc();
    legendList.innerHTML = ordered.map(item => {
      const c = item.config;
      const swatchHtml = renderLayerSwatchHtml(c, true);
      return `
        <div class="legend-row ${c.visible ? '' : 'inactive'}">
          ${swatchHtml}
          <div class="legend-meta">
            <strong>${statsUtil.escapeHtml(c.displayName)}</strong>
            <span>${c.isPoiLayer ? 'Ikon POI' : 'QGIS'}: ${statsUtil.escapeHtml(c.qgisName)} (${c.geomLabel})</span>
          </div>
        </div>
      `;
    }).join('');
  }

  function updateActiveLayerSummary() {
    const ordered = mapMod.getLayersOrderedDesc();
    const activeCount = ordered.filter(item => item.config.visible).length;
    const el = document.getElementById('side-active-layers-summary');
    if (el) {
      el.textContent = `${activeCount} dari ${ordered.length} layer vektor QGIS aktif`;
    }
  }

  function renderDetailPanel(selection) {
    const { feature, layerCfg, overlapHits } = selection;
    document.getElementById('detail-empty-state').hidden = true;
    document.getElementById('detail-populated-state').hidden = false;

    document.getElementById('detail-layer-badge').textContent = `${layerCfg.displayName} (${layerCfg.qgisName})`;
    document.getElementById('detail-title').textContent = statsUtil.getFeatureTitle(feature, layerCfg);
    document.getElementById('detail-subtitle').textContent = statsUtil.getFeatureSubtitle(feature, layerCfg);

    // Switcher jika ada beberapa layer bertumpuk di titik klik
    const overlapBox = document.getElementById('detail-overlap-switcher');
    const overlapPills = document.getElementById('overlap-pills');
    if (overlapHits && overlapHits.length > 1) {
      overlapBox.hidden = false;
      overlapPills.innerHTML = overlapHits.map((hit, idx) => `
        <button type="button" class="overlap-pill ${hit.feature === feature ? 'active' : ''}" data-idx="${idx}">
          ${statsUtil.escapeHtml(hit.layerCfg.displayName)}
        </button>
      `).join('');
      overlapPills.querySelectorAll('.overlap-pill').forEach(pill => {
        pill.addEventListener('click', () => {
          const picked = overlapHits[Number(pill.dataset.idx)];
          if (picked) {
            const center = ol.extent.getCenter(picked.feature.getGeometry().getExtent());
            mapMod.selectFeatures(picked.feature, picked.layerCfg, center, overlapHits);
          }
        });
      });
    } else {
      overlapBox.hidden = true;
      overlapPills.innerHTML = '';
    }

    // Metrik geometri aktual
    const geom = feature.getGeometry();
    const metricsEl = document.getElementById('detail-metrics');
    const metricBoxes = [];
    const center = ol.proj.toLonLat(ol.extent.getCenter(geom.getExtent()));
    metricBoxes.push({ label: 'Tipe Geometri', val: geom.getType() });
    metricBoxes.push({ label: 'Koordinat Pusat', val: `${center[1].toFixed(5)}, ${center[0].toFixed(5)}` });

    const areaSqM = statsUtil.getGeometryAreaSqM(geom);
    if (areaSqM > 0) {
      const areaText = areaSqM >= 10000
        ? `${statsUtil.formatNumber(areaSqM / 1e6, 3)} km² (${statsUtil.formatNumber(areaSqM / 1e4, 2)} ha)`
        : `${statsUtil.formatNumber(areaSqM, 1)} m²`;
      metricBoxes.push({ label: 'Luas Geodesik', val: areaText });
    }
    const lenM = statsUtil.getGeometryLengthM(geom);
    if (lenM > 0) {
      const lenText = lenM >= 1000
        ? `${statsUtil.formatNumber(lenM / 1000, 2)} km`
        : `${statsUtil.formatNumber(lenM, 1)} m`;
      metricBoxes.push({ label: 'Panjang Geodesik', val: lenText });
    }

    metricsEl.innerHTML = metricBoxes.map(b => `
      <div class="detail-metric-box">
        <span>${statsUtil.escapeHtml(b.label)}</span>
        <strong>${statsUtil.escapeHtml(b.val)}</strong>
      </div>
    `).join('');

    // Tabel atribut lengkap
    const attrs = statsUtil.extractDisplayAttributes(feature, layerCfg, false);
    const tbody = document.querySelector('#detail-attr-table tbody');
    if (attrs.length === 0) {
      tbody.innerHTML = '<tr><td colspan="2">Tidak ada atribut non-kosong.</td></tr>';
    } else {
      tbody.innerHTML = attrs.map(a => {
        const val = a.value;
        const safeVal = /^https?:\/\//i.test(val)
          ? `<a href="${statsUtil.escapeHtml(val)}" target="_blank" rel="noopener noreferrer" style="color:#0f766e;text-decoration:underline;">${statsUtil.escapeHtml(val)}</a>`
          : statsUtil.escapeHtml(val);
        return `<tr><td>${statsUtil.escapeHtml(a.label)}</td><td>${safeVal}</td></tr>`;
      }).join('');
    }
  }

  function refreshDashboardAndTables() {
    const layersMap = mapMod.getLayersMap();
    currentStats = statsUtil.computeLayerStats(layersMap);
    const s = currentStats;

    // Update KPI & Hero jika data sudah tersedia
    if (s.kelurahanStats.length > 0) {
      document.getElementById('hero-kelurahan-count').textContent = s.kelurahanStats.length;
      document.getElementById('hero-area-total').textContent = `${statsUtil.formatNumber(s.totalAreaKm2, 2)} km²`;
      document.getElementById('kpi-kelurahan').textContent = `${s.kelurahanStats.length} Kelurahan`;
      document.getElementById('kpi-luas').textContent = `${statsUtil.formatNumber(s.totalAreaKm2, 2)} km²`;
      document.getElementById('kpi-luas-ha').textContent =
        `${statsUtil.formatNumber(s.totalAreaHa, 2)} Hektar (dihitung dari ${s.kelurahanStats.length} poligon)`;
      document.getElementById('side-total-area').textContent = `${statsUtil.formatNumber(s.totalAreaKm2, 2)} km²`;
      document.getElementById('about-total-area').textContent =
        `${statsUtil.formatNumber(s.totalAreaKm2, 2)} km² (${statsUtil.formatNumber(s.totalAreaHa, 2)} ha)`;
    }

    if (s.roadCount > 0) {
      document.getElementById('hero-road-total').textContent = `${statsUtil.formatNumber(s.totalRoadKm, 2)} km`;
      document.getElementById('kpi-jalan').textContent = `${statsUtil.formatInt(s.roadCount)} Segmen`;
      document.getElementById('kpi-jalan-km').textContent =
        `Total panjang ${statsUtil.formatNumber(s.totalRoadKm, 2)} km · ${s.uniqueRoadNames} nama jalan unik`;
      document.getElementById('side-road-count').textContent = statsUtil.formatInt(s.roadCount);
    }

    if (s.buildingCount > 0) {
      document.getElementById('hero-building-count').textContent = statsUtil.formatInt(s.buildingCount);
      document.getElementById('kpi-bangunan').textContent = `${statsUtil.formatInt(s.buildingCount)} Fitur`;
      document.getElementById('kpi-bangunan-area').textContent =
        `Luas tapak ${statsUtil.formatNumber(s.buildingAreaKm2, 2)} km² · ${s.namedBuildings} objek bernama`;
      document.getElementById('side-building-count').textContent = statsUtil.formatInt(s.buildingCount);
    }

    renderKelurahanVisuals(s);
    renderRoadAndAmenityVisuals(s);
    renderInfoTables(s, layersMap);
    renderLayerControl();
  }

  function focusKelurahanById(layerId) {
    const entry = mapMod.getLayersMap().get(layerId);
    if (!entry) return;
    const features = entry.source.getFeatures();
    if (!features.length) return;
    const f = features[0];
    mapMod.setLayerVisibility(layerId, true);
    renderLayerControl();
    renderLegend();
    mapMod.zoomToFeature(f, 16);
    const center = ol.extent.getCenter(f.getGeometry().getExtent());
    mapMod.selectFeatures(f, entry.config, center, [{ feature: f, layerCfg: entry.config, layer: entry.layer }]);
    document.getElementById('peta-interaktif').scrollIntoView({ behavior: 'smooth' });
  }

  function renderKelurahanVisuals(s) {
    const barsEl = document.getElementById('chart-kelurahan-bars');
    const quickListEl = document.getElementById('sidebar-kelurahan-list');

    if (s.kelurahanStats.length === 0) return;

    const maxArea = s.kelurahanStats[0].areaKm2 || 1;
    barsEl.innerHTML = s.kelurahanStats.map(k => {
      const pctOfTotal = (k.areaKm2 / s.totalAreaKm2) * 100;
      const barWidth = (k.areaKm2 / maxArea) * 100;
      return `
        <div class="bar-row clickable" data-layer-id="${k.id}" title="Klik untuk melihat ${statsUtil.escapeHtml(k.nama)} di peta">
          <div class="bar-meta">
            <span class="bar-label">
              <span class="swatch-dot" style="background:${k.fillColor};"></span>
              <span>${statsUtil.escapeHtml(k.nama)}</span>
            </span>
            <span class="bar-val">${statsUtil.formatNumber(k.areaKm2, 2)} km² (${statsUtil.formatNumber(pctOfTotal, 1)}%)</span>
          </div>
          <div class="bar-track">
            <div class="bar-fill" style="width:${barWidth.toFixed(1)}%;background:${k.fillColor};"></div>
          </div>
        </div>
      `;
    }).join('');

    barsEl.querySelectorAll('.bar-row.clickable').forEach(row => {
      row.addEventListener('click', () => focusKelurahanById(row.dataset.layerId));
    });

    quickListEl.innerHTML = s.kelurahanStats.map(k => `
      <button type="button" class="kel-quick-btn" data-layer-id="${k.id}">
        <span class="kel-quick-left">
          <span class="swatch-dot" style="background:${k.fillColor};"></span>
          <span>${statsUtil.escapeHtml(k.kelDesa)}</span>
        </span>
        <span class="kel-quick-area">${statsUtil.formatNumber(k.areaKm2, 2)} km²</span>
      </button>
    `).join('');

    quickListEl.querySelectorAll('.kel-quick-btn').forEach(btn => {
      btn.addEventListener('click', () => focusKelurahanById(btn.dataset.layerId));
    });
  }

  function renderRoadAndAmenityVisuals(s) {
    const hwEl = document.getElementById('chart-highway-bars');
    if (s.highwaySummary.length > 0) {
      const topHw = s.highwaySummary.slice(0, 6);
      const maxKm = topHw[0].lengthKm || 1;
      hwEl.innerHTML = topHw.map(item => `
        <div class="bar-row">
          <div class="bar-meta">
            <span class="bar-label">${statsUtil.escapeHtml(item.type)}</span>
            <span class="bar-val">${statsUtil.formatNumber(item.lengthKm, 2)} km (${statsUtil.formatInt(item.count)})</span>
          </div>
          <div class="bar-track">
            <div class="bar-fill" style="width:${((item.lengthKm / maxKm) * 100).toFixed(1)}%;background:#0d9488;"></div>
          </div>
        </div>
      `).join('');
    }

    const amEl = document.getElementById('chart-amenity-list');
    if (s.buildingCount > 0) {
      const chips = [];
      for (const [btype, count] of s.specialBuildingCounts.slice(0, 5)) {
        chips.push({ label: `building: ${btype}`, count });
      }
      for (const [atype, count] of s.amenityCounts.slice(0, 5)) {
        chips.push({ label: `amenity: ${atype}`, count });
      }
      amEl.innerHTML = chips.slice(0, 7).map(c => `
        <div class="chip-stat">
          <span>${statsUtil.escapeHtml(c.label)}</span>
          <strong>${statsUtil.formatInt(c.count)}</strong>
        </div>
      `).join('');
    }
  }

  function renderInfoTables(s, layersMap) {
    // Tabel 7 Kelurahan
    const kelTbody = document.querySelector('#table-kelurahan tbody');
    if (s.kelurahanStats.length > 0) {
      kelTbody.innerHTML = s.kelurahanStats.map(k => `
        <tr>
          <td><span class="swatch-dot" style="display:inline-block;width:14px;height:14px;background:${k.fillColor};"></span></td>
          <td><strong>${statsUtil.escapeHtml(k.nama)}</strong></td>
          <td><code>${statsUtil.escapeHtml(k.kodeKd)}</code></td>
          <td>${statsUtil.formatNumber(k.areaKm2, 3)}</td>
          <td>${statsUtil.formatNumber(k.areaHa, 2)}</td>
          <td>
            <button type="button" class="table-focus-btn" data-layer-id="${k.id}">Fokus di Peta</button>
          </td>
        </tr>
      `).join('');

      kelTbody.querySelectorAll('.table-focus-btn').forEach(btn => {
        btn.addEventListener('click', () => focusKelurahanById(btn.dataset.layerId));
      });
    }

    // Tabel Inventaris Layer QGIS & POI
    const qgisTbody = document.querySelector('#table-qgis-layers tbody');
    qgisTbody.innerHTML = cfg.layers.map(lcfg => {
      const entry = layersMap.get(lcfg.id);
      const count = entry ? entry.source.getFeatures().length : 0;
      const dotColor = lcfg.isPoiLayer || lcfg.isBoundaryOutline ? lcfg.strokeColor : lcfg.fillColor;
      return `
        <tr>
          <td>
            <span class="swatch-dot" style="display:inline-block;margin-right:7px;background:${dotColor};"></span>
            <strong>${statsUtil.escapeHtml(lcfg.qgisName)}</strong>
          </td>
          <td><code>${statsUtil.escapeHtml(lcfg.sourceFile)}</code></td>
          <td>${statsUtil.escapeHtml(lcfg.geomLabel)}</td>
          <td>${count > 0 ? statsUtil.formatInt(count) : '0'}</td>
          <td><code>${statsUtil.escapeHtml(lcfg.keyAttrs)}</code></td>
        </tr>
      `;
    }).join('');
  }
})();
