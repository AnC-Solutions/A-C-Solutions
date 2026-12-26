const environment=require('../config/environment');
function unsafeKeys(value,depth=0,path=[]){
  if(depth>30)return true;
  if(!value||typeof value!=='object'||Buffer.isBuffer(value))return false;
  return Object.entries(value).some(([k,v])=>k.startsWith('$')||(k.includes('.')&&!(path.length===1&&path[0]==='events'&&Object.hasOwn(require('../security/notificationPolicy').EVENTS,k)&&typeof v==='boolean'))||['__proto__','prototype','constructor'].includes(k)||unsafeKeys(v,depth+1,[...path,k]));
}
function requestSecurity(req,res,next){
  const deny=(status,message)=>res.status(status).json({success:false,message});
  if(unsafeKeys(req.body,0,req.path.startsWith('/notifications/settings/')?[]:['body'])||unsafeKeys(req.query,0,['query'])||Object.values(req.query||{}).some(v=>typeof v!=='string'))return deny(400,'Invalid request fields.');
  if(['GET','HEAD','OPTIONS'].includes(req.method))return next();
  const allowed=new Set([environment.frontendUrl,...environment.corsOrigins]);
  // Same-origin custom domains remain functional after DNS migration.
  const host=req.get('host');
  if(host&&/^[a-z0-9.-]+(?::\d+)?$/i.test(host))allowed.add((environment.isProduction?'https':req.protocol)+'://'+host);
  const origin=req.get('origin'), referer=req.get('referer'), site=req.get('sec-fetch-site');
  let refOrigin;
  if(referer){try{refOrigin=new URL(referer).origin;}catch{return deny(403,'Invalid request origin.');}}
  if(origin&&!allowed.has(origin))return deny(403,'Invalid request origin.');
  if(!origin&&refOrigin&&!allowed.has(refOrigin))return deny(403,'Invalid request origin.');
  if(site==='cross-site'&&!origin)return deny(403,'Invalid request origin.');
  // Native API clients may omit browser origin metadata. Cross-site HTML
  // forms cannot send JSON or a custom header without a CORS preflight.
  if(!origin&&!refOrigin&&req.cookies?.[environment.sessionCookieName]&&
     !['same-origin','same-site'].includes(site)&&!req.is('application/json')&&
     req.get('X-Requested-With')!=='XMLHttpRequest'&&!req.get('authorization'))
    return deny(403,'Request origin required.');
  next();
}
module.exports={requestSecurity,unsafeKeys};
