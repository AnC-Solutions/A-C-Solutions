'use strict';
const GROUPS = [
  { name:'Employee management', items:[['people.view','View employee profiles'],['people.edit','Edit basic employee details']] },
  { name:'Shift management', items:[['shift.view','View shift schedules'],['shift.edit','Assign / edit individual shifts']] },
  { name:'Attendance', items:[['attendance.view','View attendance records'],['attendance.mark','Mark / update attendance status'],['attendance.correct','Correct single-session check-in and check-out'],['attendance.export','Download monthly attendance Excel']] },
  { name:'Leave requests', items:[['leave.view','View leave requests'],['leave.approve','Approve pending leave'],['leave.reject','Reject pending leave']] },
  { name:'Performance', items:[['performance.view','View performance history'],['performance.write','Submit performance reviews']] }
];
const KEYS = new Set(GROUPS.flatMap(g=>g.items.map(i=>i[0])));
const isId = v => typeof v === 'string' && /^[a-f0-9]{24}$/i.test(v);
function hasAccess(g) { return !!g && g.enabled === true && Array.isArray(g.permissions) && g.permissions.some(p=>KEYS.has(p)); }
function hasPermission(g,p) { return hasAccess(g) && KEYS.has(p) && g.permissions.includes(p); }
function scopeFilter(actor,g) {
  if (!isId(String(actor)) || !hasAccess(g)) return null;
  const filter = {role:'employee',isActive:true,_id:{$ne:String(actor)}};
  if (g.scope === 'selected') {
    const ids = (g.employeeIds||[]).map(String).filter(isId).filter(id=>id.toLowerCase()!==String(actor).toLowerCase());
    filter._id.$in=ids;
  } else if (g.scope === 'department') {
    if (typeof g.department !== 'string' || !g.department.trim()) return null;
    filter.department=g.department;
  } else if (g.scope !== 'all') return null;
  return filter;
}
function normalizeGrant(body,actor) {
  if (!body || typeof body.enabled !== 'boolean' || !['all','selected','department'].includes(body.scope) || !Array.isArray(body.permissions) || body.permissions.some(p=>!KEYS.has(p))) throw new Error('Invalid permission configuration.');
  if (!Array.isArray(body.employeeIds) || body.employeeIds.length>2000 || body.employeeIds.some(id=>!isId(id))) throw new Error('Invalid employee selection.');
  const department=typeof body.department==='string'?body.department.trim():'';
  const employeeIds=[...new Set(body.employeeIds.map(s=>s.toLowerCase()))].filter(id=>id!==String(actor).toLowerCase());
  const permissions=[...new Set(body.permissions)];
  if (body.enabled && (!permissions.length || (body.scope==='selected'&&!employeeIds.length) || (body.scope==='department'&&!department))) throw new Error('Select at least one permission and a valid employee scope.');
  return {enabled:body.enabled,scope:body.scope,employeeIds:body.scope==='selected'?employeeIds:[],department:body.scope==='department'?department:'',permissions};
}
module.exports={GROUPS,KEYS,isId,hasAccess,hasPermission,scopeFilter,normalizeGrant};
