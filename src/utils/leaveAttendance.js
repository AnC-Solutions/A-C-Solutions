'use strict';
const fail=(status,message)=>Object.assign(new Error(message),{status});
const validDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const istDate=v=>new Date(new Date(v).getTime()+19800000).toISOString().slice(0,10);
const nextDate=v=>new Date(Date.parse(v+'T00:00:00Z')+86400000).toISOString().slice(0,10);
const validTime=v=>typeof v==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const stamp=(d,t)=>new Date(`${d}T${t}:00+05:30`);
function leaveInput(body,today){
  const {type,fromDate,toDate,reason,fromTime,toTime}=body;
  if(!['advance','emergency','half-day'].includes(type)||!validDate(fromDate)||!validDate(toDate)||typeof reason!=='string'||!reason.trim()||reason.trim().length>1000)throw fail(400,'Enter a valid leave type, dates and reason (maximum 1000 characters).');
  if(type==='advance'&&fromDate<today)throw fail(400,'Advance leave cannot start in the past.');
  if(toDate<fromDate)throw fail(400,'End date cannot be before start date.');
  const result={type,fromDate,toDate,reason:reason.trim()};
  if(type==='half-day'){
    const shiftDate=body.shiftDate||fromDate;
    if(!validDate(shiftDate)||![shiftDate,nextDate(shiftDate)].includes(fromDate)||![shiftDate,nextDate(shiftDate)].includes(toDate)||!validTime(fromTime)||!validTime(toTime))throw fail(400,'Select a shift date and valid start/end dates and times (IST), on the shift date or following day.');
    const duration=stamp(toDate,toTime)-stamp(fromDate,fromTime);
    if(duration<=0||duration>12*3600000)throw fail(400,'Half Day leave must end after it starts and cannot exceed 12 hours.');
    Object.assign(result,{shiftDate,fromTime,toTime});
  }
  return result;
}
function halfDayMarker(leave){
  const data=leaveInput({...leave,fromDate:new Date(leave.fromDate).toISOString().slice(0,10),toDate:new Date(leave.toDate).toISOString().slice(0,10)},'');
  return {requestId:leave._id,from:stamp(data.fromDate,data.fromTime),to:stamp(data.toDate,data.toTime)};
}
const isHalfLeave=a=>!!a?.halfDayLeave?.requestId;
// A first-half leave on an overnight fixed shift may move check-in to the next calendar day.
function previousHalfDayShift(a,schedule,now){
  if(!isHalfLeave(a)||a.checkIn||a.sessions?.length||!schedule.enabled||schedule.checkOutTime>=schedule.checkInTime)return false;
  const start=stamp(a.date,schedule.checkInTime),end=stamp(nextDate(a.date),schedule.checkOutTime);
  const from=new Date(a.halfDayLeave.from),to=new Date(a.halfDayLeave.to);
  return istDate(now)===nextDate(a.date)&&now<end&&from<=start&&to>start;
}

