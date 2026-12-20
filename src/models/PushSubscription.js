'use strict';
const m=require('mongoose');
const schema=new m.Schema({recipient:{type:m.Schema.Types.ObjectId,required:true,index:true},endpoint:{type:String,unique:true,required:true},keys:{p256dh:String,auth:String},sessionId:{type:String,required:true,index:true},credentialTag:String,expiresAt:{type:Date,required:true}},{timestamps:true});
schema.index({expiresAt:1},{expireAfterSeconds:0});
module.exports=m.model('PushSubscription',schema);
