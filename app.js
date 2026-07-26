import { firebaseApp } from "./firebase-config.js";
import {
  getFirestore, collection, doc, getDoc, getDocs, setDoc,
  addDoc, updateDoc, deleteDoc, query, where, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const db = getFirestore(firebaseApp);

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]; // week starts Sunday
const MONTH_NAMES = ["January","February","March","April","May","June","July","August","September","October","November","December"];

/* ---------------------------------------------------------------- utils */
const pad2 = n => String(n).padStart(2, "0");
const monthKeyOf = (y, m) => `${y}-${pad2(m + 1)}`; // m is 0-indexed
const todayDate = () => new Date();
const todayKey = () => {
  const t = todayDate();
  return `${t.getFullYear()}-${pad2(t.getMonth() + 1)}-${pad2(t.getDate())}`;
};
const daysInMonth = (y, m) => new Date(y, m + 1, 0).getDate();
const monthLabel = key => {
  const [y, m] = key.split("-").map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
};
const shiftMonthKey = (key, delta) => {
  let [y, m] = key.split("-").map(Number);
  m = m - 1 + delta;
  y += Math.floor(m / 12);
  m = ((m % 12) + 12) % 12;
  return monthKeyOf(y, m);
};
const monthHasFullyElapsed = key => {
  const [y, m] = key.split("-").map(Number);
  const lastDay = new Date(y, m, 0); // last day of month (m is 1-indexed here since m from split is calendar month)
  return lastDay < stripTime(todayDate());
};
const monthHasStarted = key => {
  const [y, m] = key.split("-").map(Number);
  const firstDay = new Date(y, m - 1, 1);
  return firstDay <= stripTime(todayDate());
};
const stripTime = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const isPastDateStr = dateStr => dateStr < todayKey();

/* ---------------------------------------------------------------- state */
let currentUser = null; // { number, name, isManager, quota }

/* ---------------------------------------------------------------- dom refs */
const $ = id => document.getElementById(id);
const loginView = $("loginView"), employeeView = $("employeeView"), managerView = $("managerView");
const sessionBox = $("sessionBox"), sessionName = $("sessionName");

/* =====================================================================
   AUTH
   ===================================================================== */
$("loginForm").addEventListener("submit", async e => {
  e.preventDefault();
  const num = $("employeeNumberInput").value.trim();
  if (!num) return;
  await tryLogin(num);
});

$("logoutBtn").addEventListener("click", () => {
  localStorage.removeItem("ll_employee_number");
  currentUser = null;
  location.reload();
});

async function tryLogin(num) {
  $("loginError").hidden = true;
  const snap = await getDoc(doc(db, "employees", num));
  if (!snap.exists()) {
    $("loginError").textContent = "No employee found with that number. Check with your manager.";
    $("loginError").hidden = false;
    return;
  }
  const data = snap.data();
  currentUser = { number: num, name: data.name, isManager: !!data.isManager, quota: Number(data.quota) || 0 };
  localStorage.setItem("ll_employee_number", num);
  boot();
}

async function boot() {
  loginView.hidden = true;
  sessionBox.hidden = false;
  sessionName.textContent = `${currentUser.name} · #${currentUser.number}`;
  if (currentUser.isManager) {
    employeeView.hidden = true;
    managerView.hidden = false;
    await initManagerView();
  } else {
    managerView.hidden = true;
    employeeView.hidden = false;
    await initEmployeeView();
  }
}

(async function autoLogin() {
  const saved = localStorage.getItem("ll_employee_number");
  if (saved) await tryLogin(saved);
})();

/* =====================================================================
   EMPLOYEE VIEW
   ===================================================================== */
let empActiveMonth = null;
let empRequestsByDate = {}; // date -> request doc {id, status, ...}

async function initEmployeeView() {
  const months = [0, 1, 2].map(d => shiftMonthKey(currentMonthKey(), d));
  renderMonthTabs(months);
  await selectEmployeeMonth(months[0]);
  await refreshQuotaStrip();
}

