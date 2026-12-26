const mongoose=require('mongoose');
const schema=new mongoose.Schema({_id:{type:String,default:'company'},latitude:{type:Number,required:true,min:-90,max:90},longitude:{type:Number,required:true,min:-180,max:180},radius:{type:Number,required:true,min:25,max:2000}},{timestamps:true});
module.exports=mongoose.model('OfficeGeofence',schema);
