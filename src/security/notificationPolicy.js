'use strict';
const {hasPermission,scopeFilter}=require('./accessPolicy');
const EVENTS={
  'check-in':['Employee check-in',false,'attendance.view'], 'check-out':['Employee check-out',false,'attendance.view'],
  'late':['Late attendance',true,'attendance.view'], 'missing':['Missing check-in',true,'attendance.view'],
  'leave.advance':['Advance leave requests',true,'leave.view'], 'leave.emergency':['Emergency leave requests',true,'leave.view'], 'leave.half-day':['Half Day leave requests',true,'leave.view'],
  'leave.review':['Leave decisions',true,'leave.view'], 'message.private':['Private messages',true,null], 'message.public':['Team messages',true,null],
  'late.reminder':['Check-in overdue',true,null], 'shift':['Shift changes',true,'shift.view'], 'attendance.correct':['Attendance corrections',false,'attendance.view'],
  'announcement':['Company announcements',true,null], 'summary':['Daily attendance summary',true,null],
  'shift.reminder':['Upcoming shift reminders',true,null], 'checkout.reminder':['Missing check-out reminders',true,'attendance.view'], 'access':['Management permissions changed',true,null]
};
const defaults=()=>Object.fromEntries(Object.entries(EVENTS).map(([k,v])=>[k,v[1]]));
const same=(a,b)=>String(a)===String(b);
function canSee(user,grant,notice,subject){
  if(!user?.isActive||!same(user._id,notice.recipient))return false;
  if(notice.audience==='admin')return user.role==='admin';
  if(notice.audience==='personal')return user.role==='employee'&&(!notice.subject||same(notice.subject,user._id));
  if(notice.audience==='direct')return ['admin','employee'].includes(user.role);
  if(notice.audience!=='management'||!subject?.isActive||subject.role!=='employee'||!same(subject._id,notice.subject))return false;
  if(user.role==='admin')return true;
  const permission=EVENTS[notice.event]?.[2];
  const scope=scopeFilter(user._id,grant);
  return user.role==='employee'&&!!permission&&hasPermission(grant,permission)&&!!scope&&!same(user._id,subject._id)&&
    (grant.scope==='all'||(grant.scope==='selected'&&(grant.employeeIds||[]).some(id=>same(id,subject._id)))||(grant.scope==='department'&&grant.department===subject.department));
}
function validSubscription(value){
  if(!value||typeof value.endpoint!=='string'||value.endpoint.length>2048||!value.keys)return false;
  try{const u=new URL(value.endpoint);const host=u.hostname;
    if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash||!u.pathname||u.pathname==='/')return false;
    if(!['fcm.googleapis.com','android.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com'].includes(host)&&!host.endsWith('.notify.windows.com')&&!host.endsWith('.push.services.mozilla.com')&&!host.endsWith('.push.apple.com'))return false;
    // Canonical unpadded base64url, with the expected key lengths.
    return /^[A-Za-z0-9_-]{87}$/.test(value.keys.p256dh)&&Buffer.from(value.keys.p256dh,'base64url')[0]===4&&/^[A-Za-z0-9_-]{22}$/.test(value.keys.auth);
  }catch{return false;}
}
function shiftBounds(date,start,end){const from=new Date(`${date}T${start}:00+05:30`);let to=new Date(`${date}T${end}:00+05:30`);if(to<=from)to=new Date(+to+86400000);return {from,to};}
function settingsInput(body,personal=false){
  if(typeof body?.push!=='boolean'||typeof body?.inApp!=='boolean'||!body.events||typeof body.events!=='object'||Array.isArray(body.events))throw Error('Invalid notification settings.');
  const keys=Object.keys(EVENTS);if(Object.keys(body.events).length!==keys.length||keys.some(k=>typeof body.events[k]!=='boolean'))throw Error('Invalid event switches.');
  return {push:body.push,inApp:body.inApp,events:Object.fromEntries(keys.map(k=>[k,body.events[k]]))};
}
module.exports={EVENTS,defaults,canSee,validSubscription,shiftBounds,settingsInput};
