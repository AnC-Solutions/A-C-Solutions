// Explicitly enabled by the service operator; never changes non-admin accounts.
async function syncAdminCredentials(User, env = process.env) {
  if (env.ADMIN_SYNC_CREDENTIALS !== 'true' && env.ADMIN_SINGLE_ACCOUNT !== 'true') return 'disabled';
  if (!env.MONGODB_URI) throw new Error('Admin sync requires an explicit MONGODB_URI.');
  const username = String(env.ADMIN_USERNAME || '').trim().toLowerCase();
  const password = String(env.ADMIN_PASSWORD || '');
  if (!/^[a-z0-9_.-]{3,30}$/.test(username)) throw new Error('Admin sync requires a valid ADMIN_USERNAME (3–30 characters).');
  if (password.length < 12 || Buffer.byteLength(password, 'utf8') > 72) throw new Error('Admin sync requires a password of at least 12 characters and at most 72 UTF-8 bytes.');

  const targetEmail = String(env.ADMIN_SYNC_TARGET_EMAIL || 'admin@andsolutions.com').trim().toLowerCase();
  const target = await User.findOne({ email: targetEmail, role: 'admin' });
  if (!target || !target.isActive) throw new Error('Admin sync target is not an existing active administrator. Check ADMIN_SYNC_TARGET_EMAIL.');
  const collision = await User.findOne({ username, _id: { $ne: target._id } });
  if (collision) throw new Error('Admin sync refused: requested username belongs to another account.');
  const changes = {};
  if (target.username !== username) changes.username = username;
  if (!(await target.comparePassword(password))) changes.passwordHash = await User.hashPassword(password);
  if (!Object.keys(changes).length) return 'unchanged';
  // Compare-and-set avoids overwriting concurrent changes or a demoted account.
  const result = await User.updateOne({ _id: target._id, role: 'admin', isActive: true, username: target.username, passwordHash: target.passwordHash }, { $set: changes }, { runValidators: true });
  if (result.matchedCount !== 1) throw new Error('Admin sync refused: target changed concurrently.');
  return 'updated';
}
module.exports = syncAdminCredentials;
