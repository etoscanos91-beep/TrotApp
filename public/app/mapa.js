/* TrotApp · Elegir un lugar en el mapa
 *
 * Mapa de OpenStreetMap (Leaflet) con buscador y un pin que se puede mover.
 * Gratis y sin llaves. Leaflet se carga solo cuando se abre un mapa.
 *
 *   TrotMapa.picker(elemento, { lat, lng, parse, onPick: function (lat, lng, lugar) {} })
 *     parse(texto) → { lat, lng } | null  (para aceptar coordenadas o enlaces pegados en el buscador)
 *     → { setPoint(lat, lng), destroy() }
 *   "lugar" solo viene cuando se eligió un resultado del buscador:
 *     { name, address, city, state }
 */
(function () {
  'use strict';
  var BASE = '/app/vendor/leaflet-1.9.4/';
  var MX = [23.6, -102.5];
  var loading = null;

  function loadLeaflet() {
    if (window.L) return Promise.resolve(window.L);
    if (loading) return loading;
    loading = new Promise(function (resolve, reject) {
      var css = document.createElement('link');
      css.rel = 'stylesheet'; css.href = BASE + 'leaflet.css';
      document.head.appendChild(css);
      var s = document.createElement('script');
      s.src = BASE + 'leaflet.js';
      s.onload = function () { resolve(window.L); };
      s.onerror = function () { loading = null; reject(new Error('No se pudo cargar el mapa. Revisa tu conexión.')); };
      document.head.appendChild(s);
    });
    return loading;
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function round6(n) { return Math.round(n * 1e6) / 1e6; }
  // Enlaces cortos de Google Maps (maps.app.goo.gl, goo.gl/maps): no traen coordenadas
  function isShortLink(v) { return /(maps\.app\.goo\.gl|goo\.gl\/maps)\//i.test(String(v || '')); }

  // Buscador gratuito de OpenStreetMap (Nominatim). Solo se llama al presionar "Buscar".
  function search(text) {
    var url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=6&countrycodes=mx&accept-language=es&q=' + encodeURIComponent(text);
    return fetch(url, { headers: { Accept: 'application/json' } }).then(function (r) {
      if (!r.ok) throw new Error('El buscador no respondió. Intenta de nuevo en un momento.');
      return r.json();
    }).then(function (list) {
      return (list || []).map(function (x) {
        var a = x.address || {};
        return {
          lat: round6(Number(x.lat)), lng: round6(Number(x.lon)),
          name: x.name || '',
          label: x.display_name || '',
          address: [a.road, a.house_number].filter(Boolean).join(' ') || '',
          city: a.city || a.town || a.village || a.municipality || a.county || '',
          state: a.state || ''
        };
      });
    });
  }

  function picker(el, opts) {
    opts = opts || {};
    var map = null, marker = null, destroyed = false;
    el.innerHTML =
      '<div class="map-search"><input type="search" placeholder="Nombre del lugar, o pega un enlace de Google Maps" aria-label="Buscar lugar">' +
      '<button type="button" class="btn small">Buscar</button></div>' +
      '<div class="map-results hidden"></div>' +
      '<div class="map-box"><div class="map-msg muted small">Cargando mapa…</div></div>' +
      '<p class="muted small map-help">Toca el mapa o arrastra el pin 📍 para marcar el lugar exacto.</p>';
    var input = el.querySelector('.map-search input'), btn = el.querySelector('.map-search button');
    var results = el.querySelector('.map-results'), box = el.querySelector('.map-box');

    function place(lat, lng, zoom) {
      if (!map) return;
      var ll = [lat, lng];
      if (!marker) {
        marker = window.L.marker(ll, { draggable: true, autoPan: true }).addTo(map);
        marker.on('dragend', function () { var p = marker.getLatLng(); pick(p.lat, p.lng); });
      } else marker.setLatLng(ll);
      map.setView(ll, zoom || Math.max(map.getZoom(), 15));
    }
    function pick(lat, lng, info) {
      if (opts.onPick) opts.onPick(round6(lat), round6(lng), info || null);
    }

    loadLeaflet().then(function (L) {
      if (destroyed) return;
      box.innerHTML = '';
      L.Icon.Default.imagePath = BASE + 'images/';
      var has = opts.lat != null && opts.lng != null;
      map = L.map(box, { scrollWheelZoom: false, tap: true }).setView(has ? [opts.lat, opts.lng] : MX, has ? 15 : 5);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'
      }).addTo(map);
      if (has) place(opts.lat, opts.lng, 15);
      map.on('click', function (ev) { place(ev.latlng.lat, ev.latlng.lng, map.getZoom() < 13 ? 15 : map.getZoom()); pick(ev.latlng.lat, ev.latlng.lng); });
      setTimeout(function () { if (map) map.invalidateSize(); }, 50);
    }).catch(function (er) { box.innerHTML = '<div class="map-msg error">' + esc(er.message) + '</div>'; });

    function googleHelp(text) {
      var url = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(text);
      return '<div class="map-google small">¿No aparece? Búscalo en Google Maps: ' +
        '<a class="btn ghost small" target="_blank" rel="noopener" href="' + esc(url) + '">Abrir Google Maps ↗</a>' +
        '<ol><li>Toca el lugar correcto para que se marque.</li>' +
        '<li>En la computadora, copia la dirección completa de la barra de arriba del navegador. En el celular, deja presionado el punto exacto y copia los números que aparecen (ej. 20.835, -103.508).</li>' +
        '<li>Pégalo aquí en el buscador y presiona Buscar.</li></ol></div>';
    }
    function doSearch() {
      var text = input.value.trim();
      if (text.length < 3) { input.focus(); return; }
      // ¿Pegaron coordenadas o un enlace de Google Maps?
      var c = opts.parse ? opts.parse(text) : null;
      if (c) {
        results.classList.add('hidden');
        place(c.lat, c.lng, 16);
        pick(c.lat, c.lng);
        return;
      }
      if (isShortLink(text)) {
        results.classList.remove('hidden');
        results.innerHTML = '<div class="error small">Ese es un enlace corto de Google Maps y no trae la ubicación adentro. ' +
          'Ábrelo, y cuando cargue copia la dirección completa del navegador, o deja presionado el lugar y copia los números que aparecen.</div>';
        return;
      }
      btn.disabled = true; btn.textContent = 'Buscando…';
      results.classList.remove('hidden');
      results.innerHTML = '<div class="muted small">Buscando…</div>';
      search(text).then(function (list) {
        if (!list.length) {
          results.innerHTML = '<div class="muted small">No encontramos ese lugar en este mapa. Los ranchos y lugares pequeños a veces no aparecen.</div>' + googleHelp(text);
          return;
        }
        results.innerHTML = list.map(function (x, i) {
          return '<button type="button" data-i="' + i + '"><strong>' + esc(x.name || x.label.split(',')[0]) + '</strong><span class="muted small">' + esc(x.label) + '</span></button>';
        }).join('') + googleHelp(text);
        results.querySelectorAll('button').forEach(function (b) {
          b.onclick = function () {
            var x = list[Number(b.getAttribute('data-i'))];
            results.classList.add('hidden');
            place(x.lat, x.lng, 16);
            pick(x.lat, x.lng, x);
          };
        });
      }).catch(function (er) {
        results.innerHTML = '<div class="error small">' + esc(er.message || 'No se pudo buscar') + '</div>' + googleHelp(text);
      }).then(function () { btn.disabled = false; btn.textContent = 'Buscar'; });
    }
    btn.onclick = doSearch;
    input.onkeydown = function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); doSearch(); } };

    return {
      setPoint: function (lat, lng) { place(lat, lng); },
      destroy: function () { destroyed = true; if (map) map.remove(); map = null; }
    };
  }

  window.TrotMapa = { picker: picker, load: loadLeaflet, isShortLink: isShortLink };
})();
