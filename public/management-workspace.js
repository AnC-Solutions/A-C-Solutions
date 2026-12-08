'use strict';
(()=>{
const $=id=>document.getElementById(id),base='/api/management';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const api=async(path,options={})=>{const r=await fetch(base+path,{credentials:'include',cache:'no-store',...options});const d=await r.json();if(!r.ok)throw Object.assign(Error(d.message||'Request failed'),{status:r.status});return d;};
let access=null,people=[],selected='',active='',generation=0,checking=false,writing=false;
const has=k=>access?.permissions.includes(k);
const menu=[['profile','Employee profile',['people.view','people.edit']],['shift','Shift schedule',['shift.view','shift.edit']],['attendance','Attendance',['attendance.view','attendance.mark','attendance.correct']],['leave','Leave requests',['leave.view','leave.approve','leave.reject']],['performance','Performance',['performance.view','performance.write']],['report','Excel reports',['attendance.export']]];
const tools=()=>menu.filter(t=>t[2].some(has));
const status=(message,ok=false)=>{$('dmStatus').textContent=message;$('dmStatus').className=message?'notice '+(ok?'success':'danger'):'';};
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata'}).format(new Date());
const fmt=v=>v?new Date(v).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}):'—';
const date=v=>v?String(v).slice(0,10):'—';
const path=()=>'/people/'+encodeURIComponent(selected);
const input=(label,name,type='text',value='',extra='')=>`<label>${esc(label)}<input name="${esc(name)}" type="${type}" value="${esc(value)}" ${extra}></label>`;
const form=(id,body,button)=>`<form id="${id}" class="form-grid">${body}<div class="full"><button type="submit" class="btn btn-blue">${esc(button)}</button></div></form>`;
const table=(head,rows)=>`<div class="am-table"><table class="table"><thead><tr>${head.map(x=>`<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${rows.length?rows.map(r=>`<tr>${r.map(x=>`<td>${x}</td>`).join('')}</tr>`).join(''):`<tr><td colspan="${head.length}">No records found.</td></tr>`}</tbody></table></div>`;
const rowText=r=>r.map(esc);
const label=p=>`${p.name} · ${p.employeeId||'No ID'} · ${p.department||'No department'}`;
function updatePeople(){const q=$('dmSearch').value.toLowerCase();const filtered=people.filter(p=>label(p).toLowerCase().includes(q));$('dmPerson').innerHTML=filtered.map(p=>`<option value="${esc(p._id)}">${esc(label(p))}</option>`).join('');if(!filtered.some(p=>p._id===selected))selected=filtered[0]?._id||'';$('dmPerson').value=selected;}
function clear(msg){generation++;access=null;people=[];selected='';active='';$('dmContent').hidden=true;$('dmPanel').replaceChildren();$('dmPerson').replaceChildren();status(msg);}
function renderMenu(){$('dmMenu').innerHTML=tools().map(([k,l])=>`<button type="button" class="btn btn-light ${active===k?'active':''}" data-tool="${k}">${esc(l)}</button>`).join('');}
async function refresh(force=false){if(checking)return;checking=true;try{const a=await api('/access');if(!a.enabled){clear('Management access is not enabled. Contact your administrator if access is required.');return;}const changed=JSON.stringify(access)!==JSON.stringify(a);if(!force&&!changed)return;generation++;$('dmPanel').replaceChildren();access=a;const d=await api('/people');people=d.people;$('dmContent').hidden=false;$('dmScope').textContent=`${people.length} authorized employees · ${a.scope==='all'?'All active employees':a.scope==='department'?'Department scope':'Selected employees'}`;updatePeople();if(!tools().some(t=>t[0]===active))active=tools()[0]?.[0]||'';status('');renderMenu();await render();}catch(e){clear(e.message);}finally{checking=false;}}
function listen(id,handler){const f=$(id);if(!f)return;f.onsubmit=async e=>{e.preventDefault();if(writing)return;writing=true;const token=generation;const btn=f.querySelector('button[type=submit]');btn.disabled=true;try{const data=await handler(new FormData(f));if(token===generation){status(data?.message||'Saved successfully.',true);await render();}}catch(e){if(e.status===403||e.status===401){clear(e.message);refresh(true);}else if(token===generation)status(e.message);}finally{writing=false;btn.disabled=false;}};}
const send=(p,data,method='POST')=>api(p,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
async function render(){const token=++generation,key=active,id=selected,p=path(),panel=$('dmPanel');panel.innerHTML='<p class="muted">Loading…</p>';const show=html=>{if(token!==generation)return false;panel.innerHTML=html;return true;};if(!access){panel.replaceChildren();return;}if(!id&&key!=='report'){show('<h2>No authorized employees</h2><p>Ask your administrator to assign employees.</p>');return;}
try{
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
  const correct=has('attendance.correct')?'<h3>Correct work-session times</h3><p class="muted">Existing closed single-session records only. Enter times in IST. Multi-session and active records require admin intervention.</p>'+form('dmTimes',input('Attendance date','date','date',today(),`required max="${today()}"`)+input('Check-in (IST)','checkIn','datetime-local','','required')+input('Check-out (IST, can be next day)','checkOut','datetime-local','','required')+input('Reason','note','text','','required maxlength="1000"'),'Save corrected times'):'';
  if(!show('<h2>Attendance management</h2>'+history+mark+correct))return;
  listen('dmMark',f=>send(p+'/attendance/status',Object.fromEntries(f)));
  listen('dmTimes',f=>{const v=Object.fromEntries(f);for(const k of ['checkIn','checkOut'])v[k]+=':00+05:30';return send(p+'/attendance/times',v);});
}else if(key==='leave'){
  const rows=has('leave.view')?(await api(p+'/leaves')).rows:[];
  const actions=r=>r.status==='pending'?['approved','rejected'].filter(s=>has(s==='approved'?'leave.approve':'leave.reject')).map(s=>`<button type="button" class="btn ${s==='approved'?'btn-blue':'btn-red'}" data-leave="${esc(r._id)}" data-status="${s}">${s==='approved'?'Approve':'Reject'}</button>`).join(' '):'—';
  const history=has('leave.view')?table(['Type','Dates','Reason','Status','Action'],rows.map(r=>[...rowText([r.type,`${date(r.fromDate)} – ${date(r.toDate)}`,r.reason,r.status]),actions(r)])):'<p class="muted">Viewing requests is disabled. To review, you need a pending request ID supplied by your administrator.</p>';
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
$('dmMenu').onclick=e=>{const b=e.target.closest('button[data-tool]');if(!b||writing)return;active=b.dataset.tool;status('');renderMenu();render();};$('dmPerson').onchange=()=>{selected=$('dmPerson').value;status('');render();};$('dmSearch').oninput=()=>{const old=selected;updatePeople();if(old!==selected)render();};$('dmRefresh').onclick=()=>refresh(true);$('dmLogout').onclick=async()=>{try{await fetch('/api/logout',{method:'POST',credentials:'include'});}finally{location.href='/login';}};
refresh(true);setInterval(()=>refresh(),15000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
})();
