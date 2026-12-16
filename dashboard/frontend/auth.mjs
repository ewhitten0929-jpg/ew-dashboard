const css = `
#ew-auth { position:fixed; inset:0; z-index:99999; display:grid; place-items:center; padding:24px;
  background:#101311; color:#e7eee8; font-family:system-ui,sans-serif; }
#ew-auth * { box-sizing:border-box; }
#ew-auth .auth-card { width:min(100%,420px); border:1px solid #354239; border-radius:22px; padding:28px;
  background:#18201b; box-shadow:0 20px 80px #0008; }
#ew-auth .auth-mark { width:52px;height:52px;border-radius:15px;display:grid;place-items:center;
  background:#2b3b30;color:#d6e7d9;font-size:25px;margin-bottom:22px; }
#ew-auth h1 { font-size:25px; margin:0 0 8px; letter-spacing:-.04em; }
#ew-auth p { color:#a9b5ac; line-height:1.5; margin:0 0 22px; }
#ew-auth label { display:block; font-size:13px; color:#c9d4cc; margin:14px 0 7px; }
#ew-auth input { width:100%; border:1px solid #45564a; border-radius:11px; padding:13px 14px;
  background:#101713;color:#f3f7f3;font:inherit; }
#ew-auth button { width:100%; border:0; border-radius:11px; padding:14px; margin-top:20px;
  background:#c4d9c8;color:#142018;font:600 15px system-ui; cursor:pointer; }
#ew-auth .auth-error { color:#ffaaa5; min-height:20px; font-size:13px; margin-top:12px; }
#ew-auth .auth-foot { font-size:12px; margin-top:18px; color:#819087; }
#ew-logout { margin-left:auto; border:1px solid #45564a; background:transparent; color:inherit;
  border-radius:9px; padding:8px 12px; cursor:pointer; font:inherit; }
`;
function addStyles(){const style=document.createElement("style");style.textContent=css;document.head.append(style);}
function showLogin(){
  addStyles();
  const root=document.createElement("section");root.id="ew-auth";
  root.innerHTML=`<div class="auth-card"><div class="auth-mark" aria-hidden="true">✚</div>
    <h1>EW Dashboard</h1><p>Sign in to your private training dashboard.</p>
    <form id="ew-login"><label for="ew-user">Username</label><input id="ew-user" name="username" autocomplete="username" required maxlength="80">
    <label for="ew-pass">Password</label><input id="ew-pass" name="password" type="password" autocomplete="current-password" required maxlength="256">
    <button type="submit">Sign in</button><div class="auth-error" id="ew-auth-error" role="status"></div></form>
    <div class="auth-foot">Private access · Your training records are protected by your account.</div></div>`;
  document.body.append(root);
  root.querySelector("form").addEventListener("submit",async event=>{
    event.preventDefault();
    const form=event.currentTarget, button=form.querySelector("button"), error=root.querySelector("#ew-auth-error");
    button.disabled=true;button.textContent="Signing in…";error.textContent="";
    try{
      const response=await fetch("/api/auth/login",{method:"POST",credentials:"same-origin",
        headers:{"Content-Type":"application/json"},body:JSON.stringify({
          username:form.elements.username.value,password:form.elements.password.value
        })});
      const data=await response.json();
      if(!response.ok)throw new Error(data.error||"Sign in failed.");
      localStorage.setItem("ew-dashboard-auth-seen","1");
      location.reload();
    }catch(err){error.textContent=err.message;button.disabled=false;button.textContent="Sign in";}
  });
}
async function start(){
  try{
    const response=await fetch("/api/auth/me",{credentials:"same-origin"});
    if(!response.ok){showLogin();return;}
    const data=await response.json();
    localStorage.setItem("ew-dashboard-auth-seen","1");
    await import("./app.mjs");
    const top=document.querySelector(".top-inner");
    if(top){
      const logout=document.createElement("button");logout.id="ew-logout";logout.type="button";logout.textContent="Sign out";
      logout.addEventListener("click",async()=>{
        logout.disabled=true;
        try{await fetch("/api/auth/logout",{method:"POST",credentials:"same-origin"});}finally{location.reload();}
      });
      top.append(logout);
    }
  }catch{
    // A previously signed-in user may open the cached app shell offline.
    // Server APIs remain protected, so no private data can be fetched or saved offline.
    if(localStorage.getItem("ew-dashboard-auth-seen")==="1"){
      await import("./app.mjs");
      const main=document.querySelector("main");
      if(main){
        const note=document.createElement("p");
        note.className="loading";
        note.textContent="Offline mode: saved server records and syncing are unavailable until you reconnect.";
        main.prepend(note);
      }
    }else{
      showLogin();
      const error=document.querySelector("#ew-auth-error");
      if(error)error.textContent="Could not connect. Connect to the internet to sign in for the first time.";
    }
  }
}
start();
