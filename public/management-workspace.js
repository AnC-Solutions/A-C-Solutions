'use strict';
(()=>{
const $=id=>document.getElementById(id),base='/api/management';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const api=async(path,options={})=>{const r=await fetch(base+path,{credentials:'include',cache:'no-store',...options});const d=await r.json();if(!r.ok)throw Object.assign(Error(d.message||'Request failed'),{status:r.status});return d;};
let access=null,people=[],selected='',active='',generation=0,checking=false,writing=false,overviewDate=todaySafe(),leaveFilter='pending',leavePage=1,leaveSearch='',leaveTimer;
function todaySafe(){const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());const v=t=>parts.find(p=>p.type===t).value;return `${v('year')}-${v('month')}-${v('day')}`;}
const has=k=>access?.permissions.includes(k);
const menu=[['profile','Employee profile',['people.view','people.edit']],['shift','Shift schedule',['shift.view','shift.edit']],['attendance','Attendance',['attendance.view','attendance.mark','attendance.correct']],['leave','Leave requests',['leave.view','leave.approve','leave.reject']],['performance','Performance',['performance.view','performance.write']],['report','Excel reports',['attendance.export']]];
const tools=()=>menu.filter(t=>t[2].some(has));
const status=(message,ok=false)=>{$('dmStatus').textContent=message;$('dmStatus').className=message?'notice '+(ok?'success':'danger'):'';};
const today=todaySafe;
const fmt=v=>v?new Date(v).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}):'—';
const date=v=>v?String(v).slice(0,10):'—';
const leaveType=r=>r.type==='half-day'?'Half Day':r.type;
const leavePeriod=r=>`${date(r.fromDate)}${r.type==='half-day'?' '+r.fromTime:''} – ${date(r.toDate)}${r.type==='half-day'?' '+r.toTime+' IST · Shift: '+r.shiftDate:''}`;
const istLocal=v=>v?new Date(new Date(v).getTime()+19800000).toISOString().slice(0,19):'';
const path=()=>'/people/'+encodeURIComponent(selected);
const input=(label,name,type='text',value='',extra='')=>`<label>${esc(label)}<input name="${esc(name)}" type="${type}" value="${esc(value)}" ${extra}></label>`;
const form=(id,body,button)=>`<form id="${id}" class="form-grid">${body}<div class="full"><button type="submit" class="btn btn-blue">${esc(button)}</button></div></form>`;
const table=(head,rows)=>`<div class="am-table"><table class="table"><thead><tr>${head.map(x=>`<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${rows.length?rows.map(r=>`<tr>${r.map(x=>`<td>${x}</td>`).join('')}</tr>`).join(''):`<tr><td colspan="${head.length}">No records found.</td></tr>`}</tbody></table></div>`;
const rowText=r=>r.map(esc);
const label=p=>[p.name,p.employeeId,p.department,p.designation,p.employeeType].filter(Boolean).join(' · ');
function filterOverview(){const q=$('dmSearch').value.trim().toLowerCase();let count=0;document.querySelectorAll('#dmPanel tr[data-search]').forEach(row=>{row.hidden=!row.dataset.search.toLowerCase().includes(q);if(!row.hidden)count++;});const total=$('dmVisible');if(total)total.textContent=`${count} of ${document.querySelectorAll('#dmPanel tr[data-search]').length} employees shown`;const empty=$('dmNoMatches');if(empty)empty.hidden=count>0;}
function clear(msg){generation++;access=null;people=[];selected='';active='';$('dmContent').hidden=true;$('dmPanel').replaceChildren();status(msg);}
function renderMenu(){$('dmMenu').innerHTML=tools().map(([k,l])=>`<button type="button" class="btn btn-light ${active===k?'active':''}" data-tool="${k}">${esc(l)}</button>`).join('');}
async function refresh(force=false){if(checking)return;checking=true;try{const a=await api('/access');if(!a.enabled){clear('Management access is not enabled. Contact your administrator if access is required.');return;}const d=await api('/people');const changed=JSON.stringify(access)!==JSON.stringify(a)||JSON.stringify(people)!==JSON.stringify(d.people);if(!force&&!changed)return;generation++;$('dmPanel').replaceChildren();access=a;people=d.people;if(!people.some(p=>p._id===selected))selected='';$('dmContent').hidden=false;$('dmScope').textContent=`${people.length} authorized employees · ${a.scope==='all'?'All active employees':a.scope==='department'?'Department scope':'Selected employees'}`;if(!tools().some(t=>t[0]===active)){active=tools()[0]?.[0]||'';selected='';}status('');renderMenu();await render();}catch(e){clear(e.message);}finally{checking=false;}}
function listen(id,handler){const f=$(id);if(!f)return;f.onsubmit=async e=>{e.preventDefault();if(writing)return;writing=true;const token=generation;const btn=f.querySelector('button[type=submit]');btn.disabled=true;try{const data=await handler(new FormData(f));if(token===generation){status(data?.message||'Saved successfully.',true);await render();}}catch(e){if(e.status===403||e.status===401){clear(e.message);refresh(true);}else if(token===generation)status(e.message);}finally{writing=false;btn.disabled=false;}};}
const send=(p,data,method='POST')=>api(p,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
async function overview(key,show){
  const d=await api('/overview/'+encodeURIComponent(key)+(key==='attendance'?'?date='+encodeURIComponent(overviewDate):''));
  const rows=d.rows;const title=menu.find(t=>t[0]===key)?.[1]||'Employees';
  const heads=['Employee','ID','Department','Designation'];
  if(d.readable){if(key==='profile')heads.push('Category','Email','Phone');if(key==='shift')heads.push('Schedule','Check-in (IST)','Check-out (IST)','Required hours');if(key==='attendance')heads.push('Status','First check-in','Last check-out');if(key==='leave')heads.push('Pending requests');if(key==='performance')heads.push('Latest score','Review date');}
  heads.push('Action');
  const canEdit=menu.find(t=>t[0]===key)?.[2].slice(1).some(has);
  const renderRow=({person:p,summary:s})=>{
    const cells=[p.name,p.employeeId,p.department,p.designation];
    if(d.readable){
      if(key==='profile')cells.push(p.employeeType,p.email,p.phone);
      if(key==='shift')cells.push(p.attendanceScheduleEnabled===false?'Flexible':'Fixed',p.checkInTime,p.checkOutTime,p.requiredDailyHours);
      if(key==='attendance'){const sessions=s?.sessions||[];const ordered=[...sessions].sort((a,b)=>new Date(a.checkIn)-new Date(b.checkIn));cells.push(s?.status||'No record',fmt(ordered[0]?.checkIn||s?.checkIn),fmt(ordered.length?ordered.at(-1)?.checkOut:s?.checkOut));}
      if(key==='leave')cells.push(s?.pending??0);
      if(key==='performance')cells.push(s?.overallScore??'—',fmt(s?.reviewDate));
    }
    return `<tr data-search="${esc(label(p))}">${cells.map(v=>`<td>${esc(v??'—')}</td>`).join('')}<td><button type="button" class="btn btn-light am-open" data-person="${esc(p._id)}">${canEdit?'Manage':'View details'}</button></td></tr>`;
  };
  const toolbar=key==='attendance'&&d.readable?`<label class="am-date">Attendance date (IST)<input id="dmOverviewDate" type="date" value="${esc(d.date)}"></label>`:'';
  const hint=key==='attendance'&&d.readable?'Daily records for all authorized employees. No record is not the same as absent.':key==='leave'&&d.readable?'Pending request counts for all authorized employees. Open a row to review requests.':key==='performance'&&d.readable?'Latest review for each authorized employee.':!d.readable?'Your administrator has enabled actions but not permission to view records. Open an employee to use your authorized actions.':'Open any employee to view details or make permitted changes.';
  if(!show(`<div class="am-overview-head"><div><h2>${esc(title)} — all authorized employees</h2><p class="muted">${esc(hint)}</p></div>${toolbar}</div><p class="am-count" id="dmVisible" aria-live="polite"></p><div class="am-table am-roster"><table class="table"><thead><tr>${heads.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(renderRow).join('')}</tbody></table></div><p id="dmNoMatches" class="muted" hidden>No matching authorized employees.</p>`))return;
  filterOverview();
  const dateField=$('dmOverviewDate');if(dateField)dateField.onchange=()=>{if(!dateField.value)return;overviewDate=dateField.value;render();};
  $('dmPanel').querySelectorAll('[data-person]').forEach(b=>b.onclick=()=>{if(writing)return;selected=b.dataset.person;status('');render();});
}
// Show actual leave requests, not one row for every employee.
async function leaveInbox(show,token){
  const query=new URLSearchParams({status:leaveFilter,page:String(leavePage),search:leaveSearch});
  const d=await api('/leaves?'+query);
  if(token!==generation)return;
  leavePage=d.page;
  const actions=(person,r)=>r.status==='pending'?['approved','rejected'].filter(s=>has(s==='approved'?'leave.approve':'leave.reject')).map(s=>`<button type="button" class="btn ${s==='approved'?'btn-blue':'btn-red'}" data-leave="${esc(r._id)}" data-employee="${esc(person._id)}" data-status="${s}">${s==='approved'?'Approve':'Reject'}</button>`).join(' ')||'View only':'—';
  const tabs=['pending','approved','rejected','all'].map(k=>`<button type="button" class="btn btn-light ${leaveFilter===k?'active':''}" data-leave-filter="${k}" aria-pressed="${leaveFilter===k}">${k[0].toUpperCase()+k.slice(1)} <span>${esc(d.counts[k])}</span></button>`).join('');
  const rows=d.rows.map(({person:p,request:r})=>[`<strong>${esc(p.name)}</strong><small class="am-leave-sub">${esc([p.employeeId,p.department].filter(Boolean).join(' · '))}</small>`,esc(leaveType(r)),esc(leavePeriod(r)),esc(r.reason),esc(fmt(r.createdAt)),`<span class="am-leave-status am-leave-${esc(r.status)}">${esc(r.status)}</span>${r.adminNote?`<small class="am-leave-sub">${esc(r.adminNote)}</small>`:''}`,`<div class="am-leave-actions">${actions(p,r)}</div>`]);
  const empty=leaveFilter==='pending'?'No pending leave requests.':'No matching leave requests.';
  const start=d.total?(d.page-1)*d.pageSize+1:0,end=Math.min(d.total,d.page*d.pageSize);
  if(!show(`<div class="am-overview-head"><div><h2>Leave requests — inbox</h2><p class="muted">Review requests directly from all authorized employees. Pending requests are oldest first.</p></div><button type="button" id="dmLeaveRefresh" class="btn btn-light">Refresh requests</button></div><nav class="am-menu am-leave-filters" aria-label="Leave status">${tabs}</nav><p class="am-count" aria-live="polite">${start}–${end} of ${d.total} requests</p>${rows.length?table(['Employee','Type','Leave dates','Reason','Requested (IST)','Status / note','Action'],rows):`<p class="am-leave-empty">${empty}</p>`}<div class="am-leave-pagination"><button type="button" id="dmLeavePrev" class="btn btn-light" ${d.page<=1?'disabled':''}>Previous</button><span>Page ${d.page} of ${d.pages}</span><button type="button" id="dmLeaveNext" class="btn btn-light" ${d.page>=d.pages?'disabled':''}>Next</button></div>`))return;
  $('dmPanel').querySelectorAll('[data-leave-filter]').forEach(b=>b.onclick=()=>{if(writing)return;leaveFilter=b.dataset.leaveFilter;leavePage=1;status('');render();});
  $('dmLeavePrev').onclick=()=>{if(!writing&&leavePage>1){leavePage--;render();}};
  $('dmLeaveNext').onclick=()=>{if(!writing&&leavePage<d.pages){leavePage++;render();}};
  $('dmLeaveRefresh').onclick=()=>{if(!writing)render();};
  $('dmPanel').querySelectorAll('[data-leave]').forEach(b=>b.onclick=async()=>{
    if(writing)return;
    const note=prompt(`${b.dataset.status==='approved'?'Approve':'Reject'} this leave? Enter an optional note:`,'');if(note===null)return;
    writing=true;b.disabled=true;
    try{const result=await send('/people/'+encodeURIComponent(b.dataset.employee)+'/leaves/'+encodeURIComponent(b.dataset.leave),{status:b.dataset.status,adminNote:note},'PATCH');if(token===generation){status(result.message,true);await render();}}
    catch(e){if(e.status===403||e.status===401){clear(e.message);refresh(true);}else if(token===generation){status(e.message);if(e.status===404||e.status===409)await render();}}
    finally{writing=false;b.disabled=false;}
  });
}
async function render(){const token=++generation,key=active,id=selected,p=path(),panel=$('dmPanel');panel.innerHTML='<p class="muted">Loading…</p>';const show=html=>{if(token!==generation)return false;panel.innerHTML=(id&&key!=='report'?`<div class="am-detail-head"><button type="button" id="dmBack" class="btn btn-light">← All authorized employees</button><strong>${esc(people.find(x=>x._id===id)?.name||'Employee')}</strong></div>`:'')+html;const back=$('dmBack');if(back)back.onclick=()=>{if(writing)return;selected='';status('');render();};return true;};if(!access){panel.replaceChildren();return;}try{
if(!id&&key==='leave'&&has('leave.view')){leaveSearch=$('dmSearch').value.trim().slice(0,200);await leaveInbox(show,token);return;}
if(!id&&key!=='report'&&key){await overview(key,show);return;}
if(key==='profile'){
  let data=people.find(x=>x._id===id)||{};if(has('people.view'))data=(await api(p)).person;
  const profile=has('people.view')?table(['Field','Value'],Object.entries({Name:data.name,'Employee ID':data.employeeId,Department:data.department,Designation:data.designation,Category:data.employeeType,Email:data.email,Phone:data.phone}).map(rowText)):'';
  const edit=has('people.edit')?'<h3>Update basic details</h3>'+form('dmEdit',input('Name','name','text',data.name,'required minlength="2" maxlength="100"')+input('Designation','designation','text',data.designation,'maxlength="100"')+input('Phone (optional — leave blank to keep existing)','phone','tel',data.phone,'maxlength="25"'),'Save details'):'';
  if(!show('<h2>Employee profile</h2>'+profile+edit))return;
  listen('dmEdit',f=>{const v=Object.fromEntries(f);if(!v.phone)delete v.phone;return send(p,v,'PATCH');});
}else if(key==='shift'){
  const s=has('shift.view')?(await api(p+'/shift')).shift:{};
  const details=has('shift.view')?table(['Schedule','Check-in','Check-out','Grace (min)','Hours'],[rowText([s.attendanceScheduleEnabled!==false?'Fixed':'Flexible',s.checkInTime,s.checkOutTime,s.graceMinutes,s.requiredDailyHours])]):'';
  const edit=has('shift.edit')?'<h3>Assign shift</h3>'+form('dmShift',`<label>Schedule<select name="enabled"><option value="true" ${s.attendanceScheduleEnabled!==false?'selected':''}>Fixed</option><option value="false" ${s.attendanceScheduleEnabled===false?'selected':''}>Flexible</option></select></label>`+input('Check-in (IST)','checkInTime','time',s.checkInTime||'','required')+input('Check-out (IST, next day if earlier)','checkOutTime','time',s.checkOutTime||'','required')+input('Grace minutes','graceMinutes','number',s.graceMinutes??10,'required min="0" max="120"')+input('Required daily hours','requiredDailyHours','number',s.requiredDailyHours??9,'required min="1" max="24" step="0.25"'),'Save shift'):'';
  if(!show('<h2>Shift schedule</h2>'+details+edit))return;
  listen('dmShift',f=>send(p+'/shift',{attendanceScheduleEnabled:f.get('enabled')==='true',checkInTime:f.get('checkInTime'),checkOutTime:f.get('checkOutTime'),graceMinutes:Number(f.get('graceMinutes')),requiredDailyHours:Number(f.get('requiredDailyHours'))},'PATCH'));
}else if(key==='attendance'){
  const rows=has('attendance.view')?(await api(p+'/attendance')).rows:[];
  const history=has('attendance.view')?'<p class="muted">Latest 120 records · IST</p>'+table(['Date','Status','Work sessions','Note'],rows.map(r=>rowText([r.date,r.status,(r.sessions?.length?r.sessions:r.checkIn?[r]:[]).map(s=>`${fmt(s.checkIn)} → ${fmt(s.checkOut)}`).join('; '),r.note]))):'';
  const mark=has('attendance.mark')?'<h3>Mark / update status</h3>'+form('dmMark',input('Date','date','date',today(),`required max="${today()}"`)+`<label>Status<select name="status"><option value="present">Present</option><option value="late">Late</option><option value="absent">Absent</option><option value="half-day">Half-day</option></select></label>`+input('Reason','note','text','','required maxlength="1000"'),'Save attendance status'):'';
  const correct=has('attendance.correct')?'<h3>Correct work-session times</h3><p class="muted">Existing closed single-session records only. Enter times in IST. Multi-session and active records require admin intervention.</p>'+form('dmTimes',input('Attendance date','date','date',today(),`required max="${today()}"`)+input('Check-in date & time (IST)','checkIn','datetime-local','','required step="1"')+input('Check-out date & time (IST, can be next day)','checkOut','datetime-local','','required step="1"')+input('Reason','note','text','','required maxlength="1000"'),'Save corrected times'):'';
  if(!show('<h2>Attendance management</h2>'+history+mark+correct))return;
  listen('dmMark',f=>send(p+'/attendance/status',Object.fromEntries(f)));
  const timesForm=$('dmTimes');if(timesForm){const fill=()=>{const r=rows.find(r=>r.date===timesForm.elements.date.value);const session=r?.sessions?.length===1?r.sessions[0]:r?.checkIn&&!r?.sessions?.length?r:null;timesForm.elements.checkIn.value=istLocal(session?.checkIn);timesForm.elements.checkOut.value=istLocal(session?.checkOut);};timesForm.elements.date.addEventListener('change',fill);fill();}
  listen('dmTimes',f=>{const v=Object.fromEntries(f);for(const k of ['checkIn','checkOut'])v[k]+=(v[k].length===16?':00':'')+'+05:30';return send(p+'/attendance/times',v);});
}else if(key==='leave'){
  const rows=has('leave.view')?(await api(p+'/leaves')).rows:[];
  const actions=r=>r.status==='pending'?['approved','rejected'].filter(s=>has(s==='approved'?'leave.approve':'leave.reject')).map(s=>`<button type="button" class="btn ${s==='approved'?'btn-blue':'btn-red'}" data-leave="${esc(r._id)}" data-status="${s}">${s==='approved'?'Approve':'Reject'}</button>`).join(' '):'—';
  const history=has('leave.view')?table(['Type','Dates','Reason','Status','Action'],rows.map(r=>[...rowText([leaveType(r),leavePeriod(r),r.reason,r.status]),actions(r)])):'<p class="muted">Viewing requests is disabled. To review, you need a pending request ID supplied by your administrator.</p>';
  const manual=(!has('leave.view')&&(has('leave.approve')||has('leave.reject')))?form('dmLeave',input('Leave request ID','id','text','','required pattern="[a-fA-F0-9]{24}"')+`<label>Decision<select name="status">${has('leave.approve')?'<option value="approved">Approve</option>':''}${has('leave.reject')?'<option value="rejected">Reject</option>':''}</select></label>`+input('Note','adminNote','text','','maxlength="1000"'),'Review leave'):'';
  if(!show('<h2>Leave requests</h2>'+history+manual))return;
  listen('dmLeave',f=>send(p+'/leaves/'+encodeURIComponent(f.get('id')),{status:f.get('status'),adminNote:f.get('adminNote')},'PATCH'));
  panel.querySelectorAll('button[data-leave]').forEach(b=>b.onclick=async()=>{if(writing)return;const note=prompt(`${b.dataset.status==='approved'?'Approve':'Reject'} this leave? Enter an optional note:`,'');if(note===null)return;writing=true;b.disabled=true;try{const d=await send(p+'/leaves/'+b.dataset.leave,{status:b.dataset.status,adminNote:note},'PATCH');if(token===generation){status(d.message,true);await render();}}catch(e){if(e.status===403||e.status===401){clear(e.message);refresh(true);}else if(token===generation)status(e.message);}finally{writing=false;b.disabled=false;}});
}else if(key==='performance'){
  const rows=has('performance.view')?(await api(p+'/performance')).rows:[];
  const history=has('performance.view')?table(['Date','Overall','Attendance','Quality','Punctuality','Client handling','Remarks'],rows.map(r=>rowText([fmt(r.reviewDate),r.overallScore,r.attendanceScore,r.workQuality,r.punctuality,r.clientHandling,r.remarks]))):'';
  const scores=[['Overall','overallScore'],['Attendance','attendanceScore'],['Work quality','workQuality'],['Punctuality','punctuality'],['Client handling','clientHandling']];
  const review=has('performance.write')?'<h3>Submit review</h3>'+form('dmPerformance',scores.map(([l,k])=>input(l+' (0–100)',k,'number','','required min="0" max="100" step="0.1"')).join('')+'<label class="full">Remarks<textarea name="remarks" maxlength="1000"></textarea></label>','Save review'):'';
  if(!show('<h2>Performance</h2>'+history+review))return;
  listen('dmPerformance',f=>send(p+'/performance',{...Object.fromEntries(scores.map(([,k])=>[k,Number(f.get(k))])),remarks:f.get('remarks')}));
}else if(key==='report'){
  if(!show('<h2>Monthly attendance Excel</h2><p>All authorized employees in your current scope are included. The workbook contains the same three sheets as the administrator’s report.</p>'+form('dmReport',input('Month','month','month',today().slice(0,7),'required'),'Download Excel')))return;
  const f=$('dmReport');f.onsubmit=async e=>{e.preventDefault();if(writing)return;writing=true;try{const month=new FormData(f).get('month');const r=await fetch(base+'/reports/monthly.xlsx?month='+encodeURIComponent(month),{credentials:'include',cache:'no-store'});if(!r.ok){const d=await r.json();throw Object.assign(Error(d.message),{status:r.status});}const blob=await r.blob();if(token!==generation)return;const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`Scoped_Attendance_${month}.xlsx`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);status('Excel downloaded.',true);}catch(e){if(e.status===403||e.status===401){clear(e.message);refresh(true);}else if(token===generation)status(e.message);}finally{writing=false;}};
}else show('<h2>No available permissions</h2>');
}catch(e){if(token!==generation)return;if(e.status===401||e.status===403){clear(e.message);return;}show(`<p class="notice danger">${esc(e.message)}</p>`);}}
$('dmMenu').onclick=e=>{const b=e.target.closest('button[data-tool]');if(!b||writing)return;active=b.dataset.tool;selected='';if(active==='leave'){leaveFilter='pending';leavePage=1;leaveSearch=$('dmSearch').value.trim().slice(0,200);}status('');renderMenu();render();};$('dmSearch').oninput=()=>{if(active==='leave'&&!selected&&has('leave.view')){leaveSearch=$('dmSearch').value.trim().slice(0,200);leavePage=1;clearTimeout(leaveTimer);leaveTimer=setTimeout(()=>{if(active==='leave'&&!selected&&has('leave.view')&&!writing)render();},250);}else filterOverview();};$('dmRefresh').onclick=()=>refresh(true);$('dmLogout').onclick=async()=>{try{await fetch('/api/logout',{method:'POST',credentials:'include'});}finally{location.href='/login';}};
refresh(true);setInterval(()=>refresh(),15000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
})();
