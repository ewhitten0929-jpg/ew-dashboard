const byId=id=>document.getElementById(id);
const dialog=byId("scanner"), lookup=byId("scan-lookup"), review=byId("scan-review");
const camera=byId("scan-camera"), photo=byId("scan-photo"), cameraBox=byId("scan-view");
const video=cameraBox.querySelector("video"), code=lookup.elements.namedItem("barcode");
const basis=review.elements.namedItem("basis"), amount=review.elements.namedItem("amount");
const macros=[["protein","Protein"],["carbs","Carbs"],["fat","Fat"]];
const formatter=new Intl.NumberFormat("en-US",{maximumFractionDigits:2});
const valid=value=>/^(?:\d{8}|\d{12,14})$/.test(value);
let controls, stream, cameraTimer, cameraRun=0, request, match, decoderPromise, photoRun=0, connect, apply, opener;

function decoder(){
  if(window.ZXingBrowser)return Promise.resolve(window.ZXingBrowser);
  return decoderPromise??=new Promise((resolve,reject)=>{
    const script=document.createElement("script");
    script.src=new URL("./vendor/zxing-browser.min.js",import.meta.url);
    script.onload=()=>window.ZXingBrowser?resolve(window.ZXingBrowser):reject(new Error("Decoder missing"));
    script.onerror=()=>{script.remove();reject(new Error("Decoder unavailable"));};
    document.head.append(script);
  }).catch(error=>{decoderPromise=undefined;throw error;});
}
function readBarcode(result){
  const digits=result.getText().trim();
  // Format 15 is UPC-E in the pinned ZXing version. Expand to UPC-A.
  if(result.getBarcodeFormat()!==15||!/^\d{8}$/.test(digits))return digits;
  const [ns,a,b,c,d,e,f,check]=digits;
  if("012".includes(f))return `${ns}${a}${b}${f}0000${c}${d}${e}${check}`;
  if(f==="3")return `${ns}${a}${b}${c}00000${d}${e}${check}`;
  if(f==="4")return `${ns}${a}${b}${c}${d}00000${e}${check}`;
  return `${ns}${a}${b}${c}${d}${e}0000${f}${check}`;
}
function status(message,failed=false){
  const node=byId("scan-status");
  node.textContent=message;node.classList.toggle("error",failed);
}
function clearMatch(){match=undefined;review.hidden=true;}
function stopCamera(){
  cameraRun++;clearTimeout(cameraTimer);
  controls?.stop();controls=undefined;
  stream?.getTracks().forEach(track=>track.stop());stream=undefined;
  video.srcObject=null;cameraBox.hidden=true;
  camera.textContent="Use camera";camera.setAttribute("aria-pressed","false");
}
function selectedBasis(){return match?.modes.find(mode=>mode.id===basis.value);}
function setBasis(){
  const mode=selectedBasis();
  if(!mode)return;
  amount.value=mode.id==="hundred"&&mode.unit?100:1;
  byId("scan-amount-label").textContent=mode.id==="serving"?"Servings eaten":mode.unit?`Amount eaten (${mode.unit})`:"100 g or 100 mL portions eaten";
  showMacros();
}
function macroPortion(){
  const mode=selectedBasis();
  if(!mode||!amount.checkValidity())return null;
  const multiplier=+amount.value/(mode.id==="hundred"&&mode.unit?100:1);
  return Object.fromEntries(macros.map(([name])=>[name,mode.values[name]===null?null:Math.round(mode.values[name]*multiplier*100)/100]));
}
function showMacros(){
  const values=macroPortion(), display=byId("scan-macros");
  display.replaceChildren();
  for(const [key,label] of macros){
    const col=document.createElement("div"),dt=document.createElement("dt"),dd=document.createElement("dd");
    dt.textContent=label;dd.textContent=values?.[key]!=null?`${formatter.format(values[key])} g`:"—";
    col.append(dt,dd);display.append(col);
  }
  const overflow=values&&Object.values(values).some(x=>x!==null&&x>2000);
  review.querySelector('button[type="submit"]').disabled=!values||overflow;
  byId("scan-review-note").textContent=overflow?"This portion is too large to log as one entry. Check the amount.":values&&Object.values(values).includes(null)?"Some values are missing. Fill those in from the package before saving.":"Check these values against the package before logging.";
}
function cancelLookup(){request?.abort();request=undefined;lookup.querySelector("button").disabled=false;}
async function find(raw){
  cancelLookup();stopCamera();photoRun++;clearMatch();
  const digits=raw.trim().replace(/[\s-]/g,"");
  if(!valid(digits)){status("Enter the 8, 12, 13, or 14 digits printed below the barcode.",true);code.focus();return;}
  code.value=digits;
  const url=connect(`/api/barcode/${digits}`);
  if(!url){status("Barcode lookup is unavailable. You can still enter the food manually.",true);return;}
  const controller=new AbortController();request=controller;
  status("Looking up this barcode…");lookup.querySelector("button").disabled=true;
  try{
    const res=await fetch(url,{credentials:"same-origin",signal:controller.signal});
    if(controller.signal.aborted||!dialog.open)return;
    if(!res.ok){
      status(res.status===404?"No food matched this barcode. Check the digits or use the nutrition label to enter it manually.":res.status===429?"Barcode lookup is busy. Try again in a minute or use manual entry.":"Barcode lookup is temporarily unavailable. Try again or enter the label values manually.",true);
      return;
    }
    const product=await res.json();
    if(controller.signal.aborted||!dialog.open)return;
    if(!Array.isArray(product.modes)||!product.modes.length){status(`${product.name||"Product found"}, but no macros are listed. Enter the numbers from the package manually.`,true);return;}
    match=product;
    byId("scan-name").textContent=product.name;byId("scan-brand").textContent=product.brand;
    basis.replaceChildren(...product.modes.map(mode=>new Option(mode.label,mode.id)));
    review.hidden=false;setBasis();
    status("Product found. Adjust the portion before filling the form.");
    amount.focus();
  }catch{
    if(!controller.signal.aborted&&dialog.open)status("Barcode lookup couldn’t connect. Try again or enter the values manually.",true);
  }finally{if(request===controller){request=undefined;lookup.querySelector("button").disabled=false;}}
}

