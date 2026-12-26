const {createHash}=require('node:crypto');
const Bucket=require('../models/SecurityRateBucket');
const {trustedIp}=require('../security/trustedIp');
function sharedLimiter(namespace,windowMs,max,message,keyGenerator=trustedIp){
  return async(req,res,next)=>{
    try{
      const now=Date.now(),start=Math.floor(now/windowMs)*windowMs,end=start+windowMs;
      const id=createHash('sha256').update(JSON.stringify([namespace,keyGenerator(req)||'unknown',start])).digest('hex');
      let row;
      try{row=await Bucket.findOneAndUpdate({_id:id},{$inc:{count:1},$setOnInsert:{expiresAt:new Date(end+windowMs)}},{upsert:true,returnDocument:'after',setDefaultsOnInsert:false}).lean();}
      catch(e){if(e.code!==11000)throw e;row=await Bucket.findOneAndUpdate({_id:id},{$inc:{count:1}},{returnDocument:'after'}).lean();}
      const retry=Math.ceil((end-now)/1000);
      res.set('RateLimit-Limit',String(max));res.set('RateLimit-Remaining',String(Math.max(0,max-row.count)));res.set('RateLimit-Reset',String(retry));
      if(row.count>max){res.set('Retry-After',String(retry));return res.status(429).json({success:false,message});}
      next();
    }catch(e){next(Object.assign(new Error('Rate limiter unavailable'),{status:503}));}
  };
}
module.exports={
  sharedLimiter,
  authLimiter:sharedLimiter('auth',900000,30,'Too many authentication attempts. Please try again in 15 minutes.'),
  registerLimiter:sharedLimiter('register',900000,15,'Too many registration attempts. Please try again later.'),
  publicFormLimiter:sharedLimiter('public-form',900000,40,'Too many submissions received. Please wait a few moments and try again.')
};
