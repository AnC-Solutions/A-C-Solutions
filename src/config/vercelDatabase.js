const mongoose = require('mongoose');
let pending;
let initialized;
async function connect() {
  if (mongoose.connection.readyState === 1 && initialized) return initialized;
  if (!pending) {
    if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required on Vercel.');
    mongoose.set('strictQuery', false);
    pending = mongoose.connect(process.env.MONGODB_URI, {
      serverSelectionTimeoutMS: 8000, maxPoolSize: 5, minPoolSize: 0
    }).then(async () => {
      initialized=Promise.all(['Attendance','SecurityRateBucket','OperationLease','Notification'].map(name=>mongoose.models[name]?.init())).then(()=>mongoose.connection);
      try{return await initialized;}catch(e){initialized=undefined;throw e;}
    }).finally(() => { pending = undefined; });
  }
  return pending;
}
module.exports = {connect};