function currentMonthKey() {
  const t = todayDate();
  return monthKeyOf(t.getFullYear(), t.getMonth());
}

function renderMonthTabs(months) {
  const box = $("monthTabs");
  box.innerHTML = "";
  months.forEach(key => {
    const btn = document.createElement("button");
    btn.className = "month-tab" + (key === empActiveMonth ? " active" : "");
    btn.innerHTML = `${monthLabel(key)}`;
    btn.addEventListener("click", () => selectEmployeeMonth(key));
    box.appendChild(btn);
  });
}

async function selectEmployeeMonth(key) {
  empActiveMonth = key;
  renderMonthTabs([0, 1, 2].map(d => shiftMonthKey(currentMonthKey(), d)));

  const monthSnap = await getDoc(doc(db, "months", key));
  const closed = monthSnap.exists() ? !!monthSnap.data().closed : false;

  const q = query(collection(db, "requests"), where("employeeNumber", "==", currentUser.number), where("month", "==", key));
  const snap = await getDocs(q);
  empRequestsByDate = {};
  snap.forEach(d => {
    const data = d.data();
    if (data.status !== "cancelled") empRequestsByDate[data.date] = { id: d.id, ...data };
  });

  $("calendarHeader").textContent = monthLabel(key) + (closed ? "  ·  closed for new requests" : "  ·  open — mark the days you'd like off");
  renderWeekdayRow("weekdayRow");
  renderEmployeeCalendar(key, closed);
}

function renderWeekdayRow(targetId) {
  const row = $(targetId);
  row.innerHTML = WEEKDAYS.map(w => `<span>${w}</span>`).join("");
}

function renderEmployeeCalendar(key, closed) {
  const grid = $("employeeCalendar");
  grid.innerHTML = "";
  const [y, m] = key.split("-").map(Number);
  const first = new Date(y, m - 1, 1).getDay(); // 0=Sun
  const total = daysInMonth(y, m - 1);

  for (let i = 0; i < first; i++) {
    const blank = document.createElement("div");
    blank.className = "day-cell empty";
    grid.appendChild(blank);
  }

  for (let d = 1; d <= total; d++) {
    const dateStr = `${key}-${pad2(d)}`;
    const req = empRequestsByDate[dateStr];
    const cell = document.createElement("div");
    cell.className = "day-cell";
    if (dateStr === todayKey()) cell.classList.add("today");
    if (isPastDateStr(dateStr)) cell.classList.add("past");

    cell.innerHTML = `<div class="num">${d}</div>`;
    if (req) {
      const stamp = document.createElement("div");
      stamp.className = `stamp ${req.status}`;
      stamp.textContent = req.status === "approved" ? "OK" : req.status === "rejected" ? "NO" : "?";
      cell.appendChild(stamp);
    }

    cell.addEventListener("click", () => handleEmployeeDayClick(key, dateStr, closed));
    grid.appendChild(cell);
  }
}

async function handleEmployeeDayClick(monthKey, dateStr, monthClosed) {
  if (isPastDateStr(dateStr)) return;
  const req = empRequestsByDate[dateStr];

  if (!req) {
    if (monthClosed) {
      alert("This month is closed for new requests. You can still cancel existing ones.");
      return;
    }
    await addDoc(collection(db, "requests"), {
      employeeNumber: currentUser.number,
      date: dateStr,
      month: monthKey,
      status: "pending",
      createdAt: serverTimestamp()
    });
  } else if (req.status === "pending") {
    if (!confirm(`Withdraw your request for ${dateStr}?`)) return;
    await updateDoc(doc(db, "requests", req.id), { status: "cancelled" });
  } else if (req.status === "approved") {
    if (monthHasStarted(monthKey)) {
      alert("This day is already approved and the month has started, so it can no longer be cancelled here — talk to your manager.");
      return;
    }
    if (!confirm(`This day was approved. Cancel it anyway?`)) return;
    await updateDoc(doc(db, "requests", req.id), { status: "cancelled" });
  } else if (req.status === "rejected") {
    alert("This request was rejected. You can pick a different day.");
    return;
  }
  await selectEmployeeMonth(monthKey);
  await refreshQuotaStrip();
}

