const Office=require('../models/OfficeGeofence');
// Admin-saved settings take priority over the supplied Maps pin.
const defaultOffice=Object.freeze({latitude:18.008877,longitude:79.534257,radius:50});
async function officeLocation(){
 const saved=await Office.findById('company').lean();
 if(!saved)return defaultOffice;
 // Cap legacy settings immediately without overwriting the saved office pin.
 if(Number.isFinite(saved.radius)&&saved.radius>50)return {...saved,radius:50};
 return saved;
}
const finite=(n,min,max)=>typeof n==='number'&&Number.isFinite(n)&&n>=min&&n<=max;
function validConfig(c){return !!c&&finite(c.latitude,-90,90)&&finite(c.longitude,-180,180)&&finite(c.radius,1,50);}
function requiresLocation(user){return user?.employeeType!=='wfh';}
function distanceMeters(a,b){
 const rad=n=>n*Math.PI/180;
 const x=Math.sin(rad(b.latitude-a.latitude)/2)**2+Math.cos(rad(a.latitude))*Math.cos(rad(b.latitude))*Math.sin(rad(b.longitude-a.longitude)/2)**2;
 return 6371000*2*Math.asin(Math.sqrt(Math.min(1,Math.max(0,x))));
}
function verifyLocation(config,location,now=Date.now()){
 if(!validConfig(config))return 'Office location has not been configured. Contact Admin.';
 if(!location||!finite(location.latitude,-90,90)||!finite(location.longitude,-180,180)||!finite(location.accuracy,0.01,10000)||!finite(location.timestamp,now-30000,now+10000))return 'Allow location permission and try again with a fresh GPS reading.';
 const distance=distanceMeters(config,location);
 if(distance>config.radius)return 'Outside the office radius. Move closer to the office and try again.';
 if(distance+location.accuracy>config.radius)return 'GPS uncertainty extends beyond the office radius. Move closer to the pin or get a more precise location.';
 return null;
}
async function assessLocation(user,location){
 if(!requiresLocation(user))return {required:false,allowed:true,message:'WFH account. Office location is not required.'};
 const config=await officeLocation();
 const error=verifyLocation(config,location);
 const result={required:true,allowed:!error,message:error||'Within the office attendance area.'};
 if(validConfig(config)){
   result.radius=config.radius;
   result.settings=config===defaultOffice?'Default office pin':'Admin-saved office pin';
   if(finite(location?.latitude,-90,90)&&finite(location?.longitude,-180,180)&&finite(location?.accuracy,0.01,10000)){
     result.distance=Math.round(distanceMeters(config,location));
     result.accuracy=Math.ceil(location.accuracy);
   }
 }
 return result;
}
async function attendanceLocationError(user,location){
 const verdict=await assessLocation(user,location);
 if(verdict.allowed)return null;
 return verdict.message+(verdict.distance==null?'':' Distance: '+verdict.distance+' m. Accuracy: ±'+verdict.accuracy+' m. Radius: '+verdict.radius+' m.');
}
module.exports={officeLocation,validConfig,requiresLocation,distanceMeters,verifyLocation,attendanceLocationError,assessLocation};
