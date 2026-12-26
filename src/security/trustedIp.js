const {isIP}=require('node:net');
function normalize(value){const ip=String(value||'').trim().replace(/^::ffff:/i,'');return isIP(ip)?ip:'';}
function trustedIp(req){
  // The Vercel ingress overwrites X-Forwarded-For. Never trust a browser's
  // IP claim, CF-Connecting-IP, or X-Real-IP supplied to an arbitrary origin.
  if(process.env.VERCEL==='1'||process.env.VERCEL_URL){
    return normalize(String(req.headers['x-forwarded-for']||'').split(',')[0]);
  }
  return normalize(req.ip)||normalize(req.socket?.remoteAddress);
}
module.exports={trustedIp,normalize};
