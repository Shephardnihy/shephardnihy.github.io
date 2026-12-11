(() => {
  const atlas = document.querySelector('.collaboration-atlas');
  if (!atlas) return;

  const toolbar = atlas.querySelector('.atlas-toolbar');
  const year = toolbar.querySelector('.atlas-year select');
  const target = toolbar.querySelector('.atlas-target select');
  const more = atlas.querySelector('.atlas-more');
  const isCitationMap = atlas.dataset.atlasKind === 'citations';
  const views = [...toolbar.querySelectorAll('[data-view]')];
  const mapElement = atlas.querySelector('.atlas-map');
  const locationButtons = [...atlas.querySelectorAll('.atlas-locations button')];
  const clear = atlas.querySelector('.atlas-clear');
  const status = atlas.querySelector('.atlas-result-count');
  const works = [...atlas.querySelectorAll('.atlas-works > li')].map(element => ({
    element,
    year: element.dataset.year,
    countries: [...element.querySelectorAll('[data-country]')].map(entry => entry.dataset.country),
    targets: element.dataset.targets?.split(' ') ?? [],
  }));

  // Leaflet bounds use southwest and northeast latitude/longitude pairs.
  const bounds = {
    world: [[-56, -180], [79, 180]],
    americas: isCitationMap ? [[-56, -167], [73, -34]] : [[9, -163], [73, -49]],
    europe: [[35, -24], [70, 36]],
    africa: [[-36, -18], [38, 52]],
    asiaPacific: [[-45, 76], [51, 160]],
  };

  const locations = locationButtons.map(button => ({
    button,
    code: button.dataset.location,
    name: button.querySelector('span').textContent,
    position: [Number(button.dataset.lat), Number(button.dataset.lon)],
  }));

  let map;
  let countries;
  let selected = '';
  let counts = new Map();
  let maxCount = 0;
  const pageSize = 24;
  let resultLimit = more ? pageSize : Infinity;
  const shades = ['#d5ece5', '#add7cb', '#72b8a9', '#3e9687', '#167364', '#084f49'];

  function workLabel(count) {
    return `${count} ${isCitationMap ? 'citing ' : ''}${count === 1 ? 'work' : 'works'}`;
  }

  function countryStyle(feature) {
    const code = feature.properties.code;
    const count = counts.get(code);
    let fillColor = count ? '#c3e1d9' : '#e3e9e8';
    if (isCitationMap && count) {
      const ratio = Math.log1p(count) / Math.log1p(maxCount);
      fillColor = shades[Math.min(shades.length - 1, Math.floor(ratio * shades.length))];
    }
    return {
      color: code === selected ? '#183a3c' : '#fff',
      weight: code === selected ? 2 : 1,
      fillOpacity: 1,
      fillColor,
    };
  }

  function updateMap() {
    if (!map) return;
    countries.setStyle(countryStyle);

    for (const { code, name, marker } of locations) {
      if (!marker) continue;
      const count = counts.get(code);
      if (!count) {
        marker.remove();
        continue;
      }
      if (!map.hasLayer(marker)) marker.addTo(map);
      const icon = marker.getElement();
      icon.textContent = count;
      icon.setAttribute('aria-label', `${name}, ${workLabel(count)}`);
      icon.setAttribute('aria-pressed', String(code === selected));
    }
  }

  function update() {
    const visible = works.filter(work => (!year.value || work.year === year.value) &&
      (!target?.value || work.targets.includes(target.value)));
    counts = new Map();
    for (const work of visible) {
      for (const code of work.countries) counts.set(code, (counts.get(code) || 0) + 1);
    }
    maxCount = Math.max(0, ...counts.values());

    for (const { code, button } of locations) {
      const count = counts.get(code) || 0;
      button.disabled = count === 0 && code !== selected;
      button.querySelector('strong').textContent = count;
      button.setAttribute('aria-pressed', String(code === selected));
    }

    const matches = visible.filter(work => !selected || work.countries.includes(selected));
    const shownWorks = new Set(matches.slice(0, resultLimit));
    for (const work of works) work.element.hidden = !shownWorks.has(work);

    const location = locations.find(item => item.code === selected)?.name;
    const filterText = [location, year.value].filter(Boolean).join(' · ');
    status.textContent = `${workLabel(matches.length)}${filterText ? ` · ${filterText}` : ''}`;
    clear.hidden = !selected;
    if (more) more.hidden = resultLimit >= matches.length;
    updateMap();
  }

  function selectLocation(code) {
    selected = selected === code ? '' : code;
    resetResults();
  }

  function resetResults() {
    if (more) resultLimit = pageSize;
    update();
  }

  for (const button of views) {
    button.addEventListener('click', () => map.fitBounds(bounds[button.dataset.view], { padding: [12, 12] }));
  }
  for (const { code, button } of locations) {
    button.addEventListener('click', () => selectLocation(code));
  }
  clear.addEventListener('click', () => {
    const previous = selected;
    selected = '';
    resetResults();
    const button = locationButtons.find(button => button.dataset.location === previous);
    (button?.disabled ? year : button)?.focus();
  });
  year.addEventListener('change', resetResults);
  target?.addEventListener('change', resetResults);
  more?.addEventListener('click', () => {
    const previouslyVisible = atlas.querySelectorAll('.atlas-works > li:not([hidden])').length;
    resultLimit += pageSize;
    update();
    atlas.querySelectorAll('.atlas-works > li:not([hidden])')[previouslyVisible]?.querySelector('a').focus();
  });
  const viewControls = toolbar.querySelector('.atlas-views');
  viewControls.hidden = true;
  toolbar.hidden = false;
  update();

  async function loadMap() {
    try {
      const leaflet = window.L;
      if (!leaflet) throw new Error('Leaflet unavailable');
      const response = await fetch(atlas.dataset.worldUrl);
      if (!response.ok) throw new Error(`Map request failed: ${response.status}`);
      const world = await response.json();

      mapElement.hidden = false;
      const instance = leaflet.map(mapElement, {
        minZoom: -1,
        maxZoom: 6,
        zoomSnap: 0.25,
        zoomDelta: 0.5,
        maxBounds: [[-85, -180], [85, 180]],
        maxBoundsViscosity: 0.8,
      });
      instance.attributionControl.setPrefix(false);
      instance.fitBounds(bounds.world, { padding: [12, 12], animate: false });
      const locationsByCode = new Map(locations.map(location => [location.code, location]));
      countries = leaflet.geoJSON(world, {
        style: countryStyle,
        interactive: isCitationMap,
        onEachFeature(feature, layer) {
          if (!isCitationMap) return;
          const location = locationsByCode.get(feature.properties.code);
          if (!location) return;
          layer.bindTooltip(() => {
            const label = document.createElement('span');
            label.textContent = `${location.name}, ${workLabel(counts.get(location.code) || 0)}`;
            return label;
          }, { sticky: true, className: 'atlas-country-tooltip' });
          layer.on('click', () => {
            if (counts.has(location.code)) selectLocation(location.code);
          });
        },
        attribution: '<a href="https://www.naturalearthdata.com/about/terms-of-use/">Natural Earth</a>',
      }).addTo(instance);
      instance.getPane('overlayPane').setAttribute('aria-hidden', 'true');

      if (!isCitationMap) {
        const icon = leaflet.divIcon({ className: 'atlas-marker', iconSize: [34, 34] });
        for (const location of locations) {
          const label = document.createElement('span');
          label.textContent = location.name;
          location.marker = leaflet.marker(location.position, { icon, riseOnHover: true })
            .bindTooltip(label, { direction: 'top', offset: [0, -14] })
            .on('click', () => selectLocation(location.code));
        }
      }

      map = instance;
      updateMap();
      viewControls.hidden = false;
      atlas.querySelector('.atlas-map-help').hidden = false;
      if ('ResizeObserver' in window) {
        new ResizeObserver(() => map.invalidateSize({ pan: false })).observe(mapElement);
      }
    } catch {
      map = null;
      mapElement.hidden = true;
      atlas.querySelector('.atlas-map-error').hidden = false;
    }
  }

  loadMap();
})();
