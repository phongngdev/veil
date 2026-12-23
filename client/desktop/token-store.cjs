const fs = require('node:fs');
const path = require('node:path');
const { app, safeStorage } = require('electron');

let warnedPlaintext = false;

function tokenFilePath() {
  return path.join(app.getPath('userData'), 'auth-token.json');
}

function getToken() {
  const file = tokenFilePath();
  if (!fs.existsSync(file)) {
    return null;
  }
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!raw || typeof raw.value !== 'string' || !raw.value) {
      return null;
    }
    if (raw.mode === 'safeStorage') {
      if (!safeStorage.isEncryptionAvailable()) {
        return null;
      }
      return safeStorage.decryptString(Buffer.from(raw.value, 'base64'));
    }
    if (raw.mode === 'plain') {
      return raw.value;
    }
    return null;
  } catch {
    return null;
  }
}

function setToken(token) {
  if (typeof token !== 'string' || !token) {
    clearToken();
    return;
  }
  const file = tokenFilePath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let payload;
  if (safeStorage.isEncryptionAvailable()) {
    payload = {
      mode: 'safeStorage',
      value: safeStorage.encryptString(token).toString('base64'),
    };
  } else {
    if (!warnedPlaintext) {
      warnedPlaintext = true;
      console.warn(
        '[veil-desktop] OS keyring unavailable via safeStorage; storing refresh token with 0600 file permissions.',
      );
    }
    payload = {
      mode: 'plain',
      value: token,
    };
  }
  fs.writeFileSync(file, JSON.stringify(payload), { mode: 0o600 });
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    // Windows does not support POSIX chmod semantics.
  }
}

function clearToken() {
  const file = tokenFilePath();
  try {
    if (fs.existsSync(file)) {
      fs.unlinkSync(file);
    }
  } catch {
    // Ignore unlink errors during logout cleanup.
  }
}

module.exports = { getToken, setToken, clearToken };
