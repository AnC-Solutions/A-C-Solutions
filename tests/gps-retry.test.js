const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const src=fs.readFileSync(require.resolve('../public/employee.js'),'utf8');
function harness(wfh=false){
 let read,fail,stop=0,deadline,requests=0,now=100000;
 const listeners={};const host={addEventListener:(k,f)=>listeners[k]=f,removeEventListener:k=>delete listeners[k],isSecureContext:true};
 const context={window:host,document:host,$:()=>({}),Date:{now:()=>now},setTimeout:(fn,ms)=>{if(ms===20000)deadline=fn;return 1;},clearTimeout(){},navigator:{geolocation:{watchPosition(fn,err){read=fn;fail=err;return 0;},clearWatch(){stop++;}}},api:async(url,opts)=>{
 if(url.endsWith('location-status'))return {required:!wfh,configured:true};
 assert.ok(url.endsWith('location-preview'));requests++;
 const {accuracy,latitude}=JSON.parse(opts.body).location;
 return {required:true,allowed:accuracy+latitude<=20&&accuracy<=10,distance:latitude,accuracy,radius:20,message:'Unconfirmed location.'};
 }};
 vm.runInNewContext(src.slice(src.indexOf('  let locating='),src.indexOf('  async function previewLocation()'))+';this.start=locationPayload;',context);
 return {start:context.start,send(distance,accuracy){now+=2000;read({coords:{latitude:distance,longitude:0,accuracy},timestamp:now});},deny(){fail({code:1});},end(){deadline();},cancel(){listeners.pagehide();},counts:()=>[stop,requests]};
}
const flush=()=>new Promise(r=>setImmediate(r));
test('11 m ±34 m waits for 11 m ±8 m and stops watching',async()=>{const h=harness(),p=h.start();await flush();h.send(11,34);await flush();assert.deepEqual(h.counts(),[0,1]);h.send(11,8);assert.equal((await p).location.accuracy,8);assert.deepEqual(h.counts(),[1,2]);});
test('no improvement times out without attendance',async()=>{const h=harness(),p=h.start();await flush();h.send(11,34);await flush();h.end();await assert.rejects(p);assert.deepEqual(h.counts(),[1,1]);});
test('outside area rejected',async()=>{const h=harness(),p=h.start();await flush();h.send(200,6);await assert.rejects(p);assert.deepEqual(h.counts(),[1,1]);});
for(const action of ['deny','cancel'])test(action+' stops GPS',async()=>{const h=harness(),p=h.start();await flush();h[action]();await assert.rejects(p);assert.deepEqual(h.counts(),[1,0]);});
test('WFH skips location',async()=>{const h=harness(true);await h.start();assert.deepEqual(h.counts(),[0,0]);});
