// Decrypt to a protected file and verify authentication BEFORE restoring.
// Never restore automatically to the live database.
const fs=require('node:fs'),fsp=require('node:fs/promises'),path=require('node:path');
const {createDecipheriv}=require('node:crypto'),{pipeline}=require('node:stream/promises');
(async()=>{
  const [input,keyPath,output]=process.argv.slice(2);
  if(!input||!keyPath||!output)throw Error('Usage: node scripts/restore-backup.js <archive.enc> <key> <protected-output.archive.gz>');
  const repo=path.resolve(__dirname,'..');if(path.resolve(output).startsWith(repo+path.sep))throw Error('Use a protected directory outside the repository.');
  const key=await fsp.readFile(keyPath),handle=await fsp.open(input,'r');
  try{
    const size=(await handle.stat()).size,header=Buffer.alloc(17),tag=Buffer.alloc(16);
    if(size<34||key.length!==32)throw Error('Invalid archive');
    await handle.read(header,0,17,0);await handle.read(tag,0,16,size-16);
    if(header.subarray(0,5).toString()!=='ACBK1')throw Error('Invalid archive');
    const decipher=createDecipheriv('aes-256-gcm',key,header.subarray(5));decipher.setAuthTag(tag);
    const out=await fsp.open(output,'wx',0o600);
    try{await pipeline(fs.createReadStream(input,{start:17,end:size-17}),decipher,out.createWriteStream());}
    catch(e){await out.close().catch(()=>{});await fsp.rm(output,{force:true});throw e;}
    console.log('Verified decrypted archive; restore only to an isolated test database.');
  }finally{await handle.close();}
})().catch(()=>{console.error('Decryption failed. No verified archive was produced.');process.exitCode=1;});
