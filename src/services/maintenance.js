const {withLease}=require('./operationLease');
const environment=require('../config/environment');
const {schedule}=require('./notificationSchedule');
const {deliver}=require('./notifications');
const {enforceAbsentForToday,autoCloseLongFlexibleSessions,sendDailyAttendanceSummaries}=require('../controllers/workspaceController');
const crypto=require('node:crypto');
function maintenanceToken(){return crypto.createHmac('sha256',environment.jwtSecret).update('ac-solutions:maintenance:v1').digest('hex');}
function authorized(value){
  const expected=Buffer.from('Bearer '+maintenanceToken());
  const supplied=Buffer.from(String(value||''));
  return supplied.length===expected.length&&crypto.timingSafeEqual(expected,supplied);
}
async function runMaintenance(){
  const result=await withLease('maintenance:v1',async()=>{
    const jobs=[['absences',enforceAbsentForToday],['autoCheckout',autoCloseLongFlexibleSessions],['reminders',()=>schedule(new Date(),true)],['push',()=>deliver(true)]];
    const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date());
    const minute=Number(parts.find(x=>x.type==='hour').value)*60+Number(parts.find(x=>x.type==='minute').value);
    const target=environment.attendanceSummaryHour*60+environment.attendanceSummaryMinute;
    if(environment.attendanceEmailMode==='summary'&&minute>=target)jobs.push(['summary',sendDailyAttendanceSummaries]);
    const results={};
    for(const [name,job] of jobs){try{await job();results[name]=true;}catch(e){results[name]=false;console.error('Maintenance failed:',name,e.name);}}
    return results;
  },10*60000);
  return result.acquired?{busy:false,jobs:result.value}:{busy:true};
}
module.exports={runMaintenance,authorized,maintenanceToken};
