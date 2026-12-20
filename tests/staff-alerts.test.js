const test=require('node:test'),assert=require('node:assert/strict');
const {messageCreated,needsReminder}=require('../src/services/staffAlerts');
const {defaults,shiftBounds}=require('../src/security/notificationPolicy');
test('staff alerts enabled by default',()=>{
 for(const key of ['message.private','message.public','late.reminder','announcement','shift','leave.review','shift.reminder','checkout.reminder'])assert.equal(defaults()[key],true);
});
test('private alert goes only to recipient without body',async()=>{
 let output;
 await messageCreated({channel:'private',sender:'a',recipient:'b',_id:'x',body:'secret'},null,(...args)=>output=args);
 assert.deepEqual(output[5].directIds,['b']);assert.equal(output[0],'message.private');assert.ok(!JSON.stringify(output).includes('secret'));
});
test('public message excludes author, clients and inactive accounts',async()=>{
 let output,query;
 await messageCreated({channel:'public',sender:'a',_id:'m'}, {find(q){query=q;return {distinct:async()=>['b','c']}}},(...a)=>output=a);
 assert.deepEqual(query,{_id:{$ne:'a'},role:{$in:['employee','admin']},isActive:true});
 assert.deepEqual(output[5].directIds,['b','c']);assert.equal(output[2],'message:m');
});
test('late reminders only inside grace period, including overnight',()=>{
 const start=shiftBounds('2026-12-21','23:59','08:00').from;
 for(const [m,want] of [[-1,false],[0,false],[1,true],[14,true],[15,false]])assert.equal(needsReminder(+start+m*60000,start,15,null),want);
 for(const row of [{checkIn:start},{sessions:[{}]},{status:'leave'},{status:'holiday'},{status:'absent'}])assert.equal(needsReminder(+start+60000,start,15,row),false);
});