async function refreshQuotaStrip() {
  const q = query(collection(db, "requests"), where("employeeNumber", "==", currentUser.number), where("status", "==", "approved"));
  const snap = await getDocs(q);
  let used = 0, reserved = 0;
  snap.forEach(d => {
    const data = d.data();
    if (monthHasFullyElapsed(data.month)) used++; else reserved++;
  });
  const remaining = currentUser.quota - used - reserved;

  $("quotaStrip").innerHTML = `
    <div class="quota-cell"><div class="label">Annual allowance</div><div class="value">${currentUser.quota}</div></div>
    <div class="quota-cell"><div class="label">Used (past months)</div><div class="value">${used}</div></div>
    <div class="quota-cell"><div class="label">Approved, upcoming</div><div class="value">${reserved}</div></div>
    <div class="quota-cell accent"><div class="label">Remaining</div><div class="value">${remaining}</div></div>
  `;
}

/* =====================================================================
   MANAGER VIEW
   ===================================================================== */
let mgrActiveMonth = null;
let mgrRequestsByDate = {}; // date -> [ {id, employeeNumber, status, ...} ]
let mgrEmployees = {}; // number -> {name, quota, isManager}
let mgrMonthClosed = false;

let mgrMonthStatuses = {}; // key -> closed bool (cache, avoids refetching on every click)

async function initManagerView() {
  await loadRoster();
  mgrActiveMonth = currentMonthKey();
  await loadMonthStatuses();
  renderMonthList();
  await selectManagerMonth(mgrActiveMonth);

  $("addEmployeeBtn").addEventListener("click", () => openEmployeeModal(null));
  $("toggleMonthBtn").addEventListener("click", onToggleMonth);
}

function managerMonthKeys() {
  const keys = [];
  for (let d = -1; d <= 5; d++) keys.push(shiftMonthKey(currentMonthKey(), d));
  return keys;
}

async function loadMonthStatuses() {
  const keys = managerMonthKeys();
  const entries = await Promise.all(keys.map(async key => {
    const snap = await getDoc(doc(db, "months", key));
    return [key, snap.exists() ? !!snap.data().closed : false];
  }));
  mgrMonthStatuses = Object.fromEntries(entries);
}

function renderMonthList() {
  const box = $("monthList");
  box.innerHTML = "";
  managerMonthKeys().forEach(key => {
    const closed = !!mgrMonthStatuses[key];
    const item = document.createElement("button");
    item.className = "month-list-item" + (key === mgrActiveMonth ? " active" : "") + (closed ? " closed" : "");
    item.dataset.month = key;
    item.innerHTML = `<span>${monthLabel(key)}</span><span class="status-dot"></span>`;
    item.addEventListener("click", () => selectManagerMonth(key));
    box.appendChild(item);
  });
}

function setActiveMonthInList(key) {
  document.querySelectorAll("#monthList .month-list-item").forEach(el => {
    el.classList.toggle("active", el.dataset.month === key);
  });
}

async function selectManagerMonth(key) {
  mgrActiveMonth = key;
  setActiveMonthInList(key);

  const monthSnap = await getDoc(doc(db, "months", key));
  mgrMonthClosed = monthSnap.exists() ? !!monthSnap.data().closed : false;
  mgrMonthStatuses[key] = mgrMonthClosed;

  const q = query(collection(db, "requests"), where("month", "==", key));
  const snap = await getDocs(q);
  mgrRequestsByDate = {};
  snap.forEach(d => {
    const data = d.data();
    if (data.status === "cancelled") return;
    if (!mgrRequestsByDate[data.date]) mgrRequestsByDate[data.date] = [];
    mgrRequestsByDate[data.date].push({ id: d.id, ...data });
  });

  $("managerMonthTitle").textContent = monthLabel(key);
  $("managerMonthStatus").textContent = mgrMonthClosed
    ? "Closed — requests are frozen, ready for your review."
    : "Open — employees can still add or withdraw requests.";
  $("toggleMonthBtn").textContent = mgrMonthClosed ? "Reopen month" : "Close month";

  renderWeekdayRow("managerWeekdayRow");
  renderManagerCalendar(key);
  $("dayDetail").hidden = true;
}

