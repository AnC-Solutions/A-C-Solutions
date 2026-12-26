'use strict';
const Attendance=require('../models/Attendance'), User=require('../models/User'),Holiday=require('../models/Holiday');
const {shiftBounds}=require('../security/notificationPolicy');
const {prefs,publish}=require('./notifications');
const {isHalfLeave}=require('../utils/leaveAttendance');
const logger=require('../utils/logger');
const dateAt=d=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(d);
const DAY=86400000, MIN=60000;
let busy=false;
async function schedule(now=new Date(),throwOnError=false){
  if(busy)return;busy=true;
  try{
    const settings=await prefs();if(!settings.inApp&&!settings.push)return;
    const day=dateAt(now),previous=dateAt(new Date(+now-DAY)),next=dateAt(new Date(+now+DAY));
    const dates=[previous,day,next];
    if(settings.events['late.reminder']||settings.events['shift.reminder']||settings.events['checkout.reminder']){
      const [people,rows,holidays]=await Promise.all([User.find({role:'employee',isActive:true,attendanceScheduleEnabled:{$ne:false}}).lean(),Attendance.find({date:{$in:dates}}).lean(),Holiday.find({date:{$in:dates}}).lean()]);
      const map=new Map(rows.map(a=>[`${a.employee}:${a.date}`,a]));
      for(const u of people)for(const date of dates){
        const row=map.get(`${u._id}:${date}`);
        if(row?.status==='leave'||row?.status==='holiday'||holidays.some(h=>h.date===date&&(h.appliesTo==='all'||h.appliesTo===u.employeeType))||(u.employeeType==='intern'&&new Date(date+'T00:00:00Z').getUTCDay()===0))continue;
        const {from,to}=shiftBounds(date,u.checkInTime||'09:00',u.checkOutTime||'18:00');
        let start=from, end=to;
        if(isHalfLeave(row)){
          const l=row.halfDayLeave, lf=new Date(l.from),lt=new Date(l.to);
          if(lf<=from&&lt>from)start=lt;
          if(lf<to&&lt>=to)end=lf;
          if(start>=end)continue;
        }
        const hasCheckin=Boolean(row?.checkIn||row?.sessions?.length);
        const open=Boolean(row?.sessions?.some(s=>s.checkIn&&!s.checkOut)||(!row?.sessions?.length&&row?.checkIn&&!row?.checkOut));
        if(settings.events['shift.reminder']&&!hasCheckin&&row?.status!=='absent'&&+now>=+start-15*MIN&&+now<+start-13*MIN){
          await publish('shift.reminder',u._id,`shift-reminder:${u._id}:${date}`,'Upcoming shift',`Your shift ${date} begins at ${start.toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST.`,{managers:false});
        }
        if(settings.events['late.reminder']&&require('./staffAlerts').needsReminder(now,start,u.graceMinutes,row)){
          await publish('late.reminder',u._id,'late-reminder:'+u._id+':'+date,'Check-in overdue','Your shift has started. Check in before the grace period ends.',{managers:false});
        }
        if(settings.events['checkout.reminder']&&open&&+now>=+end+15*MIN&&+now<+end+17*MIN){
          await publish('checkout.reminder',u._id,`checkout-reminder:${u._id}:${date}`,'Missing check-out',`${u.name}: shift ${date} still has an open work session.`);
        }
      }
    }
    // Snapshot of the current IST shift date; overnight sessions may still be open.
    const time=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:false}).format(now);
    if(settings.events.summary&&time>='23:55'&&time<='23:59'){
      const [rows,people]=await Promise.all([Attendance.find({date:day}).select('employee status checkIn checkOut sessions').lean(),User.find({role:'employee',isActive:true}).distinct('_id')]);
      const ids=new Set(people.map(String));const active=rows.filter(r=>ids.has(String(r.employee)));const count=status=>active.filter(a=>a.status===status).length;
      const open=active.filter(r=>r.sessions?.some(s=>s.checkIn&&!s.checkOut)||(!r.sessions?.length&&r.checkIn&&!r.checkOut)).length;
      await publish('summary',null,'summary:'+day,'Daily attendance snapshot',`${day} (23:55 IST snapshot): ${people.length} active employees; ${count('present')} present, ${count('late')} late, ${count('half-day')} half day, ${count('absent')} absent, ${count('leave')} leave, ${count('holiday')} holiday, ${Math.max(0,people.length-active.length)} without a record. ${open} open sessions (including overnight).`,{personal:false,managers:false,admins:true});
    }
  }catch(e){logger.warn('Notification scheduling failed:',e.code||e.name);if(throwOnError)throw e;}finally{busy=false;}
}
module.exports={schedule};
