const test=require('node:test'),assert=require('node:assert/strict');
const Office=require('../src/models/OfficeGeofence'),geo=require('../src/security/geofence');
const pin={latitude:18.008877,longitude:79.534257,radius:50};
const point=(meters)=>({...pin,latitude:pin.latitude+meters/111195,accuracy:8,timestamp:Date.now()});
test('preview and attendance enforce the same location rule',async t=>{
 let saved=null;
 t.mock.method(Office,'findById',()=>({lean:async()=>saved}));
 for(const employeeType of ['employee','intern',undefined,'unknown']){
  const user={employeeType};
  for(const loc of [point(200),point(51),point(50.01),point(45),undefined,{...point(10),timestamp:Date.now()-35000}]){
   const result=await geo.assessLocation(user,loc);
   assert.equal(result.allowed,false);
   assert.ok(await geo.attendanceLocationError(user,loc));
  }
  assert.equal(await geo.attendanceLocationError(user,point(10)),null);
 }
 const far=await geo.assessLocation({employeeType:'employee'},point(200));
 assert.equal(far.distance,200);assert.equal(far.radius,50);assert.equal(far.accuracy,8);
 assert.equal(far.settings,'Default office pin');assert.equal(far.latitude,undefined);
 assert.equal((await geo.assessLocation({employeeType:'wfh'})).required,false);
 saved={...pin,radius:300};
 const custom=await geo.assessLocation({employeeType:'employee'},point(200));
 assert.equal(custom.settings,'Admin-saved office pin');assert.equal(custom.allowed,false);assert.equal(custom.radius,50);
 assert.equal(geo.validConfig({...pin,radius:51}),false);
 assert.equal(geo.validConfig(pin),true);
 const user={employeeType:'employee'};
 assert.equal((await geo.assessLocation(user,{...point(49.9),accuracy:0.05})).allowed,true);
 assert.equal((await geo.assessLocation(user,{...point(50.1),accuracy:0.05})).allowed,false);
 assert.equal((await geo.assessLocation(user,{...point(11),accuracy:34})).allowed,true);
 assert.equal((await geo.assessLocation(user,{...point(17),accuracy:34})).allowed,false);
 assert.equal((await geo.assessLocation(user,{...point(0),accuracy:50})).allowed,true);
 assert.equal((await geo.assessLocation(user,{...point(0),accuracy:50.01})).allowed,false);
 saved={...pin,radius:10};
 assert.equal((await geo.assessLocation(user,{...point(11),accuracy:1})).allowed,false);
});
