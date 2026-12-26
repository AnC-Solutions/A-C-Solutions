'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module');
let mobile,active=true;
const route={get(path,fn){if(path==='/mobile')mobile=fn},post(){},put(){},use(){}};
const latest={_id:'event1',event:'announcement',createdAt:new Date().toISOString()};
const models={
 LoginLog:{exists:async q=>active&&q.userId==='person'&&q.sessionId==='session'&&q.logoutAt===null&&q.success},
 Notification:{findOne(q){assert.equal(q.recipient,'person');assert.equal(q.readAt,null);return{select(fields){assert.equal(fields,'_id event createdAt');return this},sort(){return this},async lean(){return latest}}},countDocuments:async()=>2}
};
const original=Module._load;
Module._load=function(name,parent,main){
 if(name==='express')return {Router:()=>route};
 if(name==='express-rate-limit')return ()=>()=>{};
 if(name.startsWith('../models/'))return models[name.slice(10)]||{};
 if(name==='../middleware/rateLimiter')return {sharedLimiter:()=>()=>{}};
 if(name.startsWith('../middleware/'))return {};
 if(name==='../services/notifications')return {visibleFilter:async user=>({recipient:user._id})};
 return original.call(this,name,parent,main);
};
try{require('../src/routes/notificationRoutes')}finally{Module._load=original}
async function get(){
 let code=200;
 return new Promise((resolve,reject)=>mobile({user:{_id:'person'},authSession:{sid:'session'}},{set(){},status(c){code=c;return this},json(data){resolve({code,data})}},reject));
}
test('mobile summary returns recipient unread count and metadata only',async()=>{
 active=true;assert.deepEqual(await get(),{code:200,data:{success:true,latest,unread:2}});
});
test('signed-out session is denied',async()=>{active=false;assert.equal((await get()).code,401)});
