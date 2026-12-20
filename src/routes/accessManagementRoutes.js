const express=require('express');
const {notify}=require('../services/notificationEvents');
const User=require('../models/User');
const Grant=require('../models/AccessGrant');
const Audit=require('../models/ManagementAudit');
const {requireAuth}=require('../middleware/authMiddleware');
const {requireAdmin}=require('../middleware/adminMiddleware');
const {GROUPS,isId,normalizeGrant}=require('../security/accessPolicy');
const router=express.Router();
const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res)).catch(next);
const fields='name employeeId department designation employeeType isActive';
router.use(requireAuth,requireAdmin);
router.get('/directory',wrap(async(req,res)=>{
  const [people,grants]=await Promise.all([User.find({role:'employee'}).select(fields).sort({name:1}).lean(),Grant.find().select('employee enabled permissions').lean()]);
  res.json({success:true,people,grants,groups:GROUPS});
}));
router.get('/audit',wrap(async(req,res)=>{
  const logs=await Audit.find().sort({createdAt:-1}).limit(100).lean();res.json({success:true,logs});
}));
router.get('/:id',wrap(async(req,res)=>{
  if(!isId(req.params.id))return res.status(400).json({message:'Invalid employee ID.'});
  if(!await User.exists({_id:req.params.id,role:'employee'}))return res.status(404).json({message:'Employee not found.'});
  const grant=await Grant.findOne({employee:req.params.id}).lean();
  res.json({success:true,grant:grant||{enabled:false,scope:'selected',employeeIds:[],department:'',permissions:[]}});
}));
router.put('/:id',wrap(async(req,res)=>{
  if(!isId(req.params.id))return res.status(400).json({message:'Invalid employee ID.'});
  const target=await User.findOne({_id:req.params.id,role:'employee'}).select(fields).lean();
  if(!target)return res.status(404).json({message:'Employee not found.'});
  let config;try{config=normalizeGrant(req.body,req.params.id);}catch(e){return res.status(400).json({message:e.message});}
  if(config.enabled&&!target.isActive)return res.status(400).json({message:'Activate this employee before granting access.'});
  if(config.enabled && config.scope==='selected' && await User.countDocuments({_id:{$in:config.employeeIds},role:'employee',isActive:true})!==config.employeeIds.length)return res.status(400).json({message:'Select active employees only.'});
  if(config.enabled && config.scope==='department' && !await User.exists({role:'employee',isActive:true,department:config.department,_id:{$ne:target._id}}))return res.status(400).json({message:'No active employees in this department.'});
  const before=await Grant.findOne({employee:target._id}).select('enabled scope employeeIds department permissions').lean();
  const log=await Audit.create({actor:req.user._id,actorName:req.user.name,target:target._id,targetName:target.name,action:'access.configure',details:{before,after:config}});
  let grant;try{grant=await Grant.findOneAndUpdate({employee:target._id},{$set:{...config,updatedBy:req.user._id}},{new:true,upsert:true,runValidators:true,setDefaultsOnInsert:true});}catch(e){await Audit.updateOne({_id:log._id},{$set:{outcome:'failed'}});throw e;}
  await Audit.updateOne({_id:log._id},{$set:{outcome:'completed'}});
  await notify('access',target._id,'access:'+log._id,'Management access changed','Your management permissions were updated by the administrator.',{managers:false,admins:true});
  res.json({success:true,grant});
}));
module.exports=router;
