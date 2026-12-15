import { initializeApp, deleteApp } from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-app.js';
import {
  getAuth, setPersistence, browserLocalPersistence, signInWithEmailAndPassword,
  signOut, onAuthStateChanged, sendPasswordResetEmail, createUserWithEmailAndPassword
} from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js';
import {
  getFirestore, collection, doc, getDoc, getDocs, setDoc, addDoc, updateDoc,
  query, where, onSnapshot, runTransaction, serverTimestamp, Timestamp, writeBatch
} from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js';
import {
  initRegulatoryContext, attachRegulatoryListeners, renderRegulatory, openStockReceiptForm,
  applyFefoToApproval, restoreSaleBatches, batchText, expiryText,
  validateCustomerLicense
} from './regulatory.js?v=20261215-qa-authorized-release-v2';

const C = window.NATUREGEN_FIREBASE_CONFIG || {};
const COMPANY_NAME = 'Nature Gen Distributaion';
const COMPANY_SHORT_NAME = 'Nature Gen';
const FRESH_RESET_VERSION = '2026-11-05-fresh-start-v1';
const configured = Boolean(
  C.apiKey && C.projectId && C.appId &&
  !String(C.apiKey).includes('PASTE_') && !String(C.projectId).includes('PASTE_') && !String(C.appId).includes('PASTE_')
);