function renderManagerCalendar(key) {
  const grid = $("managerCalendar");
  grid.innerHTML = "";
  const [y, m] = key.split("-").map(Number);
  const first = new Date(y, m - 1, 1).getDay();
  const total = daysInMonth(y, m - 1);

  for (let i = 0; i < first; i++) {
    const blank = document.createElement("div");
    blank.className = "day-cell empty";
    grid.appendChild(blank);
  }

  for (let d = 1; d <= total; d++) {
    const dateStr = `${key}-${pad2(d)}`;
    const reqs = mgrRequestsByDate[dateStr] || [];
    const cell = document.createElement("div");
    cell.className = "day-cell";
    if (dateStr === todayKey()) cell.classList.add("today");

    if (reqs.some(r => r.status === "pending")) cell.classList.add("has-pending");
    else if (reqs.some(r => r.status === "approved")) cell.classList.add("has-approved");
    else if (reqs.length && reqs.every(r => r.status === "rejected")) cell.classList.add("has-rejected");

    cell.innerHTML = `<div class="num">${d}</div>`;
    if (reqs.length) {
      const badge = document.createElement("div");
      badge.className = "day-count";
      badge.textContent = reqs.length;
      cell.appendChild(badge);
    }
    cell.addEventListener("click", () => showDayDetail(dateStr));
    grid.appendChild(cell);
  }
}

async function showDayDetail(dateStr) {
  const reqs = mgrRequestsByDate[dateStr] || [];
  const panel = $("dayDetail");
  if (!reqs.length) {
    panel.hidden = true;
    return;
  }
  panel.hidden = false;

  const rows = await Promise.all(reqs.map(async r => {
    const emp = mgrEmployees[r.employeeNumber] || { name: "Unknown", quota: 0 };
    const remaining = await employeeRemaining(r.employeeNumber, emp.quota);
    const actions = mgrMonthClosed
      ? (r.status === "pending"
          ? `<div class="request-actions">
               <button class="btn-approve" data-act="approve" data-id="${r.id}">Approve</button>
               <button class="btn-reject" data-act="reject" data-id="${r.id}">Reject</button>
             </div>`
          : `<div class="request-actions">
               <button class="btn-undo" data-act="undo" data-id="${r.id}">Set back to pending</button>
             </div>`)
      : `<span class="subtle">Close the month to review</span>`;

    return `
      <div class="request-row">
        <div class="who">${emp.name} <span class="num">#${r.employeeNumber} · ${remaining} day(s) left</span></div>
        <span class="chip ${r.status}">${r.status}</span>
        ${actions}
      </div>`;
  }));

  panel.innerHTML = `<h3>${dateStr} &middot; ${reqs.length} request(s)</h3>${rows.join("")}`;

  panel.querySelectorAll("button[data-act]").forEach(btn => {
    btn.addEventListener("click", () => handleReviewAction(btn.dataset.act, btn.dataset.id, dateStr));
  });
}

async function employeeRemaining(number, quota) {
  const q = query(collection(db, "requests"), where("employeeNumber", "==", number), where("status", "==", "approved"));
  const snap = await getDocs(q);
  let used = 0, reserved = 0;
  snap.forEach(d => {
    const data = d.data();
    if (monthHasFullyElapsed(data.month)) used++; else reserved++;
  });
  return quota - used - reserved;
}

