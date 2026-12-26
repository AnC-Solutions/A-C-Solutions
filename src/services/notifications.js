'use strict';
const Notification=require('../models/Notification'), Preference=require('../models/NotificationPreference'), Subscription=require('../models/PushSubscription');
const User=require('../models/User'), Grant=require('../models/AccessGrant'), LoginLog=require('../models/LoginLog');
const {EVENTS,defaults,canSee,validSubscription}=require('../security/notificationPolicy');
const {adminAccountAllowed,sessionAllowed}=require('../utils/adminSessionSecurity');
const environment=require('../config/environment');
const logger=require('../utils/logger');
const DAY=86400000, personalDefaults=()=>Object.fromEntries(Object.keys(EVENTS).map(k=>[k,true]));
async function prefs(key='company'){
  const row=await Preference.findOne({key}).lean();const base=key==='company'?defaults():personalDefaults();
  return {push:row?.push!==false,inApp:row?.inApp!==false,events:{...base,...Object.fromEntries((row?.events||[]).map(x=>[x.key,x.enabled]))}};
}
let push;
function available(){
  if(push!==undefined)return push;
  if(!process.env.VAPID_PUBLIC_KEY||!process.env.VAPID_PRIVATE_KEY)return (push=null);
  try{
    const w=require('web-push');
    const subject=process.env.VAPID_SUBJECT||(environment.emailFrom?'mailto:'+environment.emailFrom:environment.frontendUrl);
    w.setVapidDetails(subject,process.env.VAPID_PUBLIC_KEY,process.env.VAPID_PRIVATE_KEY);
    return (push=w);
  }catch(e){logger.warn('Web Push configuration invalid:',e.name);return (push=null);}
}
async function publish(event,subjectId,key,title,body,{personal=true,managers=true,admins=false,directIds=null,strict=false}={}){
  // Never roll back or report failure for an already committed HR action because a notification failed.
  try{
    if(!EVENTS[event])return 0;
    const global=await prefs();if(!global.events[event]||!global.inApp)return 0;
    const subject=subjectId?await User.findOne({_id:subjectId,role:'employee',isActive:true}).lean():null;
    if(subjectId&&!subject)return 0;
    const rows=new Map();const add=(u,audience)=>{if(u?.isActive&&adminAccountAllowed(u))rows.set(String(u._id),{recipient:u._id,audience});};
    if(personal&&subject)add(subject,'personal');
    if((managers&&subject)||admins){for(const u of await User.find({role:'admin',isActive:true}).lean())add(u,'admin');}
    if(managers&&subject&&EVENTS[event][2]){
      const grants=await Grant.find({enabled:true,permissions:EVENTS[event][2]}).lean();
      const users=await User.find({_id:{$in:grants.map(g=>g.employee)},role:'employee',isActive:true}).lean();
      for(const u of users){const grant=grants.find(g=>String(g.employee)===String(u._id));if(canSee(u,grant,{recipient:u._id,subject:subject._id,event,audience:'management'},subject))add(u,'management');}
    }
    if(directIds){for(const u of await User.find({role:{$in:['employee','admin']},isActive:true,...(directIds==='all'?{}:{_id:{$in:directIds}})}).lean())add(u,'direct');}
    const ops=[];
    for(const r of rows.values()){
      const p=await prefs(String(r.recipient));if(!p.events[event]||!p.inApp)continue;
      const doc={...r,subject:subject?._id||null,event,key:String(key),title:String(title).slice(0,120),body:String(body).slice(0,1200),expiresAt:new Date(Date.now()+90*DAY),pushState:global.push&&p.push&&available()?'pending':'skipped',readAt:null};
      ops.push({updateOne:{filter:{recipient:r.recipient,key:doc.key},update:{$setOnInsert:doc},upsert:true,timestamps:false}});
      doc.createdAt=new Date();doc.updatedAt=doc.createdAt;
    }
    if(!ops.length)return 0;
    const result=await Notification.bulkWrite(ops,{ordered:false});return result.upsertedCount||0;
  }catch(e){logger.warn('Notification creation failed:',e.code||e.name);if(strict)throw e;return 0;}
}
async function visibleFilter(user){
  const base={recipient:user._id,expiresAt:{$gt:new Date()}};
  const global=await prefs(), p=await prefs(String(user._id));
  if(!global.inApp||!p.inApp)return {...base,_id:{$in:[]}};
  // Existing history is retained when event categories are switched off; grant revocation hides old scoped notices.
  if(user.role==='admin')return {...base,audience:{$in:['admin','direct']}};
  const grant=await Grant.findOne({employee:user._id}).lean();const {scopeFilter,hasPermission}=require('../security/accessPolicy');
  const or=[{audience:'direct'},{audience:'personal',subject:user._id}];const scope=scopeFilter(user._id,grant);
  if(scope){const ids=await User.find(scope).distinct('_id');const events=Object.keys(EVENTS).filter(k=>EVENTS[k][2]&&hasPermission(grant,EVENTS[k][2]));or.push({audience:'management',subject:{$in:ids},event:{$in:events}});}
  return {...base,$or:or};
}
async function sendToDevice(device,webpush){
  if(!validSubscription(device)||device.expiresAt<=new Date())return false;
  const user=await User.findOne({_id:device.recipient,isActive:true}).lean();
  if(!user||!['admin','employee'].includes(user.role)||!sessionAllowed(user,{act:device.credentialTag},environment.jwtSecret)||!await LoginLog.exists({userId:device.recipient,sessionId:device.sessionId,success:true,logoutAt:null})){await Subscription.deleteOne({_id:device._id,sessionId:device.sessionId});return false;}
  if(!await Subscription.exists({_id:device._id,recipient:device.recipient,sessionId:device.sessionId,endpoint:device.endpoint}))return false;
  // No names, leave reasons or other confidential HR details on the lock screen.
  try{await webpush.sendNotification({endpoint:device.endpoint,keys:{p256dh:device.keys.p256dh,auth:device.keys.auth}},JSON.stringify({title:'A&C Solutions',body:'You have a new workspace notification. Open the app to view it.'}),{TTL:300,timeout:7000,urgency:'normal'});return true;}
  catch(e){if([404,410].includes(e.statusCode))await Subscription.deleteOne({_id:device._id,sessionId:device.sessionId});return false;}
}
let delivering=false;
async function deliver(throwOnError=false){if(delivering)return;delivering=true;try{
  const webpush=available();if(!webpush)return;
  const now=new Date(),cutoff=new Date(+now-10*60000);
  await Notification.updateMany({pushState:{$in:['pending','claimed']},createdAt:{$lt:cutoff}},{$set:{pushState:'skipped'}});
  const global=await prefs();
  const jobs=await Notification.find({pushState:'pending',createdAt:{$gte:cutoff}}).sort({createdAt:1}).limit(30).lean();
  for(const job of jobs){
    const claimed=await Notification.updateOne({_id:job._id,pushState:'pending'},{$set:{pushState:'claimed'}});if(!claimed.modifiedCount)continue;
    let sent=false;
    try{const u=await User.findOne({_id:job.recipient,isActive:true}).lean();const p=await prefs(String(job.recipient));
      const subject=job.subject?await User.findById(job.subject).lean():null;const grant=job.audience==='management'?await Grant.findOne({employee:job.recipient}).lean():null;
      if(global.push&&global.events[job.event]&&p.push&&p.events[job.event]&&canSee(u,grant,job,subject)&&adminAccountAllowed(u)){
        const devices=await Subscription.find({recipient:job.recipient,expiresAt:{$gt:new Date()}}).limit(10).lean();
        const results=await Promise.allSettled(devices.map(d=>sendToDevice(d,webpush)));sent=results.some(r=>r.status==='fulfilled'&&r.value);
      }
    }catch(e){logger.warn('Notification delivery failed:',e.code||e.name);}
    await Notification.updateOne({_id:job._id},{$set:{pushState:sent?'done':'skipped'}});
  }
}catch(e){logger.warn('Push worker failed:',e.code||e.name);if(throwOnError)throw e;}finally{delivering=false;}}
module.exports={prefs,publish,visibleFilter,available,sendToDevice,deliver};
