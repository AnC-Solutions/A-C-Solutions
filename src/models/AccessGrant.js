const mongoose=require('mongoose');
const schema=new mongoose.Schema({
  employee:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true,unique:true,index:true},
  enabled:{type:Boolean,default:false},scope:{type:String,enum:['all','selected','department'],default:'selected'},
  employeeIds:[{type:mongoose.Schema.Types.ObjectId,ref:'User'}],department:{type:String,default:''},permissions:[String],
  updatedBy:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true}
},{timestamps:true});
module.exports=mongoose.model('AccessGrant',schema);
