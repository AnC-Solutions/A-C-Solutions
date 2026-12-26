const router=require('express').Router();
const Office=require('../models/OfficeGeofence');
const {validConfig}=require('../security/geofence');
router.get('/',async(req,res,next)=>{try{res.json({success:true,location:await require('../security/geofence').officeLocation()});}catch(e){next(e);}});
router.put('/',async(req,res,next)=>{try{
 const {latitude,longitude,radius}=req.body||{};
 if(!validConfig({latitude,longitude,radius}))return res.status(400).json({success:false,message:'Enter valid coordinates and a radius of 25–2000 metres.'});
 const location=await Office.findOneAndUpdate({_id:'company'},{$set:{latitude,longitude,radius}},{upsert:true,returnDocument:'after',runValidators:true}).lean();
 res.json({success:true,location});
}catch(e){next(e);}});
module.exports=router;
