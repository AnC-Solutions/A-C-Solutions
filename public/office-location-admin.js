(()=>{
 const $=id=>document.getElementById(id),form=$('officeLocationForm');if(!form)return;
 const status=message=>{$('officeLocationStatus').textContent=message;};
 const display=value=>{if(!value){status('Not configured. Save the office coordinates before employees use attendance.');return;}$('officeLatitude').value=value.latitude;$('officeLongitude').value=value.longitude;$('officeRadius').value=value.radius;status('Office location configured.');};
 async function api(method='GET',payload){const r=await fetch('/api/workspace-admin/office-location',{method,credentials:'include',cache:'no-store',headers:{'Content-Type':'application/json','X-Requested-With':'XMLHttpRequest'},...(payload?{body:JSON.stringify(payload)}:{})});const data=await r.json();if(!r.ok)throw Error(data.message||'Location settings unavailable.');return data;}
 api().then(d=>display(d.location)).catch(e=>status(e.message));
 $('officeUseLocation').onclick=()=>{if(!navigator.geolocation)return status('Location unavailable on this device.');status('Finding current location…');navigator.geolocation.getCurrentPosition(p=>{$('officeLatitude').value=p.coords.latitude;$('officeLongitude').value=p.coords.longitude;status('Coordinates loaded. Verify the location, then save. Accuracy: '+Math.round(p.coords.accuracy)+' m.');},()=>status('Could not get location. Enter coordinates manually.'),{enableHighAccuracy:true,maximumAge:0,timeout:15000});};
 form.onsubmit=async e=>{e.preventDefault();try{const d=await api('PUT',{latitude:Number($('officeLatitude').value),longitude:Number($('officeLongitude').value),radius:Number($('officeRadius').value)});display(d.location);}catch(e){status(e.message);}};
})();
