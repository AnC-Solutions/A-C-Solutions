'use strict';
const express=require('express'),rateLimit=require('express-rate-limit'),crypto=require('crypto');
const {requireAuth}=require('../middleware/authMiddleware'),{requireAdmin}=require('../middleware/adminMiddleware');
const {EVENTS,validSubscription,settingsInput}=require('../security/notificationPolicy');
const {isId}=require('../security/accessPolicy');
const N=require('../models/Notification'),P=require('../models/NotificationPreference'),S=require('../models/PushSubscription'),User=require('../models/User'),LoginLog=require('../models/LoginLog');
const svc=require('../services/notifications');
const router=express.Router(), run=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
const bad=(res,msg,status=400)=>res.status(status).json({success:false,message:msg});
router.use(requireAuth,(req,res,next)=>['admin','employee'].includes(req.user.role)?next():bad(res,'Workspace access required.',403));
router.use((req,res,next)=>{if(!['GET','HEAD','OPTIONS'].includes(req.method)&&req.get('X-Requested-With')!=='XMLHttpRequest')return bad(res,'Invalid request.',403);next();});
const limited=rateLimit({windowMs:60000,limit:10,standardHeaders:'draft-7',legacyHeaders:false,keyGenerator:req=>String(req.user._id)});
router.get('/settings',run(async(req,res)=>res.json({success:true,company:await svc.prefs(),personal:await svc.prefs(String(req.user._id)),events:Object.entries(EVENTS).map(([key,[label]])=>({key,label})),role:req.user.role,pushAvailable:!!svc.available(),publicKey:svc.available()?process.env.VAPID_PUBLIC_KEY:null})));
async function savePrefs(req,res,key){let data;try{data=settingsInput(req.body);}catch(e){return bad(res,e.message);}await P.findOneAndUpdate({key},{$set:{push:data.push,inApp:data.inApp,events:Object.entries(data.events).map(([key,enabled])=>({key,enabled}))}},{upsert:true,runValidators:true});res.json({success:true});}
router.put('/settings/personal',limited,run((req,res)=>savePrefs(req,res,String(req.user._id))));
router.put('/settings/company',requireAdmin,limited,run((req,res)=>savePrefs(req,res,'company')));
router.get('/mobile',run(async(req,res)=>{
  res.set('Cache-Control','private, no-store');
  const session=req.authSession;
  if(!session?.sid||!await LoginLog.exists({userId:req.user._id,sessionId:session.sid,success:true,logoutAt:null}))return bad(res,'Sign in again.',401);
  const filter={...await svc.visibleFilter(req.user),readAt:null};
  const [latest,unread]=await Promise.all([N.findOne(filter).select('_id event createdAt').sort({createdAt:-1,_id:-1}).lean(),N.countDocuments(filter)]);
  res.json({success:true,latest,unread});
}));
router.get('/inbox',run(async(req,res)=>{res.set('Cache-Control','no-store');const filter=await svc.visibleFilter(req.user);const page=Math.max(1,Math.min(100,parseInt(req.query.page,10)||1));const [items,total,unread]=await Promise.all([N.find(filter).select('event title body readAt createdAt').sort({createdAt:-1,_id:-1}).skip((page-1)*25).limit(25).lean(),N.countDocuments(filter),N.countDocuments({...filter,readAt:null})]);res.json({success:true,items,total,unread,page});}));
router.post('/read-all',run(async(req,res)=>{await N.updateMany({...await svc.visibleFilter(req.user),readAt:null},{$set:{readAt:new Date()}});res.json({success:true});}));
router.post('/read/:id',run(async(req,res)=>{if(!isId(req.params.id))return bad(res,'Invalid notification.');const result=await N.updateOne({$and:[await svc.visibleFilter(req.user),{_id:req.params.id}]},{$set:{readAt:new Date()}});if(!result.matchedCount)return bad(res,'Notification not found.',404);res.json({success:true});}));
router.post('/subscribe',limited,run(async(req,res)=>{
  if(!svc.available())return bad(res,'Web Push is not configured on this server.',503);
  if(!validSubscription(req.body))return bad(res,'Unsupported or invalid browser push subscription.');
  const session=req.authSession||{};if(!session.sid||!Number.isFinite(session.exp)||session.exp*1000<=Date.now()||!await LoginLog.exists({userId:req.user._id,sessionId:session.sid,success:true,logoutAt:null}))return bad(res,'Please sign in again to enable notifications.',401);
  const own=await S.exists({endpoint:req.body.endpoint,recipient:req.user._id});if(!own&&await S.countDocuments({recipient:req.user._id,expiresAt:{$gt:new Date()}})>=10)return bad(res,'Maximum 10 devices. Disable one first.',409);
  await S.findOneAndUpdate({endpoint:req.body.endpoint},{$set:{recipient:req.user._id,keys:{p256dh:req.body.keys.p256dh,auth:req.body.keys.auth},sessionId:session.sid,credentialTag:session.act||'',expiresAt:new Date(session.exp*1000)}},{upsert:true,runValidators:true});res.json({success:true});
}));
router.post('/unsubscribe',limited,run(async(req,res)=>{if(typeof req.body.endpoint!=='string'||req.body.endpoint.length>2048)return bad(res,'Invalid endpoint.');await S.deleteOne({recipient:req.user._id,endpoint:req.body.endpoint});res.json({success:true});}));
router.post('/test',limited,run(async(req,res)=>{const w=svc.available();if(!w)return bad(res,'Web Push is not configured.',503);if(typeof req.body.endpoint!=='string'||req.body.endpoint.length>2048)return bad(res,'Invalid endpoint.');const d=await S.findOne({recipient:req.user._id,endpoint:req.body.endpoint,sessionId:req.authSession?.sid||''}).lean();if(!d)return bad(res,'Enable notifications on this device first.',404);const sent=await svc.sendToDevice(d,w);if(!sent)return bad(res,'Push service did not accept the test. Try enabling this device again.',502);res.json({success:true,message:'Test accepted by the push service. Check device notifications.'});}));
router.get('/directory',requireAdmin,run(async(req,res)=>res.json({success:true,people:await User.find({role:'employee',isActive:true}).select('name employeeId department').sort({name:1}).lean()})));
router.post('/announcement',requireAdmin,limited,run(async(req,res)=>{const {title,body,all,employeeIds}=req.body;if(typeof title!=='string'||!title.trim()||title.length>120||typeof body!=='string'||!body.trim()||body.length>1000||typeof all!=='boolean'||(!all&&(!Array.isArray(employeeIds)||!employeeIds.length||employeeIds.length>2000||employeeIds.some(id=>!isId(id)))))return bad(res,'Enter a title, message and valid recipients.');const global=await svc.prefs();if(!global.events.announcement||!global.inApp)return bad(res,'Company announcements are disabled. Enable them in settings.');const ids=await User.find({role:'employee',isActive:true,...(all?{}:{_id:{$in:employeeIds}})}).distinct('_id');if(!ids.length)return bad(res,'No active employee recipients found.');const count=await svc.publish('announcement',null,'announcement:'+crypto.randomUUID(),title.trim(),body.trim(),{personal:false,managers:false,directIds:ids,strict:true});res.status(201).json({success:true,count,message:`Announcement added to ${count} recipient inbox(es), subject to preferences.`});}));
module.exports=router;
