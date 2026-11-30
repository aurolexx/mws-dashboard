import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const $ = id => document.getElementById(id);
const show = id => $(id).classList.remove('hidden');
const hide = id => $(id).classList.add('hidden');
const flash = message => { $('alert').textContent = message || ''; };
const config = window.MWS_CONFIG || {};
const validConfig = /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(config.supabaseUrl || '') && !!config.supabaseAnonKey && !config.supabaseAnonKey.includes('YOUR_');
const client = validConfig ? createClient(config.supabaseUrl, config.supabaseAnonKey) : null;
const numberFormat = new Intl.NumberFormat('en-US');
let profile = null;
let roster = [];
let refreshIndex = 0;

function cell(tr, value) { const td = document.createElement('td'); td.textContent = String(value ?? '—'); tr.append(td); return td; }
function short(n) { return n == null ? '—' : n >= 1e9 ? (n/1e9).toFixed(2)+'B' : n >= 1e6 ? (n/1e6).toFixed(2)+'M' : numberFormat.format(n); }
function isStaff(role) { return ['r4','r5','admin','super_admin'].includes(role); }
function isSuper(role) { return role === 'super_admin'; }
function roleFor(rank, delegated) { return delegated ? 'admin' : rank === 'R4' ? 'r4' : rank === 'R5' ? 'r5' : 'member'; }
function resetView() { for (const id of ['login','pending','dashboard','staff','admin','userbar','setup']) hide(id); profile = null; roster=[]; }
function changeMode(mode) { $('loginFields').classList.toggle('hidden',mode !== 'login'); $('signupFields').classList.toggle('hidden', mode !== 'signup'); $('loginTab').classList.toggle('active',mode === 'login'); $('signupTab').classList.toggle('active',mode === 'signup'); flash(''); }
$('loginTab').addEventListener('click', () => changeMode('login'));
$('signupTab').addEventListener('click', () => changeMode('signup'));