const app = configured ? initializeApp(C) : null;
const auth = configured ? getAuth(app) : null;
const db = configured ? getFirestore(app) : null;
if (auth) setPersistence(auth, browserLocalPersistence).catch(console.error);

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (v='') => String(v ?? '').replace(/[&<>'"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
const fmt = (n) => new Intl.NumberFormat('en-PK', { maximumFractionDigits: 2 }).format(Number(n || 0));
const money = (n) => `Rs. ${fmt(n)}`;
const todayISO = () => new Date().toISOString().slice(0,10);
const monthStart = () => new Date(new Date().getFullYear(), new Date().getMonth(), 1);
const asDate = (v) => {
  if (!v) return null;
  if (v?.toDate) return v.toDate();
  if (v instanceof Date) return v;
  const d = new Date(v); return Number.isNaN(d.getTime()) ? null : d;
};
const date = (v) => asDate(v)?.toLocaleDateString('en-PK') || '';
const dt = (v) => asDate(v)?.toLocaleString('en-PK') || '';
const tsFromInput = (v) => Timestamp.fromDate(new Date(`${v}T12:00:00`));
const sortDesc = (rows, field) => [...rows].sort((a,b)=>(asDate(b[field])?.getTime()||0)-(asDate(a[field])?.getTime()||0));
const sortAscText = (rows, field) => [...rows].sort((a,b)=>String(a[field]||'').localeCompare(String(b[field]||'')));

const state = {
  user:null, me:null, page:'dashboard',
  products:[], customers:[], users:[], sales:[], payments:[], expenses:[], samples:[], movements:[], ledgerEntries:[], auditTrail:[], accounts:[], backups:[], backupPolicy:null, settings:null,
  regSuppliers:[], regGrns:[], regBatches:[], regTemperatureLogs:[], regReturns:[], regRecalls:[], regComplaints:[], regControlled:[], regInspections:[], regCapa:[], regCalibrations:[], regDocuments:[], regProfile:null,
  unsubs:[], liveReady:false
};

function toast(msg, error=false){
  const el=$('#toast'); el.textContent=msg; el.className=`toast show${error?' error':''}`;
  clearTimeout(el._t); el._t=setTimeout(()=>el.className='toast',3400);
}
function showModal(title, html){ $('#modalTitle').textContent=title; $('#modalBody').innerHTML=html; $('#modal').classList.remove('hidden'); $('#modal').setAttribute('aria-hidden','false'); }
function closeModal(){ $('#modal').classList.add('hidden'); $('#modal').setAttribute('aria-hidden','true'); }
function role(){ return state.me?.role || ''; }
function can(...roles){ return roles.includes(role()); }
function profileName(id){ return state.users.find(x=>x.id===id)?.fullName || '—'; }
function customerName(id){ return state.customers.find(x=>x.id===id)?.shopName || '—'; }
function productName(id){ return state.products.find(x=>x.id===id)?.name || '—'; }
function setSync(text){ $('#syncStatus').textContent=text; }
function badgeStatus(s){ const cls=s==='paid'?'ok':s==='partial'?'warn':'danger'; return `<span class="badge ${cls}">${esc(s||'unpaid')}</span>`; }
function invoiceStatus(s){ return s?.status || 'approved'; }
function statusBadge(s){ const v=invoiceStatus(s); return `<span class="badge status-${esc(v)}">${esc(v.replaceAll('_',' '))}</span>`; }
function activeProducts(){ return state.products.filter(p=>p.active!==false); }
function isOperationallyHiddenSale(s){ return s?.operationalHidden===true || invoiceStatus(s)==='purged_duplicate'; }
function accessibleSales(){ return state.sales.filter(s=>!isOperationallyHiddenSale(s)); }
function approvedSales(){ return accessibleSales().filter(s=>invoiceStatus(s)==='approved'); }
function calcStatus(total, paid){ return Number(paid||0) >= Number(total||0)-0.001 ? 'paid' : Number(paid||0)>0 ? 'partial' : 'unpaid'; }
function isManagement(){ return can('admin','marketing_director','erp_manager'); }
function canApproveInvoice(){ return can('marketing_director','admin'); }
function canControlInvoice(){ return can('admin'); }
function canDeactivateCustomer(){ return can('admin','marketing_director','erp_manager'); }
function canEditOperational(){ return can('admin','marketing_director','erp_manager'); }
function canReverseFinancial(){ return can('admin','erp_manager','marketing_director'); }
function canAuthorizeComplimentary(){ return can('marketing_director'); }
function canManageCustomers(){ return can('admin','marketing_director','erp_manager'); }
function canManageExpenses(){ return can('admin','marketing_director','erp_manager'); }
function canCreateSalesman(){ return can('admin','marketing_director','erp_manager'); }
function canManagementCreate(){ return can('admin','marketing_director','erp_manager'); }
function canManageBackups(){ return can('admin','erp_manager'); }
function canManageSamples(){ return can('admin','marketing_director','erp_manager','inventory'); }
function canViewSamples(){ return canManageSamples() || can('salesman'); }
function customerOutstanding(customerId){
  return approvedSales().filter(s=>s.customerId===customerId && invoiceStatus(s)!=='cancelled')
    .reduce((a,s)=>a+Math.max(0,Number(s.total||0)-Number(s.paidAmount||0)),0);
}
function dueDateFor(customer,saleDateValue){
  const d=asDate(saleDateValue)||new Date(); d.setDate(d.getDate()+Number(customer?.creditDays||0)); return Timestamp.fromDate(d);
}
function auditSet(tx, action, entityType, entityId, details={}){
  const ref=doc(collection(db,'auditTrail')), now=Timestamp.now();
  tx.set(ref,{action,entityType,entityId,actorId:state.user.uid,actorName:state.me?.fullName||state.user.email||'',actorRole:role(),details,createdAt:now});
}
async function writeAudit(action,entityType,entityId,details={}){
  await addDoc(collection(db,'auditTrail'),{action,entityType,entityId,actorId:state.user.uid,actorName:state.me?.fullName||state.user.email||'',actorRole:role(),details,createdAt:serverTimestamp()});
}
function normalizeKey(v=''){ return String(v).trim().toLowerCase().replace(/\s+/g,' '); }
function idxId(prefix,v=''){ return `${prefix}:${encodeURIComponent(normalizeKey(v))}`; }
function ledgerEntry(tx,data){
  const ref=doc(collection(db,'ledgerEntries'));
  tx.set(ref,{...data,documentId:data.documentId||ref.id,createdAt:Timestamp.now(),createdBy:state.user.uid});
  return ref;
}
function ledgerRowsForCustomer(customerId){
  const hiddenSales=state.sales.filter(isOperationallyHiddenSale), hiddenIds=new Set(hiddenSales.map(s=>s.id)), hiddenNos=new Set(hiddenSales.map(s=>String(s.invoiceNo||'')).filter(Boolean));
  const stored=state.ledgerEntries.filter(e=>e.customerId===customerId && e.hiddenOperational!==true && !hiddenIds.has(e.sourceId) && !hiddenIds.has(e.documentId) && !hiddenNos.has(String(e.invoiceNo||'')));
  const saleLedgerIds=new Set(stored.filter(e=>e.sourceType==='sale'&&['credit_sale','cash_sale'].includes(e.entryType)).map(e=>e.sourceId));
  const paymentLedgerSaleNos=new Set(stored.filter(e=>e.entryType==='payment_received').map(e=>String(e.invoiceNo||'')).filter(Boolean));
  const extra=[];
  const cust=state.customers.find(c=>c.id===customerId);
  if(Number(cust?.openingBalance||0)!==0 && !stored.some(e=>e.entryType==='opening_balance')){
    const ob=Number(cust.openingBalance||0); extra.push({id:'legacy-opening',customerId,entryType:'opening_balance',documentNo:'OPENING',transactionDate:cust.createdAt||Timestamp.fromDate(new Date(0)),debit:ob>0?ob:0,credit:ob<0?-ob:0,notes:'Opening balance'});
  }
  state.sales.filter(s=>s.customerId===customerId && invoiceStatus(s)==='approved').forEach(s=>{
    if(!saleLedgerIds.has(s.id)){
      extra.push({id:`legacy-sale-${s.id}`,customerId,entryType:'credit_sale',sourceType:'sale',sourceId:s.id,documentType:'invoice',documentId:s.id,documentNo:s.invoiceNo,invoiceNo:s.invoiceNo,transactionDate:s.saleDate,debit:Number(s.total||0),credit:0,paidUnits:(s.items||[]).reduce((a,i)=>a+Number(i.paidQty||0),0),complimentaryUnits:(s.items||[]).reduce((a,i)=>a+Number(i.freeQty||0),0),totalDeliveredUnits:(s.items||[]).reduce((a,i)=>a+Number(i.issuedQty||0),0),paymentStatus:s.paymentStatus,dueDate:s.dueDate||dueDateFor(cust,s.saleDate),notes:'Approved invoice'});
      if(Number(s.paidAmount||0)>0 && !paymentLedgerSaleNos.has(String(s.invoiceNo||''))) extra.push({id:`legacy-pay-${s.id}`,customerId,entryType:'payment_received',sourceType:'legacy_payment',sourceId:s.id,documentType:'receipt',documentId:s.id,documentNo:`${s.invoiceNo}-PAY`,invoiceNo:s.invoiceNo,transactionDate:s.saleDate,debit:0,credit:Number(s.paidAmount||0),notes:'Legacy recorded payment'});
    }
  });
  return [...stored,...extra].sort((a,b)=>(asDate(a.transactionDate)?.getTime()||0)-(asDate(b.transactionDate)?.getTime()||0));
}
function readSmallAttachment(file){
  if(!file) return Promise.resolve(null);
  if(file.size>500000) return Promise.reject(new Error('Attachment must be 500 KB or smaller.'));
  return new Promise((resolve,reject)=>{ const r=new FileReader(); r.onload=()=>resolve({name:file.name,type:file.type||'application/octet-stream',dataUrl:r.result}); r.onerror=()=>reject(r.error||new Error('Attachment could not be read.')); r.readAsDataURL(file); });
}

const navByRole = {
  admin:[['dashboard','Dashboard','⌂'],['sales','Sales & Invoices','🧾'],['customers','Customers','◫'],['ledger','Customer Ledger','▤'],['inventory','Inventory','▣'],['samples','Samples','◈'],['regulatory','Drug Inspector / GDP','⚕'],['recovery','Recovery','₨'],['expenses','Expenses','−'],['reports','Reports','▥'],['users','Users & Roles','♙'],['backup','Backup Center','⇩'],['audit','Audit Trail','☷'],['settings','Settings','⚙']],
  marketing_director:[['dashboard','Dashboard','⌂'],['sales','Sales & Invoice Approval','🧾'],['customers','Customers','◫'],['ledger','Customer Ledger','▤'],['inventory','Inventory','▣'],['samples','Samples','◈'],['regulatory','Drug Inspector / GDP','⚕'],['recovery','Recovery','₨'],['expenses','Expenses','−'],['reports','Reports','▥'],['users','Salesmen','♙']],
  erp_manager:[['dashboard','Dashboard','⌂'],['sales','Sales & Invoices','🧾'],['customers','Customers','◫'],['ledger','Customer Ledger','▤'],['inventory','Inventory','▣'],['samples','Samples','◈'],['regulatory','Drug Inspector / GDP','⚕'],['recovery','Recovery','₨'],['expenses','Expenses','−'],['reports','Reports','▥'],['users','Users & Roles','♙'],['backup','Backup Center','⇩'],['audit','Audit Trail','☷'],['settings','Settings','⚙']],
  inventory:[['dashboard','Dashboard','⌂'],['sales','Invoices','🧾'],['customers','Customers','◫'],['inventory','Inventory','▣'],['samples','Samples','◈'],['regulatory','Drug Inspector / GDP','⚕']],
  salesman:[['dashboard','My Dashboard','⌂'],['sales','My Sales','🧾'],['samples','My Samples','◈'],['customers','My Customers','◫'],['ledger','Customer Ledger','▤']],
  recovery:[['dashboard','Dashboard','⌂'],['sales','Invoices','🧾'],['customers','Customers','◫'],['ledger','Customer Ledger','▤'],['recovery','Recovery','₨']]
};

function renderNav(){
  const items=navByRole[role()]||[];
  $('#nav').innerHTML=items.map(([id,label,icon])=>`<button class="nav-btn ${state.page===id?'active':''}" data-page="${id}"><b>${icon}</b><span>${label}</span></button>`).join('');
  $$('#nav .nav-btn').forEach(b=>b.onclick=()=>go(b.dataset.page));
}
function go(page){
  const allowed=(navByRole[role()]||[]).some(x=>x[0]===page); if(!allowed) page='dashboard';
  state.page=page; $$('.page').forEach(p=>p.classList.add('hidden')); $(`#${page}Page`)?.classList.remove('hidden');
  $('#pageTitle').textContent=(navByRole[role()]||[]).find(x=>x[0]===page)?.[1]||COMPANY_SHORT_NAME; renderNav(); renderPage();
}
function renderPage(){
  const fn={dashboard:renderDashboard,sales:renderSales,customers:renderCustomers,ledger:renderLedger,inventory:renderInventory,samples:renderSamples,regulatory:renderRegulatory,recovery:renderRecovery,expenses:renderExpenses,reports:renderReports,users:renderUsers,backup:renderBackup,audit:renderAudit,settings:renderSettings}[state.page];
  if(fn) fn();
}

function clearListeners(){ state.unsubs.forEach(u=>{try{u();}catch{}}); state.unsubs=[]; state.liveReady=false; }
function userQueryFor(collectionName){
  const ref=collection(db,collectionName);
  if(role()==='salesman'){
    if(collectionName==='sales' || collectionName==='payments' || collectionName==='ledgerEntries') return query(ref,where('salesmanId','==',state.user.uid));
    if(collectionName==='customers') return query(ref,where('assignedSalesmanId','==',state.user.uid));
    if(collectionName==='samples') return query(ref,where('issuedById','==',state.user.uid));
  }
  return ref;
}
function attachCollection(name, target, transform=(x)=>x){
  const q=userQueryFor(name);
  const unsub=onSnapshot(q, snap=>{
    state[target]=snap.docs.map(d=>transform({id:d.id,...d.data()}));
    if(target==='products') state.products=sortAscText(state.products,'name');
    if(target==='customers') state.customers=sortAscText(state.customers,'shopName');
    if(target==='users') state.users=sortAscText(state.users,'fullName');
    if(target==='sales') state.sales=sortDesc(state.sales,'saleDate');
    if(target==='payments') state.payments=sortDesc(state.payments,'paymentDate');
    if(target==='expenses') state.expenses=sortDesc(state.expenses,'expenseDate');
    if(target==='samples') state.samples=sortDesc(state.samples,'sampleDate');
    if(target==='movements') state.movements=sortDesc(state.movements,'createdAt');
    if(target==='ledgerEntries') state.ledgerEntries=sortDesc(state.ledgerEntries,'transactionDate');
    if(target==='auditTrail') state.auditTrail=sortDesc(state.auditTrail,'createdAt');
    if(target==='backups') state.backups=sortDesc(state.backups,'createdAt');
    setSync(`Live • ${new Date().toLocaleTimeString('en-PK')}`); renderPage();
  }, err=>{ console.error(name,err); setSync(`Sync error: ${name}`); toast(`${name}: ${err.message}`,true); });
  state.unsubs.push(unsub);
}

async function startLiveData(){
  clearListeners();
  attachCollection('products','products');
  attachCollection('customers','customers');
  attachCollection('users','users');
  attachCollection('sales','sales');
  if(can('admin','marketing_director','erp_manager','recovery')) attachCollection('payments','payments'); else if(can('salesman')) attachCollection('payments','payments'); else state.payments=[];
  if(can('admin','marketing_director','erp_manager')) attachCollection('expenses','expenses'); else state.expenses=[];
  if(canViewSamples()) attachCollection('samples','samples'); else state.samples=[];
  if(can('admin','erp_manager','inventory','marketing_director')) attachCollection('stockMovements','movements'); else state.movements=[];
  if(can('admin','marketing_director','erp_manager','recovery','salesman')) attachCollection('ledgerEntries','ledgerEntries'); else state.ledgerEntries=[];
  if(can('admin','erp_manager')) attachCollection('auditTrail','auditTrail'); else state.auditTrail=[];
  if(canManageBackups()){attachCollection('backupRuns','backups');state.unsubs.push(onSnapshot(doc(db,'settings','backup'),s=>{state.backupPolicy=s.exists()?{id:s.id,...s.data()}:null;if(state.page==='backup')renderBackup();}));}else{state.backups=[];state.backupPolicy=null;}
  if(can('admin','marketing_director','erp_manager')) attachCollection('cashBankAccounts','accounts'); else state.accounts=[];
  state.unsubs.push(onSnapshot(doc(db,'settings','company'), s=>{ state.settings=s.exists()?{id:s.id,...s.data()}:null; renderPage(); }));
  attachRegulatoryListeners();
  state.liveReady=true;
}

async function loadProfile(user){
  const snap=await getDoc(doc(db,'users',user.uid));
  if(!snap.exists()) return null;
  const p={id:snap.id,...snap.data()};
  if(p.active===false) return null;
  return p;
}

function showLogin(){ $('#appView').classList.add('hidden'); $('#loginView').classList.remove('hidden'); }
function showApp(){ $('#loginView').classList.add('hidden'); $('#appView').classList.remove('hidden'); }

function renderDashboard(){
  const start=monthStart(), sales=approvedSales().filter(s=>(asDate(s.saleDate)||new Date(0))>=start);
  const total=sales.reduce((a,s)=>a+Number(s.total||0),0), collected=sales.reduce((a,s)=>a+Number(s.paidAmount||0),0), outstanding=approvedSales().reduce((a,s)=>a+Math.max(0,Number(s.total||0)-Number(s.paidAmount||0)),0), stock=state.products.reduce((a,p)=>a+Number(p.stockQty||0),0), low=activeProducts().filter(p=>Number(p.stockQty||0)<=Number(p.lowStockThreshold||0)), pending=accessibleSales().filter(s=>invoiceStatus(s)==='pending_approval').length;
  let perf='';
  if(can('admin','marketing_director','erp_manager')){const reps=state.users.filter(p=>p.role==='salesman'&&p.active!==false);perf=`<div class="section-head"><h3>Salesman Performance — Approved Sales This Month</h3></div><div class="table-wrap"><table class="table"><thead><tr><th>Salesman</th><th>Route</th><th>Invoices</th><th>Sales</th><th>Recovery</th><th>Outstanding</th><th>Target</th><th>Achievement</th></tr></thead><tbody>${reps.map(p=>{const ss=sales.filter(s=>s.salesmanId===p.id),st=ss.reduce((a,s)=>a+Number(s.total||0),0),rec=ss.reduce((a,s)=>a+Number(s.paidAmount||0),0),out=ss.reduce((a,s)=>a+Math.max(0,Number(s.total||0)-Number(s.paidAmount||0)),0),pct=Number(p.monthlyTarget||0)>0?Math.min(100,st/Number(p.monthlyTarget)*100):0;return `<tr><td><b>${esc(p.fullName)}</b></td><td>${esc(p.routeArea||'—')}</td><td>${ss.length}</td><td>${money(st)}</td><td>${money(rec)}</td><td>${money(out)}</td><td>${money(p.monthlyTarget)}</td><td><div>${pct.toFixed(1)}%</div><div class="progress"><span style="width:${pct}%"></span></div></td></tr>`;}).join('')||'<tr><td colspan="8" class="empty">No salesman users yet.</td></tr>'}</tbody></table></div>`;}
  $('#dashboardPage').innerHTML=`<div class="grid cards"><div class="card stat"><small>${can('salesman')?'My ':''}Approved Sales This Month</small><strong>${money(total)}</strong><div class="sub">${sales.length} approved invoice(s)</div></div><div class="card stat"><small>Collected This Month</small><strong>${money(collected)}</strong><div class="sub">Approved invoices only</div></div><div class="card stat"><small>Outstanding</small><strong>${money(outstanding)}</strong><div class="sub">Current approved receivables</div></div><div class="card stat"><small>${canApproveInvoice()?'Pending Approval':'Total Stock Units'}</small><strong>${canApproveInvoice()?fmt(pending):fmt(stock)}</strong><div class="sub">${canApproveInvoice()?'Invoices waiting for review':low.length+' low-stock product(s)'}</div></div></div>${low.length?`<div class="section-head"><h3>Low Stock Alerts</h3></div><div class="grid">${low.map(p=>`<div class="card"><b>${esc(p.name)}</b><div class="kpi-line"><span>Available</span><strong>${fmt(p.stockQty)}</strong></div><div class="kpi-line"><span>Alert level</span><span>${fmt(p.lowStockThreshold)}</span></div></div>`).join('')}</div>`:''}${perf}<div class="section-head"><h3>Recent Invoices</h3></div>${salesTable(accessibleSales().slice(0,8),false)}`;
}

function salesTable(rows,actions=true){
  return `<div class="table-wrap"><table class="table"><thead><tr><th>Invoice</th><th>Date</th><th>Customer</th><th>Salesman</th><th>Total</th><th>Paid</th><th>Balance</th><th>Approval</th><th>Payment</th>${actions?'<th></th>':''}</tr></thead><tbody>${rows.map(s=>`<tr><td><b>${esc(s.invoiceNo)}</b></td><td>${date(s.saleDate)}</td><td>${esc(customerName(s.customerId))}</td><td>${esc(profileName(s.salesmanId))}</td><td>${money(s.total)}</td><td>${money(s.paidAmount)}</td><td>${money(Math.max(0,Number(s.total||0)-Number(s.paidAmount||0)))}</td><td>${statusBadge(s)}</td><td>${badgeStatus(s.paymentStatus)}</td>${actions?`<td><div class="actions"><button class="btn ghost small" data-invoice="${s.id}">View</button>${(canEditOperational()||s.createdBy===state.user.uid)?`<button class="btn ghost small" data-invoice-edit="${s.id}">Edit</button>`:''}${(can('admin')||((canEditOperational()||s.createdBy===state.user.uid)&&['draft','rejected','pending_approval'].includes(invoiceStatus(s))))?`<button class="btn danger small" data-invoice-delete="${s.id}">Delete</button>`:''}</div></td>`:''}</tr>`).join('')||`<tr><td colspan="${actions?10:9}" class="empty">No invoices found.</td></tr>`}</tbody></table></div>`;
}

function renderSales(){
  const reps=state.users.filter(u=>u.role==='salesman'&&u.active!==false);
  const canCreate=can('admin','marketing_director','erp_manager','salesman');
  const title=can('marketing_director')?'Invoice Approval':can('salesman')?'My Sales':'Sales & Invoices';
  $('#salesPage').innerHTML=`<div class="section-head"><div><h3>${title}</h3><div class="muted">Stock, ledger and dispatch become effective only after invoice approval.</div></div>${canCreate?'<button id="newSaleBtn" class="btn primary">+ New Invoice</button>':''}</div>
  <div class="filters"><label>Search<input id="saleSearch" placeholder="Invoice / customer"></label><label>Approval Status<select id="saleStatusFilter"><option value="">All</option><option value="draft">Draft</option><option value="pending_approval">Pending Approval</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="cancelled">Cancelled</option></select></label>${can('admin','marketing_director','erp_manager')?`<label>Salesman<select id="saleRepFilter"><option value="">All</option>${reps.map(r=>`<option value="${r.id}">${esc(r.fullName)}</option>`).join('')}</select></label>`:''}</div><div id="salesTableHost">${salesTable(accessibleSales())}</div>`;
  if(canCreate) $('#newSaleBtn').onclick=openSaleForm;
  const refresh=()=>{
    const term=($('#saleSearch')?.value||'').toLowerCase(), rep=$('#saleRepFilter')?.value||'', st=$('#saleStatusFilter')?.value||'';
    const rows=accessibleSales().filter(s=>(!rep||s.salesmanId===rep) && (!st||invoiceStatus(s)===st) && (!term||String(s.invoiceNo||'').toLowerCase().includes(term)||customerName(s.customerId).toLowerCase().includes(term)));
    $('#salesTableHost').innerHTML=salesTable(rows); bindInvoiceButtons();
  };
  $('#saleSearch').oninput=refresh; $('#saleStatusFilter').onchange=refresh; if($('#saleRepFilter')) $('#saleRepFilter').onchange=refresh; bindInvoiceButtons();
}
function bindInvoiceButtons(){ $$('[data-invoice]').forEach(b=>b.onclick=()=>openInvoice(b.dataset.invoice)); $$('[data-invoice-edit]').forEach(b=>b.onclick=()=>editInvoiceRecord(b.dataset.invoiceEdit)); $$('[data-invoice-delete]').forEach(b=>b.onclick=()=>deleteInvoiceRecord(b.dataset.invoiceDelete)); }

function editInvoiceRecord(id){
  const s=state.sales.find(x=>x.id===id);if(!s)return;if(!(canEditOperational()||s.createdBy===state.user.uid))return;
  showModal('Edit Invoice — '+s.invoiceNo,`<form id="invoiceRecordEditForm" class="form-grid"><label class="full">Invoice Notes<textarea id="invoiceRecordNotes">${esc(s.notes||'')}</textarea></label><label class="full">Correction / Edit Reason<textarea id="invoiceRecordReason" required></textarea></label><div class="full help">Financial, customer, batch and stock fields are transaction-controlled. For a financial correction, Delete/Cancel & Reverse the invoice and create the corrected invoice.</div><div class="full"><button class="btn primary">Save Edit</button></div></form>`);
  $('#invoiceRecordEditForm').onsubmit=async e=>{e.preventDefault();const reason=$('#invoiceRecordReason').value.trim();if(!reason)return;try{await updateDoc(doc(db,'sales',id),{notes:$('#invoiceRecordNotes').value.trim(),correctionReason:reason,editedBy:state.user.uid,editedByName:state.me?.fullName||'',editedAt:Timestamp.now(),updatedAt:Timestamp.now()});await writeAudit('invoice_record_edited','invoice',id,{invoiceNo:s.invoiceNo,status:invoiceStatus(s),reason});closeModal();toast('Invoice edit saved.');}catch(err){toast(err.message,true);}};
}
function deleteInvoiceRecord(id){
  const s=state.sales.find(x=>x.id===id);if(!s)return;const st=invoiceStatus(s);
  if(['cancelled','void_duplicate','purged_duplicate'].includes(st))return toast('This invoice is already closed/archived.',true);
  if(st==='approved'){if(!can('admin'))return toast('Only Admin can delete an approved invoice. Delete uses Cancel & Reverse.',true);return cancelInvoice(id,false);}
  if(!(canEditOperational()||s.createdBy===state.user.uid))return;
  showModal('Delete Invoice — '+s.invoiceNo,`<form id="deleteInvoiceRecordForm" class="stack"><div class="approval-note">No approved stock/ledger effect exists. The invoice will be archived as cancelled and remain traceable in Audit Trail.</div><label>Mandatory reason<textarea id="deleteInvoiceRecordReason" required></textarea></label><button class="btn danger">Delete / Archive Invoice</button></form>`);
  $('#deleteInvoiceRecordForm').onsubmit=async e=>{e.preventDefault();const reason=$('#deleteInvoiceRecordReason').value.trim();if(!reason)return;try{await updateDoc(doc(db,'sales',id),{status:'cancelled',dispatchEligible:false,stockApplied:false,softDeleted:true,cancellationReason:reason,cancelledBy:state.user.uid,cancelledByName:state.me?.fullName||'',cancelledAt:Timestamp.now(),updatedAt:Timestamp.now()});await writeAudit('invoice_soft_deleted','invoice',id,{invoiceNo:s.invoiceNo,previousStatus:st,reason});closeModal();toast('Invoice deleted from active workflow; history preserved.');}catch(err){toast(err.message,true);}};
}
function openSaleForm(){
  if(!state.customers.filter(c=>c.active!==false).length) return toast('Add an active customer first.',true);
  if(!activeProducts().length) return toast('No active products available.',true);
  const reps=state.users.filter(u=>u.role==='salesman'&&u.active!==false);
  const submissionToken=(globalThis.crypto?.randomUUID?.()||`sale-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const salesmanSelect=canManagementCreate()?`<label>Salesman<select id="saleSalesman" required><option value="">Select salesman</option>${reps.map(r=>`<option value="${r.id}">${esc(r.fullName)} — ${esc(r.routeArea||'')}</option>`).join('')}</select></label>`:`<input id="saleSalesman" type="hidden" value="${state.user.uid}">`;
  showModal('New Sales Invoice',`<form id="saleForm" class="stack"><input id="saleSubmissionToken" type="hidden" value="${esc(submissionToken)}">
    <div class="form-grid"><label>Date<input id="saleDate" type="date" value="${todayISO()}" required></label>${salesmanSelect}<label class="full">Customer<select id="saleCustomer" required><option value="">Select pharmacy/customer</option>${state.customers.filter(c=>c.active!==false).map(c=>`<option value="${c.id}">${esc(c.customerCode||'')} ${esc(c.shopName)}${c.routeArea?' — '+esc(c.routeArea):''}</option>`).join('')}</select></label></div>
    <div><b>Products</b><div class="help">Complimentary/Free Quantity starts at zero. It is scheme-authorized only for customers marked eligible; otherwise Marketing Director approval is required.</div><div id="customerSchemeNote" class="metric-note"></div></div>
    <div class="sale-lines">${activeProducts().map(p=>`<div class="sale-line" data-product="${p.id}"><div class="wide"><b>${esc(p.name)}</b><div class="metric-note">Stock ${fmt(p.stockQty)} • Authorized scheme ${p.schemeBuy||0}+${p.schemeFree||0} • Price ${money(p.salePrice)}</div></div><label>Paid Qty<input class="line-qty" type="number" min="0" step="1" value="0"></label><label>Free Qty<input class="line-free" type="number" min="0" step="1" value="0"></label><label>Unit Price<input class="line-price" type="number" min="0" step="0.01" value="${Number(p.salePrice||0)}" ${canManagementCreate()?'':'readonly'}></label><div class="line-total">${money(0)}</div></div>`).join('')}</div>
    <div id="freeExceptionNote" class="approval-note hidden">Complimentary quantity exceeds the product scheme limit. Marketing Director approval is required.</div>
    <div class="form-grid"><label>Discount<input id="saleDiscount" type="number" min="0" step="0.01" value="0"></label><label>Proposed Received Amount<input id="salePaid" type="number" min="0" step="0.01" value="0"></label><label>Payment Method<select id="salePaymentMethod"><option value="cash">Cash</option><option value="bank">Bank</option><option value="easypaisa">Easypaisa</option><option value="jazzcash">JazzCash</option><option value="cheque">Cheque</option></select></label><label class="full">Notes<textarea id="saleNotes"></textarea></label></div>
    <div class="card"><div class="kpi-line"><span>Gross</span><strong id="saleGross">${money(0)}</strong></div><div class="kpi-line"><span>Discount</span><span id="saleDiscountView">${money(0)}</span></div><div class="kpi-line"><span>Invoice Total</span><strong id="saleTotal">${money(0)}</strong></div></div>
    <div class="actions">${canManagementCreate()?'<button class="btn ghost" type="submit" data-action="draft">Save Draft</button>':''}<button class="btn primary" type="submit" data-action="submit">Submit for Approval</button></div>
  </form>`);
  const recalc=()=>{
    let gross=0,exception=false;
    const selectedCustomer=state.customers.find(x=>x.id===$('#saleCustomer').value);
    const eligible=selectedCustomer?.complimentarySchemeEligible===true;
    if($('#customerSchemeNote')) $('#customerSchemeNote').textContent=selectedCustomer ? (eligible?'Customer is eligible for the standard complimentary scheme.':'Customer is not scheme-authorized; any free quantity will be treated as an exception for Marketing Director review.') : 'Select a customer to check complimentary scheme eligibility.';
    $$('.sale-line').forEach(row=>{
      const p=state.products.find(x=>x.id===row.dataset.product), qty=Math.max(0,Math.floor(Number(row.querySelector('.line-qty').value||0))), free=Math.max(0,Math.floor(Number(row.querySelector('.line-free').value||0))), price=Math.max(0,Number(row.querySelector('.line-price').value||0));
      const limit=Number(p?.schemeBuy||0)>0?Math.floor(qty/Number(p.schemeBuy))*Number(p.schemeFree||0):0;
      if(free>0 && (!eligible || free>limit)) exception=true;
      const lt=qty*price; gross+=lt; row.querySelector('.line-total').textContent=money(lt);
    });
    const disc=Math.max(0,Number($('#saleDiscount').value||0)), total=Math.max(0,gross-disc); $('#saleGross').textContent=money(gross); $('#saleDiscountView').textContent=money(disc); $('#saleTotal').textContent=money(total); $('#salePaid').max=String(total);
    $('#freeExceptionNote').classList.toggle('hidden',!exception);
  };
  $$('.line-qty,.line-free,.line-price').forEach(i=>i.oninput=recalc); $('#saleDiscount').oninput=recalc; $('#saleCustomer').onchange=recalc; recalc();
  $('#saleForm').onsubmit=saveSale;
}

async function saveSale(e){
  e.preventDefault();
  const action=e.submitter?.dataset.action||'submit';
  const status=(action==='draft' && canManagementCreate())?'draft':'pending_approval';
  const salesmanId=$('#saleSalesman').value, customerId=$('#saleCustomer').value;
  if(!salesmanId||!customerId) return toast('Select salesman and customer.',true);
  if(can('salesman') && salesmanId!==state.user.uid) return toast('Salesman mismatch.',true);
  const selectedCustomer=state.customers.find(x=>x.id===customerId);
  const customerSchemeEligible=selectedCustomer?.complimentarySchemeEligible===true;
  const items=[]; let exceptionalFree=false;
  $$('.sale-line').forEach(row=>{
    const p=state.products.find(x=>x.id===row.dataset.product), paidQty=Math.max(0,Math.floor(Number(row.querySelector('.line-qty').value||0))), freeQty=Math.max(0,Math.floor(Number(row.querySelector('.line-free').value||0))), unitPrice=Math.max(0,Number(row.querySelector('.line-price').value||0));
    if(p && (paidQty>0||freeQty>0)){
      const schemeFreeLimit=Number(p.schemeBuy||0)>0?Math.floor(paidQty/Number(p.schemeBuy))*Number(p.schemeFree||0):0;
      const freeException=freeQty>0 && (!customerSchemeEligible || freeQty>schemeFreeLimit);
      if(freeException) exceptionalFree=true;
      items.push({productId:p.id,sku:p.sku||'',name:p.name,manufacturer:p.manufacturer||'',registrationNo:p.registrationNo||'',dosageForm:p.dosageForm||'',strength:p.strength||'',controlledDrug:p.controlledDrug===true,scheduleClass:p.scheduleClass||'',paidQty,freeQty,issuedQty:paidQty+freeQty,schemeFreeLimit,complimentaryCustomerEligible:customerSchemeEligible,complimentaryException:freeException,complimentaryAddedBy:freeQty>0?state.user.uid:null,complimentaryAddedByName:freeQty>0?(state.me?.fullName||''):null,unitPrice,lineTotal:paidQty*unitPrice,costPrice:Number(p.costPrice||0),mrp:Number(p.mrp||0)});
    }
  });
  if(!items.length) return toast('Enter at least one paid or complimentary quantity.',true);
  if(items.some(i=>i.issuedQty>Number(state.products.find(p=>p.id===i.productId)?.stockQty||0))) return toast('One or more lines exceed currently available stock.',true);
  const gross=items.reduce((a,i)=>a+i.lineTotal,0), discount=Math.max(0,Number($('#saleDiscount').value||0)), total=Math.max(0,gross-discount), proposedPaidAmount=Math.max(0,Number($('#salePaid').value||0));
  if(proposedPaidAmount>total+0.001) return toast('Proposed received amount cannot exceed invoice total.',true);
  const submissionToken=$('#saleSubmissionToken')?.value||'';
  if(!submissionToken) return toast('Invoice submission token is missing. Reopen the invoice form.',true);
  if(saveSale._busy) return toast('Invoice is already being submitted. Please do not click twice.',true);
  saveSale._busy=true;
  const submitButtons=$$('#saleForm button[type="submit"]'); submitButtons.forEach(b=>b.disabled=true);
  const saleRef=doc(collection(db,'sales')), counterRef=doc(db,'counters','invoice'), customerRef=doc(db,'customers',customerId), submissionRef=doc(db,'invoiceSubmissionLocks',submissionToken);
  try{
    const result=await runTransaction(db,async tx=>{
      const counterSnap=await tx.get(counterRef), customerSnap=await tx.get(customerRef), submissionSnap=await tx.get(submissionRef);
      if(submissionSnap.exists()) throw new Error(`This invoice form was already submitted${submissionSnap.data().invoiceNo?' as '+submissionSnap.data().invoiceNo:''}.`);
      if(!customerSnap.exists()||customerSnap.data().active===false) throw new Error('Customer is inactive or missing.');
      let next=counterSnap.exists()?Number(counterSnap.data().next||1):1;
      const invoiceNo=`NG-${String(next).padStart(6,'0')}`, now=Timestamp.now(), customer=customerSnap.data(), saleTs=tsFromInput($('#saleDate').value);
      tx.set(counterRef,{next:next+1},{merge:true});
      tx.set(submissionRef,{saleId:saleRef.id,invoiceNo,createdBy:state.user.uid,createdAt:now});
      const totalPaidUnits=items.reduce((a,i)=>a+Number(i.paidQty||0),0), totalFreeUnits=items.reduce((a,i)=>a+Number(i.freeQty||0),0), totalDeliveredUnits=totalPaidUnits+totalFreeUnits;
      tx.set(saleRef,{invoiceNo,saleDate:saleTs,customerId,salesmanId,items,subtotal:gross,discount,total,proposedPaidAmount,paymentMethod:$('#salePaymentMethod').value,paidAmount:0,paymentStatus:calcStatus(total,0),status,dispatchEligible:false,stockApplied:false,customerSchemeEligible,exceptionalFreeRequired:exceptionalFree,totalPaidUnits,totalFreeUnits,totalDeliveredUnits,notes:$('#saleNotes').value.trim()||'',dueDate:dueDateFor(customer,saleTs),createdBy:state.user.uid,creatorName:state.me?.fullName||'',createdAt:now,submittedAt:status==='pending_approval'?now:null,updatedAt:now});
      auditSet(tx,status==='draft'?'invoice_draft_created':'invoice_submitted','invoice',saleRef.id,{invoiceNo,total,customerId,salesmanId,exceptionalFree,totalPaidUnits,totalFreeUnits,totalDeliveredUnits});
      if(totalFreeUnits>0) auditSet(tx,'complimentary_qty_proposed','invoice',saleRef.id,{invoiceNo,customerId,salesmanId,totalFreeUnits,customerSchemeEligible,exceptionalFree,addedBy:state.user.uid});
      return {invoiceNo,status};
    });
    closeModal(); toast(result.status==='draft'?`Draft saved: ${result.invoiceNo}`:`Submitted for approval: ${result.invoiceNo}`);
  }catch(err){ console.error(err); toast(err.message||'Invoice could not be saved.',true); }
  finally{ saveSale._busy=false; submitButtons.forEach(b=>b.disabled=false); }
}

async function submitInvoice(id){
  const s=state.sales.find(x=>x.id===id); if(!s||invoiceStatus(s)!=='draft') return;
  if(can('salesman')&&s.createdBy!==state.user.uid) return toast('You can submit only your own draft.',true);
  const ref=doc(db,'sales',id);
  try{
    await runTransaction(db,async tx=>{
      const snap=await tx.get(ref);
      if(!snap.exists()||invoiceStatus(snap.data())!=='draft') throw new Error('Draft is no longer available.');
      const now=Timestamp.now();
      tx.update(ref,{status:'pending_approval',submittedAt:now,updatedAt:now});
      auditSet(tx,'invoice_submitted','invoice',id,{invoiceNo:snap.data().invoiceNo});
    });
    closeModal(); toast('Invoice submitted for Marketing Director approval.');
  }catch(err){toast(err.message,true);}
}

async function approveInvoice(id){
  if(!canApproveInvoice()) return toast('Approval permission required.',true);
  const saleRef=doc(db,'sales',id), s0=state.sales.find(x=>x.id===id); if(!s0)return;
  const productRefs=(s0.items||[]).map(i=>doc(db,'products',i.productId)), customerRef=doc(db,'customers',s0.customerId);
  const fallbackBalance=customerOutstanding(s0.customerId);
  try{
    await runTransaction(db,async tx=>{
      const saleSnap=await tx.get(saleRef); if(!saleSnap.exists()) throw new Error('Invoice not found.');
      const s=saleSnap.data(); if(invoiceStatus(s)!=='pending_approval') throw new Error('Invoice is not pending approval.');
      if(s.createdBy===state.user.uid&&!can('admin')) throw new Error('Invoice creator cannot approve their own invoice unless they are an Admin.');
      const customerSnap=await tx.get(customerRef); if(!customerSnap.exists()) throw new Error('Customer not found.');
      const productSnaps=[]; for(const ref of productRefs) productSnaps.push(await tx.get(ref));
      const now=Timestamp.now();
      const licenceCheck=validateCustomerLicense(customerSnap.data(),s.saleDate); if(!licenceCheck.ok) throw new Error(licenceCheck.message);
      const updatedItems=await applyFefoToApproval(tx,{...s,id},now);
      productSnaps.forEach((snap,idx)=>{
        if(!snap.exists()) throw new Error(`Product not found: ${(s.items||[])[idx]?.name||''}`);
        const p=snap.data(), item=updatedItems[idx], need=Number(item.issuedQty||0), old=Number(p.stockQty||0);
        if(old<need) throw new Error(`${p.name}: only ${old} units available; ${need} required.`);
      });
      productSnaps.forEach((snap,idx)=>{
        const p=snap.data(), item=updatedItems[idx], need=Number(item.issuedQty||0), old=Number(p.stockQty||0), bal=old-need;
        tx.update(productRefs[idx],{stockQty:bal,updatedAt:now});
        const mref=doc(collection(db,'stockMovements'));
        tx.set(mref,{productId:item.productId,productName:item.name,batchAllocations:item.batchAllocations||[],movementType:'sale_approved',qtyChange:-need,paidQty:Number(item.paidQty||0),freeQty:Number(item.freeQty||0),balanceAfter:bal,refType:'sale',refId:id,notes:`Approved invoice ${s.invoiceNo}`,enteredBy:state.user.uid,createdAt:now});
      });
      const initialPaid=Math.min(Number(s.proposedPaidAmount||0),Number(s.total||0));
      const customer=customerSnap.data(), base=Number.isFinite(Number(customer.currentBalance))?Number(customer.currentBalance):fallbackBalance;
      tx.update(customerRef,{currentBalance:base+Number(s.total||0)-initialPaid,updatedAt:now});
      ledgerEntry(tx,{customerId:s.customerId,salesmanId:s.salesmanId,entryType:initialPaid>=Number(s.total||0)&&Number(s.total||0)>0?'cash_sale':'credit_sale',sourceType:'sale',sourceId:id,documentType:'invoice',documentId:id,documentNo:s.invoiceNo,invoiceNo:s.invoiceNo,transactionDate:s.saleDate,debit:Number(s.subtotal||s.total||0),credit:0,paidUnits:(s.items||[]).reduce((a,i)=>a+Number(i.paidQty||0),0),complimentaryUnits:(s.items||[]).reduce((a,i)=>a+Number(i.freeQty||0),0),totalDeliveredUnits:(s.items||[]).reduce((a,i)=>a+Number(i.issuedQty||0),0),paymentStatus:calcStatus(s.total,initialPaid),dueDate:s.dueDate||dueDateFor(customer,s.saleDate),notes:'Approved sales invoice'});
      if(Number(s.discount||0)>0) ledgerEntry(tx,{customerId:s.customerId,salesmanId:s.salesmanId,entryType:'discount',sourceType:'sale_discount',sourceId:id,documentType:'invoice',documentId:id,documentNo:s.invoiceNo,invoiceNo:s.invoiceNo,transactionDate:s.saleDate,debit:0,credit:Number(s.discount),notes:'Approved invoice discount'});
      if(initialPaid>0){
        const pRef=doc(collection(db,'payments'));
        tx.set(pRef,{saleId:id,invoiceNo:s.invoiceNo,customerId:s.customerId,salesmanId:s.salesmanId,amount:initialPaid,method:s.paymentMethod||'cash',reference:'',notes:'Received with approved invoice',paymentDate:now,enteredBy:state.user.uid,createdAt:now,reversed:false});
        ledgerEntry(tx,{customerId:s.customerId,salesmanId:s.salesmanId,entryType:'payment_received',sourceType:'payment',sourceId:pRef.id,documentType:'receipt',documentId:pRef.id,documentNo:`RCPT-${s.invoiceNo}`,invoiceNo:s.invoiceNo,transactionDate:now,debit:0,credit:initialPaid,notes:'Payment received with invoice approval'});
      }
      tx.update(saleRef,{status:'approved',items:updatedItems,batchTraceabilityApplied:true,warrantyReference:`FORM-2A/${s.invoiceNo}`,approvedBy:state.user.uid,approverName:state.me?.fullName||'',approvedAt:now,reviewedBy:state.user.uid,reviewedAt:now,exceptionalFreeApprovedBy:s.exceptionalFreeRequired?state.user.uid:null,stockApplied:true,dispatchEligible:true,paidAmount:initialPaid,paymentStatus:calcStatus(s.total,initialPaid),updatedAt:now});
      auditSet(tx,'invoice_approved','invoice',id,{invoiceNo:s.invoiceNo,total:s.total,exceptionalFreeApproved:Boolean(s.exceptionalFreeRequired),initialPaid});
    });
    closeModal(); toast('Invoice approved. Stock, ledger and dispatch are now active.');
  }catch(err){console.error(err);toast(err.message,true);}
}

function rejectInvoice(id){
  const s=state.sales.find(x=>x.id===id); if(!s||!canApproveInvoice())return;
  showModal(`Reject ${s.invoiceNo}`,`<form id="rejectInvoiceForm" class="stack"><label>Mandatory rejection reason<textarea id="rejectReason" required></textarea></label><button class="btn danger">Reject Invoice</button></form>`);
  $('#rejectInvoiceForm').onsubmit=async e=>{e.preventDefault();const reason=$('#rejectReason').value.trim();if(!reason)return;const ref=doc(db,'sales',id);try{await runTransaction(db,async tx=>{const snap=await tx.get(ref);if(!snap.exists()||invoiceStatus(snap.data())!=='pending_approval')throw new Error('Invoice is no longer pending.');if(snap.data().createdBy===state.user.uid)throw new Error('Creator cannot review the same invoice.');const now=Timestamp.now();tx.update(ref,{status:'rejected',rejectionReason:reason,reviewedBy:state.user.uid,reviewerName:state.me?.fullName||'',reviewedAt:now,dispatchEligible:false,updatedAt:now});auditSet(tx,'invoice_rejected','invoice',id,{invoiceNo:snap.data().invoiceNo,reason});});closeModal();toast('Invoice rejected.');}catch(err){toast(err.message,true);}};
}

async function cancelInvoice(id,softDelete=false){
  const s0=state.sales.find(x=>x.id===id); if(!s0||!canControlInvoice())return;
  showModal(`${softDelete?'Archive/Delete':'Cancel'} ${s0.invoiceNo}`,`<form id="cancelInvoiceForm" class="stack"><label>Mandatory reason<textarea id="cancelReason" required></textarea></label><div class="danger-note">The record will remain in the audit trail. Approved invoices will have stock, ledger and payment effects reversed automatically.</div><button class="btn danger">${softDelete?'Archive Record':'Cancel Invoice'}</button></form>`);
  $('#cancelInvoiceForm').onsubmit=async e=>{
    e.preventDefault(); const reason=$('#cancelReason').value.trim(); if(!reason)return;
    const paymentSnap=await getDocs(query(collection(db,'payments'),where('saleId','==',id)));
    const payRefs=paymentSnap.docs.map(d=>doc(db,'payments',d.id)), payData=paymentSnap.docs.map(d=>({id:d.id,...d.data()}));
    const saleRef=doc(db,'sales',id), customerRef=doc(db,'customers',s0.customerId), productRefs=(s0.items||[]).map(i=>doc(db,'products',i.productId));
    const fallbackBalance=customerOutstanding(s0.customerId);
    try{
      await runTransaction(db,async tx=>{
        const saleSnap=await tx.get(saleRef); if(!saleSnap.exists())throw new Error('Invoice not found.');
        const s=saleSnap.data(), currentStatus=invoiceStatus(s); if(currentStatus==='cancelled')throw new Error('Invoice is already cancelled.'); if(currentStatus==='void_duplicate')throw new Error('A void-duplicate invoice cannot be reversed.'); if(s.reversalCompleted===true)throw new Error('Invoice reversal was already completed.');
        const approved=currentStatus==='approved' || (!s.status && s.stockApplied!==false);
        const customerSnap=await tx.get(customerRef);
        const productSnaps=[]; if(approved) for(const ref of productRefs) productSnaps.push(await tx.get(ref));
        const currentPaymentSnaps=[]; if(approved) for(const ref of payRefs) currentPaymentSnaps.push(await tx.get(ref));
        const now=Timestamp.now(); let reversedPayments=0;
        if(approved){
          const restoredSaleableByProduct=await restoreSaleBatches(tx,{...s,id},now,reason);
          productSnaps.forEach((snap,idx)=>{
            if(!snap.exists())return; const p=snap.data(),item=s.items[idx],hasBatch=(item.batchAllocations||[]).length>0,add=hasBatch?Number(restoredSaleableByProduct[item.productId]||0):Number(item.issuedQty||0),bal=Number(p.stockQty||0)+add;
            tx.update(productRefs[idx],{stockQty:bal,updatedAt:now});
            const mref=doc(collection(db,'stockMovements'));tx.set(mref,{productId:item.productId,productName:item.name,batchAllocations:item.batchAllocations||[],movementType:'invoice_cancel_reversal',qtyChange:add,paidQty:Number(item.paidQty||0),freeQty:Number(item.freeQty||0),balanceAfter:bal,refType:'sale',refId:id,notes:`Cancellation ${s.invoiceNo}: ${reason}${hasBatch&&add<Number(item.issuedQty||0)?' (non-saleable/expired batch quantity not returned to saleable stock)':''}`,enteredBy:state.user.uid,createdAt:now});
          });
          currentPaymentSnaps.forEach((snap,idx)=>{
            if(!snap.exists())return;
            const p=snap.data(); if(p.reversed===true)return;
            reversedPayments+=Number(p.amount||0);
            tx.update(payRefs[idx],{reversed:true,reversedBy:state.user.uid,reversedAt:now,reversalReason:reason});
            ledgerEntry(tx,{customerId:s.customerId,salesmanId:s.salesmanId,entryType:'payment_reversal',sourceType:'payment_reversal',sourceId:payData[idx].id,documentType:'receipt_reversal',documentId:payData[idx].id,documentNo:`REV-${p.invoiceNo||s.invoiceNo}`,invoiceNo:s.invoiceNo,transactionDate:now,debit:Number(p.amount||0),credit:0,notes:`Payment reversed due to invoice cancellation: ${reason}`});
          });
          ledgerEntry(tx,{customerId:s.customerId,salesmanId:s.salesmanId,entryType:'invoice_cancel_reversal',sourceType:'sale_cancel',sourceId:id,documentType:'invoice_cancellation',documentId:id,documentNo:s.invoiceNo,invoiceNo:s.invoiceNo,transactionDate:now,debit:Number(s.discount||0),credit:Number(s.subtotal||s.total||0),notes:`Invoice cancelled: ${reason}`});
          if(customerSnap.exists()){const cur=customerSnap.data(),base=Number.isFinite(Number(cur.currentBalance))?Number(cur.currentBalance):fallbackBalance;tx.update(customerRef,{currentBalance:base-Number(s.total||0)+reversedPayments,updatedAt:now});}
        }
        tx.update(saleRef,{status:'cancelled',cancelledBy:state.user.uid,cancelledByName:state.me?.fullName||'',cancelledAt:now,cancellationReason:reason,softDeleted:Boolean(softDelete),dispatchEligible:false,stockApplied:false,reversalCompleted:approved,reversalCompletedAt:approved?now:null,reversedPaidAmount:reversedPayments,paidAmount:0,paymentStatus:'cancelled',updatedAt:now});
        auditSet(tx,softDelete?'invoice_soft_deleted':'invoice_cancelled','invoice',id,{invoiceNo:s.invoiceNo,reason,previousStatus:currentStatus,reversedPayments});
      });
      closeModal();toast(softDelete?'Invoice archived; audit history preserved.':'Invoice cancelled and impacts reversed.');
    }catch(err){console.error(err);toast(err.message,true);}
  };
}

async function repairAndRemoveCancelledDuplicate(id){
  if(!can('admin')) return toast('Only Admin can repair duplicate invoices.',true);
  const s0=state.sales.find(x=>x.id===id); if(!s0)return;
  if(invoiceStatus(s0)!=='cancelled') return toast('This repair is only for an already-cancelled duplicate invoice.',true);
  showModal(`Repair & Remove Duplicate ${s0.invoiceNo}`,`<form id="repairDuplicateForm" class="stack">
    <div class="danger-note"><b>This is the repair for old duplicate cancellations.</b><br>It calculates this invoice's net stock movements and ledger effect, removes that net effect, then hides the duplicate from Sales, Ledger, Inventory movement history, Recovery and Reports. The valid invoice is not changed.</div>
    <label>Mandatory reason<textarea id="repairDuplicateReason" required placeholder="e.g. Duplicate invoice; cancellation incorrectly added stock"></textarea></label>
    <label>Type invoice number to confirm<input id="repairDuplicateConfirm" required placeholder="${esc(s0.invoiceNo)}"></label>
    <button class="btn danger">Repair Stock & Remove Duplicate</button>
  </form>`);
  $('#repairDuplicateForm').onsubmit=async e=>{
    e.preventDefault();
    const reason=$('#repairDuplicateReason').value.trim(), confirmNo=$('#repairDuplicateConfirm').value.trim();
    if(!reason)return;
    if(confirmNo!==String(s0.invoiceNo||''))return toast('Invoice number confirmation does not match.',true);
    const btn=e.submitter;if(btn)btn.disabled=true;
    try{
      const [movementSnap,ledgerSnap]=await Promise.all([
        getDocs(query(collection(db,'stockMovements'),where('refId','==',id))),
        getDocs(query(collection(db,'ledgerEntries'),where('invoiceNo','==',s0.invoiceNo)))
      ]);
      const movementRows=movementSnap.docs.map(d=>({id:d.id,...d.data()})).filter(m=>m.movementType!=='duplicate_purge_correction');
      const ledgerRows=ledgerSnap.docs.map(d=>({id:d.id,...d.data()})).filter(l=>l.entryType!=='duplicate_purge_correction');
      const stockNet={};
      movementRows.forEach(m=>{if(m.productId)stockNet[m.productId]=(stockNet[m.productId]||0)+Number(m.qtyChange||0);});
      const ledgerNet=ledgerRows.reduce((sum,l)=>sum+Number(l.debit||0)-Number(l.credit||0),0);
      const productIds=Object.keys(stockNet).filter(pid=>Math.abs(stockNet[pid])>0.0001);
      const saleRef=doc(db,'sales',id), customerRef=doc(db,'customers',s0.customerId), productRefs=productIds.map(pid=>doc(db,'products',pid));
      await runTransaction(db,async tx=>{
        const saleSnap=await tx.get(saleRef);if(!saleSnap.exists())throw new Error('Invoice not found.');
        const live=saleSnap.data();if(invoiceStatus(live)!=='cancelled')throw new Error('Invoice status changed; repair stopped.');
        if(live.operationalHidden===true||invoiceStatus(live)==='purged_duplicate')throw new Error('This duplicate has already been repaired.');
        const customerSnap=await tx.get(customerRef);
        const productSnaps=[];for(const ref of productRefs)productSnaps.push(await tx.get(ref));
        const now=Timestamp.now(), stockCorrections={};
        productSnaps.forEach((snap,idx)=>{
          if(!snap.exists())throw new Error('A product on this duplicate invoice no longer exists.');
          const pid=productIds[idx],net=Number(stockNet[pid]||0),p=snap.data(),old=Number(p.stockQty||0),delta=-net,newBal=old+delta;
          if(newBal<0)throw new Error(`${p.name}: repair would make stock negative. Current ${old}, correction ${delta}.`);
          tx.update(productRefs[idx],{stockQty:newBal,updatedAt:now});
          const mref=doc(collection(db,'stockMovements'));
          tx.set(mref,{productId:pid,productName:p.name,movementType:'duplicate_purge_correction',qtyChange:delta,balanceAfter:newBal,refType:'duplicate_repair',refId:id,notes:`System repair for duplicate ${live.invoiceNo}: ${reason}`,enteredBy:state.user.uid,createdAt:now,hiddenOperational:true});
          stockCorrections[pid]={netRemoved:net,correction:delta,balanceAfter:newBal};
        });
        if(customerSnap.exists()&&Math.abs(ledgerNet)>0.0001){
          const cust=customerSnap.data(),base=Number(cust.currentBalance||0),newBalance=base-ledgerNet;
          tx.update(customerRef,{currentBalance:newBalance,updatedAt:now});
          const correctionNet=-ledgerNet;
          ledgerEntry(tx,{customerId:live.customerId,salesmanId:live.salesmanId,entryType:'duplicate_purge_correction',sourceType:'duplicate_repair',sourceId:id,documentType:'system_repair',documentId:id,documentNo:`PURGE-${live.invoiceNo}`,invoiceNo:live.invoiceNo,transactionDate:now,debit:correctionNet>0?correctionNet:0,credit:correctionNet<0?-correctionNet:0,notes:`Hidden system repair for duplicate invoice: ${reason}`,hiddenOperational:true});
        }
        tx.update(saleRef,{status:'purged_duplicate',operationalHidden:true,purgedAsDuplicate:true,purgedFromCancelled:true,purgedBy:state.user.uid,purgedByName:state.me?.fullName||'',purgedAt:now,purgeReason:reason,stockNetRemoved:stockNet,ledgerNetRemoved:ledgerNet,updatedAt:now,dispatchEligible:false});
        auditSet(tx,'duplicate_invoice_repaired_and_removed','invoice',id,{invoiceNo:live.invoiceNo,reason,previousStatus:'cancelled',stockNetRemoved:stockNet,ledgerNetRemoved:ledgerNet,stockMovementCount:movementRows.length,ledgerEntryCount:ledgerRows.length});
      });
      closeModal();toast('Duplicate removed from operations and its stock/ledger net effect repaired.');
    }catch(err){console.error(err);toast(err.message||'Duplicate repair failed.',true);if(btn)btn.disabled=false;}
  };
}

async function voidDuplicateInvoice(id){
  if(!can('admin')) return toast('Only Admin can void a duplicate invoice.',true);
  const s0=state.sales.find(x=>x.id===id); if(!s0)return;
  const st=invoiceStatus(s0);
  if(['cancelled','void_duplicate'].includes(st)) return toast('This invoice is already closed.',true);
  showModal(`Void Duplicate ${s0.invoiceNo}`,`<form id="voidDuplicateForm" class="stack">
    <div class="danger-note"><b>Record-only action:</b> this marks the invoice as a duplicate and blocks dispatch/reporting. It does <b>not</b> change stock, customer balance, ledger entries or payments. Use “Cancel & Reverse” instead when the transaction itself must be reversed.</div>
    <label>Mandatory reason<textarea id="voidDuplicateReason" required placeholder="Why is this invoice a duplicate?"></textarea></label>
    <label>Type invoice number to confirm<input id="voidDuplicateConfirm" required placeholder="${esc(s0.invoiceNo)}"></label>
    <button class="btn danger">Void Duplicate — No Stock/Ledger Change</button>
  </form>`);
  $('#voidDuplicateForm').onsubmit=async e=>{
    e.preventDefault(); const reason=$('#voidDuplicateReason').value.trim(), confirmNo=$('#voidDuplicateConfirm').value.trim();
    if(!reason)return; if(confirmNo!==String(s0.invoiceNo||''))return toast('Invoice number confirmation does not match.',true);
    const ref=doc(db,'sales',id);
    try{await runTransaction(db,async tx=>{const snap=await tx.get(ref);if(!snap.exists())throw new Error('Invoice not found.');const s=snap.data(),current=invoiceStatus(s);if(['cancelled','void_duplicate'].includes(current))throw new Error('Invoice is already closed.');const now=Timestamp.now();tx.update(ref,{status:'void_duplicate',voidedAsDuplicate:true,voidedBy:state.user.uid,voidedByName:state.me?.fullName||'',voidedAt:now,voidReason:reason,voidedWithoutReversal:true,dispatchEligible:false,updatedAt:now});auditSet(tx,'invoice_voided_duplicate','invoice',id,{invoiceNo:s.invoiceNo,reason,previousStatus:current,stockChanged:false,ledgerChanged:false,paymentsChanged:false,stockAppliedPreserved:s.stockApplied===true});});closeModal();toast('Duplicate invoice voided. Stock, ledger and payments were not changed.');}catch(err){console.error(err);toast(err.message,true);}
  };
}

function openInvoice(id){
  const s=state.sales.find(x=>x.id===id); if(!s) return;
  const cust=state.customers.find(x=>x.id===s.customerId), settings=state.settings||{}, st=invoiceStatus(s), approved=st==='approved';
  const freeException=(s.items||[]).some(i=>Number(i.freeQty||0)>Number(i.schemeFreeLimit||0));
  showModal(`Invoice ${s.invoiceNo}`,`<div class="invoice-status-line">${statusBadge(s)} ${badgeStatus(s.paymentStatus)}${freeException?'<span class="badge warn">Free Qty Exception</span>':''}</div>${st!=='approved'?'<div class="approval-note">This invoice is not final. Printing and dispatch remain locked until authorized Admin or Marketing Director approval.</div>':''}<div class="invoice" id="invoicePrintable"><div class="invoice-brand"><img src="assets/naturegen.logo.png" alt="Naturegen Laboratory"><div><h2>${esc(COMPANY_NAME)}</h2><p>Distributaion ERP</p><p>${esc(settings.address||'')}</p><p>${esc(settings.phone||'')}</p></div></div><hr><div class="two-col"><div><b>Invoice:</b> ${esc(s.invoiceNo)}<br><b>Date:</b> ${date(s.saleDate)}<br><b>Salesman:</b> ${esc(profileName(s.salesmanId))}<br><b>Created by:</b> ${esc(s.creatorName||profileName(s.createdBy))}<br><b>Created:</b> ${dt(s.createdAt)}</div><div><b>Customer:</b> ${esc(cust?.shopName||'—')}<br><b>Code:</b> ${esc(cust?.customerCode||'—')}<br><b>Drug Sale Licence:</b> ${esc(cust?.drugSaleLicenseNo||'—')} ${cust?.licenseExpiryDate?`(Exp ${date(cust.licenseExpiryDate)})`:''}<br>${esc(cust?.address||'')}<br>${esc(cust?.phone||'')}${s.approvedAt?`<br><b>Approved by:</b> ${esc(s.approverName||profileName(s.approvedBy))}<br><b>Approved:</b> ${dt(s.approvedAt)}`:''}</div></div><table><thead><tr><th>Product</th><th>Manufacturer / Reg No.</th><th>Batch</th><th>Expiry</th><th>Paid Qty</th><th>Free</th><th>Total</th><th>Rate</th><th>Amount</th></tr></thead><tbody>${(s.items||[]).map(i=>`<tr><td>${esc(i.name)}${i.strength?`<br><small>${esc(i.strength)}</small>`:''}</td><td>${esc(i.manufacturer||'')}<br><small>${esc(i.registrationNo||'')}</small></td><td>${esc(batchText(i)||'—')}</td><td>${esc(expiryText(i)||'—')}</td><td>${fmt(i.paidQty)}</td><td>${fmt(i.freeQty)}</td><td>${fmt(Number(i.paidQty||0)+Number(i.freeQty||0))}</td><td>${money(i.unitPrice)}</td><td>${money(i.lineTotal)}</td></tr>`).join('')}</tbody></table><p class="right"><b>Subtotal:</b> ${money(s.subtotal)}<br><b>Discount:</b> ${money(s.discount)}<br><b>Total:</b> ${money(s.total)}<br><b>Paid:</b> ${money(s.paidAmount)}<br><b>Balance:</b> ${money(Math.max(0,Number(s.total)-Number(s.paidAmount)))}</p><div class="approval-note"><b>Warranty / Form 2A Reference:</b> ${esc(s.warrantyReference||('FORM-2A/'+s.invoiceNo))}<br>Batch, expiry, manufacturer and registration traceability are recorded against this invoice.</div>${s.cancellationReason?`<div class="danger-note"><b>Cancellation reason:</b> ${esc(s.cancellationReason)}</div>`:''}${s.voidReason?`<div class="danger-note"><b>Duplicate void reason:</b> ${esc(s.voidReason)}<br><b>No stock/ledger/payment reversal was applied.</b></div>`:''}</div><div class="actions">${approved?'<button id="printInvoiceBtn" class="btn primary">Print Invoice</button>':''}${st==='draft'&&(can('admin')||s.createdBy===state.user.uid)?'<button id="submitInvoiceBtn" class="btn primary">Submit for Approval</button>':''}${st==='pending_approval'&&canApproveInvoice()&&(s.createdBy!==state.user.uid||can('admin'))?'<button id="approveInvoiceBtn" class="btn primary">Approve</button><button id="rejectInvoiceBtn" class="btn danger">Reject</button>':''}${approved&&can('admin','recovery')&&Number(s.paidAmount)<Number(s.total)?'<button id="invoiceRecoverBtn" class="btn ghost">Receive Payment</button>':''}${can('admin')&&st==='cancelled'?'<button id="repairDuplicateInvoiceBtn" class="btn danger">Repair & Remove Duplicate</button>':''}${can('admin')&&!['cancelled','void_duplicate','purged_duplicate'].includes(st)?'<button id="voidDuplicateInvoiceBtn" class="btn ghost">Void Duplicate</button>':''}${canControlInvoice()&&!['cancelled','void_duplicate','purged_duplicate'].includes(st)?`<button id="cancelInvoiceBtn" class="btn danger">${['draft','rejected'].includes(st)?'Archive/Delete':'Cancel & Reverse'}</button>`:''}</div>`);
  if($('#printInvoiceBtn')) $('#printInvoiceBtn').onclick=()=>printInvoiceHtml($('#invoicePrintable').innerHTML);
  if($('#submitInvoiceBtn')) $('#submitInvoiceBtn').onclick=()=>submitInvoice(id);
  if($('#approveInvoiceBtn')) $('#approveInvoiceBtn').onclick=()=>approveInvoice(id);
  if($('#rejectInvoiceBtn')) $('#rejectInvoiceBtn').onclick=()=>rejectInvoice(id);
  if($('#invoiceRecoverBtn')) $('#invoiceRecoverBtn').onclick=()=>openRecoveryForm(id);
  if($('#repairDuplicateInvoiceBtn')) $('#repairDuplicateInvoiceBtn').onclick=()=>repairAndRemoveCancelledDuplicate(id);
  if($('#voidDuplicateInvoiceBtn')) $('#voidDuplicateInvoiceBtn').onclick=()=>voidDuplicateInvoice(id);
  if($('#cancelInvoiceBtn')) $('#cancelInvoiceBtn').onclick=()=>cancelInvoice(id,['draft','rejected'].includes(st));
}
function printInvoiceHtml(html){ const w=window.open('','_blank','width=900,height=750'); if(!w)return toast('Allow popups to print invoices.',true); w.document.write(`<html><head><title>Invoice</title><base href="${window.location.href}"><style>body{font-family:Arial;padding:28px;color:#111}.invoice-brand{display:flex;align-items:center;gap:16px;margin-bottom:12px}.invoice-brand img{width:105px;height:76px;object-fit:contain}.invoice-brand h2{color:#176b34;margin:0 0 4px}.invoice-brand p{margin:2px 0;color:#566c61}hr{border:0;border-top:2px solid #dcebd9;margin:14px 0}table{width:100%;border-collapse:collapse;margin:16px 0}th,td{border:1px solid #bbb;padding:8px;text-align:left}th{background:#eef7eb;color:#214b31}.two-col{display:grid;grid-template-columns:1fr 1fr;gap:20px}.right{text-align:right}</style></head><body>${html}<script>window.onload=()=>window.print()<\/script></body></html>`); w.document.close(); }

function renderCustomers(){
  const rows=state.customers;
  $('#customersPage').innerHTML=`<div class="section-head"><div><h3>Customers / Pharmacies</h3><div class="muted">${rows.length} accessible customer(s)</div></div>${(canManageCustomers()||can('salesman'))?'<button id="addCustomerBtn" class="btn primary">+ Add Customer</button>':''}</div><div class="table-wrap"><table class="table"><thead><tr><th>Code</th><th>Customer / Pharmacy</th><th>Contact</th><th>Phone</th><th>Territory</th><th>Salesman</th><th>Credit Limit</th><th>Days</th><th>Free Scheme</th><th>Drug Sale Licence</th><th>Balance</th><th>Status</th><th></th></tr></thead><tbody>${rows.map(c=>`<tr><td>${esc(c.customerCode||'—')}</td><td><b>${esc(c.shopName||c.customerName||'')}</b><div class="metric-note">${esc(c.customerName||'')}</div></td><td>${esc(c.ownerName||'')}</td><td>${esc(c.phone||'')}</td><td>${esc(c.territory||c.routeArea||'')}</td><td>${esc(profileName(c.assignedSalesmanId))}</td><td>${money(c.creditLimit)}</td><td>${fmt(c.creditDays)}</td><td>${c.complimentarySchemeEligible===true?'<span class="badge status-approved">Eligible</span>':'<span class="badge">Not Eligible</span>'}</td><td>${esc(c.drugSaleLicenseNo||'—')}<div class="metric-note">${c.licenseExpiryDate?'Exp '+date(c.licenseExpiryDate):''} ${c.licenseVerified===true?'• Verified':''}</div></td><td><b>${money(Number(c.currentBalance||0))}</b></td><td><span class="badge status-${c.active===false?'inactive':'active'}">${c.active===false?'Inactive':'Active'}</span></td><td><div class="actions">${(canManageCustomers()||c.assignedSalesmanId===state.user.uid)?`<button class="btn ghost small" data-customer="${c.id}">Edit</button>`:''}${canDeactivateCustomer()?`<button class="btn danger small" data-deactivate-customer="${c.id}">${c.active===false?'Archived':'Delete'}</button>`:''}</div></td></tr>`).join('')||'<tr><td colspan="13" class="empty">No customers yet.</td></tr>'}</tbody></table></div>`;
  if($('#addCustomerBtn')) $('#addCustomerBtn').onclick=()=>openCustomerForm();
  $$('[data-customer]').forEach(b=>b.onclick=()=>openCustomerForm(b.dataset.customer));
  $$('[data-deactivate-customer]').forEach(b=>b.onclick=()=>deactivateCustomer(b.dataset.deactivateCustomer));
}

function openCustomerForm(id=null){
  const existing=id?state.customers.find(x=>x.id===id):null;
  const reps=state.users.filter(u=>u.role==='salesman'&&u.active!==false);
  const management=canManageCustomers(), assigned=existing?.assignedSalesmanId || (can('salesman')?state.user.uid:'');
  const salesmanField=management?`<label>Assigned Salesman<select id="cSalesman" required><option value="">Select</option>${reps.map(r=>`<option value="${r.id}" ${assigned===r.id?'selected':''}>${esc(r.fullName)}</option>`).join('')}</select></label>`:`<input id="cSalesman" type="hidden" value="${esc(assigned||state.user.uid)}">`;
  const readonlySalesmanEdit=existing&&can('salesman');
  const schemeField=canAuthorizeComplimentary()?`<label>Complimentary Scheme Eligible<select id="cSchemeEligible"><option value="false" ${existing?.complimentarySchemeEligible===true?'':'selected'}>No</option><option value="true" ${existing?.complimentarySchemeEligible===true?'selected':''}>Yes</option></select></label>`:`<input id="cSchemeEligible" type="hidden" value="${existing?.complimentarySchemeEligible===true?'true':'false'}">`;
  showModal(existing?'Edit Customer':'Add Customer',`<form id="customerForm" class="form-grid"><label>Customer / Contact Name<input id="cName" ${readonlySalesmanEdit?'disabled':''} value="${esc(existing?.customerName||'')}"></label><label>Business / Pharmacy Name<input id="cShop" required ${readonlySalesmanEdit?'disabled':''} value="${esc(existing?.shopName||'')}"></label><label>Phone<input id="cPhone" ${readonlySalesmanEdit?'disabled':''} value="${esc(existing?.phone||'')}"></label><label>Territory / Route<input id="cTerritory" value="${esc(existing?.territory||existing?.routeArea||state.me?.routeArea||'')}"></label>${salesmanField}<label>Credit Limit<input id="cCreditLimit" type="number" min="0" step="0.01" ${readonlySalesmanEdit?'disabled':''} value="${Number(existing?.creditLimit||0)}"></label><label>Credit Days<input id="cCreditDays" type="number" min="0" step="1" ${readonlySalesmanEdit?'disabled':''} value="${Number(existing?.creditDays||0)}"></label><label>NTN / CNIC<input id="cTaxId" ${readonlySalesmanEdit?'disabled':''} value="${esc(existing?.ntnCnic||'')}"></label><label>Customer Type<select id="cCustomerType" ${readonlySalesmanEdit?'disabled':''}><option value="Pharmacy" ${(!existing?.customerType||existing?.customerType==='Pharmacy')?'selected':''}>Pharmacy</option><option value="Medical Store" ${existing?.customerType==='Medical Store'?'selected':''}>Medical Store</option><option value="Hospital" ${existing?.customerType==='Hospital'?'selected':''}>Hospital</option><option value="Clinic" ${existing?.customerType==='Clinic'?'selected':''}>Clinic</option><option value="Distributor" ${existing?.customerType==='Distributor'?'selected':''}>Distributor</option><option value="Other" ${existing?.customerType==='Other'?'selected':''}>Other</option></select></label><label>Drug Sale Licence No.<input id="cDslNo" ${readonlySalesmanEdit?'disabled':''} value="${esc(existing?.drugSaleLicenseNo||'')}"></label><label>Licence Type<input id="cLicenseType" ${readonlySalesmanEdit?'disabled':''} value="${esc(existing?.licenseType||'')}"></label><label>Licence Issue Date<input id="cLicenseIssue" type="date" ${readonlySalesmanEdit?'disabled':''} value="${existing?.licenseIssueDate?asDate(existing.licenseIssueDate)?.toISOString().slice(0,10)||'':''}"></label><label>Licence Expiry Date<input id="cLicenseExpiry" type="date" ${readonlySalesmanEdit?'disabled':''} value="${existing?.licenseExpiryDate?asDate(existing.licenseExpiryDate)?.toISOString().slice(0,10)||'':''}"></label><label>Licensing Authority<input id="cLicenseAuthority" ${readonlySalesmanEdit?'disabled':''} value="${esc(existing?.licensingAuthority||'')}"></label><label>Licence Verified<select id="cLicenseVerified" ${management?'':'disabled'}><option value="false" ${existing?.licenseVerified===true?'':'selected'}>No</option><option value="true" ${existing?.licenseVerified===true?'selected':''}>Yes</option></select></label><label>Licence Copy (optional, ≤500 KB)<input id="cLicenseFile" type="file" accept=".pdf,image/*" ${readonlySalesmanEdit?'disabled':''}></label>${schemeField}${existing?'':`<label>Opening Balance<input id="cOpening" type="number" step="0.01" value="0"></label>`}<label class="full">Address<textarea id="cAddress">${esc(existing?.address||'')}</textarea></label><div class="full help">Duplicate checks use customer name, phone and business/pharmacy name. Customer code is generated automatically. Salesmen cannot self-authorize complimentary schemes.</div><div class="full"><button class="btn primary">Save Customer</button></div></form>`);
  $('#customerForm').onsubmit=async e=>{
    e.preventDefault();
    const assignedSalesmanId=$('#cSalesman').value; if(!assignedSalesmanId)return toast('Select salesman.',true);
    try{
      const customerType=$('#cCustomerType')?.value||existing?.customerType||'Pharmacy';
      const licenceRequired=['Pharmacy','Medical Store','Hospital','Distributor'].includes(customerType);
      const drugSaleLicenseNo=$('#cDslNo')?.value?.trim()||existing?.drugSaleLicenseNo||'';
      if(!existing && licenceRequired && !drugSaleLicenseNo) throw new Error('Drug Sale Licence number is required for this customer type.');
      const newLicenseFile=$('#cLicenseFile')?.files?.[0]||null;
      const licenseAttachment=newLicenseFile?await readSmallAttachment(newLicenseFile):(existing?.licenseAttachment||null);
      if(existing){
        const data=can('salesman')
          ? {territory:$('#cTerritory').value.trim(),routeArea:$('#cTerritory').value.trim(),address:$('#cAddress').value.trim(),creditLimit:Number(existing.creditLimit||0),creditDays:Number(existing.creditDays||0),updatedAt:serverTimestamp()}
          : {customerName:$('#cName').value.trim(),shopName:$('#cShop').value.trim(),ownerName:$('#cName').value.trim(),phone:$('#cPhone').value.trim(),territory:$('#cTerritory').value.trim(),routeArea:$('#cTerritory').value.trim(),assignedSalesmanId,creditLimit:Number($('#cCreditLimit').value||0),creditDays:Number($('#cCreditDays').value||0),ntnCnic:$('#cTaxId').value.trim(),customerType,licenseRequired:licenceRequired,drugSaleLicenseNo,licenseType:$('#cLicenseType').value.trim(),licenseIssueDate:$('#cLicenseIssue').value?tsFromInput($('#cLicenseIssue').value):null,licenseExpiryDate:$('#cLicenseExpiry').value?tsFromInput($('#cLicenseExpiry').value):null,licensingAuthority:$('#cLicenseAuthority').value.trim(),licenseVerified:management&&$('#cLicenseVerified').value==='true',licenseAttachment,complimentarySchemeEligible:$('#cSchemeEligible').value==='true',address:$('#cAddress').value.trim(),updatedAt:serverTimestamp()};
        await updateDoc(doc(db,'customers',existing.id),data);
        await writeAudit('customer_updated','customer',existing.id,{customerCode:existing.customerCode||'',fields:can('salesman')?['territory','address']:['profile','complimentarySchemeEligible']});
        closeModal(); toast('Customer updated.'); return;
      }
      const customerName=$('#cName').value.trim(), shopName=$('#cShop').value.trim(), phone=$('#cPhone').value.trim(), customerRef=doc(collection(db,'customers')), counterRef=doc(db,'counters','customer');
      const duplicate=state.customers.find(x=>
        (customerName && normalizeKey(x.customerName||x.ownerName)===normalizeKey(customerName)) ||
        (shopName && normalizeKey(x.shopName)===normalizeKey(shopName)) ||
        (phone && normalizeKey(x.phone)===normalizeKey(phone))
      );
      if(duplicate) throw new Error(`Possible duplicate customer: ${duplicate.customerCode||''} ${duplicate.shopName||duplicate.customerName||''}`);
      const indexRefs=[customerName?doc(db,'customerIndex',idxId('name',customerName)):null,shopName?doc(db,'customerIndex',idxId('shop',shopName)):null,phone?doc(db,'customerIndex',idxId('phone',phone)):null].filter(Boolean);
      await runTransaction(db,async tx=>{
        const counterSnap=await tx.get(counterRef); const idxSnaps=[]; for(const ref of indexRefs)idxSnaps.push(await tx.get(ref)); if(idxSnaps.some(s=>s.exists()))throw new Error('Possible duplicate customer found by name, phone or business details.');
        const next=counterSnap.exists()?Number(counterSnap.data().next||1):1, customerCode=`CUST-${String(next).padStart(6,'0')}`, openingBalance=Number($('#cOpening').value||0), now=Timestamp.now();
        tx.set(counterRef,{next:next+1},{merge:true});
        tx.set(customerRef,{customerCode,customerName,shopName,ownerName:customerName,phone,territory:$('#cTerritory').value.trim(),routeArea:$('#cTerritory').value.trim(),assignedSalesmanId,creditLimit:Number($('#cCreditLimit').value||0),creditDays:Number($('#cCreditDays').value||0),ntnCnic:$('#cTaxId').value.trim(),customerType,licenseRequired:licenceRequired,drugSaleLicenseNo,licenseType:$('#cLicenseType').value.trim(),licenseIssueDate:$('#cLicenseIssue').value?tsFromInput($('#cLicenseIssue').value):null,licenseExpiryDate:$('#cLicenseExpiry').value?tsFromInput($('#cLicenseExpiry').value):null,licensingAuthority:$('#cLicenseAuthority').value.trim(),licenseVerified:management&&$('#cLicenseVerified').value==='true',licenseAttachment,complimentarySchemeEligible:canAuthorizeComplimentary()&&$('#cSchemeEligible').value==='true',openingBalance,currentBalance:openingBalance,address:$('#cAddress').value.trim(),active:true,createdBy:state.user.uid,createdAt:now,updatedAt:now});
        indexRefs.forEach(ref=>tx.set(ref,{customerId:customerRef.id,createdBy:state.user.uid,createdAt:now}));
        if(openingBalance!==0) ledgerEntry(tx,{customerId:customerRef.id,salesmanId:assignedSalesmanId,entryType:'opening_balance',sourceType:'customer',sourceId:customerRef.id,documentType:'opening',documentId:customerRef.id,documentNo:customerCode,transactionDate:now,debit:openingBalance>0?openingBalance:0,credit:openingBalance<0?-openingBalance:0,notes:'Opening balance'});
        auditSet(tx,'customer_created','customer',customerRef.id,{customerCode,shopName,openingBalance,complimentarySchemeEligible:canAuthorizeComplimentary()&&$('#cSchemeEligible').value==='true'});
      });
      closeModal();toast('Customer created.');
    }catch(err){toast(err.message,true);}
  };
}
function deactivateCustomer(id){
  if(!canDeactivateCustomer())return;
  const cust=state.customers.find(c=>c.id===id); if(!cust)return;
  showModal(`Delete / Archive ${cust.shopName||cust.customerCode}`,`<form id="deactivateCustomerForm" class="stack"><label>Mandatory reason<textarea id="customerDeactivateReason" required></textarea></label><div class="approval-note">Customer history, invoices, payments and ledger remain preserved for audit. The customer is removed from new sales selection.</div><button class="btn danger">Delete / Archive Customer</button></form>`);
  $('#deactivateCustomerForm').onsubmit=async e=>{e.preventDefault();const reason=$('#customerDeactivateReason').value.trim();if(!reason)return;const ref=doc(db,'customers',id);try{await runTransaction(db,async tx=>{const snap=await tx.get(ref);if(!snap.exists())throw new Error('Customer not found.');const now=Timestamp.now();tx.update(ref,{active:false,deactivatedBy:state.user.uid,deactivatedByName:state.me?.fullName||'',deactivatedAt:now,deactivationReason:reason,updatedAt:now});auditSet(tx,'customer_deactivated','customer',id,{customerCode:snap.data().customerCode||'',reason});});closeModal();toast('Customer deleted from active use; history preserved.');}catch(err){toast(err.message,true);}};
}

function renderLedger(){
  const visibleCustomers=state.customers;
  const selected=$('#ledgerCustomerFilter')?.value || visibleCustomers[0]?.id || '';
  const customer=visibleCustomers.find(c=>c.id===selected);
  if(!customer){$('#ledgerPage').innerHTML='<div class="empty">No accessible customers for ledger.</div>';return;}
  const raw=ledgerRowsForCustomer(selected); let running=0;
  const start=$('#ledgerStart')?.value||'', end=$('#ledgerEnd')?.value||'', invoice=$('#ledgerInvoice')?.value?.trim().toLowerCase()||'', pstatus=$('#ledgerPaymentStatus')?.value||'';
  const rows=raw.filter(r=>{const d=asDate(r.transactionDate),iso=d?d.toISOString().slice(0,10):'';return(!start||iso>=start)&&(!end||iso<=end)&&(!invoice||String(r.invoiceNo||r.documentNo||'').toLowerCase().includes(invoice))&&(!pstatus||String(r.paymentStatus||'')===pstatus);});
  const computed=rows.map(r=>{running+=Number(r.debit||0)-Number(r.credit||0);return{...r,running};});
  const totalSales=raw.filter(r=>['credit_sale','cash_sale'].includes(r.entryType)).reduce((a,r)=>a+Number(r.debit||0)-Number(r.credit||0),0), recovery=raw.filter(r=>r.entryType==='payment_received').reduce((a,r)=>a+Number(r.credit||0),0), outstanding=raw.reduce((a,r)=>a+Number(r.debit||0)-Number(r.credit||0),0), overdue=approvedSales().filter(s=>s.customerId===selected&&asDate(s.dueDate)&&asDate(s.dueDate)<new Date()&&Number(s.total||0)>Number(s.paidAmount||0)).reduce((a,s)=>a+Number(s.total||0)-Number(s.paidAmount||0),0);
  $('#ledgerPage').innerHTML=`<div class="section-head"><div><h3>Customer-Wise Ledger</h3><div class="muted">Automatically updated from approved invoices, payments and controlled adjustments.</div></div><div class="actions"><button id="printLedgerBtn" class="btn ghost">Print Statement</button><button id="downloadLedgerBtn" class="btn ghost">Download CSV</button>${canManageCustomers()?'<button id="ledgerAdjustBtn" class="btn primary">+ Adjustment / Note</button>':''}</div></div><div class="filter-grid"><label>Customer<select id="ledgerCustomerFilter">${visibleCustomers.map(c=>`<option value="${c.id}" ${c.id===selected?'selected':''}>${esc(c.customerCode||'')} ${esc(c.shopName||c.customerName||'')}</option>`).join('')}</select></label><label>From<input id="ledgerStart" type="date" value="${esc(start)}"></label><label>To<input id="ledgerEnd" type="date" value="${esc(end)}"></label><label>Invoice #<input id="ledgerInvoice" value="${esc(invoice)}"></label><label>Payment Status<select id="ledgerPaymentStatus"><option value="">All</option><option value="unpaid" ${pstatus==='unpaid'?'selected':''}>Unpaid</option><option value="partial" ${pstatus==='partial'?'selected':''}>Partial</option><option value="paid" ${pstatus==='paid'?'selected':''}>Paid</option></select></label></div><div class="metric-grid"><div class="metric-box"><small>Total Sales</small><strong>${money(totalSales)}</strong></div><div class="metric-box"><small>Total Recovery</small><strong>${money(recovery)}</strong></div><div class="metric-box"><small>Outstanding</small><strong>${money(outstanding)}</strong></div><div class="metric-box"><small>Overdue</small><strong>${money(overdue)}</strong></div></div><div class="card"><b>${esc(customer.customerCode||'')} — ${esc(customer.shopName||customer.customerName||'')}</b><div class="metric-note">Opening ${money(customer.openingBalance||0)} • Credit limit ${money(customer.creditLimit||0)} • Credit days ${fmt(customer.creditDays)}</div></div><div class="table-wrap" style="margin-top:12px"><table class="table"><thead><tr><th>Date</th><th>Type</th><th>Document</th><th>Invoice</th><th>Paid Units</th><th>Free Units</th><th>Delivered</th><th>Debit</th><th>Credit</th><th>Running Balance</th><th>Due</th><th>Notes</th><th>Actions</th></tr></thead><tbody>${computed.map(r=>`<tr><td>${date(r.transactionDate)}</td><td>${esc(String(r.entryType||'').replaceAll('_',' '))}</td><td>${r.sourceType==='sale'?`<button class="btn link small" data-ledger-invoice="${r.sourceId}">${esc(r.documentNo||'')}</button>`:`<button class="btn link small" data-ledger-entry="${r.id}">${esc(r.documentNo||'Document')}</button>`}</td><td>${esc(r.invoiceNo||'')}</td><td>${Number(r.paidUnits||0)?fmt(r.paidUnits):''}</td><td>${Number(r.complimentaryUnits||0)?fmt(r.complimentaryUnits):''}</td><td>${Number(r.totalDeliveredUnits||0)?fmt(r.totalDeliveredUnits):''}</td><td class="ledger-positive">${Number(r.debit||0)?money(r.debit):''}</td><td class="ledger-negative">${Number(r.credit||0)?money(r.credit):''}</td><td class="ledger-balance">${money(r.running)}</td><td>${date(r.dueDate)}</td><td>${esc(r.notes||'')}${r.correctionNote?`<div class="metric-note">Correction: ${esc(r.correctionNote)}</div>`:''}</td><td><div class="actions">${canEditOperational()?`<button class="btn ghost small" data-ledger-edit="${r.id}">Edit</button><button class="btn danger small" data-ledger-delete="${r.id}">Delete</button>`:''}</div></td></tr>`).join('')||'<tr><td colspan="13" class="empty">No ledger entries in this filter.</td></tr>'}</tbody></table></div>`;
  const rerender=()=>renderLedger(); $('#ledgerCustomerFilter').onchange=rerender; $('#ledgerStart').onchange=rerender; $('#ledgerEnd').onchange=rerender; $('#ledgerInvoice').oninput=rerender; $('#ledgerPaymentStatus').onchange=rerender; $$('[data-ledger-invoice]').forEach(b=>b.onclick=()=>openInvoice(b.dataset.ledgerInvoice)); $$('[data-ledger-entry]').forEach(b=>b.onclick=()=>openLedgerLinkedDocument(selected,b.dataset.ledgerEntry)); $$('[data-ledger-edit]').forEach(b=>b.onclick=()=>editLedgerRecord(selected,b.dataset.ledgerEdit)); $$('[data-ledger-delete]').forEach(b=>b.onclick=()=>deleteLedgerRecord(selected,b.dataset.ledgerDelete));
  $('#printLedgerBtn').onclick=()=>printCustomerStatement(customer,computed,outstanding); $('#downloadLedgerBtn').onclick=()=>downloadLedgerCsv(customer,computed); if($('#ledgerAdjustBtn'))$('#ledgerAdjustBtn').onclick=()=>openLedgerAdjustment(customer.id);
}


function editLedgerRecord(customerId,id){
  if(!canEditOperational())return;const entry=ledgerRowsForCustomer(customerId).find(r=>String(r.id)===String(id));if(!entry)return;
  showModal('Edit Ledger Entry',`<form id="ledgerEditForm" class="form-grid"><label>Document<input value="${esc(entry.documentNo||entry.invoiceNo||'')}" disabled></label><label>Amount<input value="Debit ${money(entry.debit||0)} / Credit ${money(entry.credit||0)}" disabled></label><label class="full">Correction Note<textarea id="ledgerCorrectionNote" required>${esc(entry.correctionNote||'')}</textarea></label><div class="full help">Debit/credit values are immutable. Use Delete/Void to create a reversal when a manual entry is wrong.</div><div class="full"><button class="btn primary">Save Correction Note</button></div></form>`);
  $('#ledgerEditForm').onsubmit=async e=>{e.preventDefault();try{await updateDoc(doc(db,'ledgerEntries',id),{correctionNote:$('#ledgerCorrectionNote').value.trim(),correctedBy:state.user.uid,correctedAt:Timestamp.now()});await writeAudit('ledger_entry_annotated','ledger',id,{customerId,documentNo:entry.documentNo||''});closeModal();toast('Ledger correction note saved.');}catch(err){toast(err.message,true);}};
}
function deleteLedgerRecord(customerId,id){
  if(!canEditOperational())return;const entry=ledgerRowsForCustomer(customerId).find(r=>String(r.id)===String(id));if(!entry)return;
  if(entry.sourceType==='sale'&&entry.sourceId)return deleteInvoiceRecord(entry.sourceId);
  if(entry.sourceType==='payment'&&entry.sourceId)return deletePaymentRecord(entry.sourceId);
  if(entry.sourceType!=='adjustment')return toast('This is a system-generated ledger row. Delete/reverse its original source transaction.',true);
  if(entry.voided===true)return toast('Ledger entry already voided.',true);
  showModal('Delete / Void Ledger Entry',`<form id="voidLedgerForm" class="stack"><div class="danger-note">A reversal entry will be posted; original audit history remains.</div><label>Mandatory reason<textarea id="voidLedgerReason" required></textarea></label><button class="btn danger">Delete / Void Entry</button></form>`);
  $('#voidLedgerForm').onsubmit=async e=>{e.preventDefault();const reason=$('#voidLedgerReason').value.trim();if(!reason)return;const lRef=doc(db,'ledgerEntries',id),cRef=doc(db,'customers',customerId);try{await runTransaction(db,async tx=>{const [ls,cs]=await Promise.all([tx.get(lRef),tx.get(cRef)]);if(!ls.exists()||!cs.exists())throw new Error('Ledger/customer missing.');const live=ls.data();if(live.voided===true)throw new Error('Already voided.');const effect=Number(live.debit||0)-Number(live.credit||0),cust=cs.data(),now=Timestamp.now();tx.update(cRef,{currentBalance:Number(cust.currentBalance||0)-effect,updatedAt:now});tx.update(lRef,{voided:true,voidReason:reason,voidedBy:state.user.uid,voidedAt:now});ledgerEntry(tx,{customerId,salesmanId:live.salesmanId||cust.assignedSalesmanId||'',entryType:'ledger_void_reversal',sourceType:'ledger_void',sourceId:id,documentType:'ledger_reversal',documentId:id,documentNo:`VOID-${live.documentNo||id}`,invoiceNo:live.invoiceNo||'',transactionDate:now,debit:Number(live.credit||0),credit:Number(live.debit||0),notes:`Void ledger entry: ${reason}`});auditSet(tx,'ledger_entry_voided','ledger',id,{customerId,reason,debit:live.debit||0,credit:live.credit||0});});closeModal();toast('Ledger entry voided with reversal.');}catch(err){toast(err.message,true);}};
}
function openLedgerLinkedDocument(customerId,entryId){
  const entry=ledgerRowsForCustomer(customerId).find(r=>String(r.id)===String(entryId)); if(!entry)return;
  const payment=entry.sourceType==='payment'?state.payments.find(p=>p.id===entry.sourceId):null;
  showModal(`Ledger Document — ${entry.documentNo||entry.invoiceNo||entry.entryType}`,`<div class="card"><div class="two-col"><div><b>Type:</b> ${esc(String(entry.entryType||'').replaceAll('_',' '))}<br><b>Date:</b> ${date(entry.transactionDate)}<br><b>Document:</b> ${esc(entry.documentNo||'')}<br><b>Invoice:</b> ${esc(entry.invoiceNo||'—')}</div><div><b>Debit:</b> ${money(entry.debit||0)}<br><b>Credit:</b> ${money(entry.credit||0)}<br><b>Paid Units:</b> ${fmt(entry.paidUnits||0)}<br><b>Free Units:</b> ${fmt(entry.complimentaryUnits||0)}</div></div>${payment?`<hr><p><b>Payment Method:</b> ${esc(payment.method||'')}<br><b>Reference:</b> ${esc(payment.reference||'')}<br><b>Entered By:</b> ${esc(profileName(payment.enteredBy))}</p>`:''}<p><b>Notes:</b> ${esc(entry.notes||'')}</p><div class="metric-note">Linked document ID: ${esc(entry.documentId||entry.sourceId||entry.id||'')}</div></div>`);
}

function printCustomerStatement(customer,rows,balance){
  const body=`<h2>${esc(COMPANY_NAME)} — Customer Statement</h2><p><b>${esc(customer.customerCode||'')}</b> ${esc(customer.shopName||customer.customerName||'')}</p><p>${esc(customer.address||'')} ${esc(customer.phone||'')}</p><table><thead><tr><th>Date</th><th>Type</th><th>Document</th><th>Paid Units</th><th>Free Units</th><th>Delivered</th><th>Debit</th><th>Credit</th><th>Balance</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${date(r.transactionDate)}</td><td>${esc(r.entryType)}</td><td>${esc(r.documentNo||'')}</td><td>${fmt(r.paidUnits||0)}</td><td>${fmt(r.complimentaryUnits||0)}</td><td>${fmt(r.totalDeliveredUnits||0)}</td><td>${money(r.debit||0)}</td><td>${money(r.credit||0)}</td><td>${money(r.running)}</td></tr>`).join('')}</tbody></table><h3>Closing Balance: ${money(balance)}</h3>`; const w=window.open('','_blank','width=1000,height=760');if(!w)return toast('Allow popups to print statements.',true);w.document.write(`<html><head><title>Customer Statement</title><style>body{font-family:Arial;padding:28px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #bbb;padding:7px}</style></head><body>${body}<script>window.onload=()=>window.print()<\/script></body></html>`);w.document.close();
}
function downloadLedgerCsv(customer,rows){const data=[['Date','Type','Document','Invoice','Paid Units','Complimentary Units','Total Delivered','Debit','Credit','Running Balance','Due','Notes'],...rows.map(r=>[date(r.transactionDate),r.entryType,r.documentNo||'',r.invoiceNo||'',r.paidUnits||0,r.complimentaryUnits||0,r.totalDeliveredUnits||0,r.debit||0,r.credit||0,r.running,date(r.dueDate),r.notes||''])];const csv=data.map(row=>row.map(v=>`"${String(v??'').replace(/"/g,'""')}"`).join(',')).join('\n');downloadBlob(csv,`${customer.customerCode||'customer'}-ledger-${todayISO()}.csv`,'text/csv');}
function openLedgerAdjustment(customerId){
  const cust=state.customers.find(c=>c.id===customerId);if(!cust||!canManageCustomers())return;
  showModal('Ledger Adjustment / Note',`<form id="ledgerAdjustmentForm" class="form-grid"><label>Type<select id="laType"><option value="debit_note">Debit Note</option><option value="credit_note">Credit Note</option><option value="sales_return">Sales Return</option><option value="approved_adjustment_debit">Approved Adjustment +</option><option value="approved_adjustment_credit">Approved Adjustment -</option></select></label><label>Date<input id="laDate" type="date" value="${todayISO()}"></label><label>Amount<input id="laAmount" type="number" min="0.01" step="0.01" required></label><label>Reference / Document<input id="laDoc" required></label><label class="full">Reason / Notes<textarea id="laNotes" required></textarea></label><div class="full"><button class="btn primary">Post Approved Entry</button></div></form>`);
  $('#ledgerAdjustmentForm').onsubmit=async e=>{e.preventDefault();const amount=Number($('#laAmount').value||0),type=$('#laType').value,credit=['credit_note','sales_return','approved_adjustment_credit'].includes(type),ref=doc(db,'customers',customerId);if(amount<=0)return;try{await runTransaction(db,async tx=>{const snap=await tx.get(ref);if(!snap.exists())throw new Error('Customer not found.');const cur=snap.data(),base=Number.isFinite(Number(cur.currentBalance))?Number(cur.currentBalance):customerOutstanding(customerId),delta=credit?-amount:amount,now=Timestamp.now();tx.update(ref,{currentBalance:base+delta,updatedAt:now});ledgerEntry(tx,{customerId,salesmanId:cur.assignedSalesmanId||'',entryType:type,sourceType:'adjustment',sourceId:'',documentType:type,documentId:'',documentNo:$('#laDoc').value.trim(),transactionDate:tsFromInput($('#laDate').value),debit:credit?0:amount,credit:credit?amount:0,status:'approved',approvedBy:state.user.uid,approvedAt:now,notes:$('#laNotes').value.trim()});auditSet(tx,'ledger_adjustment_posted','customer',customerId,{type,amount,documentNo:$('#laDoc').value.trim(),notes:$('#laNotes').value.trim()});});closeModal();toast('Ledger entry posted.');}catch(err){toast(err.message,true);}};
}


function sampleBatches(productId){
  const t=new Date();t.setHours(0,0,0,0);
  return state.regBatches.filter(b=>b.productId===productId&&b.status==='saleable'&&Number(b.availableQty||0)>0&&(!b.expiryDate||(asDate(b.expiryDate)||new Date(0))>=t))
    .sort((a,b)=>(asDate(a.expiryDate)?.getTime()||8640000000000000)-(asDate(b.expiryDate)?.getTime()||8640000000000000));
}
function sampleBatchQty(productId){return sampleBatches(productId).reduce((n,b)=>n+Number(b.availableQty||0),0);}
function renderSamples(){
  if(!canViewSamples())return;
  const term=($('#sampleSearch')?.value||'').trim().toLowerCase(), start=$('#sampleStart')?.value||'', end=$('#sampleEnd')?.value||'', staff=$('#sampleStaff')?.value||'';
  const rows=state.samples.filter(s=>{const iso=asDate(s.sampleDate)?.toISOString().slice(0,10)||'',blob=[s.sampleNo,s.recipientName,s.location,s.productName,s.issuedByName].join(' ').toLowerCase();return(!term||blob.includes(term))&&(!start||iso>=start)&&(!end||iso<=end)&&(!staff||s.issuedById===staff);});
  const active=rows.filter(s=>s.status!=='reversed'), month=new Date(new Date().getFullYear(),new Date().getMonth(),1), monthRows=state.samples.filter(s=>s.status!=='reversed'&&(asDate(s.sampleDate)||new Date(0))>=month);
  const users=state.users.filter(u=>u.active!==false&&['salesman','marketing_director','erp_manager','admin','inventory'].includes(u.role));
  $('#samplesPage').innerHTML='<div class="section-head"><div><h3>'+(can('salesman')?'My Samples':'Sample Distribution Register')+'</h3><div class="muted">Who gave what sample, to whom, quantity, batch and automatic product-cost value.</div></div>'+(canManageSamples()?'<button id="addSampleBtn" class="btn primary">+ Add Sample</button>':'')+'</div>'+
  '<div class="metric-grid"><div class="metric-box"><small>Filtered Cost</small><strong>'+money(active.reduce((a,s)=>a+Number(s.totalCost||0),0))+'</strong></div><div class="metric-box"><small>Filtered Units</small><strong>'+fmt(active.reduce((a,s)=>a+Number(s.qty||0),0))+'</strong></div><div class="metric-box"><small>This Month Cost</small><strong>'+money(monthRows.reduce((a,s)=>a+Number(s.totalCost||0),0))+'</strong></div><div class="metric-box"><small>This Month Units</small><strong>'+fmt(monthRows.reduce((a,s)=>a+Number(s.qty||0),0))+'</strong></div></div>'+
  '<div class="filter-grid"><label>Search<input id="sampleSearch" value="'+esc(term)+'" placeholder="recipient / product / sample no."></label><label>From<input id="sampleStart" type="date" value="'+esc(start)+'"></label><label>To<input id="sampleEnd" type="date" value="'+esc(end)+'"></label>'+(canManageSamples()?'<label>Given By<select id="sampleStaff"><option value="">All</option>'+users.map(u=>'<option value="'+u.id+'" '+(staff===u.id?'selected':'')+'>'+esc(u.fullName)+'</option>').join('')+'</select></label>':'')+'</div>'+
  '<div class="table-wrap"><table class="table"><thead><tr><th>No.</th><th>Date</th><th>Given By</th><th>Given To</th><th>Location</th><th>Product</th><th>Batch</th><th>Qty</th><th>Unit Cost</th><th>Total Cost</th><th>Status</th><th>Actions</th></tr></thead><tbody>'+
  rows.map(s=>'<tr><td><b>'+esc(s.sampleNo||s.id)+'</b></td><td>'+date(s.sampleDate)+'</td><td>'+esc(s.issuedByName||profileName(s.issuedById))+'</td><td><b>'+esc(s.recipientName||'')+'</b><div class="metric-note">'+esc(s.recipientType||'')+'</div></td><td>'+esc(s.location||'')+'</td><td>'+esc(s.productName||productName(s.productId))+'</td><td>'+(s.batchAllocations||[]).map(a=>esc(a.batchNo||'')+' ('+fmt(a.qty)+')').join('<br>')+'</td><td>'+fmt(s.qty)+'</td><td>'+money(s.unitCost)+'</td><td><b>'+money(s.totalCost)+'</b></td><td>'+(s.status==='reversed'?'<span class="badge status-cancelled">Reversed</span>':'<span class="badge status-approved">Issued</span>')+'</td><td>'+(canManageSamples()?'<div class="actions"><button class="btn ghost small" data-sample-edit="'+s.id+'">Edit</button>'+(s.status!=='reversed'?'<button class="btn danger small" data-sample-delete="'+s.id+'">Delete</button>':'')+'</div>':'View only')+'</td></tr>').join('')+
  (rows.length?'':'<tr><td colspan="12" class="empty">No sample entries.</td></tr>')+'</tbody></table></div>'+
  (canManageSamples()?'<div class="section-head"><h3>Cost by Staff — This Month</h3></div><div class="table-wrap"><table class="table"><thead><tr><th>Staff</th><th>Entries</th><th>Units</th><th>Cost</th></tr></thead><tbody>'+users.map(u=>{const rr=monthRows.filter(s=>s.issuedById===u.id);return rr.length?'<tr><td>'+esc(u.fullName)+'</td><td>'+rr.length+'</td><td>'+fmt(rr.reduce((a,s)=>a+Number(s.qty||0),0))+'</td><td><b>'+money(rr.reduce((a,s)=>a+Number(s.totalCost||0),0))+'</b></td></tr>':'';}).join('')+'</tbody></table></div>':'');
  const rr=()=>renderSamples();if($('#sampleSearch'))$('#sampleSearch').oninput=rr;if($('#sampleStart'))$('#sampleStart').onchange=rr;if($('#sampleEnd'))$('#sampleEnd').onchange=rr;if($('#sampleStaff'))$('#sampleStaff').onchange=rr;
  if($('#addSampleBtn'))$('#addSampleBtn').onclick=openSampleForm;
  $('[data-sample-edit]').forEach(b=>b.onclick=()=>openSampleEdit(b.dataset.sampleEdit));
  $('[data-sample-delete]').forEach(b=>b.onclick=()=>reverseSample(b.dataset.sampleDelete));
}
function openSampleForm(){
  if(!canManageSamples())return;
  const products=activeProducts().filter(p=>p.controlledDrug!==true),users=state.users.filter(u=>u.active!==false&&['salesman','marketing_director','erp_manager','admin','inventory'].includes(u.role)),customers=state.customers.filter(c=>c.active!==false);
  if(!products.length)return toast('No eligible active product for samples.',true);
  showModal('Add Sample','<form id="sampleForm" class="form-grid"><label>Date<input id="smDate" type="date" value="'+todayISO()+'" required></label><label>Given By<select id="smStaff" required><option value="">Select</option>'+users.map(u=>'<option value="'+u.id+'">'+esc(u.fullName)+'</option>').join('')+'</select></label><label>Existing Customer (optional)<select id="smCustomer"><option value="">Manual recipient</option>'+customers.map(c=>'<option value="'+c.id+'">'+esc(c.customerCode||'')+' '+esc(c.shopName||c.customerName||'')+'</option>').join('')+'</select></label><label>Recipient Type<select id="smType"><option>Pharmacy</option><option>Medical Store</option><option>Doctor</option><option>Clinic</option><option>Hospital</option><option>Distributor</option><option>Other</option></select></label><label>Given To<input id="smRecipient" required></label><label>Contact<input id="smContact"></label><label>Area / Location<input id="smLocation" required></label><label>Product<select id="smProduct" required><option value="">Select</option>'+products.map(p=>'<option value="'+p.id+'">'+esc(p.name)+' — Cost '+money(p.costPrice)+'</option>').join('')+'</select></label><label>Sample Qty<input id="smQty" type="number" min="1" step="1" required></label><label>Unit Cost<input id="smUnitCost" disabled></label><label>Total Cost<input id="smTotalCost" disabled></label><label>Purpose<input id="smPurpose" placeholder="Promotion / doctor visit"></label><label class="full">Notes<textarea id="smNotes"></textarea></label><div class="full help">Cost = Product Cost Price × Sample Qty. FEFO batch stock will be deducted automatically. Controlled-drug products are excluded.</div><div class="full"><button class="btn primary">Issue Sample & Deduct Stock</button></div></form>');
  const recalc=()=>{const p=state.products.find(x=>x.id===$('#smProduct').value),qty=Number($('#smQty').value||0),uc=Number(p?.costPrice||0);$('#smUnitCost').value=money(uc);$('#smTotalCost').value=money(uc*qty);};
  $('#smProduct').onchange=recalc;$('#smQty').oninput=recalc;
  $('#smCustomer').onchange=()=>{const x=state.customers.find(c=>c.id===$('#smCustomer').value);if(!x)return;$('#smRecipient').value=x.shopName||x.customerName||'';$('#smContact').value=x.phone||'';$('#smLocation').value=x.territory||x.routeArea||x.address||'';if(['Pharmacy','Medical Store','Doctor','Clinic','Hospital','Distributor','Other'].includes(x.customerType))$('#smType').value=x.customerType;};
  $('#sampleForm').onsubmit=saveSample;recalc();
}
async function saveSample(e){
  e.preventDefault();if(!canManageSamples())return;
  const productId=$('#smProduct').value,p=state.products.find(x=>x.id===productId),qty=Math.floor(Number($('#smQty').value||0)),issuedById=$('#smStaff').value,staff=state.users.find(x=>x.id===issuedById),recipient=$('#smRecipient').value.trim(),location=$('#smLocation').value.trim();
  if(!p||qty<=0||!staff||!recipient||!location)return toast('Complete product, quantity, staff, recipient and location.',true);
  const batches=sampleBatches(productId);let rem=qty,plan=[];for(const b of batches){if(rem<=0)break;const take=Math.min(rem,Number(b.availableQty||0));if(take>0){plan.push({batchId:b.id,batchNo:b.batchNo||'',expiryDate:b.expiryDate||null,qty:take});rem-=take;}}if(rem>0)return toast(p.name+': only '+fmt(qty-rem)+' saleable batch units available.',true);
  const ref=doc(collection(db,'samples')),now=Timestamp.now(),sampleNo='SMP-'+todayISO().replaceAll('-','')+'-'+ref.id.slice(0,5).toUpperCase();
  try{await runTransaction(db,async tx=>{const ps=await tx.get(doc(db,'products',productId));if(!ps.exists())throw new Error('Product not found.');const live=ps.data();if(live.controlledDrug===true)throw new Error('Controlled-drug samples are blocked.');if(Number(live.stockQty||0)<qty)throw new Error('Insufficient product stock.');const snaps=new Map();for(const a of plan)snaps.set(a.batchId,await tx.get(doc(db,'inventoryBatches',a.batchId)));for(const a of plan){const bs=snaps.get(a.batchId);if(!bs.exists())throw new Error('Batch not found.');const b=bs.data();if(b.status!=='saleable'||Number(b.availableQty||0)<a.qty)throw new Error('Batch stock changed; reopen form.');if(b.expiryDate&&(asDate(b.expiryDate)||new Date(0))<new Date(new Date().toDateString()))throw new Error('Expired batch cannot be sampled.');}const newStock=Number(live.stockQty||0)-qty,unitCost=Number(live.costPrice||0),totalCost=unitCost*qty;tx.update(doc(db,'products',productId),{stockQty:newStock,lastSampleId:ref.id,lastSampleAt:now,updatedAt:now});for(const a of plan){const b=snaps.get(a.batchId).data();tx.update(doc(db,'inventoryBatches',a.batchId),{availableQty:Number(b.availableQty||0)-a.qty,lastSampleId:ref.id,lastIssueAt:now,updatedAt:now});}tx.set(doc(collection(db,'stockMovements')),{productId,productName:live.name,batchAllocations:plan,movementType:'sample_issue',qtyChange:-qty,balanceAfter:newStock,refType:'sample',refId:ref.id,notes:'Sample '+sampleNo+' issued by '+staff.fullName+' to '+recipient,enteredBy:state.user.uid,createdAt:now});tx.set(ref,{sampleNo,sampleDate:tsFromInput($('#smDate').value),issuedById,issuedByName:staff.fullName||'',customerId:$('#smCustomer').value||'',recipientType:$('#smType').value,recipientName:recipient,recipientContact:$('#smContact').value.trim(),location,productId,productName:live.name,sku:live.sku||'',qty,unitCost,totalCost,batchAllocations:plan,purpose:$('#smPurpose').value.trim(),notes:$('#smNotes').value.trim(),status:'issued',costBasis:'product_cost_price',createdBy:state.user.uid,createdByName:state.me?.fullName||'',createdAt:now,updatedAt:now});auditSet(tx,'sample_issued','sample',ref.id,{sampleNo,issuedById,recipientName:recipient,productId,qty,totalCost});});closeModal();toast('Sample issued. Cost '+money(Number(p.costPrice||0)*qty)+'.');}catch(err){toast(err.message,true);}
}
function openSampleEdit(id){
  if(!canManageSamples())return;const s=state.samples.find(x=>x.id===id);if(!s)return;const users=state.users.filter(u=>u.active!==false&&['salesman','marketing_director','erp_manager','admin','inventory'].includes(u.role));
  showModal('Edit Sample — '+(s.sampleNo||''),'<form id="sampleEditForm" class="form-grid"><label>Date<input id="seDate" type="date" value="'+(asDate(s.sampleDate)?.toISOString().slice(0,10)||todayISO())+'"></label><label>Given By<select id="seStaff">'+users.map(u=>'<option value="'+u.id+'" '+(u.id===s.issuedById?'selected':'')+'>'+esc(u.fullName)+'</option>').join('')+'</select></label><label>Recipient Type<input id="seType" value="'+esc(s.recipientType||'')+'"></label><label>Given To<input id="seRecipient" value="'+esc(s.recipientName||'')+'" required></label><label>Contact<input id="seContact" value="'+esc(s.recipientContact||'')+'"></label><label>Location<input id="seLocation" value="'+esc(s.location||'')+'" required></label><label>Purpose<input id="sePurpose" value="'+esc(s.purpose||'')+'"></label><label class="full">Notes<textarea id="seNotes">'+esc(s.notes||'')+'</textarea></label><label class="full">Reason for Edit<textarea id="seReason" required></textarea></label><div class="full help">Product, quantity, batch and cost are locked. If wrong, Delete/Reverse this entry and create a correct one.</div><div class="full"><button class="btn primary">Save Edit</button></div></form>');
  $('#sampleEditForm').onsubmit=async e=>{e.preventDefault();const staff=state.users.find(u=>u.id===$('#seStaff').value),reason=$('#seReason').value.trim();if(!staff||!reason)return;try{await updateDoc(doc(db,'samples',id),{sampleDate:tsFromInput($('#seDate').value),issuedById:staff.id,issuedByName:staff.fullName||'',recipientType:$('#seType').value.trim(),recipientName:$('#seRecipient').value.trim(),recipientContact:$('#seContact').value.trim(),location:$('#seLocation').value.trim(),purpose:$('#sePurpose').value.trim(),notes:$('#seNotes').value.trim(),editReason:reason,editedBy:state.user.uid,editedByName:state.me?.fullName||'',editedAt:Timestamp.now(),updatedAt:Timestamp.now()});await writeAudit('sample_edited','sample',id,{sampleNo:s.sampleNo||'',reason});closeModal();toast('Sample record updated.');}catch(err){toast(err.message,true);}};
}
function reverseSample(id){
  if(!canManageSamples())return;const s=state.samples.find(x=>x.id===id);if(!s||s.status==='reversed')return;
  showModal('Delete / Reverse '+(s.sampleNo||'Sample'),'<form id="sampleReverseForm" class="stack"><div class="danger-note">Recorded batch quantity will be restored. If the batch is expired/non-saleable it stays non-saleable and is not added to saleable product stock.</div><label>Mandatory reason<textarea id="sampleReverseReason" required></textarea></label><button class="btn danger">Delete / Reverse Sample</button></form>');
  $('#sampleReverseForm').onsubmit=async e=>{e.preventDefault();const reason=$('#sampleReverseReason').value.trim();if(!reason)return;const sr=doc(db,'samples',id),pr=doc(db,'products',s.productId);try{await runTransaction(db,async tx=>{const ss=await tx.get(sr),ps=await tx.get(pr);if(!ss.exists()||!ps.exists())throw new Error('Sample/product missing.');const cur=ss.data();if(cur.status==='reversed')throw new Error('Already reversed.');const snaps=new Map();for(const a of cur.batchAllocations||[])snaps.set(a.batchId,await tx.get(doc(db,'inventoryBatches',a.batchId)));const now=Timestamp.now(),today=new Date();today.setHours(0,0,0,0);let restore=0;for(const a of cur.batchAllocations||[]){const bs=snaps.get(a.batchId);if(!bs?.exists())continue;const b=bs.data(),qv=Number(a.qty||0),ok=b.status==='saleable'&&(!b.expiryDate||(asDate(b.expiryDate)||new Date(0))>=today);tx.update(doc(db,'inventoryBatches',a.batchId),{availableQty:Number(b.availableQty||0)+qv,lastSampleReturnAt:now,updatedAt:now});if(ok)restore+=qv;}const p=ps.data(),newStock=Number(p.stockQty||0)+restore;tx.update(pr,{stockQty:newStock,updatedAt:now});tx.set(doc(collection(db,'stockMovements')),{productId:s.productId,productName:p.name,batchAllocations:cur.batchAllocations||[],movementType:'sample_issue_reversal',qtyChange:restore,balanceAfter:newStock,refType:'sample',refId:id,notes:'Sample '+(cur.sampleNo||id)+' reversed: '+reason,enteredBy:state.user.uid,createdAt:now});tx.update(sr,{status:'reversed',reversalReason:reason,reversedBy:state.user.uid,reversedByName:state.me?.fullName||'',reversedAt:now,updatedAt:now});auditSet(tx,'sample_reversed','sample',id,{sampleNo:cur.sampleNo||'',reason,qty:cur.qty||0,totalCost:cur.totalCost||0});});closeModal();toast('Sample reversed and batch stock restored.');}catch(err){toast(err.message,true);}};
}

function renderInventory(){
  if(!can('admin','marketing_director','erp_manager','inventory')) return;
  const movements=state.movements.filter(m=>m.hiddenOperational!==true && !state.sales.some(s=>isOperationallyHiddenSale(s)&&s.id===m.refId)).slice(0,100);
  $('#inventoryPage').innerHTML=`<div class="section-head"><div><h3>Inventory</h3><div class="muted">Live product stock. Supplier receipts add stock through a recorded GRN; draft invoices do not deduct stock. Batch adjustments require a reason.</div></div><div class="actions">${canManagementCreate()?'<button id="addProductBtn" class="btn primary">+ Add Product</button>':''}<button id="stockReceiveBtn" class="btn primary">+ Receive Stock (GRN)</button><button id="stockAdjustBtn" class="btn ghost">+ Batch Adjustment</button></div><div class="muted">Quarantined units are physically recorded but excluded from saleable stock until authorized QA release.</div></div><div class="table-wrap"><table class="table"><thead><tr><th>SKU</th><th>Product</th><th>Category</th><th>Pack</th><th>Stock</th><th>Saleable Batches</th><th>Quarantine (Blocked)</th><th>Low Alert</th><th>MRP</th><th>Sale Price</th><th>Scheme</th><th>Status</th><th>Actions</th></tr></thead><tbody>${state.products.map(p=>`<tr><td>${esc(p.sku||'')}</td><td><b>${esc(p.name)}</b></td><td>${esc(p.category||'—')}</td><td>${esc(p.packSize||'—')}</td><td><b>${fmt(p.stockQty)}</b></td><td>${(()=>{const sum=state.regBatches.filter(b=>b.productId===p.id&&b.status==='saleable'&&(!b.expiryDate||(asDate(b.expiryDate)||new Date(0))>=new Date(new Date().toDateString()))).reduce((n,b)=>n+Number(b.availableQty||0),0);return `<span class="${Math.abs(sum-Number(p.stockQty||0))>0.0001?'status-cancelled':''}">${fmt(sum)}</span>${Math.abs(sum-Number(p.stockQty||0))>0.0001?'<div class="metric-note">Mismatch — verify GRN / opening batch</div>':''}`})()}</td><td><b>${fmt(state.regBatches.filter(b=>b.productId===p.id&&b.status==='quarantine').reduce((n,b)=>n+Number(b.availableQty||0),0))}</b></td><td>${fmt(p.lowStockThreshold)}</td><td>${money(p.mrp)}</td><td>${money(p.salePrice)}</td><td>${fmt(p.schemeBuy)}+${fmt(p.schemeFree)}</td><td>${p.active===false?'<span class="badge status-cancelled">Archived</span>':'<span class="badge status-approved">Active</span>'}</td><td><div class="actions">${canEditOperational()?`<button class="btn ghost small" data-product-edit="${p.id}">Edit</button><button class="btn danger small" data-product-delete="${p.id}">Delete</button>`:''}</div></td></tr>`).join('')||'<tr><td colspan="13" class="empty">No products yet.</td></tr>'}</tbody></table></div><div class="section-head"><h3>Recent Stock Movements</h3></div><div class="table-wrap"><table class="table"><thead><tr><th>Date</th><th>Product</th><th>Type</th><th>Qty Change</th><th>Balance</th><th>Notes</th><th>Actions</th></tr></thead><tbody>${movements.map(m=>`<tr><td>${dt(m.createdAt)}</td><td>${esc(m.productName||productName(m.productId))}</td><td>${esc(m.movementType)}</td><td>${fmt(m.qtyChange)}</td><td>${fmt(m.balanceAfter)}</td><td>${esc(m.notes||'')}</td><td><div class="actions">${canEditOperational()?`<button class="btn ghost small" data-movement-edit="${m.id}">Edit</button><button class="btn danger small" data-movement-delete="${m.id}">Delete</button>`:''}</div></td></tr>`).join('')||'<tr><td colspan="7" class="empty">No stock movements.</td></tr>'}</tbody></table></div>`;
  if($('#addProductBtn')) $('#addProductBtn').onclick=openAddProductForm;
  $('#stockAdjustBtn').onclick=openStockForm;
  $('#stockReceiveBtn').onclick=openStockReceiptForm;
  $$('[data-product-edit]').forEach(b=>b.onclick=()=>openProductForm(b.dataset.productEdit));
  $$('[data-product-delete]').forEach(b=>b.onclick=()=>archiveProduct(b.dataset.productDelete));
  $$('[data-movement-edit]').forEach(b=>b.onclick=()=>editStockMovement(b.dataset.movementEdit));
  $$('[data-movement-delete]').forEach(b=>b.onclick=()=>voidStockMovement(b.dataset.movementDelete));
}

function archiveProduct(id){
  if(!canEditOperational())return;
  const p=state.products.find(x=>x.id===id);if(!p)return;
  showModal(`Delete / Archive ${p.name}`,`<form id="archiveProductForm" class="stack"><div class="approval-note">Product history, batches and past invoices will remain traceable. Product will be removed from new invoice selection.</div><label>Mandatory reason<textarea id="archiveProductReason" required></textarea></label><button class="btn danger">Delete / Archive Product</button></form>`);
  $('#archiveProductForm').onsubmit=async e=>{e.preventDefault();const reason=$('#archiveProductReason').value.trim();if(!reason)return;try{await updateDoc(doc(db,'products',id),{active:false,archived:true,archivedReason:reason,archivedBy:state.user.uid,archivedAt:Timestamp.now(),updatedAt:Timestamp.now()});await writeAudit('product_archived','product',id,{name:p.name,sku:p.sku||'',reason});closeModal();toast('Product archived; historical records preserved.');}catch(err){toast(err.message,true);}};
}
function editStockMovement(id){
  if(!canEditOperational())return;
  const m=state.movements.find(x=>x.id===id);if(!m)return;
  showModal('Edit Stock Movement Note',`<form id="movementEditForm" class="form-grid"><label>Product<input value="${esc(m.productName||productName(m.productId))}" disabled></label><label>Type<input value="${esc(m.movementType||'')}" disabled></label><label>Qty Change<input value="${fmt(m.qtyChange)}" disabled></label><label class="full">Correction / Notes<textarea id="movementEditNote" required>${esc(m.notes||'')}</textarea></label><div class="full help">Quantity cannot be silently edited after posting. Use Delete/Void for a reversible manual movement.</div><div class="full"><button class="btn primary">Save Note</button></div></form>`);
  $('#movementEditForm').onsubmit=async e=>{e.preventDefault();try{await updateDoc(doc(db,'stockMovements',id),{notes:$('#movementEditNote').value.trim(),editedBy:state.user.uid,editedAt:Timestamp.now()});await writeAudit('stock_movement_note_edited','stock_movement',id,{movementType:m.movementType,productId:m.productId});closeModal();toast('Stock movement note updated.');}catch(err){toast(err.message,true);}};
}
function voidStockMovement(id){
  if(!canEditOperational())return;
  const m=state.movements.find(x=>x.id===id);if(!m)return;
  const allowed=['adjustment_plus','adjustment_minus','damage'];
  if(!allowed.includes(m.movementType))return toast('This movement is system-linked. Delete/reverse the original invoice, GRN, return or recall instead.',true);
  showModal('Delete / Void Stock Movement',`<form id="voidMovementForm" class="stack"><div class="danger-note">This creates an equal opposite stock movement; the original record remains for audit.</div><label>Mandatory reason<textarea id="voidMovementReason" required></textarea></label><button class="btn danger">Delete / Void Movement</button></form>`);
  $('#voidMovementForm').onsubmit=async e=>{e.preventDefault();const reason=$('#voidMovementReason').value.trim();if(!reason)return;const pRef=doc(db,'products',m.productId),bRef=m.batchId?doc(db,'inventoryBatches',m.batchId):null,mRef=doc(db,'stockMovements',id),revRef=doc(collection(db,'stockMovements'));try{await runTransaction(db,async tx=>{const ps=await tx.get(pRef),bs=bRef?await tx.get(bRef):null,ms=await tx.get(mRef);if(!ps.exists()||!ms.exists())throw new Error('Movement/product not found.');if(ms.data().voided===true)throw new Error('Movement already voided.');const delta=-Number(ms.data().qtyChange||0),newProduct=Number(ps.data().stockQty||0)+delta;if(newProduct<0)throw new Error('Void would make product stock negative.');let newBatch=null;if(bRef&&bs?.exists()){newBatch=Number(bs.data().availableQty||0)+delta;if(newBatch<0)throw new Error('Void would make batch stock negative.');tx.update(bRef,{availableQty:newBatch,updatedAt:Timestamp.now()});}const now=Timestamp.now();tx.update(pRef,{stockQty:newProduct,updatedAt:now});tx.update(mRef,{voided:true,voidReason:reason,voidedBy:state.user.uid,voidedAt:now});tx.set(revRef,{productId:m.productId,productName:m.productName||productName(m.productId),batchId:m.batchId||'',batchNo:m.batchNo||'',movementType:'manual_movement_void',qtyChange:delta,balanceAfter:newProduct,batchBalanceAfter:newBatch,refType:'stock_movement_void',refId:id,notes:`Void of ${m.movementType}: ${reason}`,enteredBy:state.user.uid,createdAt:now});auditSet(tx,'stock_movement_voided','stock_movement',id,{reason,originalQty:Number(m.qtyChange||0),reversalQty:delta});});closeModal();toast('Stock movement voided with opposite adjustment.');}catch(err){toast(err.message,true);}};
}

function openStockForm(){
  const saleableBatches=state.regBatches.filter(b=>b.status==='saleable'&&Number(b.availableQty||0)>=0&&(!b.expiryDate||asDate(b.expiryDate)>=new Date(new Date().toDateString())));
  if(!saleableBatches.length) return toast('No eligible batch exists. Use + Receive Stock (GRN) to record supplier, batch, expiry and quantity first.',true);
  showModal('Batch Stock Adjustment',`<form id="stockForm" class="form-grid"><label>Batch<select id="stBatch" required><option value="">Select</option>${saleableBatches.map(b=>`<option value="${b.id}">${esc(productName(b.productId))} — Batch ${esc(b.batchNo||'')} — Exp ${date(b.expiryDate)} — Qty ${fmt(b.availableQty)}</option>`).join('')}</select></label><label>Type<select id="stType"><option value="adjustment_plus">Physical Count Correction (+)</option><option value="adjustment_minus">Physical Count Correction (-)</option><option value="damage">Damage / Breakage (-)</option></select></label><label>Quantity<input id="stQty" type="number" min="1" step="1" required></label><label class="full">Mandatory Reason<textarea id="stNotes" required></textarea></label><div class="full help">For stock received from a supplier, use + Receive Stock (GRN). This form is only for a documented physical count correction against an existing, non-expired batch (including a batch currently at zero). Customer returns use Returns / Quarantine.</div><div class="full"><button class="btn primary">Save Batch Adjustment</button></div></form>`);
  $('#stockForm').onsubmit=async e=>{
    e.preventDefault();
    const batchId=$('#stBatch').value,type=$('#stType').value,qty=Math.floor(Number($('#stQty').value||0)),notes=$('#stNotes').value.trim();
    const b=state.regBatches.find(x=>x.id===batchId);if(!b||qty<=0||!notes)return;
    const negative=['damage','adjustment_minus'].includes(type),delta=negative?-qty:qty,pRef=doc(db,'products',b.productId),bRef=doc(db,'inventoryBatches',batchId),mRef=doc(collection(db,'stockMovements'));
    try{
      await runTransaction(db,async tx=>{
        const [ps,bs]=await Promise.all([tx.get(pRef),tx.get(bRef)]);
        if(!ps.exists()||!bs.exists())throw new Error('Product/batch not found.');
        const p=ps.data(),live=bs.data();if(live.status!=='saleable')throw new Error('Only saleable batch stock can be manually adjusted.');
        const oldProduct=Number(p.stockQty||0),oldBatch=Number(live.availableQty||0),newProduct=oldProduct+delta,newBatch=oldBatch+delta;
        if(newProduct<0||newBatch<0)throw new Error(`Only ${oldBatch} units available in this batch.`);
        const now=Timestamp.now();
        tx.update(pRef,{stockQty:newProduct,updatedAt:now});
        tx.update(bRef,{availableQty:newBatch,updatedAt:now});
        tx.set(mRef,{productId:b.productId,productName:p.name,batchId,batchNo:live.batchNo,expiryDate:live.expiryDate,movementType:type,qtyChange:delta,balanceAfter:newProduct,batchBalanceAfter:newBatch,refType:'manual_batch_adjustment',refId:batchId,notes,enteredBy:state.user.uid,createdAt:now});
        auditSet(tx,'batch_stock_adjusted','batch',batchId,{productId:b.productId,batchNo:live.batchNo,type,qtyChange:delta,reason:notes});
      });
      closeModal();toast('Batch and product stock updated together.');
    }catch(err){toast(err.message,true);}
  };
}

function openAddProductForm(){
  if(!canManagementCreate()) return toast('Management permission required to add products.',true);
  showModal('Add Product',`<form id="addProductForm" class="form-grid">
    <label>SKU / Product Code<input id="npSku" required placeholder="e.g. AIMACID-120"></label>
    <label>Product Name<input id="npName" required></label>
    <label>Category<select id="npCategory"><option value="Pharmaceutical">Pharmaceutical</option><option value="Herbal">Herbal</option><option value="Nutraceutical">Nutraceutical</option><option value="Cosmetic">Cosmetic</option><option value="Other">Other</option></select></label>
    <label>Pack Size<input id="npPack" placeholder="e.g. 120 ml / 30 Tablets"></label>
    <label>DRAP Registration No.<input id="npRegNo" placeholder="Registration / enlistment no."></label>
    <label>Manufacturer<input id="npManufacturer" required></label>
    <label>Dosage Form<input id="npDosageForm" placeholder="Syrup / Tablet / Capsule"></label>
    <label>Strength<input id="npStrength" placeholder="e.g. 200 mg/5 mL"></label>
    <label>Storage Condition<input id="npStorage" value="Store below 30°C, protect from light"></label>
    <label>Product Class<select id="npProductClass"><option value="Prescription">Prescription</option><option value="OTC">OTC</option><option value="Nutraceutical">Nutraceutical</option><option value="Herbal">Herbal</option><option value="Cosmetic">Cosmetic</option></select></label>
    <label>Controlled Drug<select id="npControlled"><option value="false">No</option><option value="true">Yes</option></select></label>
    <label>Schedule / Control Class<input id="npSchedule" placeholder="If applicable"></label>
    <label>MRP<input id="npMrp" type="number" min="0" step="0.01" value="0"></label>
    <label>Sale Price<input id="npSale" type="number" min="0" step="0.01" value="0"></label>
    <label>Purchase / Cost Price<input id="npCost" type="number" min="0" step="0.01" value="0"></label>
    <label>Opening Stock<input id="npOpening" type="number" min="0" step="1" value="0"></label>
    <label>Opening Batch No.<input id="npOpeningBatch" placeholder="Required if opening stock > 0"></label>
    <label>Opening Mfg Date<input id="npOpeningMfg" type="date"></label>
    <label>Opening Expiry Date<input id="npOpeningExpiry" type="date"></label>
    <label>Opening Supplier / Source<input id="npOpeningSupplier" placeholder="Existing stock source"></label>
    <label>Low Stock Alert<input id="npLow" type="number" min="0" step="1" value="0"></label>
    <label>Scheme Buy Qty<input id="npBuy" type="number" min="0" step="1" value="0"></label>
    <label>Scheme Free Qty<input id="npFree" type="number" min="0" step="1" value="0"></label>
    <label>Active<select id="npActive"><option value="true">Yes</option><option value="false">No</option></select></label>
    <label class="full">Opening Stock Notes<textarea id="npNotes" placeholder="Optional"></textarea></label>
    <div class="full help">Product save hote hi invoice product list mein available hoga. Opening Stock inventory history mein separate opening movement ke taur par save hoga.</div>
    <div class="full"><button class="btn primary">Create Product</button></div>
  </form>`);
  $('#addProductForm').onsubmit=async e=>{
    e.preventDefault();
    const sku=$('#npSku').value.trim(), name=$('#npName').value.trim();
    if(!sku||!name)return;
    const duplicate=state.products.find(p=>normalizeKey(p.sku)===normalizeKey(sku)||normalizeKey(p.name)===normalizeKey(name));
    if(duplicate)return toast(`Product already exists: ${duplicate.sku||''} ${duplicate.name||''}`,true);
    const openingStock=Math.max(0,Math.floor(Number($('#npOpening').value||0)));
    const openingBatchNo=$('#npOpeningBatch').value.trim(), openingExpiry=$('#npOpeningExpiry').value;
    if(openingStock>0 && (!openingBatchNo||!openingExpiry)) return toast('Opening stock requires Batch No. and Expiry Date for regulatory traceability.',true);
    const productRef=doc(collection(db,'products')), movementRef=doc(collection(db,'stockMovements')), batchRef=openingStock>0?doc(collection(db,'inventoryBatches')):null;
    const now=Timestamp.now();
    const productData={
      sku,name,
      category:$('#npCategory').value,
      packSize:$('#npPack').value.trim(),
      registrationNo:$('#npRegNo').value.trim(),
      manufacturer:$('#npManufacturer').value.trim(),
      dosageForm:$('#npDosageForm').value.trim(),
      strength:$('#npStrength').value.trim(),
      storageCondition:$('#npStorage').value.trim(),
      productClass:$('#npProductClass').value,
      controlledDrug:$('#npControlled').value==='true',
      scheduleClass:$('#npSchedule').value.trim(),
      mrp:Math.max(0,Number($('#npMrp').value||0)),
      salePrice:Math.max(0,Number($('#npSale').value||0)),
      costPrice:Math.max(0,Number($('#npCost').value||0)),
      stockQty:openingStock,
      lowStockThreshold:Math.max(0,Math.floor(Number($('#npLow').value||0))),
      schemeBuy:Math.max(0,Math.floor(Number($('#npBuy').value||0))),
      schemeFree:Math.max(0,Math.floor(Number($('#npFree').value||0))),
      active:$('#npActive').value==='true',
      createdBy:state.user.uid,createdByName:state.me?.fullName||'',
      createdAt:now,updatedAt:now
    };
    try{
      await runTransaction(db,async tx=>{
        tx.set(productRef,productData);
        if(openingStock>0){
          const expiryDate=tsFromInput(openingExpiry),mfgDate=$('#npOpeningMfg').value?tsFromInput($('#npOpeningMfg').value):null;
          tx.set(batchRef,{productId:productRef.id,productName:name,batchNo:openingBatchNo,mfgDate,expiryDate,supplierId:'',supplierName:$('#npOpeningSupplier').value.trim()||'Opening Stock',grnId:'',receivedQty:openingStock,availableQty:openingStock,status:'saleable',storageLocation:'Main Warehouse',unitCost:productData.costPrice,receivedAt:now,createdBy:state.user.uid,createdAt:now,updatedAt:now,openingStock:true});
          tx.set(movementRef,{productId:productRef.id,productName:name,batchId:batchRef.id,batchNo:openingBatchNo,expiryDate,movementType:'opening',qtyChange:openingStock,balanceAfter:openingStock,refType:'product_creation',refId:productRef.id,notes:$('#npNotes').value.trim()||'Opening stock at product creation',enteredBy:state.user.uid,createdAt:now});
          if(productData.controlledDrug===true) tx.set(doc(collection(db,'controlledDrugRegister')),{productId:productRef.id,batchId:batchRef.id,batchNo:openingBatchNo,transactionType:'opening_stock',qtyIn:openingStock,qtyOut:0,reference:'OPENING',partyName:$('#npOpeningSupplier').value.trim()||'Opening Stock',transactionDate:now,enteredBy:state.user.uid,enteredByName:state.me?.fullName||'',createdAt:now,automatic:true});
        }
        auditSet(tx,'product_created','product',productRef.id,{sku,name,category:productData.category,packSize:productData.packSize,openingStock,mrp:productData.mrp,salePrice:productData.salePrice,costPrice:productData.costPrice});
      });
      closeModal();toast(`Product created: ${name}`);
    }catch(err){console.error(err);toast(err.message||'Product could not be created.',true);}
  };
}

function openProductForm(id){
  const p=state.products.find(x=>x.id===id); if(!p)return;
  showModal('Edit Product',`<form id="productForm" class="form-grid"><label>SKU<input id="pSku" value="${esc(p.sku||'')}"></label><label>Name<input id="pName" required value="${esc(p.name)}"></label><label>Category<input id="pCategory" value="${esc(p.category||'')}"></label><label>Pack Size<input id="pPack" value="${esc(p.packSize||'')}"></label><label>DRAP Registration No.<input id="pRegNo" value="${esc(p.registrationNo||'')}"></label><label>Manufacturer<input id="pManufacturer" value="${esc(p.manufacturer||'')}"></label><label>Dosage Form<input id="pDosageForm" value="${esc(p.dosageForm||'')}"></label><label>Strength<input id="pStrength" value="${esc(p.strength||'')}"></label><label>Storage Condition<input id="pStorage" value="${esc(p.storageCondition||'')}"></label><label>Product Class<input id="pProductClass" value="${esc(p.productClass||'')}"></label><label>Controlled Drug<select id="pControlled"><option value="false" ${p.controlledDrug===true?'':'selected'}>No</option><option value="true" ${p.controlledDrug===true?'selected':''}>Yes</option></select></label><label>Schedule / Control Class<input id="pSchedule" value="${esc(p.scheduleClass||'')}"></label><label>MRP<input id="pMrp" type="number" min="0" step="0.01" value="${p.mrp||0}"></label><label>Sale Price<input id="pSale" type="number" min="0" step="0.01" value="${p.salePrice||0}"></label><label>Cost Price<input id="pCost" type="number" min="0" step="0.01" value="${p.costPrice||0}"></label><label>Low Stock Alert<input id="pLow" type="number" min="0" step="1" value="${p.lowStockThreshold||0}"></label><label>Scheme Buy<input id="pBuy" type="number" min="0" step="1" value="${p.schemeBuy||0}"></label><label>Scheme Free<input id="pFree" type="number" min="0" step="1" value="${p.schemeFree||0}"></label><label>Active<select id="pActive"><option value="true" ${p.active!==false?'selected':''}>Yes</option><option value="false" ${p.active===false?'selected':''}>No</option></select></label><div class="full"><button class="btn primary">Save Product</button></div></form>`);
  $('#productForm').onsubmit=async e=>{e.preventDefault();try{const sku=$('#pSku').value.trim(),name=$('#pName').value.trim();const duplicate=state.products.find(x=>x.id!==id&&(normalizeKey(x.sku)===normalizeKey(sku)||normalizeKey(x.name)===normalizeKey(name)));if(duplicate)return toast(`Product already exists: ${duplicate.sku||''} ${duplicate.name||''}`,true);await updateDoc(doc(db,'products',id),{sku,name,category:$('#pCategory').value.trim(),packSize:$('#pPack').value.trim(),registrationNo:$('#pRegNo').value.trim(),manufacturer:$('#pManufacturer').value.trim(),dosageForm:$('#pDosageForm').value.trim(),strength:$('#pStrength').value.trim(),storageCondition:$('#pStorage').value.trim(),productClass:$('#pProductClass').value.trim(),controlledDrug:$('#pControlled').value==='true',scheduleClass:$('#pSchedule').value.trim(),mrp:Number($('#pMrp').value||0),salePrice:Number($('#pSale').value||0),costPrice:Number($('#pCost').value||0),lowStockThreshold:Number($('#pLow').value||0),schemeBuy:Number($('#pBuy').value||0),schemeFree:Number($('#pFree').value||0),active:$('#pActive').value==='true',updatedAt:serverTimestamp()});closeModal();toast('Product updated.');}catch(err){toast(err.message,true);}};
}

function renderRecovery(){
  const rows=approvedSales().filter(s=>Number(s.paidAmount||0)<Number(s.total||0));
  const canReceive=can('admin','recovery');
  $('#recoveryPage').innerHTML=`<div class="section-head"><div><h3>Recovery / Outstanding</h3><div class="muted">Only approved invoices are eligible for recovery.</div></div></div><div class="metric-grid"><div class="metric-box"><small>Approved Outstanding</small><strong>${money(rows.reduce((a,s)=>a+Number(s.total||0)-Number(s.paidAmount||0),0))}</strong></div><div class="metric-box"><small>Open Invoices</small><strong>${rows.length}</strong></div><div class="metric-box"><small>Payments Loaded</small><strong>${state.payments.filter(p=>p.reversed!==true && !state.sales.some(s=>isOperationallyHiddenSale(s)&&s.id===p.saleId)).length}</strong></div><div class="metric-box"><small>Role</small><strong>${esc(role().replaceAll('_',' '))}</strong></div></div><div class="table-wrap"><table class="table"><thead><tr><th>Invoice</th><th>Customer</th><th>Salesman</th><th>Due Date</th><th>Total</th><th>Paid</th><th>Balance</th><th></th></tr></thead><tbody>${rows.map(s=>`<tr><td><button class="btn link small" data-invoice="${s.id}">${esc(s.invoiceNo)}</button></td><td>${esc(customerName(s.customerId))}</td><td>${esc(profileName(s.salesmanId))}</td><td>${date(s.dueDate)}</td><td>${money(s.total)}</td><td>${money(s.paidAmount)}</td><td><b>${money(Number(s.total)-Number(s.paidAmount))}</b></td><td>${`<div class="actions">${canReceive?`<button class="btn primary small" data-recover="${s.id}">Receive</button>`:'' }${canEditOperational()?`<button class="btn ghost small" data-recovery-invoice-edit="${s.id}">Edit</button><button class="btn danger small" data-recovery-invoice-delete="${s.id}">Delete</button>`:''}</div>`}</td></tr>`).join('')||'<tr><td colspan="8" class="empty">No approved outstanding invoices.</td></tr>'}</tbody></table></div><div class="section-head"><h3>Recent Payments</h3></div><div class="table-wrap"><table class="table"><thead><tr><th>Date</th><th>Invoice</th><th>Customer</th><th>Amount</th><th>Method</th><th>Reference</th><th>Status</th><th>Actions</th></tr></thead><tbody>${state.payments.filter(p=>!state.sales.some(s=>isOperationallyHiddenSale(s)&&s.id===p.saleId)).slice(0,100).map(p=>`<tr><td>${dt(p.paymentDate)}</td><td>${esc(p.invoiceNo||'')}</td><td>${esc(customerName(p.customerId))}</td><td>${money(p.amount)}</td><td>${esc(p.method||'')}</td><td>${esc(p.reference||'')}</td><td>${p.reversed===true?'<span class="badge status-cancelled">Reversed</span>':'<span class="badge status-approved">Posted</span>'}</td><td><div class="actions">${canEditOperational()?`<button class="btn ghost small" data-payment-edit="${p.id}">Edit</button><button class="btn danger small" data-payment-delete="${p.id}">Delete</button>`:''}</div></td></tr>`).join('')}</tbody></table></div>`;
  document.querySelectorAll('[data-invoice]').forEach(b=>b.onclick=()=>openInvoice(b.dataset.invoice)); document.querySelectorAll('[data-recover]').forEach(b=>b.onclick=()=>openRecoveryForm(b.dataset.recover)); document.querySelectorAll('[data-recovery-invoice-edit]').forEach(b=>b.onclick=()=>editInvoiceRecord(b.dataset.recoveryInvoiceEdit)); document.querySelectorAll('[data-recovery-invoice-delete]').forEach(b=>b.onclick=()=>deleteInvoiceRecord(b.dataset.recoveryInvoiceDelete)); document.querySelectorAll('[data-payment-edit]').forEach(b=>b.onclick=()=>editPaymentRecord(b.dataset.paymentEdit)); document.querySelectorAll('[data-payment-delete]').forEach(b=>b.onclick=()=>deletePaymentRecord(b.dataset.paymentDelete));
}
function editPaymentRecord(id){
  if(!canEditOperational())return;const p=state.payments.find(x=>x.id===id);if(!p)return;
  showModal('Edit Payment — '+(p.invoiceNo||''),`<form id="paymentEditForm" class="form-grid"><label>Amount<input value="${money(p.amount)}" disabled></label><label>Method<select id="paymentEditMethod">${['cash','bank','easypaisa','jazzcash','cheque'].map(v=>`<option value="${v}" ${p.method===v?'selected':''}>${v}</option>`).join('')}</select></label><label>Reference<input id="paymentEditRef" value="${esc(p.reference||'')}"></label><label class="full">Notes<textarea id="paymentEditNotes">${esc(p.notes||'')}</textarea></label><label class="full">Reason for edit<textarea id="paymentEditReason" required></textarea></label><div class="full help">Payment amount is financial and cannot be silently edited. Delete/Reverse the payment and record the correct payment if amount is wrong.</div><div class="full"><button class="btn primary">Save Edit</button></div></form>`);
  $('#paymentEditForm').onsubmit=async e=>{e.preventDefault();const reason=$('#paymentEditReason').value.trim();if(!reason)return;try{await updateDoc(doc(db,'payments',id),{method:$('#paymentEditMethod').value,reference:$('#paymentEditRef').value.trim(),notes:$('#paymentEditNotes').value.trim(),editReason:reason,editedBy:state.user.uid,editedAt:Timestamp.now()});await writeAudit('payment_metadata_edited','payment',id,{invoiceNo:p.invoiceNo||'',reason});closeModal();toast('Payment details updated.');}catch(err){toast(err.message,true);}};
}
function deletePaymentRecord(id){
  if(!canReverseFinancial())return;const p=state.payments.find(x=>x.id===id);if(!p)return;if(p.reversed===true)return toast('Payment is already reversed.',true);
  showModal('Delete / Reverse Payment',`<form id="deletePaymentForm" class="stack"><div class="danger-note">Delete reverses this payment from the invoice and customer balance. The original payment remains in audit history.</div><label>Mandatory reason<textarea id="deletePaymentReason" required></textarea></label><button class="btn danger">Delete / Reverse Payment</button></form>`);
  $('#deletePaymentForm').onsubmit=async e=>{e.preventDefault();const reason=$('#deletePaymentReason').value.trim();if(!reason)return;const pRef=doc(db,'payments',id),sRef=doc(db,'sales',p.saleId),cRef=doc(db,'customers',p.customerId);try{await runTransaction(db,async tx=>{const [ps,ss,cs]=await Promise.all([tx.get(pRef),tx.get(sRef),tx.get(cRef)]);if(!ps.exists()||!ss.exists()||!cs.exists())throw new Error('Linked payment/invoice/customer missing.');const live=ps.data();if(live.reversed===true)throw new Error('Payment already reversed.');const amount=Number(live.amount||0),sale=ss.data(),cust=cs.data(),newPaid=Math.max(0,Number(sale.paidAmount||0)-amount),newBalance=Number(cust.currentBalance||0)+amount,now=Timestamp.now();tx.update(pRef,{reversed:true,reversedBy:state.user.uid,reversedAt:now,reversalReason:reason});tx.update(sRef,{paidAmount:newPaid,paymentStatus:calcStatus(sale.total,newPaid),lastReversedPaymentId:id,updatedAt:now});tx.update(cRef,{currentBalance:newBalance,updatedAt:now});ledgerEntry(tx,{customerId:p.customerId,salesmanId:p.salesmanId,entryType:'payment_reversal',sourceType:'payment_reversal',sourceId:id,documentType:'receipt_reversal',documentId:id,documentNo:`REV-${p.invoiceNo||id}`,invoiceNo:p.invoiceNo||'',transactionDate:now,debit:amount,credit:0,notes:`Payment deleted/reversed: ${reason}`});auditSet(tx,'payment_deleted_reversed','payment',id,{invoiceNo:p.invoiceNo||'',amount,reason});});closeModal();toast('Payment reversed and balances corrected.');}catch(err){toast(err.message,true);}};
}
function openRecoveryForm(saleId){
  if(!can('admin','recovery'))return toast('Recovery entry permission required.',true);
  const s=state.sales.find(x=>x.id===saleId); if(!s||invoiceStatus(s)!=='approved')return toast('Only approved invoices can receive payment.',true);
  const balance=Number(s.total||0)-Number(s.paidAmount||0);
  showModal(`Receive Payment — ${s.invoiceNo}`,`<form id="recoveryForm" class="form-grid"><label>Balance<input value="${balance}" disabled></label><label>Amount<input id="rAmount" type="number" min="0.01" max="${balance}" step="0.01" value="${balance}" required></label><label>Method<select id="rMethod"><option value="cash">Cash</option><option value="bank">Bank</option><option value="easypaisa">Easypaisa</option><option value="jazzcash">JazzCash</option><option value="cheque">Cheque</option></select></label><label>Reference<input id="rRef"></label><label class="full">Notes<textarea id="rNotes"></textarea></label><div class="full"><button class="btn primary">Save Recovery</button></div></form>`);
  $('#recoveryForm').onsubmit=async e=>{e.preventDefault();const amt=Number($('#rAmount').value||0);if(amt<=0||amt>balance+0.001)return toast('Invalid amount.',true);const sRef=doc(db,'sales',saleId),pRef=doc(collection(db,'payments')),cRef=doc(db,'customers',s.customerId);try{await runTransaction(db,async tx=>{const saleSnap=await tx.get(sRef),custSnap=await tx.get(cRef);if(!saleSnap.exists()||invoiceStatus(saleSnap.data())!=='approved')throw new Error('Invoice is not approved.');if(!custSnap.exists())throw new Error('Customer not found.');const cur=saleSnap.data(),newPaid=Number(cur.paidAmount||0)+amt;if(newPaid>Number(cur.total||0)+0.001)throw new Error('Payment exceeds current balance.');const now=Timestamp.now(),cust=custSnap.data(),base=Number.isFinite(Number(cust.currentBalance))?Number(cust.currentBalance):customerOutstanding(s.customerId);tx.update(sRef,{paidAmount:newPaid,paymentStatus:calcStatus(cur.total,newPaid),updatedAt:now});tx.update(cRef,{currentBalance:base-amt,lastPaymentId:pRef.id,lastPaymentAt:now,updatedAt:now});tx.set(pRef,{saleId,invoiceNo:cur.invoiceNo,customerId:cur.customerId,salesmanId:cur.salesmanId,amount:amt,method:$('#rMethod').value,reference:$('#rRef').value.trim(),notes:$('#rNotes').value.trim(),paymentDate:now,enteredBy:state.user.uid,enteredByName:state.me?.fullName||'',createdAt:now,reversed:false});ledgerEntry(tx,{customerId:cur.customerId,salesmanId:cur.salesmanId,entryType:'payment_received',sourceType:'payment',sourceId:pRef.id,documentType:'receipt',documentId:pRef.id,documentNo:`RCPT-${cur.invoiceNo}-${pRef.id.slice(0,5)}`,invoiceNo:cur.invoiceNo,transactionDate:now,debit:0,credit:amt,notes:$('#rNotes').value.trim()||'Payment received'});auditSet(tx,'payment_received','payment',pRef.id,{saleId,invoiceNo:cur.invoiceNo,amount:amt,method:$('#rMethod').value});});closeModal();toast('Payment recorded and customer ledger updated.');}catch(err){toast(err.message,true);}};
}

function renderExpenses(){
  if(!can('admin','marketing_director','erp_manager'))return;
  const head=$('#expenseHeadFilter')?.value||'', start=$('#expenseStartFilter')?.value||'', end=$('#expenseEndFilter')?.value||'', dept=$('#expenseDeptFilter')?.value||'', method=$('#expenseMethodFilter')?.value||'', status=$('#expenseStatusFilter')?.value||'', entered=$('#expenseEnteredFilter')?.value||'';
  const rows=state.expenses.filter(e=>{const iso=asDate(e.expenseDate)?.toISOString().slice(0,10)||'';return(!head||e.category===head)&&(!start||iso>=start)&&(!end||iso<=end)&&(!dept||e.department===dept)&&(!method||e.paymentMethod===method)&&(!status||e.status===status)&&(!entered||e.enteredBy===entered);});
  const approved=rows.filter(e=>e.status==='approved').reduce((a,e)=>a+Number(e.amount||0),0), month=monthStart(), monthly=state.expenses.filter(e=>e.status==='approved'&&(asDate(e.expenseDate)||new Date(0))>=month).reduce((a,e)=>a+Number(e.amount||0),0), pending=state.expenses.filter(e=>e.status==='pending_approval').length;
  const heads=[...new Set(state.expenses.map(e=>e.category).filter(Boolean))], depts=[...new Set(state.expenses.map(e=>e.department).filter(Boolean))], users=state.users.filter(u=>u.active!==false);
  $('#expensesPage').innerHTML=`<div class="section-head"><div><h3>Expense Management</h3><div class="muted">Controlled vouchers, approval, cash/bank posting and audit history.</div></div><button id="addExpenseBtn" class="btn primary">+ Add Expense</button></div><div class="metric-grid"><div class="metric-box"><small>Approved in Filter</small><strong>${money(approved)}</strong></div><div class="metric-box"><small>Approved This Month</small><strong>${money(monthly)}</strong></div><div class="metric-box"><small>Pending Approval</small><strong>${pending}</strong></div><div class="metric-box"><small>Filtered Vouchers</small><strong>${rows.length}</strong></div></div><div class="filter-grid"><label>Expense Head<select id="expenseHeadFilter"><option value="">All</option>${heads.map(v=>`<option ${v===head?'selected':''}>${esc(v)}</option>`).join('')}</select></label><label>From<input id="expenseStartFilter" type="date" value="${esc(start)}"></label><label>To<input id="expenseEndFilter" type="date" value="${esc(end)}"></label><label>Department<select id="expenseDeptFilter"><option value="">All</option>${depts.map(v=>`<option ${v===dept?'selected':''}>${esc(v)}</option>`).join('')}</select></label><label>Payment Method<select id="expenseMethodFilter"><option value="">All</option>${['cash','bank','easypaisa','jazzcash','cheque'].map(v=>`<option value="${v}" ${v===method?'selected':''}>${v}</option>`).join('')}</select></label><label>Status<select id="expenseStatusFilter"><option value="">All</option>${['draft','pending_approval','approved','rejected','cancelled'].map(v=>`<option value="${v}" ${v===status?'selected':''}>${v.replaceAll('_',' ')}</option>`).join('')}</select></label><label>Entered By<select id="expenseEnteredFilter"><option value="">All</option>${users.map(u=>`<option value="${u.id}" ${u.id===entered?'selected':''}>${esc(u.fullName)}</option>`).join('')}</select></label></div><div class="table-wrap"><table class="table"><thead><tr><th>Voucher</th><th>Date</th><th>Head</th><th>Vendor / Paid To</th><th>Department</th><th>Method</th><th>Account</th><th>Amount</th><th>Status</th><th>Entered By</th><th></th></tr></thead><tbody>${rows.map(e=>`<tr><td><b>${esc(e.voucherNo||'')}</b></td><td>${date(e.expenseDate)}</td><td>${esc(e.category||'')}</td><td>${esc(e.vendorName||'')}</td><td>${esc(e.department||'')}</td><td>${esc(e.paymentMethod||'')}</td><td>${esc(e.accountName||e.accountId||'')}</td><td>${money(e.amount)}</td><td><span class="badge status-${esc(e.status||'draft')}">${esc((e.status||'draft').replaceAll('_',' '))}</span></td><td>${esc(profileName(e.enteredBy))}</td><td><div class="actions"><button class="btn ghost small" data-expense="${e.id}">View</button><button class="btn ghost small" data-expense-edit="${e.id}">Edit</button><button class="btn danger small" data-expense-delete="${e.id}">Delete</button></div></td></tr>`).join('')||'<tr><td colspan="11" class="empty">No expense vouchers.</td></tr>'}</tbody></table></div>`;
  const rerender=()=>renderExpenses(); ['expenseHeadFilter','expenseStartFilter','expenseEndFilter','expenseDeptFilter','expenseMethodFilter','expenseStatusFilter','expenseEnteredFilter'].forEach(id=>{if($('#'+id))$('#'+id).onchange=rerender;}); $('#addExpenseBtn').onclick=()=>openExpenseForm(); $$('[data-expense]').forEach(b=>b.onclick=()=>openExpense(b.dataset.expense)); $$('[data-expense-edit]').forEach(b=>b.onclick=()=>editExpenseRecord(b.dataset.expenseEdit)); $$('[data-expense-delete]').forEach(b=>b.onclick=()=>cancelExpense(b.dataset.expenseDelete));
}

function editExpenseRecord(id){
  const x=state.expenses.find(e=>e.id===id);if(!x)return;
  if(['draft','rejected'].includes(x.status))return openExpenseForm(id);
  showModal('Edit Expense Note — '+(x.voucherNo||''),`<form id="expenseNoteEditForm" class="form-grid"><label class="full">Description / Correction Note<textarea id="expenseNoteEdit" required>${esc(x.description||'')}</textarea></label><label class="full">Reason for edit<textarea id="expenseNoteReason" required></textarea></label><div class="full help">Approved financial amount/account/date are locked. Delete/Cancel reverses the financial effect if those values are wrong.</div><div class="full"><button class="btn primary">Save Edit</button></div></form>`);
  $('#expenseNoteEditForm').onsubmit=async e=>{e.preventDefault();const reason=$('#expenseNoteReason').value.trim();if(!reason)return;try{await updateDoc(doc(db,'expenses',id),{description:$('#expenseNoteEdit').value.trim(),correctionReason:reason,editedBy:state.user.uid,editedAt:Timestamp.now(),updatedAt:Timestamp.now()});await writeAudit('expense_note_edited','expense',id,{voucherNo:x.voucherNo||'',reason,status:x.status});closeModal();toast('Expense edit saved.');}catch(err){toast(err.message,true);}};
}
function openExpenseForm(id=null){
  const exp=id?state.expenses.find(e=>e.id===id):null;
  if(exp&&!['draft','rejected'].includes(exp.status))return toast('Only draft or rejected expenses can be edited.',true);
  const accounts=state.accounts.filter(a=>a.active!==false), defaultAccount=exp?.accountId||accounts[0]?.id||'cash-main';
  showModal(exp?'Edit Expense':'Add Expense',`<form id="expenseForm" class="form-grid"><label>Expense Date<input id="eDate" type="date" value="${exp?asDate(exp.expenseDate)?.toISOString().slice(0,10):todayISO()}" required></label><label>Expense Head / Category<input id="eCat" value="${esc(exp?.category||'')}" placeholder="e.g. Petrol/Transport" required></label><label>Amount<input id="eAmount" type="number" min="0.01" step="0.01" value="${Number(exp?.amount||0)||''}" required></label><label>Payment Method<select id="eMethod">${['cash','bank','easypaisa','jazzcash','cheque'].map(v=>`<option value="${v}" ${exp?.paymentMethod===v?'selected':''}>${v}</option>`).join('')}</select></label><label>Cash / Bank Account<select id="eAccount">${accounts.length?accounts.map(a=>`<option value="${a.id}" ${a.id===defaultAccount?'selected':''}>${esc(a.name)} — ${money(a.balance)}</option>`).join(''):`<option value="cash-main">Main Cash</option>`}</select></label><label>Paid To / Vendor<input id="eVendor" value="${esc(exp?.vendorName||'')}" required></label><label>Department / Cost Centre<input id="eDept" value="${esc(exp?.department||'')}" required></label><label>Supporting Receipt<input id="eAttachment" type="file" accept="image/*,.pdf"></label><label class="full">Description<textarea id="eDesc" required>${esc(exp?.description||'')}</textarea></label>${exp?.attachment?.name?`<div class="full expense-attachment">Existing attachment: ${esc(exp.attachment.name)}</div>`:''}<div class="full help">Receipt attachments are stored with the voucher and limited to 500 KB in this no-server version.</div><div class="full actions"><button class="btn ghost" type="submit" data-action="draft">Save Draft</button><button class="btn primary" type="submit" data-action="submit">Submit for Approval</button></div></form>`);
  $('#expenseForm').onsubmit=async e=>{e.preventDefault();const action=e.submitter?.dataset.action||'submit',status=action==='draft'?'draft':'pending_approval',file=$('#eAttachment').files[0];try{const attachment=file?await readSmallAttachment(file):(exp?.attachment||null), accountId=$('#eAccount').value,account=state.accounts.find(a=>a.id===accountId), data={expenseDate:tsFromInput($('#eDate').value),category:$('#eCat').value.trim(),amount:Number($('#eAmount').value),paymentMethod:$('#eMethod').value,accountId,accountName:account?.name||'Main Cash',vendorName:$('#eVendor').value.trim(),department:$('#eDept').value.trim(),description:$('#eDesc').value.trim(),attachment,status,enteredBy:exp?.enteredBy||state.user.uid,enteredByName:exp?.enteredByName||state.me?.fullName||'',submittedAt:status==='pending_approval'?Timestamp.now():null,updatedAt:Timestamp.now()};if(exp){await runTransaction(db,async tx=>{const ref=doc(db,'expenses',id),snap=await tx.get(ref);if(!snap.exists()||!['draft','rejected'].includes(snap.data().status))throw new Error('Expense can no longer be edited.');tx.update(ref,{...data,rejectionReason:null});auditSet(tx,'expense_updated','expense',id,{voucherNo:snap.data().voucherNo,status});});closeModal();toast('Expense updated.');}else{const ref=doc(collection(db,'expenses')),counterRef=doc(db,'counters','expense');await runTransaction(db,async tx=>{const cs=await tx.get(counterRef),next=cs.exists()?Number(cs.data().next||1):1,voucherNo=`EXP-${String(next).padStart(6,'0')}`,now=Timestamp.now();tx.set(counterRef,{next:next+1},{merge:true});tx.set(ref,{...data,voucherNo,approvalStatus:status,financialApplied:false,createdAt:now});auditSet(tx,status==='draft'?'expense_draft_created':'expense_submitted','expense',ref.id,{voucherNo,amount:data.amount,category:data.category});});closeModal();toast('Expense voucher created.');}}catch(err){toast(err.message,true);}};
}

function openExpense(id){
  const e=state.expenses.find(x=>x.id===id);if(!e)return;
  showModal(`Expense ${e.voucherNo||''}`,`<div class="invoice-status-line"><span class="badge status-${esc(e.status||'draft')}">${esc((e.status||'draft').replaceAll('_',' '))}</span></div><div class="card"><div class="two-col"><div><b>Date:</b> ${date(e.expenseDate)}<br><b>Head:</b> ${esc(e.category||'')}<br><b>Amount:</b> ${money(e.amount)}<br><b>Method:</b> ${esc(e.paymentMethod||'')}<br><b>Account:</b> ${esc(e.accountName||e.accountId||'')}</div><div><b>Paid To:</b> ${esc(e.vendorName||'')}<br><b>Department:</b> ${esc(e.department||'')}<br><b>Entered By:</b> ${esc(e.enteredByName||profileName(e.enteredBy))}<br><b>Created:</b> ${dt(e.createdAt)}${e.approvedAt?`<br><b>Approved By:</b> ${esc(e.approvedByName||profileName(e.approvedBy))}<br><b>Approved:</b> ${dt(e.approvedAt)}`:''}</div></div><p><b>Description:</b> ${esc(e.description||'')}</p>${e.attachment?.dataUrl?`<p><a class="btn ghost small" href="${e.attachment.dataUrl}" download="${esc(e.attachment.name||'receipt')}">Download Receipt</a></p>`:''}${e.cancellationReason?`<div class="danger-note"><b>Cancellation:</b> ${esc(e.cancellationReason)}</div>`:''}${e.rejectionReason?`<div class="danger-note"><b>Rejection:</b> ${esc(e.rejectionReason)}</div>`:''}</div><div class="actions">${['draft','rejected'].includes(e.status)?'<button id="editExpenseBtn" class="btn ghost">Edit</button>':''}${e.status==='draft'?'<button id="submitExpenseBtn" class="btn primary">Submit for Approval</button>':''}${e.status==='pending_approval'?'<button id="approveExpenseBtn" class="btn primary">Approve</button><button id="rejectExpenseBtn" class="btn danger">Reject</button>':''}${e.status!=='cancelled'?'<button id="cancelExpenseBtn" class="btn danger">Cancel / Archive</button>':''}</div>`);
  if($('#editExpenseBtn'))$('#editExpenseBtn').onclick=()=>openExpenseForm(id); if($('#submitExpenseBtn'))$('#submitExpenseBtn').onclick=()=>submitExpense(id); if($('#approveExpenseBtn'))$('#approveExpenseBtn').onclick=()=>approveExpense(id); if($('#rejectExpenseBtn'))$('#rejectExpenseBtn').onclick=()=>rejectExpense(id); if($('#cancelExpenseBtn'))$('#cancelExpenseBtn').onclick=()=>cancelExpense(id);
}
async function submitExpense(id){const ref=doc(db,'expenses',id);try{await runTransaction(db,async tx=>{const snap=await tx.get(ref);if(!snap.exists()||snap.data().status!=='draft')throw new Error('Expense is no longer a draft.');const now=Timestamp.now();tx.update(ref,{status:'pending_approval',approvalStatus:'pending_approval',submittedAt:now,updatedAt:now});auditSet(tx,'expense_submitted','expense',id,{voucherNo:snap.data().voucherNo});});closeModal();toast('Expense submitted for approval.');}catch(err){toast(err.message,true);}}
async function approveExpense(id){
  if(!canManageExpenses())return; const ref=doc(db,'expenses',id),e0=state.expenses.find(e=>e.id===id);if(!e0)return;const accountId=e0.accountId||'cash-main',aRef=doc(db,'cashBankAccounts',accountId);
  try{await runTransaction(db,async tx=>{const es=await tx.get(ref),as=await tx.get(aRef);if(!es.exists()||es.data().status!=='pending_approval')throw new Error('Expense is not pending approval.');const e=es.data(),now=Timestamp.now(),old=as.exists()?Number(as.data().balance||0):0,newBal=old-Number(e.amount||0);if(as.exists())tx.update(aRef,{balance:newBal,updatedAt:now});else tx.set(aRef,{name:e.accountName||'Main Cash',type:e.paymentMethod==='bank'?'bank':'cash',balance:newBal,active:true,createdAt:now,updatedAt:now});tx.update(ref,{status:'approved',approvalStatus:'approved',approvedBy:state.user.uid,approvedByName:state.me?.fullName||'',approvedAt:now,financialApplied:true,updatedAt:now});auditSet(tx,'expense_approved','expense',id,{voucherNo:e.voucherNo,amount:e.amount,accountId,newBalance:newBal});});closeModal();toast('Expense approved and cash/bank balance updated.');}catch(err){toast(err.message,true);}
}
function rejectExpense(id){const e=state.expenses.find(x=>x.id===id);if(!e||!canManageExpenses())return;showModal(`Reject ${e.voucherNo}`,`<form id="rejectExpenseForm" class="stack"><label>Mandatory reason<textarea id="expenseRejectReason" required></textarea></label><button class="btn danger">Reject Expense</button></form>`);$('#rejectExpenseForm').onsubmit=async ev=>{ev.preventDefault();const reason=$('#expenseRejectReason').value.trim();if(!reason)return;const ref=doc(db,'expenses',id);try{await runTransaction(db,async tx=>{const snap=await tx.get(ref);if(!snap.exists()||snap.data().status!=='pending_approval')throw new Error('Expense is no longer pending.');const now=Timestamp.now();tx.update(ref,{status:'rejected',approvalStatus:'rejected',rejectionReason:reason,rejectedBy:state.user.uid,rejectedAt:now,updatedAt:now});auditSet(tx,'expense_rejected','expense',id,{voucherNo:snap.data().voucherNo,reason});});closeModal();toast('Expense rejected.');}catch(err){toast(err.message,true);}};}
function cancelExpense(id){const e0=state.expenses.find(x=>x.id===id);if(!e0||!canManageExpenses())return;showModal(`Cancel ${e0.voucherNo}`,`<form id="cancelExpenseForm" class="stack"><label>Mandatory cancellation / deletion reason<textarea id="expenseCancelReason" required></textarea></label><button class="btn danger">Cancel Expense</button></form>`);$('#cancelExpenseForm').onsubmit=async ev=>{ev.preventDefault();const reason=$('#expenseCancelReason').value.trim();if(!reason)return;const ref=doc(db,'expenses',id),aRef=doc(db,'cashBankAccounts',e0.accountId||'cash-main');try{await runTransaction(db,async tx=>{const es=await tx.get(ref),as=await tx.get(aRef);if(!es.exists())throw new Error('Expense not found.');const e=es.data();if(e.status==='cancelled')throw new Error('Already cancelled.');const now=Timestamp.now();if(e.status==='approved'&&e.financialApplied===true){const old=as.exists()?Number(as.data().balance||0):0,newBal=old+Number(e.amount||0);if(as.exists())tx.update(aRef,{balance:newBal,updatedAt:now});else tx.set(aRef,{name:e.accountName||'Main Cash',type:'cash',balance:newBal,active:true,createdAt:now,updatedAt:now});}tx.update(ref,{status:'cancelled',approvalStatus:'cancelled',cancellationReason:reason,cancelledBy:state.user.uid,cancelledByName:state.me?.fullName||'',cancelledAt:now,financialApplied:false,softDeleted:['draft','rejected'].includes(e.status),updatedAt:now});auditSet(tx,'expense_cancelled','expense',id,{voucherNo:e.voucherNo,reason,previousStatus:e.status});});closeModal();toast('Expense cancelled; any financial impact was reversed.');}catch(err){toast(err.message,true);}};}

function renderReports(){
  if(!can('admin','marketing_director','erp_manager'))return;
  const start=monthStart(), sales=approvedSales().filter(s=>(asDate(s.saleDate)||new Date(0))>=start), rev=sales.reduce((a,s)=>a+Number(s.total||0),0), collected=sales.reduce((a,s)=>a+Number(s.paidAmount||0),0), expenses=state.expenses.filter(e=>e.status==='approved'&&(asDate(e.expenseDate)||new Date(0))>=start).reduce((a,e)=>a+Number(e.amount||0),0), sampleRows=state.samples.filter(s=>s.status!=='reversed'&&(asDate(s.sampleDate)||new Date(0))>=start), sampleCost=sampleRows.reduce((a,s)=>a+Number(s.totalCost||0),0), sampleUnits=sampleRows.reduce((a,s)=>a+Number(s.qty||0),0), paidUnits=sales.reduce((sum,s)=>sum+(s.items||[]).reduce((a,i)=>a+Number(i.paidQty||0),0),0), freeUnits=sales.reduce((sum,s)=>sum+(s.items||[]).reduce((a,i)=>a+Number(i.freeQty||0),0),0);
  const cogs=sales.reduce((sum,s)=>sum+(s.items||[]).reduce((a,i)=>a+Number(i.costPrice||0)*Number(i.issuedQty||0),0),0);
  $('#reportsPage').innerHTML=`<div class="grid cards"><div class="card stat"><small>Approved Monthly Sales</small><strong>${money(rev)}</strong></div><div class="card stat"><small>Monthly Collection</small><strong>${money(collected)}</strong></div><div class="card stat"><small>Approved Expenses</small><strong>${money(expenses)}</strong></div><div class="card stat"><small>Estimated COGS</small><strong>${money(cogs)}</strong></div></div><div class="metric-grid"><div class="metric-box"><small>Paid Stock Units</small><strong>${fmt(paidUnits)}</strong></div><div class="metric-box"><small>Complimentary Units</small><strong>${fmt(freeUnits)}</strong></div><div class="metric-box"><small>Total Delivered</small><strong>${fmt(paidUnits+freeUnits)}</strong></div><div class="metric-box"><small>Pending Invoices</small><strong>${state.sales.filter(s=>invoiceStatus(s)==='pending_approval').length}</strong></div><div class="metric-box"><small>Sample Units This Month</small><strong>${fmt(sampleUnits)}</strong></div><div class="metric-box"><small>Sample Cost This Month</small><strong>${money(sampleCost)}</strong></div></div><div class="section-head"><h3>Salesman Summary — Approved Invoices</h3><div class="actions"><button id="reportCsvBtn" class="btn ghost">Export Sales CSV</button>${can('admin','erp_manager')?'<button id="backupBtn" class="btn ghost">Export JSON Backup</button>':''}</div></div>${salesmanSummaryTable(sales)}`;
  $('#reportCsvBtn').onclick=exportSales; if($('#backupBtn'))$('#backupBtn').onclick=exportBackup;
}
function salesmanSummaryTable(sales){ const reps=state.users.filter(p=>p.role==='salesman'); return `<div class="table-wrap"><table class="table"><thead><tr><th>Salesman</th><th>Route</th><th>Invoices</th><th>Sales</th><th>Collected</th><th>Outstanding</th><th>Free Units</th><th>Target</th><th>%</th></tr></thead><tbody>${reps.map(p=>{const ss=sales.filter(s=>s.salesmanId===p.id),v=ss.reduce((a,s)=>a+Number(s.total||0),0),rec=ss.reduce((a,s)=>a+Number(s.paidAmount||0),0),free=ss.reduce((x,s)=>x+(s.items||[]).reduce((a,i)=>a+Number(i.freeQty||0),0),0),pct=Number(p.monthlyTarget||0)>0?v/Number(p.monthlyTarget)*100:0;return `<tr><td>${esc(p.fullName)}</td><td>${esc(p.routeArea||'')}</td><td>${ss.length}</td><td>${money(v)}</td><td>${money(rec)}</td><td>${money(v-rec)}</td><td>${fmt(free)}</td><td>${money(p.monthlyTarget)}</td><td>${pct.toFixed(1)}%</td></tr>`}).join('')||'<tr><td colspan="9" class="empty">No salesmen.</td></tr>'}</tbody></table></div>`; }
function exportSales(){ const rows=[['Invoice','Date','Customer','Salesman','Approval Status','Paid Units','Complimentary Units','Total Delivered','Invoice Total','Paid','Balance','Payment Status'],...accessibleSales().map(s=>[s.invoiceNo,asDate(s.saleDate)?.toISOString()||'',customerName(s.customerId),profileName(s.salesmanId),invoiceStatus(s),(s.items||[]).reduce((a,i)=>a+Number(i.paidQty||0),0),(s.items||[]).reduce((a,i)=>a+Number(i.freeQty||0),0),(s.items||[]).reduce((a,i)=>a+Number(i.issuedQty||0),0),s.total,s.paidAmount,Math.max(0,Number(s.total||0)-Number(s.paidAmount||0)),s.paymentStatus])]; const csv=rows.map(r=>r.map(v=>`"${String(v??'').replace(/"/g,'""')}"`).join(',')).join('\n'); downloadBlob(csv,`nature-gen-distributaion-sales-${todayISO()}.csv`,'text/csv'); }
const BACKUP_COLLECTIONS=['users','products','customers','customerIndex','sales','payments','expenses','samples','stockMovements','ledgerEntries','auditTrail','cashBankAccounts','counters','settings','invoiceSubmissionLocks','suppliers','purchaseReceipts','inventoryBatches','temperatureLogs','distributionReturns','recalls','complaints','controlledDrugRegister','selfInspections','capaActions','equipmentCalibrations','regulatoryDocuments'];
function cleanBackupValue(v){return JSON.parse(JSON.stringify(v,(k,val)=>val?.toDate?val.toDate().toISOString():val));}
async function buildBackupSnapshot(){if(!canManageBackups())throw new Error('Backup permission required.');const collections={};for(const name of BACKUP_COLLECTIONS){const snap=await getDocs(collection(db,name));collections[name]=snap.docs.map(d=>({id:d.id,data:d.data()}));}return{schemaVersion:4,company:COMPANY_NAME,exportedAt:new Date().toISOString(),exportedBy:state.user.uid,exportedByName:state.me?.fullName||state.user.email||'',collections};}
function backupCounts(snapshot){const out={};Object.entries(snapshot.collections||{}).forEach(([k,v])=>out[k]=v.length);return out;}
function nextBackupDate(frequency,base=new Date()){const d=new Date(base);if(frequency==='daily')d.setDate(d.getDate()+1);else if(frequency==='weekly')d.setDate(d.getDate()+7);else if(frequency==='monthly')d.setMonth(d.getMonth()+1);else if(frequency==='annually')d.setFullYear(d.getFullYear()+1);else d.setFullYear(d.getFullYear()+10);return d;}
async function exportBackup(){if(!canManageBackups())return toast('Backup permission required.',true);try{const snapshot=await buildBackupSnapshot();downloadBlob(JSON.stringify(cleanBackupValue(snapshot),null,2),`nature-gen-distributaion-backup-${todayISO()}.json`,'application/json');await writeAudit('backup_downloaded_current','backup','current',{counts:backupCounts(snapshot)});toast('Current full backup downloaded.');}catch(err){console.error(err);toast(err.message||'Backup could not be downloaded.',true);}}
async function createStoredBackup(trigger='manual',silent=false){
  if(!canManageBackups())throw new Error('Backup permission required.');
  const snapshot=await buildBackupSnapshot(),backupRef=doc(collection(db,'backupRuns')),createdAt=Timestamp.now(),all=[];
  Object.entries(snapshot.collections).forEach(([sourceCollection,rows])=>rows.forEach(row=>all.push({sourceCollection,sourceId:row.id,data:row.data})));
  let batch=writeBatch(db),count=0;
  for(const row of all){const recRef=doc(collection(db,'backupRuns',backupRef.id,'records'));batch.set(recRef,{...row,backupId:backupRef.id,createdAt});count++;if(count%400===0){await batch.commit();batch=writeBatch(db);}}
  if(count%400!==0)await batch.commit();
  const policySnap=await getDoc(doc(db,'settings','backup')),frequency=policySnap.exists()?(policySnap.data().frequency||'weekly'):'weekly',backupNo=`BKP-${new Date().toISOString().replace(/[-:TZ.]/g,'').slice(0,14)}`;
  await setDoc(backupRef,{backupNo,createdAt,createdBy:state.user.uid,createdByName:state.me?.fullName||state.user.email||'',trigger,frequency,status:'complete',recordCount:all.length,counts:backupCounts(snapshot),schemaVersion:2});
  await setDoc(doc(db,'settings','backup'),{frequency,lastBackupAt:createdAt,lastBackupId:backupRef.id,lastBackupNo:backupNo,nextDueAt:Timestamp.fromDate(nextBackupDate(frequency,new Date())),inProgressAt:null,inProgressBy:null,updatedAt:createdAt,updatedBy:state.user.uid},{merge:true});
  await writeAudit('backup_stored','backup',backupRef.id,{backupNo,trigger,recordCount:all.length,frequency});if(!silent)toast(`Backup stored: ${backupNo}`);return backupRef.id;
}
async function downloadStoredBackup(id){if(!canManageBackups())return;const meta=state.backups.find(b=>b.id===id);try{const snap=await getDocs(collection(db,'backupRuns',id,'records')),collections={};snap.docs.forEach(d=>{const r=d.data();if(!collections[r.sourceCollection])collections[r.sourceCollection]=[];collections[r.sourceCollection].push({id:r.sourceId,data:r.data});});const payload={schemaVersion:meta?.schemaVersion||2,backupId:id,backupNo:meta?.backupNo||id,createdAt:meta?.createdAt||null,createdBy:meta?.createdBy||'',collections};downloadBlob(JSON.stringify(cleanBackupValue(payload),null,2),`nature-gen-distributaion-${meta?.backupNo||id}.json`,'application/json');await writeAudit('backup_downloaded_stored','backup',id,{backupNo:meta?.backupNo||id,recordCount:snap.size});toast('Stored backup downloaded.');}catch(err){console.error(err);toast(err.message||'Stored backup could not be downloaded.',true);}}
async function saveBackupPolicy(){if(!canManageBackups())return;const frequency=$('#backupFrequency').value,now=Timestamp.now(),nextDueAt=Timestamp.fromDate(nextBackupDate(frequency,new Date()));try{await setDoc(doc(db,'settings','backup'),{frequency,nextDueAt,updatedAt:now,updatedBy:state.user.uid},{merge:true});await writeAudit('backup_schedule_updated','backup','policy',{frequency,nextDueAt:nextDueAt.toDate().toISOString()});toast('Backup schedule saved.');}catch(err){toast(err.message,true);}}
function renderBackup(){
  if(!canManageBackups())return;
  const policy=state.backupPolicy||{},frequency=policy.frequency||'weekly',latest=[...state.backups].sort((a,b)=>(asDate(b.createdAt)?.getTime()||0)-(asDate(a.createdAt)?.getTime()||0))[0],due=policy.nextDueAt?dt(policy.nextDueAt):'Not scheduled yet';
  $('#backupPage').innerHTML=`<div class="section-head"><div><h3>Backup Center</h3><div class="muted">Store full Firestore snapshots and download them as JSON files. Stored backups are append-only.</div></div><div class="actions"><button id="storeBackupBtn" class="btn primary">Create & Store Backup</button><button id="downloadCurrentBackupBtn" class="btn ghost">Download Current JSON</button></div></div><div class="metric-grid"><div class="metric-box"><small>Frequency</small><strong>${esc(frequency)}</strong></div><div class="metric-box"><small>Last Backup</small><strong>${latest?date(latest.createdAt):'None'}</strong></div><div class="metric-box"><small>Next Due</small><strong>${esc(due)}</strong></div><div class="metric-box"><small>Stored Backups</small><strong>${state.backups.length}</strong></div></div><div class="card" style="max-width:760px;margin:16px 0"><h3>Backup Schedule</h3><div class="form-grid"><label>Frequency<select id="backupFrequency"><option value="daily" ${frequency==='daily'?'selected':''}>Daily</option><option value="weekly" ${frequency==='weekly'?'selected':''}>Weekly</option><option value="monthly" ${frequency==='monthly'?'selected':''}>Monthly</option><option value="annually" ${frequency==='annually'?'selected':''}>Annually</option></select></label><div style="align-self:end"><button id="saveBackupPolicyBtn" class="btn ghost">Save Schedule</button></div></div><div class="help">Because this ERP runs on GitHub Pages, scheduled backup is created when Admin/ERP Manager next opens the ERP after the due time; it cannot run while nobody has the website open.</div></div><div class="section-head"><h3>Stored Backup History</h3></div><div class="table-wrap"><table class="table"><thead><tr><th>Backup</th><th>Created</th><th>By</th><th>Trigger</th><th>Records</th><th></th></tr></thead><tbody>${[...state.backups].sort((a,b)=>(asDate(b.createdAt)?.getTime()||0)-(asDate(a.createdAt)?.getTime()||0)).map(b=>`<tr><td><b>${esc(b.backupNo||b.id)}</b></td><td>${dt(b.createdAt)}</td><td>${esc(b.createdByName||profileName(b.createdBy))}</td><td>${esc(b.trigger||'manual')}</td><td>${fmt(b.recordCount||0)}</td><td><button class="btn ghost small" data-download-backup="${b.id}">Download</button></td></tr>`).join('')||'<tr><td colspan="6" class="empty">No stored backups yet.</td></tr>'}</tbody></table></div>`;
  $('#storeBackupBtn').onclick=async()=>{const b=$('#storeBackupBtn');b.disabled=true;try{await createStoredBackup('manual');}catch(err){console.error(err);toast(err.message,true);}finally{b.disabled=false;}};$('#downloadCurrentBackupBtn').onclick=exportBackup;$('#saveBackupPolicyBtn').onclick=saveBackupPolicy;$$('[data-download-backup]').forEach(b=>b.onclick=()=>downloadStoredBackup(b.dataset.downloadBackup));
}
let scheduledBackupChecked=false;
async function maybeRunScheduledBackup(){if(scheduledBackupChecked||!canManageBackups())return;scheduledBackupChecked=true;try{const ref=doc(db,'settings','backup'),snap=await getDoc(ref);if(!snap.exists())return;const p=snap.data(),frequency=p.frequency;if(!['daily','weekly','monthly','annually'].includes(frequency))return;const next=asDate(p.nextDueAt);if(next&&next>new Date())return;const inProgress=asDate(p.inProgressAt);if(inProgress&&Date.now()-inProgress.getTime()<10*60*1000)return;const claim=await runTransaction(db,async tx=>{const s=await tx.get(ref);if(!s.exists())return false;const x=s.data(),due=asDate(x.nextDueAt);if(due&&due>new Date())return false;const ip=asDate(x.inProgressAt);if(ip&&Date.now()-ip.getTime()<10*60*1000)return false;tx.set(ref,{inProgressAt:Timestamp.now(),inProgressBy:state.user.uid},{merge:true});return true;});if(claim)await createStoredBackup('scheduled',true);}catch(err){console.error('Scheduled backup',err);try{await setDoc(doc(db,'settings','backup'),{inProgressAt:null,inProgressBy:null,lastError:String(err.message||err),updatedAt:Timestamp.now()},{merge:true});}catch{}}}
function downloadBlob(content,name,type){ const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([content],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000); }

function renderUsers(){
  if(!canCreateSalesman())return;
  const limited=can('marketing_director'),rows=limited?state.users.filter(p=>p.role==='salesman'):state.users;
  $('#usersPage').innerHTML=`<div class="section-head"><div><h3>${limited?'Salesmen':'Users & Roles'}</h3><div class="muted">${limited?'Management can create Salesman logins and assign routes/targets.':'Controlled roles: Salesman, Marketing Director, ERP Manager, Inventory, Recovery and Admin.'}</div></div><button id="createUserBtn" class="btn primary">${limited?'+ Add Salesman':'+ Create User Login'}</button></div><div class="table-wrap"><table class="table"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Phone</th><th>Route</th><th>Monthly Target</th><th>Active</th><th></th></tr></thead><tbody>${rows.map(p=>`<tr><td><b>${esc(p.fullName)}</b></td><td>${esc(p.email||'')}</td><td><span class="badge role-pill">${esc((p.role||'').replaceAll('_',' '))}</span></td><td>${esc(p.phone||'')}</td><td>${esc(p.routeArea||'')}</td><td>${money(p.monthlyTarget)}</td><td>${p.active!==false?'Yes':'No'}</td><td>${(can('admin','erp_manager')||(can('marketing_director')&&p.role==='salesman'))?`<div class="actions"><button class="btn ghost small" data-user="${p.id}">Edit</button><button class="btn danger small" data-user-delete="${p.id}">Delete</button></div>`:'View'}</td></tr>`).join('')||'<tr><td colspan="8" class="empty">No salesmen/users yet.</td></tr>'}</tbody></table></div>`;
  $('#createUserBtn').onclick=openCreateUserForm;$$('[data-user]').forEach(b=>b.onclick=()=>openUserForm(b.dataset.user));$$('[data-user-delete]').forEach(b=>b.onclick=()=>archiveUser(b.dataset.userDelete));
}
function roleOptions(selected='salesman'){return ['salesman','marketing_director','erp_manager','inventory','recovery','admin'].map(r=>`<option value="${r}" ${selected===r?'selected':''}>${r.replaceAll('_',' ')}</option>`).join('');}
function openCreateUserForm(){
  if(!canCreateSalesman())return;
  const mdOnly=can('marketing_director'),roleField=mdOnly?'<input id="nuRole" type="hidden" value="salesman"><label>Role<input value="Salesman" disabled></label>':`<label>Role<select id="nuRole">${roleOptions()}</select></label>`;
  showModal(mdOnly?'Add Salesman':'Create Staff Login',`<form id="createUserForm" class="form-grid"><label>Full Name<input id="nuName" required></label><label>Email<input id="nuEmail" type="email" required></label><label>Temporary Password<input id="nuPassword" type="password" minlength="6" required></label>${roleField}<label>Phone<input id="nuPhone"></label><label>Route / Area<input id="nuRoute"></label><label>Monthly Target<input id="nuTarget" type="number" min="0" step="0.01" value="0"></label><div class="full help">The user can later use “Forgot password?” on the login screen to set a private password.</div><div class="full"><button class="btn primary">${mdOnly?'Create Salesman Login':'Create Login'}</button></div></form>`);
  $('#createUserForm').onsubmit=async e=>{e.preventDefault();let secondary=null;const newRole=mdOnly?'salesman':$('#nuRole').value;try{secondary=initializeApp(C,`staff-${Date.now()}`);const a=getAuth(secondary),cred=await createUserWithEmailAndPassword(a,$('#nuEmail').value.trim(),$('#nuPassword').value);await setDoc(doc(db,'users',cred.user.uid),{fullName:$('#nuName').value.trim(),email:$('#nuEmail').value.trim().toLowerCase(),role:newRole,phone:$('#nuPhone').value.trim(),routeArea:$('#nuRoute').value.trim(),monthlyTarget:Number($('#nuTarget').value||0),active:true,createdAt:serverTimestamp(),createdBy:state.user.uid,updatedAt:serverTimestamp()});await writeAudit('user_created','user',cred.user.uid,{email:$('#nuEmail').value.trim().toLowerCase(),role:newRole});await signOut(a);await deleteApp(secondary);secondary=null;closeModal();toast(newRole==='salesman'?'Salesman login created.':'Staff login created.');}catch(err){console.error(err);if(secondary)try{await deleteApp(secondary);}catch{}toast(err.message,true);}};
}
function openUserForm(id){
  const p=state.users.find(x=>x.id===id);if(!p)return;if(!(can('admin','erp_manager')||(can('marketing_director')&&p.role==='salesman')))return;
  showModal('Edit User Role',`<form id="userForm" class="form-grid"><label>Full Name<input id="uName" value="${esc(p.fullName||'')}"></label><label>Email<input value="${esc(p.email||'')}" disabled></label><label>Phone<input id="uPhone" value="${esc(p.phone||'')}"></label>${can('marketing_director')?'<input id="uRole" type="hidden" value="salesman"><label>Role<input value="Salesman" disabled></label>':`<label>Role<select id="uRole">${roleOptions(p.role)}</select></label>`}<label>Route / Area<input id="uRoute" value="${esc(p.routeArea||'')}"></label><label>Monthly Target<input id="uTarget" type="number" min="0" step="0.01" value="${p.monthlyTarget||0}"></label><label>Active<select id="uActive"><option value="true" ${p.active!==false?'selected':''}>Yes</option><option value="false" ${p.active===false?'selected':''}>No</option></select></label><div class="full"><button class="btn primary">Save User</button></div></form>`);
  $('#userForm').onsubmit=async e=>{e.preventDefault();if(id===state.user.uid&&$('#uActive').value==='false')return toast('You cannot deactivate your own access.',true);try{const changes={fullName:$('#uName').value.trim(),phone:$('#uPhone').value.trim(),role:$('#uRole').value,routeArea:$('#uRoute').value.trim(),monthlyTarget:Number($('#uTarget').value||0),active:$('#uActive').value==='true',updatedAt:serverTimestamp()};await updateDoc(doc(db,'users',id),changes);await writeAudit('user_permissions_updated','user',id,{role:changes.role,active:changes.active});closeModal();toast('User updated.');}catch(err){toast(err.message,true);}};
}

function archiveUser(id){
  const p=state.users.find(x=>x.id===id);if(!p)return;
  if(!(can('admin','erp_manager')||(can('marketing_director')&&p.role==='salesman')))return;
  if(id===state.user.uid)return toast('You cannot delete/deactivate your own login.',true);
  showModal('Delete User — '+(p.fullName||p.email),'<form id="archiveUserForm" class="stack"><div class="approval-note">Login profile will be deactivated. Historical sales, approvals and audit records remain linked to this user.</div><label>Mandatory reason<textarea id="archiveUserReason" required></textarea></label><button class="btn danger">Delete / Deactivate User</button></form>');
  $('#archiveUserForm').onsubmit=async e=>{e.preventDefault();const reason=$('#archiveUserReason').value.trim();if(!reason)return;try{await updateDoc(doc(db,'users',id),{active:false,archived:true,archivedReason:reason,archivedBy:state.user.uid,archivedAt:Timestamp.now(),updatedAt:Timestamp.now()});await writeAudit('user_archived','user',id,{fullName:p.fullName||'',role:p.role,reason});closeModal();toast('User deactivated; history preserved.');}catch(err){toast(err.message,true);}};
}

function renderAudit(){
  if(!can('admin','erp_manager'))return;
  const term=($('#auditSearch')?.value||'').toLowerCase(), entity=$('#auditEntityFilter')?.value||'', action=$('#auditActionFilter')?.value||'', actor=$('#auditActorFilter')?.value||'', start=$('#auditStart')?.value||'', end=$('#auditEnd')?.value||'';
  const actions=[...new Set(state.auditTrail.map(a=>a.action).filter(Boolean))], actors=[...new Set(state.auditTrail.map(a=>a.actorId).filter(Boolean))];
  const rows=state.auditTrail.filter(a=>{const iso=asDate(a.createdAt)?.toISOString().slice(0,10)||'',blob=JSON.stringify(a.details||{}).toLowerCase();return(!term||String(a.action||'').toLowerCase().includes(term)||String(a.actorName||'').toLowerCase().includes(term)||blob.includes(term))&&(!entity||a.entityType===entity)&&(!action||a.action===action)&&(!actor||a.actorId===actor)&&(!start||iso>=start)&&(!end||iso<=end);});
  $('#auditPage').innerHTML=`<div class="section-head"><div><h3>Non-Editable Audit Trail</h3><div class="muted">Invoice, customer, complimentary stock, recovery, permissions and expense actions are append-only.</div></div></div><div class="filter-grid"><label>Search<input id="auditSearch" value="${esc(term)}" placeholder="action / user / details"></label><label>Entity<select id="auditEntityFilter"><option value="">All</option>${['invoice','customer','payment','expense','user'].map(v=>`<option value="${v}" ${v===entity?'selected':''}>${v}</option>`).join('')}</select></label><label>Action<select id="auditActionFilter"><option value="">All</option>${actions.map(v=>`<option value="${esc(v)}" ${v===action?'selected':''}>${esc(v)}</option>`).join('')}</select></label><label>User<select id="auditActorFilter"><option value="">All</option>${actors.map(v=>`<option value="${v}" ${v===actor?'selected':''}>${esc(profileName(v))}</option>`).join('')}</select></label><label>From<input id="auditStart" type="date" value="${esc(start)}"></label><label>To<input id="auditEnd" type="date" value="${esc(end)}"></label></div><div class="table-wrap"><table class="table"><thead><tr><th>Date/Time</th><th>User</th><th>Role</th><th>Action</th><th>Entity</th><th>Entity ID</th><th>Details</th></tr></thead><tbody>${rows.map(a=>`<tr><td>${dt(a.createdAt)}</td><td>${esc(a.actorName||profileName(a.actorId))}</td><td>${esc((a.actorRole||'').replaceAll('_',' '))}</td><td><b>${esc(a.action||'')}</b></td><td>${esc(a.entityType||'')}</td><td>${esc(a.entityId||'')}</td><td><div class="audit-details">${esc(JSON.stringify(a.details||{}))}</div></td></tr>`).join('')||'<tr><td colspan="7" class="empty">No audit entries in this filter.</td></tr>'}</tbody></table></div>`;
  const rerender=()=>renderAudit(); $('#auditSearch').oninput=rerender; ['auditEntityFilter','auditActionFilter','auditActorFilter','auditStart','auditEnd'].forEach(id=>{if($('#'+id))$('#'+id).onchange=rerender;});
}

function renderSettings(){
  if(!can('admin','erp_manager'))return;
  const s=state.settings||{}, needsSetup=state.products.length===0;
  $('#settingsPage').innerHTML=`${needsSetup?`<div class="card setup-card"><h3>Initial Business Setup</h3><p>Products are empty. Create Nature Gen Distributaion's starting products and stock with one click.</p><button id="seedBtn" class="btn primary">Initialize Aimacid + Iron Data</button></div>`:''}<div class="card setup-card" style="margin-top:16px"><h3>Controlled Workflow Setup</h3><p>Ensures invoice/customer/expense counters and a Main Cash account exist without removing existing data.</p><button id="controlSetupBtn" class="btn ghost">Initialize / Repair Control Data</button></div>${can('admin')?`<div class="card setup-card" style="margin-top:16px;border:1px solid #efb4b4"><h3>Fresh Start / Zero Operational Data</h3><p>Preserves Admin, Marketing Director and ERP Manager accounts plus company settings. Removes Salesmen and other non-management profiles, Products, Customers, Invoices, Payments, Stock Movements, Ledger, Expenses and Cash/Bank accounts. Counters restart from 1. Audit Trail and backups are preserved for traceability.</p><button id="freshResetBtn" class="btn danger">Zero Operational Data</button></div>`:''}<div class="card" style="max-width:760px;margin-top:16px"><h3>Company Settings</h3><form id="settingsForm" class="form-grid"><label>Company Name<input id="setName" value="${esc(COMPANY_NAME)}"></label><label>Phone<input id="setPhone" value="${esc(s.phone||'')}"></label><label class="full">Address<textarea id="setAddress">${esc(s.address||'')}</textarea></label><label>Monthly Profit Target<input id="setTarget" type="number" min="0" step="0.01" value="${s.monthlyProfitTarget||100000}"></label><div class="full"><button class="btn primary">Save Settings</button></div></form></div><div class="section-head"><h3>Cash / Bank Accounts</h3><button id="addAccountBtn" class="btn primary">+ Add Account</button></div><div class="table-wrap"><table class="table"><thead><tr><th>Name</th><th>Type</th><th>Balance</th><th>Status</th><th>Actions</th></tr></thead><tbody>${state.accounts.map(a=>`<tr><td><b>${esc(a.name)}</b></td><td>${esc(a.type||'')}</td><td>${money(a.balance)}</td><td>${a.active!==false?'Active':'Inactive'}</td><td><div class="actions"><button class="btn ghost small" data-account-edit="${a.id}">Edit</button><button class="btn danger small" data-account-delete="${a.id}">Delete</button></div></td></tr>`).join('')||'<tr><td colspan="5" class="empty">No accounts yet. Initialize control data to create Main Cash.</td></tr>'}</tbody></table></div>`;
  if($('#seedBtn')) $('#seedBtn').onclick=seedInitialData; $('#controlSetupBtn').onclick=initializeControlData; if($('#freshResetBtn')) $('#freshResetBtn').onclick=openFreshResetForm; $('#addAccountBtn').onclick=()=>openAccountForm(); $$('[data-account-edit]').forEach(b=>b.onclick=()=>openAccountForm(b.dataset.accountEdit)); $$('[data-account-delete]').forEach(b=>b.onclick=()=>archiveAccount(b.dataset.accountDelete));
  $('#settingsForm').onsubmit=async e=>{e.preventDefault();try{await setDoc(doc(db,'settings','company'),{companyName:COMPANY_NAME,phone:$('#setPhone').value.trim(),address:$('#setAddress').value.trim(),monthlyProfitTarget:Number($('#setTarget').value||0),updatedAt:serverTimestamp()},{merge:true});await writeAudit('company_settings_updated','settings','company',{});toast('Settings saved.');}catch(err){toast(err.message,true);}};
}
async function deleteDocsInChunks(docs){
  for(let i=0;i<docs.length;i+=350){
    const batch=writeBatch(db);
    docs.slice(i,i+350).forEach(d=>batch.delete(d.ref));
    await batch.commit();
  }
}
async function resetCollection(name,filterFn=null){
  const snap=await getDocs(collection(db,name));
  const docs=filterFn?snap.docs.filter(d=>filterFn({id:d.id,...d.data()})):snap.docs;
  if(docs.length)await deleteDocsInChunks(docs);
  return docs.length;
}
async function performFreshOperationalReset(reason='Fresh operational start',automatic=false){
  if(!can('admin'))throw new Error('Admin permission required for fresh reset.');
  const companyRef=doc(db,'settings','company');
  const companySnap=await getDoc(companyRef);
  if(companySnap.exists()&&companySnap.data().operationalResetVersion===FRESH_RESET_VERSION){
    return {alreadyDone:true,removed:{}};
  }
  setSync('Creating pre-reset stored backup…');
  const backupId=await createStoredBackup('pre_reset',true);
  setSync('Resetting operational data…');
  const removed={};
  for(const name of ['payments','ledgerEntries','stockMovements','expenses','samples','sales','invoiceSubmissionLocks','customerIndex','customers','products','cashBankAccounts','counters','suppliers','purchaseReceipts','inventoryBatches','temperatureLogs','distributionReturns','recalls','complaints','controlledDrugRegister','selfInspections','capaActions','equipmentCalibrations','regulatoryDocuments']){
    removed[name]=await resetCollection(name);
  }
  removed.users=await resetCollection('users',u=>!['admin','marketing_director','erp_manager'].includes(u.role));
  const now=Timestamp.now();
  await setDoc(doc(db,'counters','invoice'),{next:1,createdAt:now});
  await setDoc(doc(db,'counters','customer'),{next:1,createdAt:now});
  await setDoc(doc(db,'counters','expense'),{next:1,createdAt:now});
  await setDoc(doc(db,'cashBankAccounts','cash-main'),{name:'Main Cash',type:'cash',balance:0,active:true,createdAt:now,updatedAt:now});
  await setDoc(companyRef,{companyName:COMPANY_NAME,operationalResetAt:now,operationalResetVersion:FRESH_RESET_VERSION,operationalResetBy:state.user.uid,preResetBackupId:backupId,updatedAt:now},{merge:true});
  await writeAudit('operational_data_reset','settings','fresh-start',{reason,automatic,removed,countersRestartedAt:1,preservedRoles:['admin','marketing_director','erp_manager'],auditPreserved:true,backupsPreserved:true,preResetBackupId:backupId,resetVersion:FRESH_RESET_VERSION});
  setSync('Fresh operational data ready.');
  return {alreadyDone:false,removed,backupId};
}
async function maybeRunOneTimeFreshReset(){
  if(!can('admin'))return;
  try{
    const snap=await getDoc(doc(db,'settings','company'));
    if(snap.exists()&&snap.data().operationalResetVersion===FRESH_RESET_VERSION)return;
    toast('One-time fresh reset started. Management accounts will be preserved.');
    const result=await performFreshOperationalReset('Approved fresh operational start',true);
    if(!result.alreadyDone){
      await startLiveData();
      go('dashboard');
      toast('Fresh start completed. Operational data is now zero.');
    }
  }catch(err){
    console.error('One-time fresh reset',err);
    toast('Fresh reset could not run: '+(err.message||err),true);
    setSync('Fresh reset pending');
  }
}
function openFreshResetForm(){
  if(!can('admin'))return;
  showModal('Fresh Start — Zero Operational Data',`<form id="freshResetForm" class="stack">
    <div class="danger-note"><b>Permanent operational reset.</b><br>Admin, Marketing Director and ERP Manager profiles plus company settings remain. Salesmen and other non-management profiles, products, customers, invoices, stock, ledger, payments, expenses and cash/bank accounts are removed. Audit Trail and backups remain.</div>
    <label>Type <b>RESET NATURE GEN</b> to confirm<input id="freshResetConfirm" autocomplete="off" required></label>
    <label>Reason<textarea id="freshResetReason" required>Fresh operational start</textarea></label>
    <button class="btn danger">Backup & Reset to Zero</button>
  </form>`);
  $('#freshResetForm').onsubmit=async e=>{
    e.preventDefault();
    if($('#freshResetConfirm').value.trim()!=='RESET NATURE GEN')return toast('Confirmation text does not match.',true);
    const reason=$('#freshResetReason').value.trim();if(!reason)return;
    const btn=e.submitter;if(btn)btn.disabled=true;
    try{
      const result=await performFreshOperationalReset(reason,false);
      closeModal();
      if(result.alreadyDone)toast('Fresh reset was already completed.');
      else toast('Operational data reset to zero. Management accounts were preserved.');
      await startLiveData();go('dashboard');
    }catch(err){console.error(err);toast(err.message||'Reset could not be completed.',true);setSync('Reset error');if(btn)btn.disabled=false;}
  };
}

function openAccountForm(id=null){
  const a=id?state.accounts.find(x=>x.id===id):null;
  showModal(a?'Edit Cash / Bank Account':'Add Cash / Bank Account',`<form id="accountForm" class="form-grid"><label>Account Name<input id="accName" required value="${esc(a?.name||'')}"></label><label>Type<select id="accType"><option value="cash" ${a?.type==='cash'?'selected':''}>Cash</option><option value="bank" ${a?.type==='bank'?'selected':''}>Bank</option><option value="wallet" ${a?.type==='wallet'?'selected':''}>Wallet</option></select></label><label>Balance<input id="accBalance" type="number" step="0.01" value="${Number(a?.balance||0)}" ${a?'disabled':''}></label><label>Active<select id="accActive"><option value="true" ${a?.active===false?'':'selected'}>Yes</option><option value="false" ${a?.active===false?'selected':''}>No</option></select></label><div class="full help">${a?'Existing balance is transaction-controlled and cannot be directly edited.':'Opening balance is set only at creation.'}</div><div class="full"><button class="btn primary">${a?'Save Account':'Create Account'}</button></div></form>`);
  $('#accountForm').onsubmit=async e=>{e.preventDefault();try{if(a){await updateDoc(doc(db,'cashBankAccounts',id),{name:$('#accName').value.trim(),type:$('#accType').value,active:$('#accActive').value==='true',updatedAt:Timestamp.now(),editedBy:state.user.uid});await writeAudit('cash_bank_account_updated','account',id,{name:$('#accName').value.trim(),type:$('#accType').value,active:$('#accActive').value==='true'});}else{const ref=doc(collection(db,'cashBankAccounts')),now=Timestamp.now();await setDoc(ref,{name:$('#accName').value.trim(),type:$('#accType').value,balance:Number($('#accBalance').value||0),active:true,createdBy:state.user.uid,createdAt:now,updatedAt:now});await writeAudit('cash_bank_account_created','account',ref.id,{name:$('#accName').value.trim(),type:$('#accType').value,openingBalance:Number($('#accBalance').value||0)});}closeModal();toast(a?'Account updated.':'Account created.');}catch(err){toast(err.message,true);}};
}
function archiveAccount(id){
  const a=state.accounts.find(x=>x.id===id);if(!a)return;
  if(Math.abs(Number(a.balance||0))>0.001)return toast('Account balance must be zero before Delete/Archive.',true);
  showModal('Delete Account — '+a.name,'<form id="archiveAccountForm" class="stack"><label>Mandatory reason<textarea id="archiveAccountReason" required></textarea></label><button class="btn danger">Delete / Archive Account</button></form>');
  $('#archiveAccountForm').onsubmit=async e=>{e.preventDefault();const reason=$('#archiveAccountReason').value.trim();if(!reason)return;try{await updateDoc(doc(db,'cashBankAccounts',id),{active:false,archived:true,archivedReason:reason,archivedBy:state.user.uid,archivedAt:Timestamp.now(),updatedAt:Timestamp.now()});await writeAudit('cash_bank_account_archived','account',id,{name:a.name,reason});closeModal();toast('Account archived.');}catch(err){toast(err.message,true);}};
}
async function ensureCompanyBranding(){
  if(!canManagementCreate())return;
  try{
    const ref=doc(db,'settings','company'), snap=await getDoc(ref);
    if(!snap.exists() || snap.data().companyName!==COMPANY_NAME){
      await setDoc(ref,{companyName:COMPANY_NAME,updatedAt:Timestamp.now()},{merge:true});
      await writeAudit('company_name_standardized','settings','company',{companyName:COMPANY_NAME});
    }
  }catch(err){ console.error('Company branding migration',err); }
}
async function ensureControlData(){
  const refs={
    invoice:doc(db,'counters','invoice'),
    customer:doc(db,'counters','customer'),
    expense:doc(db,'counters','expense'),
    cash:doc(db,'cashBankAccounts','cash-main')
  };
  await runTransaction(db,async tx=>{
    const [invoiceSnap,customerSnap,expenseSnap,cashSnap]=await Promise.all([
      tx.get(refs.invoice),tx.get(refs.customer),tx.get(refs.expense),tx.get(refs.cash)
    ]);
    const now=Timestamp.now();
    if(!invoiceSnap.exists()) tx.set(refs.invoice,{next:1,createdAt:now});
    if(!customerSnap.exists()) tx.set(refs.customer,{next:1,createdAt:now});
    if(!expenseSnap.exists()) tx.set(refs.expense,{next:1,createdAt:now});
    if(!cashSnap.exists()) tx.set(refs.cash,{name:'Main Cash',type:'cash',balance:0,active:true,createdAt:now,updatedAt:now});
  });
}
async function initializeControlData(){
  if(!can('admin','erp_manager'))return;
  try{
    await ensureControlData();
    await writeAudit('control_data_initialized','settings','controls',{preservedExistingCounters:true,preservedExistingBalances:true});
    toast('Control data checked. Existing counters and balances were preserved.');
  }catch(err){toast(err.message,true);}
}
async function seedInitialData(){
  if(!can('admin','erp_manager'))return;
  if(state.products.length) return toast('Products already exist; setup was not repeated.',true);
  const batch=writeBatch(db), now=serverTimestamp();
  const p1=doc(collection(db,'products')),p2=doc(collection(db,'products'));
  batch.set(p1,{sku:'AIMACID-120',name:'Aimacid Syrup 120 ml',mrp:190,salePrice:65,costPrice:35,stockQty:10400,lowStockThreshold:500,schemeBuy:10,schemeFree:1,active:true,createdAt:now,updatedAt:now});
  batch.set(p2,{sku:'IRON-120',name:'Iron Syrup 120 ml',mrp:0,salePrice:90,costPrice:35,stockQty:2600,lowStockThreshold:200,schemeBuy:10,schemeFree:1,active:true,createdAt:now,updatedAt:now});
  batch.set(doc(db,'settings','company'),{companyName:COMPANY_NAME,monthlyProfitTarget:100000,updatedAt:now},{merge:true});
  const m1=doc(collection(db,'stockMovements')),m2=doc(collection(db,'stockMovements'));
  batch.set(m1,{productId:p1.id,productName:'Aimacid Syrup 120 ml',movementType:'opening',qtyChange:10400,balanceAfter:10400,refType:'opening',refId:'',notes:'Initial opening stock',enteredBy:state.user.uid,createdAt:now});
  batch.set(m2,{productId:p2.id,productName:'Iron Syrup 120 ml',movementType:'opening',qtyChange:2600,balanceAfter:2600,refType:'opening',refId:'',notes:'Initial opening stock',enteredBy:state.user.uid,createdAt:now});
  try{
    await batch.commit();
    await ensureControlData();
    await writeAudit('initial_business_data_created','settings','initial',{products:['Aimacid Syrup 120 ml','Iron Syrup 120 ml']});
    toast('Initial Nature Gen Distributaion data created.');
  }catch(err){toast(err.message,true);}
}
async function init(){
  if(!configured){ $('#configWarning').classList.remove('hidden'); return; }
  onAuthStateChanged(auth,async user=>{
    clearListeners(); state.user=user; state.me=null;
    if(!user){ showLogin(); return; }
    try{
      const me=await loadProfile(user);
      if(!me){ $('#accessWarning').classList.remove('hidden'); await signOut(auth); return; }
      $('#accessWarning').classList.add('hidden'); state.me=me; $('#userName').textContent=me.fullName||user.email; $('#userRole').textContent=me.role; showApp(); renderNav(); go('dashboard'); setSync('Connecting live data…'); await startLiveData(); /* Auto fresh reset disabled to protect live stock and records. Manual Admin reset remains available. */ if(can('admin','erp_manager'))setTimeout(()=>ensureCompanyBranding(),1200); if(canManageBackups())setTimeout(()=>maybeRunScheduledBackup(),1800);
    }catch(err){console.error(err);toast(err.message,true);await signOut(auth);}
  });
}

$('#loginForm').onsubmit=async e=>{e.preventDefault();if(!configured)return toast('Connect Firebase in config.js first.',true);try{await signInWithEmailAndPassword(auth,$('#loginEmail').value.trim(),$('#loginPassword').value);}catch(err){toast('Login failed: '+err.message,true);}};
$('#forgotPasswordBtn').onclick=async()=>{if(!configured)return;const email=$('#loginEmail').value.trim();if(!email)return toast('Enter your email first.',true);try{await sendPasswordResetEmail(auth,email);toast('Password reset email sent.');}catch(err){toast(err.message,true);}};
$('#logoutBtn').onclick=async()=>{clearListeners();await signOut(auth);};
$('#refreshBtn').onclick=()=>{ if(state.user&&state.me){ setSync('Refreshing live listeners…'); startLiveData(); } };
$('#modalClose').onclick=closeModal; $('#modal').addEventListener('click',e=>{if(e.target===$('#modal'))closeModal();});

initRegulatoryContext({
  db,state,esc,fmt,money,date,dt,asDate,toast,showModal,closeModal,can,role,
  profileName,customerName,productName,setSync,writeAudit,auditSet,renderPage,todayISO,downloadBlob,
  COMPANY_NAME
});

init();
