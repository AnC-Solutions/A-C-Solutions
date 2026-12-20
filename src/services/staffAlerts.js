'use strict';
async function messageCreated(message,User,notify){
  try{
    const privateRoom=message.channel==='private';
    const directIds=privateRoom?[message.recipient]:await User.find({_id:{$ne:message.sender},role:{$in:['employee','admin']},isActive:true}).distinct('_id');
    if(!directIds.length||!directIds[0])return;
    await notify(privateRoom?'message.private':'message.public',null,'message:'+message._id,
      privateRoom?'New private message':'New team message',
      privateRoom?'Open your private conversation to read the message.':'Open the team conversation to read the message.',
      {personal:false,managers:false,directIds});
  }catch(e){require('../utils/logger').warn('Message alert skipped',e.name);}
}
function needsReminder(now,start,grace,row){
  const elapsed=(+now- +start)/60000;
  return elapsed>=1&&elapsed<Number(grace??10)&&!row?.checkIn&&!row?.sessions?.length&&!['absent','leave','holiday'].includes(row?.status);
}
module.exports={messageCreated,needsReminder};
