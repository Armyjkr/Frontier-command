// =======================================================================
// SCRIPT 1: ISOLATED AUTH & BOOT (NEVER TOUCHED BY GAME MECHANIC UPDATES)
// =======================================================================

var firebaseConfig = {
  apiKey: "AIzaSyCbrL4w46dSvcqk4bVnR4299HxW65lRS6E",
  authDomain: "ward-family-recipes.firebaseapp.com",
  databaseURL: "https://ward-family-recipes-default-rtdb.firebaseio.com",
  projectId: "ward-family-recipes",
  storageBucket: "ward-family-recipes.firebasestorage.app",
  messagingSenderId: "1062030521566",
  appId: "1:1062030521566:web:ef1e9daf50c41cc29c3e4f",
  measurementId: "G-6KX1M4NCG1"
};

var db = null;
var rootRef = null;
var callsign = localStorage.getItem('fc_callsign') || '';
var savedPin = localStorage.getItem('fc_pin') || '';
var syndicate = localStorage.getItem('fc_syndicate') || 'WARD-HQ';

if (callsign) {
  document.getElementById('input-callsign').value = callsign;
  document.getElementById('input-pin').value = savedPin;
  document.getElementById('input-syndicate').value = syndicate;
}

function initFirebase() {
  if (rootRef) return true;
  if (typeof firebase === 'undefined') {
    document.getElementById('login-error').textContent = 'Firebase SDK offline.';
    return false;
  }
  if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
  db = firebase.database();
  rootRef = db.ref('frontierCommand');
  return true;
}

function hashPin(c, p) {
  var raw = c + ':' + p + ':FC_SALT_2026';
  var h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (var i = 0; i < raw.length; i++) {
    var ch = raw.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise(function(_, rej) {
      setTimeout(function() { rej(new Error('Database timed out.')); }, ms);
    })
  ]);
}

async function bootCommander() {
  var errBox = document.getElementById('login-error');
  var bootBtn = document.getElementById('boot-btn');
  errBox.textContent = '';
  if (!initFirebase()) return;

  var cInput = document.getElementById('input-callsign').value.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  var pInput = document.getElementById('input-pin').value.trim();
  var sInput = document.getElementById('input-syndicate').value.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');

  if (!cInput || !sInput) { errBox.textContent = 'Enter Callsign and Syndicate Tag.'; return; }
  if (!/^\d{4,6}$/.test(pInput)) { errBox.textContent = 'PIN must be 4 to 6 digits.'; return; }

  bootBtn.disabled = true;
  bootBtn.textContent = 'VERIFYING PIN...';

  try {
    var pinHash = hashPin(cInput, pInput);
    var acctRef = rootRef.child('accounts/' + cInput);
    var snap = await withTimeout(acctRef.once('value'), 8000);

    if (snap.exists()) {
      if (snap.val().pinHash !== pinHash) {
        localStorage.removeItem('fc_pin');
        errBox.textContent = 'ACCESS DENIED: Incorrect PIN for ' + cInput + '.';
        return;
      }
      await withTimeout(acctRef.update({ lastLogin: Date.now(), syndicate: sInput }), 8000);
    } else {
      await withTimeout(acctRef.set({
        callsign: cInput, pinHash: pinHash, syndicate: sInput,
        createdAt: Date.now(), lastLogin: Date.now()
      }), 8000);
    }

    callsign = cInput;
    savedPin = pInput;
    syndicate = sInput;
    localStorage.setItem('fc_callsign', callsign);
    localStorage.setItem('fc_pin', savedPin);
    localStorage.setItem('fc_syndicate', syndicate);
    localStorage.setItem('fc_autologin', '1');

    document.getElementById('callsign-tag').textContent = callsign;
    document.getElementById('syndicate-tag').textContent = syndicate;
    document.getElementById('login-modal').style.display = 'none';

    if (typeof startGameWorld === 'function') {
      startGameWorld();
    } else {
      document.getElementById('log').textContent = '> Logged in, but game engine script had an error.';
    }
  } catch (e) {
    errBox.textContent = 'ERROR: ' + (e.message || e);
  } finally {
    bootBtn.disabled = false;
    bootBtn.textContent = 'ESTABLISH LIVE GPS UPLINK';
  }
}

function logoutCommander() {
  localStorage.removeItem('fc_pin');
  localStorage.removeItem('fc_autologin');
  location.reload();
}

// v0.6.4: saved uplink — returning commanders connect automatically on load.
if (localStorage.getItem('fc_callsign') && localStorage.getItem('fc_pin') && localStorage.getItem('fc_autologin') === '1') {
  setTimeout(function() {
    var m = document.getElementById('login-modal');
    if (m && m.style.display !== 'none') bootCommander();
  }, 300);
}
