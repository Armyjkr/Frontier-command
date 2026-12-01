// ASSETS: sprite art is stored as base64 text (GitHub Pages friendly);
// this loader decodes each file once and paints the requesting element.
function loadFCAssets() {
  var els = document.querySelectorAll('.struct-sprite[data-asset], .march-sprite[data-asset]');
  for (var i = 0; i < els.length; i++) {
    var el = els[i];
    var name = el.getAttribute('data-asset');
    if (!name || el.getAttribute('data-loaded') === name) continue;
    el.setAttribute('data-loaded', name);
    (function(el, name) {
      fetch('assets/' + name).then(function(r) { return r.text(); }).then(function(b64) {
        var bin = atob(b64.replace(/\s+/g, ''));
        var bytes = new Uint8Array(bin.length);
        for (var j = 0; j < bin.length; j++) bytes[j] = bin.charCodeAt(j);
        el.style.backgroundImage = 'url(' + URL.createObjectURL(new Blob([bytes], { type: 'image/webp' })) + ')';
      }).catch(function() { el.removeAttribute('data-loaded'); });
    })(el, name);
  }
}
