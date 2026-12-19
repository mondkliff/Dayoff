/* global supabase */
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const cfg = window.APP_CONFIG || {};
const configured = cfg.SUPABASE_URL && !cfg.SUPABASE_URL.includes("YOUR-") && cfg.SUPABASE_ANON_KEY && !cfg.SUPABASE_ANON_KEY.includes("YOUR_");
const db = configured ? supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY) : null;
let user = null, profile = null, requests = [], employees = [], isSignup = false, lang = "he", activePage = "dashboard";
const words = {
 he:{dashboard:"לוח בקרה",requests:"בקשות יציאה",employees:"עובדים",login:"כניסה למערכת",signup:"יצירת חשבון",enter:"כניסה",register:"הרשמה",logout:"התנתקות",pending:"ממתינות",approved:"אושרו",rejected:"נדחו",date:"תאריך",employee:"עובד",status:"סטטוס",note:"הערה",approve:"אישור",reject:"דחייה",remaining:"יתרה",used:"נוצלו",quota:"מכסה שנתית",all:"כל הבקשות",new:"בקשה חדשה",search:"חיפוש לפי שם עובד...",empty:"אין בקשות להצגה",admin:"אחמ״ש",staff:"עובד"},
 ru:{dashboard:"Панель управления",requests:"Заявки на выходные",employees:"Сотрудники",login:"Вход в систему",signup:"Создать аккаунт",enter:"Войти",register:"Регистрация",logout:"Выйти",pending:"Ожидают",approved:"Одобрено",rejected:"Отклонено",date:"Дата",employee:"Сотрудник",status:"Статус",note:"Примечание",approve:"Одобрить",reject:"Отклонить",remaining:"Осталось",used:"Использовано",quota:"Годовая квота",all:"Все заявки",new:"Новая заявка",search:"Поиск по сотруднику...",empty:"Заявок пока нет",admin:"Руководитель",staff:"Сотрудник"}
};
const t=(k)=>words[lang][k]||k;
const escapeHtml=(s="")=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const dateText=(d)=>new Date(d+"T12:00:00").toLocaleDateString(lang==="he"?"he-IL":"ru-RU",{day:"numeric",month:"short",year:"numeric"});
const toast=(s)=>{const el=$("#toast");el.textContent=s;el.classList.add("show");setTimeout(()=>el.classList.remove("show"),2600)};
const setMessage=(el,msg,error=false)=>{el.textContent=msg;el.classList.toggle("error",error)};
function today(){return new Date().toISOString().slice(0,10)}
function remainingFor(p, list){const used=list.filter(r=>r.employee_id===p.id&&r.status==="approved"&&r.leave_date<today()&&r.leave_date.startsWith(String(new Date().getFullYear()))).length;return {used,remaining:Math.max(0,p.annual_quota-used)}}
function statusTag(s){return `<span class="status ${s}">${t(s)}</span>`}
function initials(s){return (s||"?").trim().slice(0,1).toUpperCase()}
function showLogin(){ $("#loginView").hidden=false;$("#appView").hidden=true;$("#logoutBtn").hidden=true;$("#sideName").textContent="אורח";$("#sideRole").textContent="לא מחובר";$("#avatarLetter").textContent="?"}
function showApp(){ $("#loginView").hidden=true;$("#appView").hidden=false;$("#logoutBtn").hidden=false;$("#sideName").textContent=profile.full_name;$("#sideRole").textContent=profile.role==="admin"?t("admin"):t("staff");$("#avatarLetter").textContent=initials(profile.full_name);$$(".admin-only").forEach(x=>x.hidden=profile.role!=="admin");}
async function loadData(){
 const [pr, rq]=await Promise.all([
  db.from("profiles").select("*").order("full_name"),
  db.from("leave_requests").select("*").order("leave_date",{ascending:false})
 ]);
 if(pr.error)throw pr.error;if(rq.error)throw rq.error;
 employees=pr.data;requests=rq.data;
}
function goto(page){activePage=page;["dashboard","requests","employees"].forEach(p=>$("#"+p+"Page").hidden=p!==page);$$(".nav-item").forEach(b=>b.classList.toggle("active",b.dataset.page===page));$("#pageTitle").textContent=t(page);if(page==="requests")renderRequests();if(page==="employees")renderEmployees();window.scrollTo({top:0,behavior:"smooth"})}
function renderDashboard(){
 const admin=profile.role==="admin", mine=requests.filter(r=>r.employee_id===user.id);
 const visible=admin?requests:mine, pending=visible.filter(r=>r.status==="pending").length, approved=visible.filter(r=>r.status==="approved").length;
 const bal=remainingFor(profile,requests);
 $("#welcomeTitle").textContent=(lang==="he"?"שלום, ":"Привет, ")+profile.full_name+"!";
 $("#welcomeSubtitle").textContent=admin?"סקירה כללית של בקשות העובדים.":"כאן אפשר לעקוב אחר בקשות היציאה והיתרה שלך.";
 $("#newRequestBtn").textContent="＋ "+t("new");
 $("#stats").innerHTML=admin?[
  ["בקשות ממתינות",pending,"ממתינות לבדיקה","◷"],["אושרו",approved,"בקשות שאושרו","✓"],["עובדים פעילים",employees.length,"במערכת","♙"]
 ].map(statHtml).join(""):[
  [t("remaining"),bal.remaining,"מתוך "+profile.annual_quota+" ימים","◷"],[t("used"),bal.used,"ימים שעברו ואושרו","✓"],[t("pending"),pending,"ממתינות לאישור","…"]
 ].map(statHtml).join("");
 $("#recentTitle").textContent=admin?"בקשות אחרונות":"הבקשות שלי";$("#recentSub").textContent="מעקב אחר בקשות יציאה";
 $("#recentRequests").innerHTML=renderRequestRows(visible.slice(0,5),admin);
 $("#balanceTitle").textContent=t("remaining");$("#balanceSub").textContent="לשנת "+new Date().getFullYear();
 const quota=admin?null:bal;
 $("#balanceCard").innerHTML=admin?`<div class="balance-number">${pending}<small> ${t("pending")}</small></div><p class="muted">יש לבדוק את הבקשות הממתינות.</p>`:
 `<div class="balance-number">${quota.remaining}<small> / ${profile.annual_quota} ימים</small></div><div class="progress"><span style="width:${profile.annual_quota?Math.min(100,quota.used/profile.annual_quota*100):0}%"></span></div><div class="balance-legend"><span>${t("used")}: ${quota.used}</span><span>${t("remaining")}: ${quota.remaining}</span></div><div class="balance-details"><span>${t("quota")}</span><b>${profile.annual_quota}</b></div>`;
}
function statHtml([label,num,foot,icon]){return `<div class="stat"><div class="stat-top"><span>${label}</span><span class="stat-icon">${icon}</span></div><div class="stat-number">${num}</div><div class="stat-foot">${foot}</div></div>`}
function renderRequestRows(list,admin){
 if(!list.length)return `<div class="empty">${t("empty")}</div>`;
 return list.map(r=>{const p=employees.find(x=>x.id===r.employee_id)||{full_name:"—"};return `<div class="request-row"><div class="person"><span class="avatar">${escapeHtml(initials(p.full_name))}</span>${escapeHtml(p.full_name)}</div><div class="date-cell">${dateText(r.leave_date)}</div><div>${statusTag(r.status)}</div>${admin&&r.status==="pending"?`<div class="actions"><button class="small-btn approve" data-review="approved" data-id="${r.id}">✓</button><button class="small-btn reject" data-review="rejected" data-id="${r.id}">✕</button></div>`:`<div class="date-cell">${escapeHtml(r.note||"")}</div>`}</div>`}).join("");
}
function renderRequests(){
 const admin=profile.role==="admin", q=$("#searchRequests").value.toLowerCase(), st=$("#statusFilter").value;
 let list=(admin?requests:requests.filter(r=>r.employee_id===user.id)).filter(r=>{const p=employees.find(x=>x.id===r.employee_id);return (!q||(p?.full_name||"").toLowerCase().includes(q))&&(st==="all"||r.status===st)});
 $("#allRequests").innerHTML=admin?`<div class="table-wrap"><table><thead><tr><th>${t("employee")}</th><th>${t("date")}</th><th>${t("status")}</th><th>${t("note")}</th><th>פעולות</th></tr></thead><tbody>${list.map(r=>{let p=employees.find(x=>x.id===r.employee_id)||{};return `<tr><td>${escapeHtml(p.full_name||"—")}</td><td>${dateText(r.leave_date)}</td><td>${statusTag(r.status)}</td><td>${escapeHtml(r.note||"—")}</td><td>${r.status==="pending"?`<div class="actions"><button class="small-btn approve" data-review="approved" data-id="${r.id}">${t("approve")}</button><button class="small-btn reject" data-review="rejected" data-id="${r.id}">${t("reject")}</button></div>`:"—"}</td></tr>`}).join("")||`<tr><td colspan="5" class="empty">${t("empty")}</td></tr>`}</tbody></table></div>`:
 `<div class="table-wrap"><table><thead><tr><th>${t("date")}</th><th>${t("status")}</th><th>${t("note")}</th></tr></thead><tbody>${list.map(r=>`<tr><td>${dateText(r.leave_date)}</td><td>${statusTag(r.status)}</td><td>${escapeHtml(r.note||"—")}</td></tr>`).join("")||`<tr><td colspan="3" class="empty">${t("empty")}</td></tr>`}</tbody></table></div>`;
}
function renderEmployees(){
 $("#employeesTable").innerHTML=`<div class="table-wrap"><table><thead><tr><th>שם העובד</th><th>דוא״ל / מזהה</th><th>${t("quota")}</th><th>${t("used")}</th><th>${t("remaining")}</th><th>תפקיד</th></tr></thead><tbody>${employees.map(p=>{const b=remainingFor(p,requests);return `<tr><td><b>${escapeHtml(p.full_name)}</b></td><td><small>${p.id.slice(0,8)}…</small></td><td><input class="quota-input" type="number" min="0" max="365" value="${p.annual_quota}" data-quota="${p.id}"></td><td>${b.used}</td><td><b>${b.remaining}</b></td><td>${p.role==="admin"?"אחמ״ש":"עובד"}</td></tr>`}).join("")}</tbody></table></div>`;
}
function openRequest(){ $("#requestPanel").hidden=false;$("#requestDate").min=today();$("#requestDate").value="";$("#requestNote").value="";$("#requestMessage").textContent="";const admin=profile.role==="admin";$("#employeeSelectWrap").hidden=!admin;$("#employeeSelect").innerHTML=employees.filter(p=>p.role!=="admin").map(p=>`<option value="${p.id}">${escapeHtml(p.full_name)}</option>`).join("");$("#requestPanel").scrollIntoView({behavior:"smooth",block:"center"})}
async function refresh(){await loadData();showApp();renderDashboard();if(activePage!=="dashboard")goto(activePage)}
async function review(id,status){
 const req=requests.find(r=>r.id===id);
 if(status==="approved"&&req){
  const year=req.leave_date.slice(0,4);
  const already=requests.filter(r=>r.employee_id===req.employee_id&&r.status==="approved"&&r.leave_date.startsWith(year)).length;
  const p=employees.find(x=>x.id===req.employee_id);
  if(p&&already>=p.annual_quota){toast("אין לעובד יתרת מכסה מספקת לשנה זו");return}
 }
 const {error}=await db.from("leave_requests").update({status,reviewed_by:user.id,reviewed_at:new Date().toISOString()}).eq("id",id);
 if(error)return toast(error.message);
 await refresh();toast(status==="approved"?"הבקשה אושרה":"הבקשה נדחתה")
}
document.addEventListener("click",async e=>{
 const nav=e.target.closest("[data-page]");if(nav)goto(nav.dataset.page);
 const go=e.target.closest("[data-goto]");if(go)goto(go.dataset.goto);
 const rv=e.target.closest("[data-review]");if(rv)review(rv.dataset.id,rv.dataset.review);
});
$("#authForm").addEventListener("submit",async e=>{e.preventDefault();if(!db)return setMessage($("#authMessage"),"יש להגדיר תחילה את Supabase בקובץ config.js.",true);const email=$("#email").value,password=$("#password").value;const res=isSignup?await db.auth.signUp({email,password,options:{data:{full_name:email.split("@")[0]}}}):await db.auth.signInWithPassword({email,password});if(res.error)return setMessage($("#authMessage"),res.error.message,true);if(isSignup){setMessage($("#authMessage"),"החשבון נוצר. אם נדרשת הפעלת דוא״ל, אשרו את ההודעה ואז התחברו.");}else await boot()});
$("#toggleAuth").onclick=()=>{isSignup=!isSignup;$("#loginHeading").textContent=isSignup?t("signup"):t("login");$("#authSubmit").textContent=isSignup?t("register"):t("enter");$("#toggleAuth").textContent=isSignup?"כבר יש לך חשבון? כניסה":"אין לך חשבון? הרשמה";};
$("#logoutBtn").onclick=async()=>{await db.auth.signOut();user=null;profile=null;showLogin()};
$("#newRequestBtn").onclick=openRequest;$("#requestsNewBtn").onclick=()=>{goto("dashboard");openRequest()};$("#closeRequest").onclick=()=>$("#requestPanel").hidden=true;
$("#requestForm").addEventListener("submit",async e=>{e.preventDefault();const employeeId=profile.role==="admin"?$("#employeeSelect").value:user.id;const {error}=await db.from("leave_requests").insert({employee_id:employeeId,leave_date:$("#requestDate").value,note:$("#requestNote").value.trim()});if(error)return setMessage($("#requestMessage"),error.code==="23505"?"כבר קיימת בקשה לתאריך הזה.":error.message,true);setMessage($("#requestMessage"),"הבקשה נשלחה בהצלחה.");await refresh();$("#requestPanel").hidden=true;toast("הבקשה נשלחה")});
$("#searchRequests").addEventListener("input",renderRequests);$("#statusFilter").addEventListener("change",renderRequests);
$("#employeesTable").addEventListener("change",async e=>{const id=e.target.dataset.quota;if(!id)return;const val=Math.max(0,Math.min(365,Number(e.target.value)||0));const {error}=await db.rpc("admin_update_quota",{target_id:id,new_quota:val});if(error)toast(error.message);else{await refresh();goto("employees");toast("המכסה עודכנה")}});
$("#langBtn").onclick=()=>{lang=lang==="he"?"ru":"he";document.documentElement.lang=lang;document.documentElement.dir=lang==="he"?"rtl":"ltr";$("#langBtn").textContent=lang==="he"?"RU":"עב";if(user){renderDashboard();goto(activePage)}else{$("#loginHeading").textContent=t(isSignup?"signup":"login");$("#authSubmit").textContent=t(isSignup?"register":"enter")}};
async function boot(){
 if(!db){showLogin();setMessage($("#authMessage"),"לפני שימוש: העתיקו config.js.example ל-config.js והגדירו פרטי Supabase.",true);return}
 const {data:{session}}=await db.auth.getSession();if(!session){showLogin();return}
 user=session.user;const {data,error}=await db.from("profiles").select("*").eq("id",user.id).single();if(error){showLogin();setMessage($("#authMessage"),"לא נמצא פרופיל משתמש. פנו למנהל המערכת.",true);return}profile=data;await refresh();
}
$("#todayLabel").textContent=new Date().toLocaleDateString("he-IL",{weekday:"long",day:"numeric",month:"long",year:"numeric"});
boot().catch(e=>{showLogin();setMessage($("#authMessage"),e.message,true)});
