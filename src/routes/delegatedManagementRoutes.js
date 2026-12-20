'use strict';
const express=require('express');
const {notify,leaveReview}=require('../services/notificationEvents');
const {randomUUID}=require('crypto');
const {approveHalfDay,isHalfLeave,credit,istDate,nextDate}=require('../utils/leaveAttendance');
const User=require('../models/User');
const Grant=require('../models/AccessGrant');
const Audit=require('../models/ManagementAudit');
const Attendance=require('../models/Attendance');
const Leave=require('../models/LeaveRequest');
const Performance=require('../models/Performance');
const reports=require('../services/attendanceReportService');
const {requireAuth}=require('../middleware/authMiddleware');
const {GROUPS,isId,hasAccess,hasPermission,scopeFilter}=require('../security/accessPolicy');
const router=express.Router();
const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
const deny=(res,message='Permission denied.')=>res.status(403).json({success:false,message});
const fail=(status,message)=>Object.assign(new Error(message),{status});
const run=fn=>wrap(async(req,res)=>{try{await fn(req,res);}catch(e){if(e.status)return res.status(e.status).json({success:false,message:e.message});throw e;}});
const text=(v,max=1000)=>typeof v==='string'&&v.length<=max;
const validDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!isNaN(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata'}).format(new Date());
const directoryFields='name employeeId department designation employeeType';
const shiftFields='attendanceScheduleEnabled checkInTime checkOutTime graceMinutes requiredDailyHours allowMultipleCheckIns maxCheckInsPerDay';
router.use(requireAuth);
router.use(wrap(async(req,res,next)=>{
  if(req.user.role!=='employee')return deny(res);
  req.grant=await Grant.findOne({employee:req.user._id}).lean();
  next();
}));
router.get('/access',(req,res)=>res.json({success:true,enabled:hasAccess(req.grant),permissions:hasAccess(req.grant)?req.grant.permissions.filter(p=>GROUPS.some(g=>g.items.some(i=>i[0]===p))):[],scope:hasAccess(req.grant)?req.grant.scope:null,updatedAt:req.grant?.updatedAt||null}));
router.use((req,res,next)=>{
  req.scopeFilter=scopeFilter(req.user._id,req.grant);
  if(!req.scopeFilter)return deny(res,'Management access is disabled.');
  next();
});
const permit=key=>(req,res,next)=>hasPermission(req.grant,key)?next():deny(res);
const target=wrap(async(req,res,next)=>{
  const id=req.params.id;
  if(!isId(id))return res.status(400).json({message:'Invalid employee ID.'});
  const employee=await User.findOne({$and:[req.scopeFilter,{_id:id}]}).select(directoryFields+' '+shiftFields+' email phone').lean();
  if(!employee)return deny(res,'Employee is outside your assigned scope.');
  req.target=employee;next();
});
// Log intent before every mutation; if an operation fails, keep an explicit audit outcome.
async function mutate(req,action,details,fn){
  const entry=await Audit.create({actor:req.user._id,actorName:req.user.name,target:req.target._id,targetName:req.target.name,action,details});
  let result;
  try{result=await fn();}catch(e){await Audit.updateOne({_id:entry._id},{$set:{outcome:'failed'}});throw e;}
  await Audit.updateOne({_id:entry._id},{$set:{outcome:'completed'}});
  const id=req.target._id,name=req.target.name;
  if(action==='shift.edit')await notify('shift',id,'shift:'+randomUUID(),'Shift schedule changed',`${name}: shift schedule was updated.`);
  if(action==='attendance.correct'||action==='attendance.mark'){
    await notify('attendance.correct',id,'attendance:'+randomUUID(),'Attendance updated',`${name}: attendance for shift ${details.date} was updated.`);
    if(action==='attendance.mark'&&details.after==='late'&&details.before!=='late')await notify('late',id,`late:${id}:${details.date}`,'Late attendance',`${name}: attendance marked late for shift ${details.date}.`);
  }
  return result;
}
const scopedTarget=req=>({$and:[req.scopeFilter,{_id:req.target._id}]});
router.get('/people',run(async(req,res)=>{
  const people=await User.find(req.scopeFilter).select(directoryFields).sort({name:1}).lean();
  res.json({success:true,people});
}));
// Bulk read-only overview: derive every employee ID from the current server-side grant.
// Write permissions never imply permission to read the corresponding records.
const overviewTools={profile:['people.view','people.edit'],shift:['shift.view','shift.edit'],attendance:['attendance.view','attendance.mark','attendance.correct'],leave:['leave.view','leave.approve','leave.reject'],performance:['performance.view','performance.write']};
const pick=(obj,fields)=>Object.fromEntries(fields.split(' ').filter(k=>obj[k]!==undefined).map(k=>[k,obj[k]]));
router.get('/overview/:tool',run(async(req,res)=>{
  const tool=req.params.tool;
  if(!Object.hasOwn(overviewTools,tool)||!overviewTools[tool].some(k=>hasPermission(req.grant,k)))return deny(res);
  const readable=hasPermission(req.grant,overviewTools[tool][0]);
  const selectedDate=req.query.date===undefined?today():req.query.date;
  if(tool==='attendance'&&readable&&!validDate(selectedDate))throw fail(400,'Invalid date.');
  const extra=readable?(tool==='profile'?'email phone':tool==='shift'?shiftFields:''):'';
  const fields='_id '+directoryFields+(extra?' '+extra:'');
  const people=(await User.find(req.scopeFilter).select(fields).sort({name:1,_id:1}).lean()).map(p=>pick(p,fields));
  const ids=people.map(p=>p._id);
  const summaries=new Map();
  if(readable&&ids.length){
    if(tool==='attendance'){
      const rows=await Attendance.find({employee:{$in:ids},date:selectedDate}).select('employee date status sessions checkIn checkOut creditedWorkingSeconds attendanceFraction').lean();
      for(const row of rows)summaries.set(String(row.employee),pick(row,'date status sessions checkIn checkOut creditedWorkingSeconds attendanceFraction'));
    }else if(tool==='leave'){
      const rows=await Leave.aggregate([{$match:{employee:{$in:ids},status:'pending'}},{$group:{_id:'$employee',pending:{$sum:1}}}]);
      for(const row of rows)summaries.set(String(row._id),{pending:row.pending});
    }else if(tool==='performance'){
      const rows=await Performance.aggregate([{$match:{employee:{$in:ids}}},{$sort:{reviewDate:-1,_id:-1}},{$group:{_id:'$employee',reviewDate:{$first:'$reviewDate'},overallScore:{$first:'$overallScore'}}}]);
      for(const row of rows)summaries.set(String(row._id),pick(row,'reviewDate overallScore'));
    }
  }
  res.json({success:true,readable,date:tool==='attendance'&&readable?selectedDate:null,rows:people.map(person=>({person,summary:readable?(summaries.get(String(person._id))||(tool==='leave'?{pending:0}:null)):null}))});
}));
// Central leave inbox: query only the currently authorized employee IDs.
router.get('/leaves',permit('leave.view'),run(async(req,res)=>{
  const statuses=['pending','approved','rejected'];
  const filter=req.query.status??'pending', search=req.query.search??'', rawPage=req.query.page??'1';
  if(!['all',...statuses].includes(filter)||!text(search,200)||typeof rawPage!=='string'||!/^\d{1,8}$/.test(rawPage)||Number(rawPage)<1)throw fail(400,'Invalid leave inbox filter.');
  const q=search.trim().toLowerCase(), fields='_id '+directoryFields;
  const people=(await User.find(req.scopeFilter).select(fields).lean()).map(p=>pick(p,fields)).filter(p=>[p.name,p.employeeId,p.department,p.designation,p.employeeType].filter(Boolean).join(' ').toLowerCase().includes(q));
  const byId=new Map(people.map(p=>[String(p._id),p]));
  const scoped={employee:{$in:people.map(p=>p._id)}};
  const counts=Object.fromEntries(await Promise.all(statuses.map(async status=>[status,await Leave.countDocuments({...scoped,status})])));
  counts.all=statuses.reduce((n,k)=>n+counts[k],0);
  const pageSize=25,total=counts[filter],pages=Math.max(1,Math.ceil(total/pageSize)),page=Math.min(Number(rawPage),pages);
  const query=filter==='all'?{...scoped,status:{$in:statuses}}:{...scoped,status:filter};
  const order=filter==='pending'?1:-1;
  const leaveFields='_id employee type fromDate toDate shiftDate fromTime toTime reason status adminNote reviewedAt createdAt';
  const leaves=await Leave.find(query).select(leaveFields).sort({createdAt:order,_id:order}).skip((page-1)*pageSize).limit(pageSize).lean();
  const rows=leaves.filter(r=>byId.has(String(r.employee))).map(r=>({person:byId.get(String(r.employee)),request:pick(r,leaveFields.replace(' employee',''))}));
  res.json({success:true,counts,page,pages,pageSize,total,rows});
}));
router.get('/people/:id',permit('people.view'),target,(req,res)=>{
  const {_id,name,employeeId,department,designation,employeeType,email,phone}=req.target;
  res.json({success:true,person:{_id,name,employeeId,department,designation,employeeType,email,phone}});
});
router.patch('/people/:id',permit('people.edit'),target,run(async(req,res)=>{
  // Never delegate login identifiers, department/scope changes, category, roles or account activation.
  const patch={};for(const k of ['name','designation','phone'])if(Object.hasOwn(req.body,k)){if(!text(req.body[k],100))throw fail(400,'Invalid '+k);patch[k]=req.body[k].trim();}
  if(Object.keys(req.body).some(k=>!['name','designation','phone'].includes(k))||!Object.keys(patch).length||('name'in patch&&patch.name.length<2)||('phone'in patch&&patch.phone&&!/^[+\d() -]{7,25}$/.test(patch.phone)))throw fail(400,'Only name, designation and phone may be edited.');
  await mutate(req,'people.edit',{fields:Object.keys(patch)},async()=>{const u=await User.findOneAndUpdate(scopedTarget(req),{$set:patch},{runValidators:true});if(!u)throw fail(403,'Employee is no longer in scope.');});res.json({success:true,message:'Employee details updated.'});
}));
router.get('/people/:id/shift',permit('shift.view'),target,(req,res)=>{
  const shift=Object.fromEntries(shiftFields.split(' ').map(k=>[k,req.target[k]]));res.json({success:true,shift});
});
router.patch('/people/:id/shift',permit('shift.edit'),target,run(async(req,res)=>{
  const {checkInTime,checkOutTime,graceMinutes,requiredDailyHours,attendanceScheduleEnabled}=req.body;
  const ok=v=>typeof v==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
  if(typeof attendanceScheduleEnabled!=='boolean'||!ok(checkInTime)||!ok(checkOutTime)||checkInTime===checkOutTime||!Number.isInteger(graceMinutes)||graceMinutes<0||graceMinutes>120||typeof requiredDailyHours!=='number'||!Number.isFinite(requiredDailyHours)||requiredDailyHours<1||requiredDailyHours>24)throw fail(400,'Enter a valid schedule, grace period and required hours.');
  const patch={checkInTime,checkOutTime,graceMinutes,requiredDailyHours,attendanceScheduleEnabled};
  await mutate(req,'shift.edit',{before:Object.fromEntries(Object.keys(patch).map(k=>[k,req.target[k]])),after:patch},async()=>{const u=await User.findOneAndUpdate(scopedTarget(req),{$set:patch},{runValidators:true});if(!u)throw fail(403,'Employee is no longer in scope.');});res.json({success:true,message:'Shift saved.'});
}));
router.get('/people/:id/attendance',permit('attendance.view'),target,run(async(req,res)=>{
  const q={employee:req.target._id};if(req.query.date!==undefined){if(!validDate(req.query.date))throw fail(400,'Invalid date.');q.date=req.query.date;}
  const rows=await Attendance.find(q).select('date status sessions checkIn checkOut note creditedWorkingSeconds attendanceFraction').sort({date:-1}).limit(120).lean();res.json({success:true,rows});
}));
router.post('/people/:id/attendance/status',permit('attendance.mark'),target,run(async(req,res)=>{
  const {date,status,note=''}=req.body;
  if(!validDate(date)||date>today()||!['present','late','absent','half-day'].includes(status)||!text(note,1000)||!note.trim())throw fail(400,'Select a valid past/today date, attendance status and correction reason.');
  const before=await Attendance.findOne({employee:req.target._id,date}).lean();
  if(before&&(['leave','holiday'].includes(before.status)||isHalfLeave(before)))throw fail(409,'Leave and holiday records must be handled by the administrator.');
  if(before&&((before.sessions||[]).some(s=>s.checkIn&&!s.checkOut)||(before.checkIn&&!before.checkOut&&!(before.sessions||[]).length)))throw fail(409,'An active work session cannot be changed.');
  if(status==='absent'&&before&&(before.checkIn||(before.sessions||[]).length))throw fail(409,'Cannot mark absent when work sessions exist. Contact admin.');
  const patch={status,note:note.trim()};
  if(before && before.status!==status){const seconds=(before.sessions||[]).length?before.sessions.reduce((n,s)=>n+Math.max(0,(new Date(s.checkOut)-new Date(s.checkIn))/1000),0):before.checkIn&&before.checkOut?Math.max(0,(new Date(before.checkOut)-new Date(before.checkIn))/1000):0;patch.creditedWorkingSeconds=Math.floor(status==='half-day'?seconds/2:seconds);patch.attendanceFraction=status==='half-day'?.5:status==='absent'?0:1;}
  else if(!before){patch.attendanceFraction=status==='half-day'?.5:status==='absent'?0:1;}
  await mutate(req,'attendance.mark',{date,before:before?.status||null,after:status},async()=>{
    if(before){const result=await Attendance.updateOne({_id:before._id,updatedAt:before.updatedAt},{$set:patch},{runValidators:true});if(!result.matchedCount)throw fail(409,'Attendance changed. Reload and try again.');}
    else{try{await Attendance.create({employee:req.target._id,date,...patch});}catch(e){if(e.code===11000)throw fail(409,'Attendance already exists. Reload and try again.');throw e;}}
  });res.json({success:true,message:'Attendance status saved.'});
}));
router.post('/people/:id/attendance/times',permit('attendance.correct'),target,run(async(req,res)=>{
  const {date,checkIn,checkOut,note}=req.body;
  const iso=v=>typeof v==='string'&&validDate(v.slice(0,10))&&/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{3})?\+05:30$/.test(v)&&Number.isFinite(Date.parse(v));
  if(!validDate(date)||date>today()||!iso(checkIn)||!iso(checkOut)||![date,nextDate(date)].includes(istDate(checkIn))||!text(note,1000)||!note.trim())throw fail(400,'Enter valid IST times and a correction reason.');
  const ci=new Date(checkIn),co=new Date(checkOut),seconds=Math.floor((co-ci)/1000);
  if(seconds<=0||seconds>86400||co>new Date())throw fail(400,'Check-out must be after check-in, in the past, and within 24 hours.');
  const before=await Attendance.findOne({employee:req.target._id,date}).lean();
  if(!before||!['present','late','half-day'].includes(before.status)||(before.sessions||[]).length>1||(before.sessions||[]).some(s=>!s.checkOut)||(before.checkIn&&!before.checkOut&&!(before.sessions||[]).length))throw fail(409,'Only existing non-active single-session attendance can be corrected here. Contact admin for other cases.');
  await mutate(req,'attendance.correct',{date,checkIn,checkOut},async()=>{
    const session={...(before.sessions?.[0]||{}),checkIn:ci,checkOut:co,durationSeconds:seconds};
    const result=await Attendance.updateOne({_id:before._id,updatedAt:before.updatedAt},{$set:{sessions:[session],checkIn:ci,checkOut:co,note:note.trim(),creditedWorkingSeconds:credit(before.status,seconds,isHalfLeave(before)),attendanceFraction:before.status==='half-day'?.5:1,autoCheckoutReason:''}},{runValidators:true});if(!result.matchedCount)throw fail(409,'Attendance changed. Reload and try again.');
  });res.json({success:true,message:'Attendance times corrected.'});
}));
router.get('/reports/monthly.xlsx',permit('attendance.export'),run(async(req,res)=>{
  if(typeof req.query.month!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(req.query.month))throw fail(400,'Select a month.');
  const people=await User.find(req.scopeFilter).select('_id').lean();
  const ids=people.map(p=>p._id);if(!ids.length)throw fail(404,'No employees in your scope.');
  const report=await reports.buildMonthlyReport({month:req.query.month,employeeIds:ids,category:'all'});
  await Audit.create({actor:req.user._id,actorName:req.user.name,action:'attendance.export',details:{month:req.query.month,count:ids.length,employeeIds:ids.map(String)},outcome:'completed'});
  res.setHeader('Content-Type','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');res.setHeader('Content-Disposition',`attachment; filename="Scoped_Attendance_${req.query.month}.xlsx"`);res.end(report.buffer);
}));
router.get('/people/:id/leaves',permit('leave.view'),target,run(async(req,res)=>{
  const rows=await Leave.find({employee:req.target._id}).select('type fromDate toDate shiftDate fromTime toTime reason status adminNote reviewedAt').sort({createdAt:-1}).limit(120).lean();res.json({success:true,rows});
}));
router.patch('/people/:id/leaves/:leaveId',target,run(async(req,res)=>{
  const {status,adminNote=''}=req.body;
  if(!['approved','rejected'].includes(status)||!isId(req.params.leaveId)||!text(adminNote,1000))throw fail(400,'Invalid leave review.');
  if(!hasPermission(req.grant,status==='approved'?'leave.approve':'leave.reject'))throw fail(403,'Permission denied.');
  const leave=await Leave.findOne({_id:req.params.leaveId,employee:req.target._id,status:'pending'}).lean();if(!leave)throw fail(404,'Pending leave not found in your scope.');
  const dates=[];if(status==='approved'&&leave.type==='half-day'){dates.push(leave.shiftDate);}else if(status==='approved'){
    const start=new Date(leave.fromDate),end=new Date(leave.toDate);for(let d=new Date(start);d<=end;d.setUTCDate(d.getUTCDate()+1)){if(dates.length>=366)throw fail(400,'Long leave requests require admin approval.');dates.push(d.toISOString().slice(0,10));}
    if(!dates.length)throw fail(400,'Invalid leave dates.');
    if(await Attendance.exists({employee:req.target._id,date:{$in:dates},$or:[{checkIn:{$ne:null}},{'sessions.0':{$exists:true}},{status:'holiday'},{'halfDayLeave.requestId':{$exists:true}}]}))throw fail(409,'Existing work sessions or holidays conflict with this request. Contact admin.');
  }
  await mutate(req,'leave.'+status,{leaveId:req.params.leaveId,dates},async()=>{
    const apply=async session=>{
      const opts=session?{session}:{};
      if(status==='approved'&&leave.type==='half-day')return approveHalfDay({Leave,Attendance,leave,reviewer:req.user._id,adminNote,session});
      const l=await Leave.findOneAndUpdate({_id:leave._id,employee:req.target._id,status:'pending'},{$set:{status,adminNote,reviewedBy:req.user._id,reviewedAt:new Date()}},{new:true,...opts});if(!l)throw fail(409,'Leave already reviewed.');
      if(status==='approved')for(const date of dates)await Attendance.findOneAndUpdate({employee:req.target._id,date,checkIn:null,'sessions.0':{$exists:false},status:{$ne:'holiday'},'halfDayLeave.requestId':{$exists:false}},{$set:{status:'leave',attendanceFraction:0,creditedWorkingSeconds:0},$setOnInsert:{employee:req.target._id,date}},{upsert:true,runValidators:true,setDefaultsOnInsert:true,...opts});
    };
    if(status==='rejected')return apply(null);
    // Approving leave changes several records. Require an atomic transaction, rather
    // than risking an approved leave with only some of its attendance dates saved.
    const session=await require('mongoose').startSession();
    try{await session.withTransaction(()=>apply(session));}
    catch(e){if(e.code===20||e.codeName==='IllegalOperation')throw fail(503,'Delegated leave approval requires a MongoDB replica set (or Atlas). Contact admin.');if(e.code===11000)throw fail(409,'Attendance changed during approval. Contact admin.');throw e;}
    finally{await session.endSession();}
  });await leaveReview(leave,status,req.target.name);res.json({success:true,message:'Leave '+status+'.'});
}));
router.get('/people/:id/performance',permit('performance.view'),target,run(async(req,res)=>{
  const rows=await Performance.find({employee:req.target._id}).select('overallScore attendanceScore workQuality punctuality clientHandling remarks reviewDate').sort({reviewDate:-1}).limit(100).lean();res.json({success:true,rows});
}));
router.post('/people/:id/performance',permit('performance.write'),target,run(async(req,res)=>{
  const fields=['overallScore','attendanceScore','workQuality','punctuality','clientHandling'];const patch={};for(const k of fields){const n=req.body[k];if(typeof n!=='number'||!Number.isFinite(n)||n<0||n>100)throw fail(400,'Scores must be between 0 and 100.');patch[k]=n;}
  const remarks=req.body.remarks||'';if(!text(remarks,1000))throw fail(400,'Invalid remarks.');
  await mutate(req,'performance.write',{overallScore:patch.overallScore},()=>Performance.create({...patch,remarks,employee:req.target._id,reviewedBy:req.user._id}));res.status(201).json({success:true,message:'Performance review saved.'});
}));
module.exports=router;
