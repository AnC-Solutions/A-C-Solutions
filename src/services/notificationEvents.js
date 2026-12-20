'use strict';
// Lazy loading keeps existing controllers' dependencies and test doubles isolated.
async function notify(event,subject,key,title,body,options){
  try{return await require('./notifications').publish(event,subject,key,title,body,options);}
  catch(e){require('../utils/logger').warn('Notification hook failed:',e.code||e.name);return 0;}
}
const stamp=v=>new Date(v).toISOString();
const label=t=>({'half-day':'Half Day',advance:'Advance',emergency:'Emergency'})[t]||'Leave';
function leaveReview(leave,status,name='Employee'){
  return notify('leave.review',leave.employee,'leave-review:'+leave._id,`${label(leave.type)} leave ${status}`,`${name}: request ${status}. Open the leave page for details.`);
}
module.exports={notify,stamp,label,leaveReview};
