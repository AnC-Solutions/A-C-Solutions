const express=require('express');const router=express.Router();const {requireAuth}=require('../middleware/authMiddleware');const path=require('path');const fs=require('fs');const c=require('../controllers/workspaceController');
const { createMultipartParser } = require('../utils/multipart');
const parseProof = createMultipartParser({maxFileSize:4*1024*1024,allowedExtensions:['.pdf','.jpg','.jpeg','.png']});
function parseMultipart(req,res,next){parseProof(req,res,err=>{if(err)return next(err);req.file=req.files?.proof || Object.values(req.files||{})[0];next();});}
router.use(requireAuth);router.post('/employee/leave',express.raw({type:'multipart/form-data',limit:'4300kb'}),parseMultipart,c.applyLeave);router.use(express.json({limit:'100kb'}));
// Read-only preview uses the same decision as check-in and check-out.
router.post('/employee/location-preview',async(req,res,next)=>{
  if(req.user.role!=='employee')return res.status(403).json({success:false,message:'Employee access required.'});
  try{
    const result=await require('../security/geofence').assessLocation(req.user,req.body?.location);
    res.set('Cache-Control','private, no-store').json({success:true,...result});
  }catch(e){next(e);}
});
router.get('/profile-image/:id',requireAuth,c.getProfileImage);router.get('/employee/location-status',c.locationStatusEndpoint);router.get('/employee/dashboard',c.employeeDashboard);router.get('/employee/today-attendance',c.todayAttendance);router.post('/employee/check-in',c.checkIn);router.post('/employee/check-out',c.checkOut);router.get('/messages/public',c.getPublicMessages);router.get('/messages/private',c.getPrivateMessages);router.post('/messages',c.sendMessage);module.exports=router;
