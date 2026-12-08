const {test} = require('node:test');
const assert = require('node:assert/strict');
const sync = require('../src/config/syncAdminCredentials');
const env = {ADMIN_SYNC_CREDENTIALS:'true', MONGODB_URI:'mongodb://example/test', ADMIN_USERNAME:'New.Admin', ADMIN_PASSWORD:'new-secret-1234'};
function fixture({collision=false, missing=false, same=false, inactive=false, concurrent=false}={}) {
  const writes=[];
  const target={_id:'admin-id',username:same?'new.admin':'oldadmin', passwordHash:'oldhash',isActive:!inactive,comparePassword:async()=>same};
  const User={findOne:async q=> q.email ? (missing?null:target) : (collision?{_id:'employee'}:null),hashPassword:async()=> 'newhash',updateOne:async(q,u)=>{writes.push({q,u});return {matchedCount:concurrent?0:1}}};
  return {User,writes};
}
test('disabled is a no-op',async()=>assert.equal(await sync({},{}),'disabled'));
test('updates same admin ID only',async()=>{const {User,writes}=fixture();assert.equal(await sync(User,env),'updated');assert.equal(writes[0].q._id,'admin-id');assert.equal(writes[0].q.role,'admin');assert.deepEqual(writes[0].u.$set,{username:'new.admin',passwordHash:'newhash'});});
test('already synced does not write',async()=>{const {User,writes}=fixture({same:true});assert.equal(await sync(User,env),'unchanged');assert.equal(writes.length,0);});
for(const key of ['collision','missing','inactive'])test(`rejects ${key}`,async()=>{const {User,writes}=fixture({[key]:true});await assert.rejects(sync(User,env));assert.equal(writes.length,0);});
test('rejects invalid inputs',async()=>{await assert.rejects(sync({}, {...env,ADMIN_PASSWORD:'short'}));await assert.rejects(sync({}, {...env,MONGODB_URI:''}));await assert.rejects(sync({}, {...env,ADMIN_USERNAME:'bad name'}));});
test('rejects concurrent changes',async()=>{const {User}=fixture({concurrent:true});await assert.rejects(sync(User,env),/concurrently/);});
