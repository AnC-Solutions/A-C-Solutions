const {randomUUID}=require('node:crypto');
const Lease=require('../models/OperationLease');
async function withLease(key,fn,leaseMs=120000){
  const owner=randomUUID(), now=new Date();
  let row;
  try{row=await Lease.findOneAndUpdate({_id:key,expiresAt:{$lte:now}},{$set:{owner,expiresAt:new Date(+now+leaseMs)}},{upsert:true,returnDocument:'after'}).lean();}
  catch(e){if(e.code===11000)return {acquired:false};throw e;}
  if(row?.owner!==owner)return {acquired:false};
  try{return {acquired:true,value:await fn()};}
  finally{await Lease.deleteOne({_id:key,owner}).catch(()=>{});}
}
function guardAttendance(fn){return async(req,res,next)=>{
  try{const result=await withLease('attendance:'+req.user._id,()=>fn(req,res,next));if(!result.acquired)return res.status(409).json({success:false,message:'Another attendance action is in progress. Please try again.'});}
  catch(e){next(e);}
};}
module.exports={withLease,guardAttendance};
