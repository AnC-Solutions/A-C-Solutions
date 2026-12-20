'use strict';
const m=require('mongoose');
const schema=new m.Schema({key:{type:String,unique:true,required:true},push:{type:Boolean,default:true},inApp:{type:Boolean,default:true},events:[{_id:false,key:String,enabled:Boolean}]},{timestamps:true});
module.exports=m.model('NotificationPreference',schema);
