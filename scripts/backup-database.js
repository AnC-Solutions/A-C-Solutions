require('dotenv').config();
const fs=require('node:fs'),fsp=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {randomBytes,createCipheriv}=require('node:crypto');
const {spawn}=require('node:child_process');
const {pipeline}=require('node:stream/promises');
(async()=>{
  const [directory,keyPath]=process.argv.slice(2);
  if(!directory||!keyPath||!process.env.MONGODB_URI)throw Error('Usage: node scripts/backup-database.js <secure-backup-directory> <32-byte-key-file>');
  const repo=path.resolve(__dirname,'..');
  for(const target of [directory,keyPath])if(path.resolve(target)===repo||path.resolve(target).startsWith(repo+path.sep))throw Error('Backup and key must stay outside the repository.');
  const key=await fsp.readFile(keyPath);if(key.length!==32)throw Error('Expected a 32-byte encryption key.');
  await fsp.mkdir(directory,{recursive:true,mode:0o700});
  const tmp=await fsp.mkdtemp(path.join(os.tmpdir(),'ac-db-'));
  const config=path.join(tmp,'mongo.yml'),file=path.join(directory,'ac-'+new Date().toISOString().replace(/[:.]/g,'-')+'.archive.enc'),partial=file+'.partial';
  try{
    await fsp.writeFile(config,'uri: '+JSON.stringify(process.env.MONGODB_URI)+'\n',{mode:0o600});
    const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
    await fsp.writeFile(partial,Buffer.concat([Buffer.from('ACBK1'),iv]),{flag:'wx',mode:0o600});
    const child=spawn('mongodump',['--config',config,'--archive','--gzip'],{stdio:['ignore','pipe','ignore']});
    const exit=new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',code=>code===0?resolve():reject(Error('mongodump failed')));});
    try{await Promise.all([pipeline(child.stdout,cipher,fs.createWriteStream(partial,{flags:'a'})),exit]);}catch(e){child.kill();throw e;}
    await fsp.appendFile(partial,cipher.getAuthTag());await fsp.rename(partial,file);console.log('Encrypted backup completed:',path.basename(file));
  }finally{await fsp.rm(partial,{force:true});await fsp.rm(tmp,{recursive:true,force:true});}
})().catch(e=>{console.error('Backup failed. Check MongoDB tools, permissions, key and connection.');process.exitCode=1;});