camera.addEventListener("click",async()=>{
  if(camera.getAttribute("aria-pressed")==="true"){stopCamera();status("Camera stopped.");return;}
  photoRun++;cancelLookup();clearMatch();
  camera.setAttribute("aria-pressed","true");camera.textContent="Stop camera";
  const generation=++cameraRun;
  status("Requesting camera access…");
  try{
    if(!navigator.mediaDevices?.getUserMedia)throw new Error("No camera");
    const media=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:"environment"},width:{ideal:1280},height:{ideal:720}}});
    if(generation!==cameraRun||!dialog.open){media.getTracks().forEach(track=>track.stop());return;}
    stream=media;
    const {BrowserMultiFormatOneDReader}=await decoder();
    if(generation!==cameraRun||!dialog.open)return;
    cameraBox.hidden=false;status("Hold the entire barcode inside the frame.");
    cameraTimer=setTimeout(()=>{
      if(generation===cameraRun){stopCamera();status("No barcode read. Try a sharp photo or type the digits instead.",true);}
    },45000);
    const scan=await new BrowserMultiFormatOneDReader().decodeFromStream(stream,video,(result,_error,active)=>{
      if(!result||generation!==cameraRun||!dialog.open)return;
      const value=readBarcode(result);
      if(valid(value)){active.stop();find(value);}
    });
    if(generation===cameraRun&&dialog.open)controls=scan;else scan.stop();
  }catch{
    if(generation===cameraRun&&dialog.open){stopCamera();status("Live camera isn’t available here. Use a barcode photo or type the digits instead.",true);}
  }
});

photo.addEventListener("change",async()=>{
  const file=photo.files?.[0];photo.value="";
  if(!file)return;
  cancelLookup();stopCamera();clearMatch();
  const generation=++photoRun;
  if(file.size>20_000_000){status("Use a photo under 20 MB, or type the barcode number.",true);return;}
  status("Reading the barcode photo…");
  const url=URL.createObjectURL(file);
  try{
    const {BrowserMultiFormatOneDReader}=await decoder();
    const result=await new BrowserMultiFormatOneDReader().decodeFromImageUrl(url);
    if(dialog.open&&generation===photoRun)await find(readBarcode(result));
  }catch{
    if(dialog.open&&generation===photoRun)status("No barcode could be read from that photo. Try a clear, close crop with the whole barcode visible, or type the digits.",true);
  }finally{URL.revokeObjectURL(url);}
});
lookup.addEventListener("submit",e=>{e.preventDefault();find(code.value);});
basis.addEventListener("change",setBasis);
amount.addEventListener("input",showMacros);
review.addEventListener("submit",e=>{
  e.preventDefault();
  const values=macroPortion();
  if(!match||!values||!apply(match.name,values))return;
  opener=null;dialog.close();
  document.querySelector('#food-form [name="name"]')?.focus();
});
byId("scan-close").addEventListener("click",()=>dialog.close());
dialog.addEventListener("close",()=>{stopCamera();photoRun++;cancelLookup();if(opener?.isConnected)opener.focus();});
window.addEventListener("pagehide",stopCamera);

export function openScanner(connectEndpoint,applyProduct,trigger){
  if(dialog.open)return;
  connect=connectEndpoint;apply=applyProduct;opener=trigger;
  lookup.reset();clearMatch();status("");
  dialog.showModal();code.focus();
}
