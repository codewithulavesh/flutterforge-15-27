'use strict';

function isTrustedUrl(value, allowedBases) {
  try {
    const target = new URL(value);
    if (!['http:', 'https:'].includes(target.protocol)) return false;
    if (target.username || target.password) return false;
    return allowedBases.filter(Boolean).some((base) => {
      try { return new URL(base).origin === target.origin; }
      catch { return false; }
    });
  } catch { return false; }
}

module.exports = { isTrustedUrl };