function renderRoster() { const term=$('filter').value.toLowerCase().trim(); const matches=roster.filter(m => m.player_name.toLowerCase().includes(term)); const body=$('roster'); body.replaceChildren(); for(const m of matches){ const tr=document.createElement('tr'); cell(tr,m.player_name);cell(tr,short(m.might));cell(tr,m.sanctuary_level);body.append(tr); }if(!matches.length){const tr=document.createElement('tr');const td=cell(tr,'No matching members / no stats imported yet');td.colSpan=3;body.append(tr);} }
async function loadRoster() { const {data,error}=await client.from('member_stats').select('player_name,might,sanctuary_level,updated_at').order('might',{ascending:false});if(error)throw error;roster=data||[];$('memberCount').textContent=numberFormat.format(roster.length);const might=roster.filter(x=>x.might!==null&&x.might!==undefined&&Number.isFinite(Number(x.might)));$('totalMight').textContent=might.length?short(might.reduce((s,x)=>s+Number(x.might),0)):'—';const levels=roster.filter(x=>x.sanctuary_level!==null&&x.sanctuary_level!==undefined&&Number.isFinite(Number(x.sanctuary_level)));$('avgLevel').textContent=levels.length?(levels.reduce((s,x)=>s+Number(x.sanctuary_level),0)/levels.length).toFixed(1):'—';const latest=roster.map(x=>x.updated_at).filter(Boolean).sort().at(-1);$('synced').textContent=latest?'Last import: '+new Date(latest).toLocaleString():'No tracker import yet';renderRoster(); }
async function loadNotes() {const {data,error}=await client.from('leadership_notes').select('player_name,category,note,created_at').order('created_at',{ascending:false}).limit(75);if(error)throw error;const list=$('notes');list.replaceChildren();for(const n of data||[]){const p=document.createElement('p');const b=document.createElement('strong');b.textContent=`${n.player_name} · ${n.category} · `;p.append(b,document.createTextNode(`${n.note} (${new Date(n.created_at).toLocaleDateString()})`));list.append(p);}if(!data?.length)list.textContent='No private notes recorded yet.';}
function selectRanks(selected) {const s=document.createElement('select');for(const r of ['R1','R2','R3','R4','R5']){const o=document.createElement('option');o.value=r;o.textContent=r;o.selected=r===selected;s.append(o);}return s;}
function makeCheckboxCell(input, labelText) {
  const td = document.createElement('td');
  const label = document.createElement('label');
  label.className = 'admin-check';
  const text = document.createElement('span');
  text.textContent = labelText;
  label.append(input, text); // checkbox BEFORE text on mobile and desktop
  td.append(label);
  return td;
}
function addMobileLabel(td, labelText) {
  const span = document.createElement('span');
  span.className = 'admin-mobile-label';
  span.textContent = labelText;
  td.prepend(span);
}
function commandButton(label, className, handler) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = label;
  button.addEventListener('click', async () => {
    button.disabled = true;
    try { await handler(); } catch (err) { flash(err.message || String(err)); }
    finally { button.disabled = false; }
  });
  return button;
}
async function saveProfile(id, updates, message) {
  const { data: result, error } = await client.from('profiles')
    .update(updates).eq('id', id).select('id');
  if (error) { flash('Could not update account: ' + error.message); return false; }
  if (!result?.length) { flash('Nothing changed. Check Super Admin permissions.'); return false; }
  await loadAdmin();
  flash(message);
  return true;
}
async function loadAdmin() {
  const {data,error} = await client.from('profiles')
    .select('id,player_name,role,approved,alliance_rank,requested_rank,archived_at,created_at')
    .order('created_at',{ascending:false});
  if(error) throw error;
  const body = $('applications');
  const archiveBody = $('archivedApplications');
  body.replaceChildren(); archiveBody.replaceChildren();
  let archivedCount = 0;
  for(const p of data||[]) {
    if(p.archived_at) {
      archivedCount++;
      const tr = document.createElement('tr');
      tr.className = 'archived-account';
      cell(tr,p.player_name);
      cell(tr,p.alliance_rank);
      const action = document.createElement('td');
      action.append(commandButton('Restore member','secondary',async()=>{
        if(!window.confirm(`Restore ${p.player_name} to the member list? Their account will stay unapproved until you explicitly approve it.`)) return;
        await saveProfile(p.id,{archived_at:null,role:'member',approved:false},`${p.player_name} restored. Account still needs approval.`);
      }));
      tr.append(action); archiveBody.append(tr);
      continue;
    }
    const tr=document.createElement('tr'); tr.className='admin-account';
    const nameCell=cell(tr,p.player_name);addMobileLabel(nameCell,'Player');
    const requestedCell=cell(tr,p.requested_rank || '—');addMobileLabel(requestedCell,'Requested');
    const rank=selectRanks(p.alliance_rank);
    const rankCell=document.createElement('td');rankCell.append(rank);addMobileLabel(rankCell,'Verified rank');tr.append(rankCell);
    const delegated=document.createElement('input'); delegated.type='checkbox';delegated.checked=p.role==='admin';
    delegated.disabled=p.role==='super_admin';delegated.setAttribute('aria-label',`R3 Admin for ${p.player_name}`);
    tr.append(makeCheckboxCell(delegated,'R3 Admin'));
    const approved=document.createElement('input');approved.type='checkbox';approved.checked=p.approved;
    approved.setAttribute('aria-label',`Approved access for ${p.player_name}`);
    tr.append(makeCheckboxCell(approved,'Approved'));
    const action=document.createElement('td');action.className='admin-actions';
    if(p.role==='super_admin') {
      const label=document.createElement('span'); label.className='pill';label.textContent='👑 Super Admin';
      action.append(label); rank.disabled=true; approved.disabled=true; delegated.disabled=true;
    } else {
      action.append(commandButton('Save','secondary admin-save',async()=>{
        const updates={alliance_rank:rank.value,approved:approved.checked,role:roleFor(rank.value,delegated.checked)};
        await saveProfile(p.id,updates,`Saved ${p.player_name}: ${updates.alliance_rank} · ${updates.role} · ${updates.approved?'approved':'pending'}`);
      }));
      action.append(commandButton('Revoke access','outline-danger',async()=>{
        if(!window.confirm(`Revoke dashboard access for ${p.player_name}?\n\nThey will lose access, but their profile and history will be kept. You can approve them again later.`)) return;
        await saveProfile(p.id,{approved:false},`Access revoked for ${p.player_name}.`);
      }));
      action.append(commandButton('Remove member','danger',async()=>{
        if(!window.confirm(`Remove ${p.player_name} from the active MWS dashboard?\n\nThis archives the profile and revokes access. It DOES NOT delete the Supabase Auth account or historical notes. You can restore the profile later.`)) return;
        await saveProfile(p.id,{archived_at:new Date().toISOString(),approved:false,role:'member'},`${p.player_name} archived and access revoked.`);
      }));
    }
    tr.append(action);body.append(tr);
  }
  $('archivedSection').classList.toggle('hidden',archivedCount===0);
  if(!(data||[]).length){const tr=document.createElement('tr');const td=cell(tr,'No accounts found');td.colSpan=6;body.append(tr);}
}
async function refresh(){
  const current=++refreshIndex;resetView();
  if(!client){show('setup');flash('Add your Supabase project URL and publishable key to site/config.js.');return;}
  const {data:{session},error:sessionError}=await client.auth.getSession();if(current!==refreshIndex)return;
  if(sessionError){flash(sessionError.message);show('login');return;}
  if(!session){show('login');return;}
  show('userbar');const {data,error}=await client.from('profiles').select('id,player_name,role,approved,alliance_rank,requested_rank,archived_at').eq('id',session.user.id).single();if(current!==refreshIndex)return;
  if(error||!data){show('pending');flash('Profile missing or inaccessible. Ask MWS Super Admin to check the database.');return;}
  profile=data;$('username').textContent=`${data.player_name} · ${data.alliance_rank} · ${data.role.replace('_',' ').toUpperCase()}`;
  if(data.archived_at){show('pending');$('pendingRank').textContent='Archived – contact an MWS administrator';return;}
  if(!data.approved){show('pending');$('pendingRank').textContent=data.requested_rank||'not specified';return;}
  show('dashboard');flash('');
  try {await loadRoster();if(current!==refreshIndex)return;if(isStaff(data.role)){show('staff');await loadNotes();}if(isSuper(data.role)){show('admin');await loadAdmin();}}
  catch(err){flash('Could not load protected data: '+err.message);}
}
$('filter').addEventListener('input',renderRoster);
$('loginform').addEventListener('submit',async e=>{e.preventDefault();if(!client)return;const button=e.submitter||e.currentTarget.querySelector('button');button.disabled=true;const {error}=await client.auth.signInWithPassword({email:$('loginEmail').value.trim(),password:$('loginPassword').value});button.disabled=false;if(error){flash(error.message);return;}await refresh();});
$('signupform').addEventListener('submit',async e=>{e.preventDefault();if(!client)return;const name=$('signupName').value.trim();const rank=$('signupRank').value;const password=$('signupPassword').value;if(!name||name.length>60||!['R1','R2','R3','R4','R5'].includes(rank)||password.length<8){flash('Please enter a name, rank and a password of at least 8 characters.');return;}const button=e.submitter||e.currentTarget.querySelector('button');button.disabled=true;const {data,error}=await client.auth.signUp({email:$('signupEmail').value.trim(),password,options:{data:{player_name:name,requested_rank:rank},emailRedirectTo:location.origin+location.pathname}});button.disabled=false;if(error){flash(error.message);return;}if(data.session){flash('Account created. Your rank request is waiting for Super Admin approval.');await refresh();}else{flash('Registration received. Check your email to confirm your account, then sign in. Your rank still needs Super Admin approval.');changeMode('login');flash('Registration received. Check your email to confirm your account, then sign in. Approval is still required.');}});
$('logout').addEventListener('click',async()=>{await client.auth.signOut();await refresh();});
$('noteform').addEventListener('submit',async e=>{e.preventDefault();if(!profile)return;const btn=e.submitter||e.currentTarget.querySelector('button');btn.disabled=true;const {error}=await client.from('leadership_notes').insert({player_name:$('notePlayer').value.trim(),category:$('category').value,note:$('noteBody').value.trim(),author_id:profile.id});btn.disabled=false;flash(error?'Could not save note: '+error.message:'Private note saved.');if(!error){e.target.reset();await loadNotes();}});
if(client){client.auth.onAuthStateChange((_event,_session)=>{setTimeout(()=>refresh().catch(e=>flash(e.message)),0);});}
changeMode('login');refresh().catch(e=>flash(e.message));
