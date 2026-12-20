'use strict';
const m=require('mongoose'), id=m.Schema.Types.ObjectId;
const schema=new m.Schema({recipient:{type:id,required:true},subject:{type:id,default:null},audience:{type:String,enum:['admin','personal','direct','management'],required:true},event:{type:String,required:true},key:{type:String,required:true},title:String,body:String,readAt:{type:Date,default:null},pushState:{type:String,enum:['pending','claimed','done','skipped'],default:'pending'},expiresAt:{type:Date,required:true}}, {timestamps:true});
schema.index({recipient:1,key:1},{unique:true});schema.index({recipient:1,createdAt:-1});schema.index({pushState:1,createdAt:1});schema.index({expiresAt:1},{expireAfterSeconds:0});
module.exports=m.model('Notification',schema);
