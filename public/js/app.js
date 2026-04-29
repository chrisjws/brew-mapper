(function () {
    'use strict';

    // ─── State ───────────────────────────────────────────────────────────
    const STORAGE_KEY = 'brew-mapper-data';
    let appData = loadData();
    let map;
    let geoJsonLayer;
    let stateLayerMap = {};
    let labelLayerGroup;
    let currentOverlayState = null;

    // ─── Persistence ─────────────────────────────────────────────────────
    function loadData() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return {};
            const parsed = JSON.parse(raw);
            // Validate structure - must be an object with locations arrays
            if (typeof parsed !== 'object' || Array.isArray(parsed)) return {};
            return parsed;
        } catch (e) {
            localStorage.removeItem(STORAGE_KEY);
            return {};
        }
    }

    function saveData() {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(appData));
    }

    function getStateData(stateName) {
        if (!appData[stateName]) {
            appData[stateName] = { locations: [] };
        }
        return appData[stateName];
    }

    // ─── Preseed ─────────────────────────────────────────────────────────
    var SEED_VERSION = 2;

    function preseedData(breweries) {
        var changed = false;
        var currentVersion = parseInt(localStorage.getItem('brew-mapper-seed-v') || '0');

        // If seed version changed, remove unvisited entries not in the new seed
        if (currentVersion < SEED_VERSION) {
            Object.keys(appData).forEach(function (stateName) {
                var validNames = breweries[stateName] || [];
                var stateData = appData[stateName];
                if (!stateData) return;
                stateData.locations = stateData.locations.filter(function (loc) {
                    // Keep if visited or user-added date, or if it's in the current seed
                    return loc.visited || loc.date || validNames.includes(loc.name);
                });
                if (stateData.locations.length === 0) delete appData[stateName];
                changed = true;
            });
            localStorage.setItem('brew-mapper-seed-v', String(SEED_VERSION));
        }

        // Add any seed breweries not already present
        Object.keys(breweries).forEach(function (stateName) {
            var stateData = getStateData(stateName);
            breweries[stateName].forEach(function (name) {
                var exists = stateData.locations.some(function (l) { return l.name === name; });
                if (!exists) {
                    stateData.locations.push({
                        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
                        name: name,
                        date: null,
                        visited: false
                    });
                    changed = true;
                }
            });
        });

        if (changed) saveData();
    }

    // ─── State Abbreviations ─────────────────────────────────────────────
    const stateAbbrevs = {
        'Alabama': 'AL', 'Alaska': 'AK', 'Arizona': 'AZ', 'Arkansas': 'AR',
        'California': 'CA', 'Colorado': 'CO', 'Connecticut': 'CT', 'Delaware': 'DE',
        'Florida': 'FL', 'Georgia': 'GA', 'Hawaii': 'HI', 'Idaho': 'ID',
        'Illinois': 'IL', 'Indiana': 'IN', 'Iowa': 'IA', 'Kansas': 'KS',
        'Kentucky': 'KY', 'Louisiana': 'LA', 'Maine': 'ME', 'Maryland': 'MD',
        'Massachusetts': 'MA', 'Michigan': 'MI', 'Minnesota': 'MN', 'Mississippi': 'MS',
        'Missouri': 'MO', 'Montana': 'MT', 'Nebraska': 'NE', 'Nevada': 'NV',
        'New Hampshire': 'NH', 'New Jersey': 'NJ', 'New Mexico': 'NM', 'New York': 'NY',
        'North Carolina': 'NC', 'North Dakota': 'ND', 'Ohio': 'OH', 'Oklahoma': 'OK',
        'Oregon': 'OR', 'Pennsylvania': 'PA', 'Rhode Island': 'RI', 'South Carolina': 'SC',
        'South Dakota': 'SD', 'Tennessee': 'TN', 'Texas': 'TX', 'Utah': 'UT',
        'Vermont': 'VT', 'Virginia': 'VA', 'Washington': 'WA', 'West Virginia': 'WV',
        'Wisconsin': 'WI', 'Wyoming': 'WY', 'District of Columbia': 'DC',
        'Puerto Rico': 'PR'
    };

    // ─── Map Setup ───────────────────────────────────────────────────────
    function initMap() {
        map = L.map('map', {
            center: [39.5, -98.5],
            zoom: 4.5,
            zoomSnap: 0.5,
            minZoom: 3,
            maxZoom: 12,
            zoomControl: true,
            attributionControl: false,
            scrollWheelZoom: true,
            doubleClickZoom: true,
            touchZoom: true,
            boxZoom: true
        });

        labelLayerGroup = L.layerGroup().addTo(map);

        // Update labels when zoom changes
        map.on('zoomend', updateLabels);

        // Load data (from globals set by script tags — works on file:// and http)
        var geoData = JSON.parse(JSON.stringify(window.US_STATES_DATA));
        var breweries = window.BREWERIES_DATA;
        (function (geoData, breweries) {
            preseedData(breweries);

            // Reposition and scale Alaska & Hawaii as insets
            geoData.features = geoData.features.map(function (feature) {
                if (feature.properties.name === 'Alaska') {
                    // Scale to 35%, place to the left of CONUS [lat, lng]
                    return transformFeature(feature, 0.35, [38, -132]);
                } else if (feature.properties.name === 'Hawaii') {
                    // Keep 1:1, place below Alaska to the left of CONUS
                    return transformFeature(feature, 1, [30, -132]);
                }
                return feature;
            });

            geoJsonLayer = L.geoJSON(geoData, {
                style: stateStyle,
                onEachFeature: onEachFeature,
                filter: function (feature) {
                    return feature.properties.name !== 'Puerto Rico';
                }
            }).addTo(map);

            addStateLabels();
            updateAllIndicators();
        })(geoData, breweries);
    }

    // Scale and reposition a feature for inset display
    function transformFeature(feature, scale, targetCenter) {
        const transformed = JSON.parse(JSON.stringify(feature));
        // Find centroid of the feature
        let sumLng = 0, sumLat = 0, count = 0;
        function collectPoints(coords) {
            if (typeof coords[0] === 'number') {
                let lng = coords[0];
                if (feature.properties.name === 'Alaska' && lng > 0) lng -= 360;
                sumLng += lng;
                sumLat += coords[1];
                count++;
                return;
            }
            coords.forEach(collectPoints);
        }
        collectPoints(transformed.geometry.coordinates);
        const centLng = sumLng / count;
        const centLat = sumLat / count;

        // Scale around centroid, then translate to target position
        function transformCoords(coords) {
            if (typeof coords[0] === 'number') {
                let lng = coords[0];
                if (feature.properties.name === 'Alaska' && lng > 0) lng -= 360;
                const newLng = (lng - centLng) * scale + targetCenter[1];
                const newLat = (coords[1] - centLat) * scale + targetCenter[0];
                return [newLng, newLat];
            }
            return coords.map(transformCoords);
        }
        transformed.geometry.coordinates = transformCoords(transformed.geometry.coordinates);
        return transformed;
    }

    function stateStyle(feature) {
        const stateName = feature.properties.name;
        const stateData = appData[stateName];
        const hasVisited = stateData && stateData.locations.some(l => l.visited);
        const hasLocations = stateData && stateData.locations.length > 0;

        if (hasVisited) {
            return {
                fillColor: '#10b981',
                fillOpacity: 0.35,
                color: '#34d399',
                weight: 1.5
            };
        }
        if (hasLocations) {
            return {
                fillColor: '#4a5568',
                fillOpacity: 0.6,
                color: '#a78bfa',
                weight: 1.5
            };
        }
        return {
            fillColor: '#4a5568',
            fillOpacity: 0.6,
            color: '#718096',
            weight: 1
        };
    }

    function onEachFeature(feature, layer) {
        const stateName = feature.properties.name;
        stateLayerMap[stateName] = layer;

        // Left click: always open overlay for this state
        layer.on('click', function () {
            openOverlay(stateName);
        });

        // Hover effect + 5s tooltip
        let hoverTimer = null;
        layer.on('mouseover', function () {
            layer.setStyle({ fillOpacity: 0.8 });
            hoverTimer = setTimeout(function () {
                showHoverTooltip(stateName);
            }, 5000);
        });

        layer.on('mousemove', function (e) {
            moveHoverTooltip(e.originalEvent.pageX, e.originalEvent.pageY);
        });

        layer.on('mouseout', function () {
            geoJsonLayer.resetStyle(layer);
            clearTimeout(hoverTimer);
            hideHoverTooltip();
        });
    }

    // ─── State Labels ────────────────────────────────────────────────────
    const FULL_NAME_ZOOM = 6; // Show full names at this zoom and above

    function addStateLabels() {
        updateLabels();
    }

    function updateLabels() {
        labelLayerGroup.clearLayers();
        const zoom = map.getZoom();
        const showFull = zoom >= FULL_NAME_ZOOM;

        Object.keys(stateLayerMap).forEach(stateName => {
            const abbrev = stateAbbrevs[stateName];
            if (!abbrev) return;
            if (stateName === 'Puerto Rico') return;
            const layer = stateLayerMap[stateName];
            const center = layer.getBounds().getCenter();
            const text = showFull ? stateName : abbrev;
            const width = showFull ? Math.max(80, stateName.length * 8) : 30;
            const label = L.marker(center, {
                icon: L.divIcon({
                    className: 'state-label' + (showFull ? ' state-label-full' : ''),
                    html: '<span>' + text + '</span>',
                    iconSize: [width, 16],
                    iconAnchor: [width / 2, 8]
                }),
                interactive: false
            });
            labelLayerGroup.addLayer(label);
        });
    }

    // ─── Indicators ──────────────────────────────────────────────────────
    function updateAllIndicators() {
        updateStateCounter();
    }

    // ─── State Counter ───────────────────────────────────────────────────
    const visitedCountEl = document.getElementById('visited-count');
    const dcVisitedEl = document.getElementById('dc-visited');

    function updateStateCounter() {
        let count = 0;
        Object.keys(appData).forEach(stateName => {
            if (stateName === 'Puerto Rico' || stateName === 'District of Columbia') return;
            const data = appData[stateName];
            if (data && data.locations.some(l => l.visited)) count++;
        });
        visitedCountEl.textContent = count;

        // DC counter
        const dcData = appData['District of Columbia'];
        dcVisitedEl.textContent = (dcData && dcData.locations.some(l => l.visited)) ? '1' : '0';
    }

    // ─── Hover Tooltip ───────────────────────────────────────────────────
    const hoverTooltip = document.getElementById('hover-tooltip');
    let tooltipVisible = false;

    function showHoverTooltip(stateName) {
        const data = appData[stateName];
        if (!data || data.locations.length === 0) return;

        let html = '<div class="tooltip-title">' + escapeHtml(stateName) + '</div>';
        data.locations.forEach(loc => {
            const cls = loc.visited ? ' visited' : '';
            html += '<div class="tooltip-item' + cls + '">' + escapeHtml(loc.name) + '</div>';
        });
        hoverTooltip.innerHTML = html;
        hoverTooltip.classList.remove('hidden');
        tooltipVisible = true;
    }

    function moveHoverTooltip(x, y) {
        if (!tooltipVisible) return;
        hoverTooltip.style.left = (x + 16) + 'px';
        hoverTooltip.style.top = (y + 16) + 'px';
    }

    function hideHoverTooltip() {
        hoverTooltip.classList.add('hidden');
        tooltipVisible = false;
    }

    // ─── Modal ───────────────────────────────────────────────────────────
    const modalBackdrop = document.getElementById('modal-backdrop');
    const addLocationForm = document.getElementById('add-location-form');
    const modalCancel = document.getElementById('modal-cancel');
    const locNameInput = document.getElementById('loc-name');
    const locDateInput = document.getElementById('loc-date');
    const locVisitedInput = document.getElementById('loc-visited');

    function openModal() {
        locNameInput.value = '';
        locDateInput.value = '';
        locVisitedInput.checked = false;
        modalBackdrop.classList.remove('hidden');
        setTimeout(() => locNameInput.focus(), 100);
    }

    function closeModal() {
        modalBackdrop.classList.add('hidden');
    }

    modalCancel.addEventListener('click', closeModal);
    modalBackdrop.addEventListener('click', function (e) {
        if (e.target === modalBackdrop) closeModal();
    });

    addLocationForm.addEventListener('submit', function (e) {
        e.preventDefault();
        const name = locNameInput.value.trim();
        if (!name || !currentOverlayState) return;

        const stateData = getStateData(currentOverlayState);
        stateData.locations.push({
            id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
            name: name,
            date: locDateInput.value || null,
            visited: locVisitedInput.checked
        });
        saveData();
        refreshState(currentOverlayState);
        renderLocationList(currentOverlayState);
        closeModal();
    });

    // ─── Overlay Panel ───────────────────────────────────────────────────
    const overlay = document.getElementById('overlay');
    const overlayStateName = document.getElementById('overlay-state-name');
    const overlayClose = document.getElementById('overlay-close');
    const locationList = document.getElementById('location-list');
    const noLocations = document.getElementById('no-locations');
    const addLocationBtn = document.getElementById('overlay-add-btn');

    function openOverlay(stateName) {
        currentOverlayState = stateName;
        overlayStateName.textContent = stateName;
        renderLocationList(stateName);
        overlay.classList.remove('hidden');
    }

    function closeOverlay() {
        overlay.classList.add('hidden');
        currentOverlayState = null;
    }

    overlayClose.addEventListener('click', closeOverlay);
    addLocationBtn.addEventListener('click', openModal);

    function renderLocationList(stateName) {
        const data = appData[stateName];
        if (!data || data.locations.length === 0) {
            locationList.innerHTML = '';
            noLocations.style.display = 'block';
            return;
        }
        noLocations.style.display = 'none';
        locationList.innerHTML = data.locations.map(loc => {
            const visitedClass = loc.visited ? ' visited' : '';
            const dateStr = loc.date ? `<div class="loc-date">Visited: ${formatDate(loc.date)}</div>` : '';
            const visitBtn = loc.visited
                ? `<button class="btn-unvisit" data-id="${loc.id}" data-action="unvisit">Unmark</button>`
                : `<button class="btn-visit" data-id="${loc.id}" data-action="visit">Mark Visited</button>`;
            return `
                <div class="location-card${visitedClass}">
                    <div class="loc-name">${escapeHtml(loc.name)}</div>
                    ${dateStr}
                    <div class="loc-actions">
                        ${visitBtn}
                        <button class="btn-delete" data-id="${loc.id}" data-action="delete">Remove</button>
                    </div>
                </div>
            `;
        }).join('');
    }

    locationList.addEventListener('click', function (e) {
        const btn = e.target.closest('button[data-action]');
        if (!btn || !currentOverlayState) return;

        const action = btn.dataset.action;
        const id = btn.dataset.id;
        const data = appData[currentOverlayState];
        if (!data) return;

        if (action === 'visit') {
            const loc = data.locations.find(l => l.id === id);
            if (loc) {
                loc.visited = true;
                if (!loc.date) loc.date = new Date().toISOString().split('T')[0];
            }
        } else if (action === 'unvisit') {
            const loc = data.locations.find(l => l.id === id);
            if (loc) loc.visited = false;
        } else if (action === 'delete') {
            data.locations = data.locations.filter(l => l.id !== id);
            if (data.locations.length === 0) delete appData[currentOverlayState];
        }

        saveData();
        refreshState(currentOverlayState);
        renderLocationList(currentOverlayState);
    });

    // ─── Helpers ─────────────────────────────────────────────────────────
    function refreshState(stateName) {
        const layer = stateLayerMap[stateName];
        if (layer && geoJsonLayer) {
            geoJsonLayer.resetStyle(layer);
        }
        updateAllIndicators();
    }

    function formatDate(dateStr) {
        const d = new Date(dateStr + 'T00:00:00');
        return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
    }

    function escapeHtml(str) {
        const div = document.createElement('div');
        div.textContent = str;
        return div.innerHTML;
    }

    // ─── CSV Export/Import ───────────────────────────────────────────────
    const btnExport = document.getElementById('btn-export');
    const btnImport = document.getElementById('btn-import');
    const fileImport = document.getElementById('file-import');

    btnExport.addEventListener('click', exportCSV);
    btnImport.addEventListener('click', function () {
        fileImport.click();
    });
    fileImport.addEventListener('change', importCSV);

    function exportCSV() {
        const rows = [['State', 'Location', 'Visited', 'Date']];
        Object.keys(appData).sort().forEach(stateName => {
            const data = appData[stateName];
            data.locations.forEach(loc => {
                rows.push([
                    csvEscape(stateName),
                    csvEscape(loc.name),
                    loc.visited ? 'yes' : 'no',
                    loc.date || ''
                ]);
            });
        });
        const csv = rows.map(r => r.join(',')).join('\n');
        const blob = new Blob([csv], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'brew-mapper-' + new Date().toISOString().split('T')[0] + '.csv';
        a.click();
        URL.revokeObjectURL(url);
    }

    function importCSV(e) {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = function (evt) {
            const text = evt.target.result;
            const lines = text.split('\n').filter(l => l.trim());
            if (lines.length < 2) return;

            // Skip header
            for (let i = 1; i < lines.length; i++) {
                const cols = parseCSVLine(lines[i]);
                if (cols.length < 3) continue;
                const stateName = cols[0].trim();
                const locName = cols[1].trim();
                const visited = cols[2].trim().toLowerCase() === 'yes';
                const date = cols[3] ? cols[3].trim() : null;

                if (!stateName || !locName) continue;

                const stateData = getStateData(stateName);
                // Avoid duplicates
                const exists = stateData.locations.some(l => l.name === locName);
                if (!exists) {
                    stateData.locations.push({
                        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
                        name: locName,
                        date: date || null,
                        visited: visited
                    });
                } else {
                    // Update existing entry
                    const loc = stateData.locations.find(l => l.name === locName);
                    loc.visited = visited;
                    if (date) loc.date = date;
                }
            }

            saveData();
            // Refresh all state styles
            if (geoJsonLayer) {
                geoJsonLayer.eachLayer(function (layer) {
                    geoJsonLayer.resetStyle(layer);
                });
            }
            updateAllIndicators();
            if (currentOverlayState) renderLocationList(currentOverlayState);
        };
        reader.readAsText(file);
        fileImport.value = '';
    }

    function csvEscape(str) {
        if (str.includes(',') || str.includes('"') || str.includes('\n')) {
            return '"' + str.replace(/"/g, '""') + '"';
        }
        return str;
    }

    function parseCSVLine(line) {
        const result = [];
        let current = '';
        let inQuotes = false;
        for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if (inQuotes) {
                if (ch === '"' && line[i + 1] === '"') {
                    current += '"';
                    i++;
                } else if (ch === '"') {
                    inQuotes = false;
                } else {
                    current += ch;
                }
            } else {
                if (ch === '"') {
                    inQuotes = true;
                } else if (ch === ',') {
                    result.push(current);
                    current = '';
                } else {
                    current += ch;
                }
            }
        }
        result.push(current);
        return result;
    }

    // ─── Keyboard ────────────────────────────────────────────────────────
    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') {
            closeModal();
            closeOverlay();
        }
    });

    // ─── Init ────────────────────────────────────────────────────────────
    initMap();
})();
