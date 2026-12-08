const crypto = require('crypto');

// Optional single-administrator mode: other admin records are preserved but
// cannot authenticate while the mode is active.
function adminAccountAllowed(user, env = process.env) {
  if (!user || user.role !== 'admin' || env.ADMIN_SINGLE_ACCOUNT !== 'true') return true;
  const email = String(env.ADMIN_SYNC_TARGET_EMAIL || 'admin@andsolutions.com').trim().toLowerCase();
  const username = String(env.ADMIN_USERNAME || '').trim().toLowerCase();
  return Boolean(username && user.email === email && user.username === username);
}

// Bind admin tokens to the current credentials without exposing password hashes.
function adminCredentialTag(user, secret) {
  return crypto.createHmac('sha256', secret)
    .update(JSON.stringify(['admin-session-v1', String(user._id), user.username, user.email, user.passwordHash]))
    .digest('hex');
}

function sessionAllowed(user, decoded, secret, env = process.env) {
  if (user.role !== 'admin') return true;
  if (!adminAccountAllowed(user, env) || typeof decoded.act !== 'string' || !/^[a-f0-9]{64}$/.test(decoded.act)) return false;
  return crypto.timingSafeEqual(Buffer.from(decoded.act, 'hex'), Buffer.from(adminCredentialTag(user, secret), 'hex'));
}

module.exports = { adminAccountAllowed, adminCredentialTag, sessionAllowed };