async function handleReviewAction(action, reqId, dateStr) {
  if (action === "approve") {
    const reqs = mgrRequestsByDate[dateStr] || [];
    const target = reqs.find(r => r.id === reqId);
    const emp = target ? mgrEmployees[target.employeeNumber] : null;
    if (target && emp) {
      const remaining = await employeeRemaining(target.employeeNumber, Number(emp.quota) || 0);
      if (remaining <= 0) {
        alert(`Can't approve — ${emp.name} has no remaining days left (currently ${remaining}).`);
        return;
      }
    }
  }
  const statusMap = { approve: "approved", reject: "rejected", undo: "pending" };
  await updateDoc(doc(db, "requests", reqId), { status: statusMap[action] });
  await selectManagerMonth(mgrActiveMonth);
  await showDayDetail(dateStr);
}

async function onToggleMonth() {
  const next = !mgrMonthClosed;
  if (!next && !confirm("Reopen this month? Employees will be able to add and withdraw requests again.")) return;
  if (next && !confirm("Close this month? Employees will no longer be able to add new requests.")) return;
  await setDoc(doc(db, "months", mgrActiveMonth), { closed: next }, { merge: true });
  mgrMonthStatuses[mgrActiveMonth] = next;
  renderMonthList();
  await selectManagerMonth(mgrActiveMonth);
}

/* ---------------------------------------------------------------- roster */
async function loadRoster() {
  const snap = await getDocs(collection(db, "employees"));
  mgrEmployees = {};
  const box = $("rosterList");
  box.innerHTML = "";
  const rows = [];
  snap.forEach(d => { mgrEmployees[d.id] = d.data(); rows.push({ id: d.id, ...d.data() }); });
  rows.sort((a, b) => a.name.localeCompare(b.name));
  rows.forEach(r => {
    const row = document.createElement("div");
    row.className = "roster-row";
    row.innerHTML = `<span class="rname">${r.name}${r.isManager ? " &#9733;" : ""}</span><span class="rquota">#${r.id} · ${r.quota}d</span>`;
    row.addEventListener("click", () => openEmployeeModal(r.id));
    box.appendChild(row);
  });
}

function openEmployeeModal(existingId) {
  const overlay = $("modalOverlay"), card = $("modalCard");
  const existing = existingId ? mgrEmployees[existingId] : null;
  card.innerHTML = `
    <h3>${existing ? "Edit employee" : "Add employee"}</h3>
    <label>Employee number (used to sign in)</label>
    <input id="mEmpNumber" value="${existingId || ""}" ${existing ? "disabled" : ""} />
    <label>Name</label>
    <input id="mEmpName" value="${existing ? existing.name : ""}" />
    <label>Annual leave allowance (days)</label>
    <input id="mEmpQuota" type="number" min="0" value="${existing ? existing.quota : ""}" />
    <label><input type="checkbox" id="mEmpManager" ${existing && existing.isManager ? "checked" : ""} style="width:auto;margin-right:6px;" /> Manager access</label>
    <div class="modal-actions">
      ${existing ? '<button class="btn-ghost" id="mDelete" style="border-color:#9c4438;color:#9c4438;">Delete</button>' : ""}
      <button class="btn-secondary" id="mCancel">Cancel</button>
      <button class="btn-primary" id="mSave">Save</button>
    </div>
  `;
  overlay.hidden = false;

  $("mCancel").addEventListener("click", () => overlay.hidden = true);
  $("mSave").addEventListener("click", async () => {
    const number = $("mEmpNumber").value.trim();
    const name = $("mEmpName").value.trim();
    const quota = Number($("mEmpQuota").value) || 0;
    const isManager = $("mEmpManager").checked;
    if (!number || !name) { alert("Employee number and name are required."); return; }
    await setDoc(doc(db, "employees", number), { name, quota, isManager });
    overlay.hidden = true;
    await loadRoster();
  });
  if (existing) {
    $("mDelete").addEventListener("click", async () => {
      if (!confirm(`Remove ${existing.name} (#${existingId})? Their past requests stay on record.`)) return;
      await deleteDoc(doc(db, "employees", existingId));
      overlay.hidden = true;
      await loadRoster();
    });
  }
}
