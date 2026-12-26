const mongoose = require('mongoose');
const path = require('path');
const crypto = require('crypto');
const fs = require('node:fs/promises');
// Only accept formerly generated local attachments in the two upload directories.
const root = path.resolve(__dirname,'../../private_uploads');
async function legacyPath(ref) {
  if (typeof ref !== 'string' || !ref || ref.includes('\0')) return null;
  const file = path.resolve(ref);
  const folder = path.dirname(file);
  if (![root,path.join(root,'resumes')].includes(folder)) return null;
  try {
    if (await fs.realpath(file) !== file || !(await fs.lstat(file)).isFile()) return null;
    return file;
  } catch (e) { if(e.code==='ENOENT')return null;throw e; }
}

const schema = new mongoose.Schema({
  _id: String,
  bytes: {type: Buffer, required: true, select: false},
  filename: {type: String, required: true}
}, {timestamps: true, versionKey: false});
const PrivateFile = mongoose.models.PrivateFile || mongoose.model('PrivateFile', schema);
const PREFIX = 'mongo-file:';
function idOf(ref) {
  const match = /^mongo-file:([a-f0-9]{32})$/.exec(String(ref || ''));
  return match ? match[1] : null;
}
async function save(file) {
  if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length > 4 * 1024 * 1024) throw new Error('Invalid attachment (maximum 4 MB).');
  const id = crypto.randomBytes(16).toString('hex');
  await PrivateFile.create({_id: id, bytes: file.buffer, filename: path.basename(file.originalname || 'attachment')});
  return PREFIX + id;
}
async function remove(ref) {
  const id = idOf(ref);
  if (id) await PrivateFile.deleteOne({_id:id});
  else { const file=await legacyPath(ref); if(file)await fs.unlink(file); }
}
async function send(res, ref, filename) {
  const id = idOf(ref);
  if (!id) {
    const local=await legacyPath(ref);
    if(!local)return res.status(404).json({success:false,message:'Attachment unavailable on this server.'});
    res.set('Cache-Control','private, no-store');
    res.set('X-Content-Type-Options','nosniff');
    res.attachment(path.basename(filename||local));
    res.type('application/octet-stream');
    return res.send(await fs.readFile(local));
  }
  const file = await PrivateFile.findById(id).select('+bytes');
  if (!file) return res.status(404).json({success:false,message:'Attachment not found.'});
  res.set('Cache-Control','private, no-store');
  res.set('X-Content-Type-Options','nosniff');
  res.attachment(path.basename(filename || file.filename));
  res.type('application/octet-stream');
  return res.send(Buffer.from(file.bytes));
}
module.exports = { save, remove, send };
