const mongoose=require('mongoose');
const schema=new mongoose.Schema({actor:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true},actorName:String,target:{type:mongoose.Schema.Types.ObjectId,ref:'User'},targetName:String,action:{type:String,required:true},details:{type:mongoose.Schema.Types.Mixed,default:{}},outcome:{type:String,enum:['started','completed','failed'],default:'started'}},{timestamps:true});
schema.index({createdAt:-1});
module.exports=mongoose.model('ManagementAudit',schema);
