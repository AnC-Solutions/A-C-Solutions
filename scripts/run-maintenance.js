// Run on a trusted always-on host with the existing production .env.
require('dotenv').config();
process.env.NODE_ENV='production';
const mongoose=require('mongoose');
const {connect}=require('../src/config/vercelDatabase');
const {runMaintenance}=require('../src/services/maintenance');
(async()=>{
  try{await connect();const result=await runMaintenance();console.log(JSON.stringify(result));if(Object.values(result.jobs||{}).some(v=>!v))process.exitCode=1;}
  catch(e){console.error('Maintenance failed:',e.name);process.exitCode=1;}
  finally{await mongoose.disconnect();}
})();