function internAfterNoon(employee,first){
  if(employee?.employeeType!=='intern'||!first)return false;
  const time=new Date(first);
  return Number.isFinite(time.getTime()) && time.getTime()>Date.parse(istDate(time)+'T12:00:00+05:30');
}
function automaticAbsence(a){
  if(a?.status!=='absent'||a.checkIn||a.sessions?.length)return false;
  // Older records predate the explicit automatic-absence flag.
  return a.autoAbsent ?? /^Automatically marked absent after \d{2}:\d{2} IST \+ \d+ minute grace period\.$/.test(a.note||'');
}
function credit(status,seconds,halfLeave){return status==='half-day'&&!halfLeave?Math.floor(seconds/2):seconds;}
function sessionsOf(a){return a?.sessions?.length?a.sessions.map(s=>s.toObject?s.toObject():{...s}):a?.checkIn?[{checkIn:a.checkIn,checkOut:a.checkOut||null}]:[];}
function attendanceTimes({date,checkIn,checkOut,status,sessionIndex,shifts},existing,now=new Date(),limit=1){
  if(!validDate(date)||date>istDate(now))throw fail(400,'Select a valid attendance shift date, today or earlier.');
  const parse=(v,label)=>{if(v==null||v==='')return null;if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(v)||!validDate(v.slice(0,10))||!Number.isFinite(Date.parse(v)))throw fail(400,`Invalid ${label}. Select date and time.`);const d=new Date(v);if(d>now)throw fail(400,`${label} cannot be in the future.`);return d;};
  const ci=parse(checkIn,'Check-in'),co=parse(checkOut,'Check-out');
  const half=isHalfLeave(existing);
  if(half&&status!=='half-day')throw fail(409,'This shift has approved Half Day leave. Its attendance must remain Half Day.');
  let sessions=sessionsOf(existing);
  function corrected(row,start,end){
    if(!start||![date,nextDate(date)].includes(istDate(start)))throw fail(400,'Check-in is required and must fall on the shift date or following day.');
    if(end&&(end<=start||end-start>86400000))throw fail(400,'Check-out must be after check-in and within 24 hours.');
    return {...row,checkIn:start,checkOut:end,durationSeconds:end?Math.floor((end-start)/1000):0};
  }
  if(!['present','late','half-day'].includes(status)){
    if(ci||co||shifts!==undefined)throw fail(400,'Non-working statuses cannot include work times.');
    if(sessions.length)throw fail(409,'This record contains work sessions. Delete the attendance record explicitly if necessary.');
  }else if(shifts!==undefined){
    if(!Array.isArray(shifts)||shifts.length<sessions.length||shifts.length>Math.max(sessions.length,limit))
      throw fail(400,'Keep all recorded shifts and stay within the employee’s daily check-in limit.');
    sessions=shifts.map((shift,i)=>{
      const start=parse(shift?.checkIn,`Shift ${i+1} check-in`);
      const end=parse(shift?.checkOut,`Shift ${i+1} check-out`);
      return corrected(sessions[i],start,end);
    });
  }else if(ci||co){
    const index=sessionIndex===undefined?0:Number(sessionIndex);
    if(!Number.isInteger(index)||index<0||index>=Math.max(1,sessions.length))throw fail(400,'Invalid work session selection.');
    sessions[index]=corrected(sessions[index],ci,co);
  }
  sessions.sort((a,b)=>new Date(a.checkIn)-new Date(b.checkIn));
  for(let i=1;i<sessions.length;i++)if(!sessions[i-1].checkOut||new Date(sessions[i-1].checkOut)>new Date(sessions[i].checkIn))throw fail(400,'Work sessions cannot overlap. Close earlier sessions before later ones.');
  const seconds=sessions.reduce((n,s)=>n+(s.checkOut?Math.max(0,Math.floor((new Date(s.checkOut)-new Date(s.checkIn))/1000)):0),0);
  return {sessions,checkIn:sessions[0]?.checkIn||null,checkOut:sessions.at(-1)?.checkOut||null,creditedWorkingSeconds:credit(status,seconds,half),attendanceFraction:status==='half-day'?.5:['present','late'].includes(status)?1:0,autoCheckoutReason:''};
}
// Both admin and delegated approval use the same atomic half-day update. Full-day leave logic stays separate.
async function approveHalfDay({Leave,Attendance,leave,reviewer,adminNote,session}){
  const marker=halfDayMarker(leave),date=leave.shiftDate;
  const opts={session};
  const before=await Attendance.findOne({employee:leave.employee,date}).session(session).lean();
  if(before&&(['leave','holiday'].includes(before.status)||isHalfLeave(before)))throw fail(409,'Full leave, holiday or approved Half Day leave already exists for this shift.');
  const seconds=sessionsOf(before).reduce((n,s)=>n+(s.checkOut?Math.max(0,Math.floor((new Date(s.checkOut)-new Date(s.checkIn))/1000)):0),0);
  const l=await Leave.findOneAndUpdate({_id:leave._id,employee:leave.employee,status:'pending'},{$set:{status:'approved',adminNote,reviewedBy:reviewer,reviewedAt:new Date()}},{new:true,...opts});
  if(!l)throw fail(409,'Leave already reviewed.');
  const patch={status:'half-day',halfDayLeave:marker,attendanceFraction:.5,creditedWorkingSeconds:seconds};
  if(before){const r=await Attendance.updateOne({_id:before._id,updatedAt:before.updatedAt},{$set:patch},{runValidators:true,...opts});if(!r.matchedCount)throw fail(409,'Attendance changed. Reload and try again.');}
  else await Attendance.create([{employee:leave.employee,date,...patch}],opts);
  return l;
}
module.exports={internAfterNoon,automaticAbsence,fail,validDate,istDate,nextDate,leaveInput,halfDayMarker,isHalfLeave,previousHalfDayShift,credit,attendanceTimes,approveHalfDay};
