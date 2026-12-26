const test=require('node:test'),assert=require('node:assert/strict');
const {requestSecurity,unsafeKeys}=require('../src/middleware/requestSecurity');
const {trustedIp}=require('../src/security/trustedIp');
function check({body={},query={},headers={},cookies={},method='POST',path='/attendance'}={}){
 let result=200;
 const req={body,query,method,path,cookies,protocol:'https',get:k=>headers[k.toLowerCase()],is:()=>true};
 requestSecurity(req,{status(n){result=n;return this;},json(){}},()=>{});
 return result;
}
test('rejects Mongo operators, dotted fields and nested query objects',()=>{
 assert.equal(check({body:{email:{$ne:null}}}),400);
 assert.equal(check({body:{'user.role':'admin'}}),400);
 assert.equal(check({query:{id:{$ne:null}}}),400);
 assert.equal(check({body:{events:{'shift.reminder':true}}}),400);
 assert.equal(check({path:'/notifications/settings/personal',body:{events:{'shift.reminder':true}}}),200);
 assert.equal(unsafeKeys(JSON.parse('{"__proto__":{"role":"admin"}}')),true);
});
test('rejects forged origins and allows same origin custom domain',()=>{
 assert.equal(check({headers:{origin:'https://evil.test',host:'mycompany.test'}}),403);
 assert.equal(check({headers:{origin:'https://mycompany.test',host:'mycompany.test'}}),200);
 assert.equal(check({headers:{'sec-fetch-site':'cross-site',host:'mycompany.test'}}),403);
});
test('proxy IP does not trust header spoofing',()=>{
 const saved=process.env.VERCEL;process.env.VERCEL='1';
 try{assert.equal(trustedIp({headers:{'x-forwarded-for':'203.0.113.15','cf-connecting-ip':'203.0.113.20','x-local-public-ip':'203.0.113.25'},ip:'127.0.0.1'}),'203.0.113.15');assert.equal(trustedIp({headers:{'x-local-public-ip':'203.0.113.25'},ip:'127.0.0.1'}),'');}
 finally{if(saved===undefined)delete process.env.VERCEL;else process.env.VERCEL=saved;}
});
test('attendance writes use optimistic versioning',()=>assert.equal(require('../src/models/Attendance').schema.options.optimisticConcurrency,true));
test('maintenance credential is purpose-separated and validated',()=>{
 const {maintenanceToken,authorized}=require('../src/services/maintenance');
 assert.equal(authorized('Bearer '+maintenanceToken()),true);
 assert.equal(authorized('Bearer '+require('../src/config/environment').jwtSecret),false);
});
test('rate buckets are shared atomic increments and enforce limit',async()=>{
 const Bucket=require('../src/models/SecurityRateBucket'),old=Bucket.findOneAndUpdate;
 const rows=new Map();
 Bucket.findOneAndUpdate=(filter,update)=>({lean:async()=>{const count=(rows.get(filter._id)||0)+update.$inc.count;rows.set(filter._id,count);return {count};}});
 try{
 const limiter=require('../src/middleware/rateLimiter').sharedLimiter('test',60000,2,'limited',()=> 'same');
 async function hit(){let code=200;await limiter({}, {set(){},status(n){code=n;return this},json(){}},e=>{if(e)throw e;});return code;}
 assert.deepEqual(await Promise.all([hit(),hit(),hit()]),[200,200,429]);
 }finally{Bucket.findOneAndUpdate=old;}
});
test('operation lease prevents concurrent acquisitions and releases own lease',async()=>{
 const Lease=require('../src/models/OperationLease'),old=[Lease.findOneAndUpdate,Lease.deleteOne];let row;
 Lease.findOneAndUpdate=(filter,update)=>({lean:async()=>{if(row)throw Object.assign(Error('duplicate'),{code:11000});return row={...update.$set};}});
 Lease.deleteOne=async q=>{if(row?.owner===q.owner)row=null;};
 try{let release;const wait=new Promise(resolve=>{release=resolve;});const {withLease}=require('../src/services/operationLease');const first=withLease('same',()=>wait);await new Promise(r=>setImmediate(r));assert.equal((await withLease('same',()=>1)).acquired,false);release();assert.equal((await first).acquired,true);assert.equal((await withLease('same',()=>2)).value,2);}
 finally{[Lease.findOneAndUpdate,Lease.deleteOne]=old;}
});
test('geofence accepts fresh accurate readings only within configured circle',()=>{
 const g=require('../src/security/geofence'),now=Date.now(),c={latitude:17.98,longitude:79.6,radius:20},p={...c,accuracy:10,timestamp:now};
 assert.equal(g.verifyLocation(c,p,now),null);
 assert.ok(g.verifyLocation(c,{...p,latitude:18.02},now));
 assert.ok(g.verifyLocation(c,{...p,accuracy:120},now));
 assert.ok(g.verifyLocation(c,{...p,timestamp:now-100000},now));
 assert.ok(g.verifyLocation(null,p,now));
 assert.ok(g.verifyLocation(c,{...p,latitude:'17.98'},now));
 assert.equal(g.requiresLocation({employeeType:'wfh'}),false);
 assert.equal(g.requiresLocation({employeeType:'intern'}),true);
 assert.equal(g.requiresLocation({employeeType:'employee',attendanceScheduleEnabled:false}),true);
});
test('Maps pin is active by default and saved offices take precedence',async()=>{
 const Office=require('../src/models/OfficeGeofence'),g=require('../src/security/geofence'),original=Office.findById;
 let saved=null;
 Office.findById=()=>({lean:async()=>saved});
 try{
 const office=await g.officeLocation();
 assert.deepEqual(office,{latitude:18.008877,longitude:79.534257,radius:20});
 const loc={...office,accuracy:8,timestamp:Date.now()};
 assert.equal(await g.attendanceLocationError({employeeType:'intern'},loc),null);
 saved={...office,latitude:18.012};
 assert.ok(await g.attendanceLocationError({employeeType:'employee'},loc));
 assert.equal(await g.attendanceLocationError({employeeType:'wfh'},null),null);
 }finally{Office.findById=original;}
});
