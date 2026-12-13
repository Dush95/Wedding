'use strict';

const SUPABASE_URL = 'https://qmwgynandbkpodgzypon.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFtd2d5bmFuZGJrcG9kZ3p5cG9uIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTcxNTY4NzgsImV4cCI6MjExMjczMjg3OH0.h_OE_uRrKSHdjwcphkvFZez0SDqnTFkk4kXZqe-69gc';
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const clone = x => JSON.parse(JSON.stringify(x));
const emptyDb = () => ({
  settings: {
    couple: 'Our wedding',
    date: '2027-12-21',
    venue: '',
    budget: 800000,
    cash: 200,
    plates: 0,
    rate: 5500,
    currency: 'LKR',
    guestRates: {}
  },
  tasks: [],
  expenses: [],
  catalog: [],
  guests: [],
  contacts: [],
  timeline: [],
  honeymoon: [],
  tables: []
});

let db = emptyDb();
let ARCHIVE = [];
let SEED_META = { tasks: 0, timeline: 0 };
let currentAdmin = null;
let syncOK = true;
const sortOrders = {
  tasks: new Map(),
  expenses: new Map(),
  catalog: new Map(),
  guests: new Map(),
  contacts: new Map(),
  timeline: new Map(),
  honeymoon: new Map(),
  tables: new Map()
};

const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = v => Number.isFinite(Number(v)) ? Number(v) : 0;
const toNum = v => (v === null || v === undefined || v === '') ? null : (Number.isFinite(Number(v)) ? Number(v) : null);
const toInt = v => (v === null || v === undefined || v === '') ? null : (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : null);
const has = v => v !== null && v !== undefined && v !== '';
const money = v => has(v) ? 'Rs ' + n(v).toLocaleString('en-LK', { maximumFractionDigits: 2 }) : '—';
const number = v => n(v).toLocaleString('en-LK');
const sum = (a, f) => a.reduce((s, r) => s + n(f(r)), 0);
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const today = () => iso(new Date());
const parse = d => new Date(d + 'T12:00:00');
const validDate = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(parse(d));
const datefmt = d => validDate(d) ? parse(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
const days = d => validDate(d) ? Math.round((parse(d) - parse(today())) / 86400000) : null;
function shift(d, delta) {
  if (!validDate(d)) return '';
  const x = parse(d);
  x.setDate(x.getDate() + n(delta));
  return iso(x);
}
const uid = () => globalThis.crypto?.randomUUID?.() || (Date.now().toString(36) + Math.random().toString(36).slice(2));

const lists = ['Checklist', 'Master Checklist', 'To Do'];
const plans = ['Wedding Week Plan', 'Wedding Day Plan', 'Sessions Breakdown 1', 'Sessions Breakdown 2'];
const taskStatuses = ['Not started', 'In progress', 'Waiting', 'Done', 'Not applicable'];
const events = ['Wedding', 'Homecoming', 'Engagement', 'Honeymoon', 'Other'];
const bookings = ['Not started', 'In progress', 'Waiting', 'Booked', 'Ordered', 'Completed', 'Cancelled'];
const yn = ['No', 'Yes'];

let page = 'dashboard';
let filters = {};
let activeEdit = null;
let month = today().slice(0, 7);
let selectedDay = today();
let toastTimer;

function validDb(x) {
  return !!x && typeof x === 'object' && x.settings && typeof x.settings === 'object' && typeof x.settings.date === 'string' &&
    ['tasks', 'expenses', 'catalog', 'guests', 'contacts', 'timeline', 'honeymoon', 'tables'].every(k =>
      Array.isArray(x[k]) && x[k].every(r => r && typeof r === 'object' && typeof r.id === 'string' && /^[a-zA-Z0-9 _-]+$/.test(r.id))
    ) &&
    x.guests.every(g =>
      g.members === undefined ||
      (Array.isArray(g.members) && g.members.every(m =>
        m && typeof m.name === 'string' && ['Adult', 'Child'].includes(m.type) &&
        ['Pending', 'Confirmed', 'Declined'].includes(m.rsvp) && ['Yes', 'No', 'Unknown'].includes(m.alcohol)
      ))
    );
}

function setSyncStatus(state, customText = '') {
  syncOK = state !== 'error';
  const savedEl = $('saved');
  const sideEl = $('sideStatus');
  if (!savedEl || !sideEl) return;
  savedEl.classList.toggle('storage-warning', !syncOK);
  if (state === 'saving') {
    savedEl.textContent = customText || '● Saving to Supabase…';
    sideEl.textContent = 'Syncing changes…';
  } else if (state === 'error') {
    savedEl.textContent = customText || '⚠ Sync failed — retry';
    sideEl.textContent = 'Supabase sync error';
  } else {
    savedEl.textContent = customText || '● Synced to Supabase';
    sideEl.textContent = 'Synced with Supabase';
  }
}

/* ---------- Supabase Row Mappers ---------- */
const TABLE_MAP = {
  tasks: 'wedding_tasks',
  expenses: 'wedding_expenses',
  catalog: 'wedding_catalog',
  tables: 'wedding_tables',
  guests: 'wedding_guests',
  timeline: 'wedding_timeline',
  contacts: 'wedding_contacts',
  honeymoon: 'wedding_honeymoon'
};

function settingsFromRow(r) {
  if (!r) return emptyDb().settings;
  return {
    couple: r.couple ?? 'Our wedding',
    date: r.date ?? '2027-12-21',
    venue: r.venue ?? '',
    budget: n(r.budget ?? 800000),
    cash: n(r.cash ?? 200),
    plates: Math.trunc(n(r.plates ?? 0)),
    rate: n(r.rate ?? 5500),
    currency: r.currency ?? 'LKR',
    guestRates: (r.guest_rates && typeof r.guest_rates === 'object') ? r.guest_rates : {}
  };
}

function settingsToRow(s) {
  return {
    id: 'default',
    couple: String(s.couple ?? 'Our wedding'),
    date: String(s.date ?? '2027-12-21'),
    venue: String(s.venue ?? ''),
    budget: n(s.budget),
    cash: n(s.cash),
    plates: Math.trunc(n(s.plates)),
    rate: n(s.rate),
    currency: String(s.currency ?? 'LKR'),
    guest_rates: (s.guestRates && typeof s.guestRates === 'object') ? s.guestRates : {},
    updated_at: new Date().toISOString()
  };
}

const mappers = {
  tasks: {
    fromRow: r => ({
      id: r.id,
      list: r.list || 'Checklist',
      category: r.category || '',
      title: r.title || '',
      status: r.status || 'Not started',
      offset: toInt(r.offset_days),
      due: r.due || '',
      done: r.done || '',
      owner: r.owner || '',
      vendor: r.vendor || '',
      estimate: toNum(r.estimate),
      actual: toNum(r.actual),
      checked: r.checked || 'No',
      booked: r.booked || 'No',
      notes: r.notes || '',
      source: r.source || ''
    }),
    toRow: (r, ord) => ({
      id: r.id,
      sort_order: ord,
      list: r.list || 'Checklist',
      category: r.category || '',
      title: r.title || '',
      status: r.status || 'Not started',
      offset_days: toInt(r.offset),
      due: r.due || '',
      done: r.done || '',
      owner: r.owner || '',
      vendor: r.vendor || '',
      estimate: toNum(r.estimate),
      actual: toNum(r.actual),
      checked: r.checked || 'No',
      booked: r.booked || 'No',
      notes: r.notes || '',
      source: r.source || ''
    })
  },
  expenses: {
    fromRow: r => {
      const obj = {
        id: r.id,
        event: r.event || 'Wedding',
        category: r.category || '',
        title: r.title || '',
        vendor: r.vendor || '',
        phone: r.phone || '',
        booking: r.booking || 'Not started',
        quote: r.quote || 'No',
        receipt: r.receipt || 'No',
        estimate: toNum(r.estimate),
        autoBuffet: Boolean(r.auto_buffet),
        total: toNum(r.total),
        advance: toNum(r.advance),
        advanceDue: r.advance_due || '',
        advanceStatus: r.advance_status || 'Not paid',
        advancePaid: toNum(r.advance_paid),
        advancePaidDate: r.advance_paid_date || '',
        finalDue: r.final_due || '',
        finalStatus: r.final_status || 'Not paid',
        otherPaid: toNum(r.other_paid),
        otherPaidDate: r.other_paid_date || '',
        notes: r.notes || '',
        source: r.source || ''
      };
      if (r.catalog_id) obj.catalogId = r.catalog_id;
      return obj;
    },
    toRow: (r, ord) => ({
      id: r.id,
      sort_order: ord,
      event: r.event || 'Wedding',
      category: r.category || '',
      title: r.title || '',
      vendor: r.vendor || '',
      phone: r.phone || '',
      booking: r.booking || 'Not started',
      quote: r.quote || 'No',
      receipt: r.receipt || 'No',
      estimate: toNum(r.estimate),
      auto_buffet: Boolean(r.autoBuffet),
      total: toNum(r.total),
      advance: toNum(r.advance),
      advance_due: r.advanceDue || '',
      advance_status: r.advanceStatus || 'Not paid',
      advance_paid: toNum(r.advancePaid),
      advance_paid_date: r.advancePaidDate || '',
      final_due: r.finalDue || '',
      final_status: r.finalStatus || 'Not paid',
      other_paid: toNum(r.otherPaid),
      other_paid_date: r.otherPaidDate || '',
      notes: r.notes || '',
      catalog_id: r.catalogId || null,
      source: r.source || ''
    })
  },
  catalog: {
    fromRow: r => ({
      id: r.id,
      event: r.event || 'Wedding',
      category: r.category || '',
      title: r.title || '',
      vendor: r.vendor || '',
      phone: r.phone || '',
      booking: r.booking || 'Not started',
      quote: r.quote || 'No',
      receipt: r.receipt || 'No',
      estimate: toNum(r.estimate),
      unit: toNum(r.unit),
      quantity: toNum(r.quantity),
      total: toNum(r.total),
      advance: toNum(r.advance),
      advanceDue: r.advance_due || '',
      advancePaid: toNum(r.advance_paid),
      otherPaid: toNum(r.other_paid),
      finalDue: r.final_due || '',
      notes: r.notes || '',
      source: r.source || ''
    }),
    toRow: (r, ord) => ({
      id: r.id,
      sort_order: ord,
      event: r.event || 'Wedding',
      category: r.category || '',
      title: r.title || '',
      vendor: r.vendor || '',
      phone: r.phone || '',
      booking: r.booking || 'Not started',
      quote: r.quote || 'No',
      receipt: r.receipt || 'No',
      estimate: toNum(r.estimate),
      unit: toNum(r.unit),
      quantity: toNum(r.quantity),
      total: toNum(r.total),
      advance: toNum(r.advance),
      advance_due: r.advanceDue || '',
      advance_paid: toNum(r.advancePaid),
      other_paid: toNum(r.otherPaid),
      final_due: r.finalDue || '',
      notes: r.notes || '',
      source: r.source || ''
    })
  },
  tables: {
    fromRow: r => ({
      id: r.id,
      event: r.event || 'Wedding',
      name: r.name || '',
      capacity: toInt(r.capacity) ?? 10,
      notes: r.notes || ''
    }),
    toRow: (r, ord) => ({
      id: r.id,
      sort_order: ord,
      event: r.event || 'Wedding',
      name: r.name || '',
      capacity: toInt(r.capacity) ?? 10,
      notes: r.notes || ''
    })
  },
  guests: {
    fromRow: r => {
      const obj = {
        id: r.id,
        event: r.event || 'Wedding',
        name: r.name || '',
        side: r.side || '',
        group: r.group_name || '',
        invited: toInt(r.invited),
        rsvp: r.rsvp || 'Pending',
        attending: toInt(r.attending),
        liquor: toInt(r.liquor),
        invite: r.invite || 'Not sent',
        table: r.table_id || '',
        phone: r.phone || '',
        diet: r.diet || '',
        notes: r.notes || '',
        source: r.source || ''
      };
      if (Array.isArray(r.members)) obj.members = r.members;
      if (r.legacy_counts && typeof r.legacy_counts === 'object') obj.legacyCounts = r.legacy_counts;
      if (r.updated_at) obj.updated = r.updated_at;
      return obj;
    },
    toRow: (r, ord) => ({
      id: r.id,
      sort_order: ord,
      event: r.event || 'Wedding',
      name: r.name || '',
      side: r.side || '',
      group_name: r.group || '',
      invited: toInt(r.invited),
      rsvp: r.rsvp || 'Pending',
      attending: toInt(r.attending),
      liquor: toInt(r.liquor),
      invite: r.invite || 'Not sent',
      table_id: r.table || '',
      phone: r.phone || '',
      diet: r.diet || '',
      notes: r.notes || '',
      source: r.source || '',
      members: Array.isArray(r.members) ? r.members : null,
      legacy_counts: (r.legacyCounts && typeof r.legacyCounts === 'object') ? r.legacyCounts : null,
      updated_at: r.updated || null
    })
  },
  timeline: {
    fromRow: r => ({
      id: r.id,
      list: r.list || 'Wedding Week Plan',
      group: r.group_name || '',
      title: r.title || '',
      date: r.date || '',
      time: r.time || '',
      people: r.people || '',
      peoplePhone: r.people_phone || '',
      owner: r.owner || '',
      phone: r.phone || '',
      status: r.status || 'Not started',
      items: r.items || '',
      notes: r.notes || '',
      source: r.source || ''
    }),
    toRow: (r, ord) => ({
      id: r.id,
      sort_order: ord,
      list: r.list || 'Wedding Week Plan',
      group_name: r.group || '',
      title: r.title || '',
      date: r.date || '',
      time: r.time || '',
      people: r.people || '',
      people_phone: r.peoplePhone || '',
      owner: r.owner || '',
      phone: r.phone || '',
      status: r.status || 'Not started',
      items: r.items || '',
      notes: r.notes || '',
      source: r.source || ''
    })
  },
  contacts: {
    fromRow: r => ({
      id: r.id,
      role: r.role || '',
      name: r.name || '',
      phone: r.phone || '',
      email: r.email || '',
      notes: r.notes || '',
      source: r.source || ''
    }),
    toRow: (r, ord) => ({
      id: r.id,
      sort_order: ord,
      role: r.role || '',
      name: r.name || '',
      phone: r.phone || '',
      email: r.email || '',
      notes: r.notes || '',
      source: r.source || ''
    })
  },
  honeymoon: {
    fromRow: r => ({
      id: r.id,
      place: r.place || '',
      hotel: r.hotel || '',
      checkin: r.checkin || '',
      intime: r.intime || '',
      checkout: r.checkout || '',
      outtime: r.outtime || '',
      expense: r.expense || '',
      estimate: toNum(r.estimate),
      total: toNum(r.total),
      advance: toNum(r.advance),
      paid: toNum(r.paid),
      other: toNum(r.other),
      status: r.status || 'Not booked',
      due: r.due || '',
      terms: r.terms || '',
      reference: r.reference || '',
      notes: r.notes || '',
      source: r.source || ''
    }),
    toRow: (r, ord) => ({
      id: r.id,
      sort_order: ord,
      place: r.place || '',
      hotel: r.hotel || '',
      checkin: r.checkin || '',
      intime: r.intime || '',
      checkout: r.checkout || '',
      outtime: r.outtime || '',
      expense: r.expense || '',
      estimate: toNum(r.estimate),
      total: toNum(r.total),
      advance: toNum(r.advance),
      paid: toNum(r.paid),
      other: toNum(r.other),
      status: r.status || 'Not booked',
      due: r.due || '',
      terms: r.terms || '',
      reference: r.reference || '',
      notes: r.notes || '',
      source: r.source || ''
    })
  }
};

function nextSortOrder(k) {
  let max = -1;
  for (const v of sortOrders[k].values()) {
    if (v > max) max = v;
  }
  return max + 1;
}

async function fetchAllRows(tableName) {
  const pageSize = 1000;
  let all = [];
  let from = 0;
  while (true) {
    const { data, error } = await sb
      .from(tableName)
      .select('*')
      .order('sort_order', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw error;
    all = all.concat(data || []);
    if (!data || data.length < pageSize) break;
    from += pageSize;
  }
  return all;
}

async function loadDbFromSupabase() {
  setSyncStatus('saving', '● Loading from Supabase…');
  const keys = Object.keys(TABLE_MAP);
  const [settingsRes, snapshotsRes, ...collectionRows] = await Promise.all([
    sb.from('wedding_settings').select('*').eq('id', 'default').maybeSingle(),
    sb.from('wedding_snapshots').select('key, data'),
    ...keys.map(k => fetchAllRows(TABLE_MAP[k]))
  ]);
  if (settingsRes.error) throw settingsRes.error;
  if (snapshotsRes.error) throw snapshotsRes.error;

  const next = emptyDb();
  next.settings = settingsFromRow(settingsRes.data);

  keys.forEach((k, idx) => {
    const rows = collectionRows[idx] || [];
    sortOrders[k].clear();
    next[k] = rows.map(r => {
      sortOrders[k].set(r.id, r.sort_order ?? 0);
      return mappers[k].fromRow(r);
    });
  });

  const snaps = snapshotsRes.data || [];
  const archSnap = snaps.find(s => s.key === 'archive');
  const seedSnap = snaps.find(s => s.key === 'seed');
  ARCHIVE = Array.isArray(archSnap?.data) ? archSnap.data : [];
  SEED_META = {
    tasks: Array.isArray(seedSnap?.data?.tasks) ? seedSnap.data.tasks.length : next.tasks.length,
    timeline: Array.isArray(seedSnap?.data?.timeline) ? seedSnap.data.timeline.length : next.timeline.length
  };

  db = next;
  setSyncStatus('synced');
}

async function saveSettingsToSupabase() {
  setSyncStatus('saving');
  try {
    const { error } = await sb.from('wedding_settings').upsert(settingsToRow(db.settings), { onConflict: 'id' });
    if (error) throw error;
    setSyncStatus('synced');
    return true;
  } catch (err) {
    console.error(err);
    setSyncStatus('error');
    notify('Could not save settings to Supabase: ' + (err.message || 'Unknown error'));
    return false;
  }
}

async function saveRowToSupabase(k, item) {
  setSyncStatus('saving');
  try {
    let ord = sortOrders[k].get(item.id);
    if (ord === undefined) {
      ord = nextSortOrder(k);
      sortOrders[k].set(item.id, ord);
    }
    const row = mappers[k].toRow(item, ord);
    const { error } = await sb.from(TABLE_MAP[k]).upsert(row, { onConflict: 'id' });
    if (error) throw error;
    setSyncStatus('synced');
    return true;
  } catch (err) {
    console.error(err);
    setSyncStatus('error');
    notify('Could not save to Supabase: ' + (err.message || 'Unknown error'));
    return false;
  }
}

async function deleteRowFromSupabase(k, id) {
  setSyncStatus('saving');
  try {
    const { error } = await sb.from(TABLE_MAP[k]).delete().eq('id', id);
    if (error) throw error;
    sortOrders[k].delete(id);
    if (k === 'tables') {
      const { error: e2 } = await sb.from('wedding_guests').update({ table_id: '' }).eq('table_id', id);
      if (e2) throw e2;
    }
    if (k === 'expenses') {
      const { error: e3 } = await sb.from('wedding_honeymoon').update({ expense: '' }).eq('expense', id);
      if (e3) throw e3;
    }
    setSyncStatus('synced');
    return true;
  } catch (err) {
    console.error(err);
    setSyncStatus('error');
    notify('Could not delete from Supabase: ' + (err.message || 'Unknown error'));
    return false;
  }
}

async function refreshAllFromSupabase() {
  try {
    await loadDbFromSupabase();
    render();
    notify('Synced latest data from Supabase');
  } catch (err) {
    console.error(err);
    setSyncStatus('error');
    notify('Failed to sync from Supabase: ' + (err.message || 'Unknown error'));
  }
}

/* ---------- Auth Gate ---------- */
async function verifyAdminSession(userId) {
  const { data: profile, error } = await sb
    .from('profiles')
    .select('username, role')
    .eq('id', userId)
    .single();
  if (error || !profile || profile.role !== 'admin') {
    await sb.auth.signOut();
    return null;
  }
  return profile;
}

function showLoginScreen() {
  $('auth-loading').classList.add('hidden');
  $('app-shell').classList.add('hidden');
  $('login-view').classList.remove('hidden');
}

function showAppShell(username) {
  currentAdmin = username;
  $('sideAdmin').textContent = 'Admin: ' + username;
  $('auth-loading').classList.add('hidden');
  $('login-view').classList.add('hidden');
  $('app-shell').classList.remove('hidden');
}

function showLoginError(msg) {
  const el = $('login-error');
  el.textContent = msg;
  el.classList.remove('hidden');
}

function clearLoginError() {
  const el = $('login-error');
  el.textContent = '';
  el.classList.add('hidden');
}

async function enterApp(username) {
  await loadDbFromSupabase();
  showAppShell(username);
  nav();
  render();
}

async function logout() {
  await sb.auth.signOut();
  db = emptyDb();
  ARCHIVE = [];
  currentAdmin = null;
  filters = {};
  page = 'dashboard';
  $('login-password').value = '';
  clearLoginError();
  showLoginScreen();
}

$('login-form').addEventListener('submit', async e => {
  e.preventDefault();
  clearLoginError();
  const username = $('login-username').value.trim();
  const password = $('login-password').value;
  const btn = $('login-btn');
  btn.disabled = true;
  btn.textContent = 'Signing in…';
  try {
    const { data: email, error: rpcError } = await sb.rpc('get_admin_email', { p_username: username });
    if (rpcError || !email) {
      showLoginError('Invalid admin username or password.');
      return;
    }
    const { data: authData, error: authError } = await sb.auth.signInWithPassword({ email, password });
    if (authError || !authData?.user) {
      showLoginError('Invalid admin username or password.');
      return;
    }
    const profile = await verifyAdminSession(authData.user.id);
    if (!profile) {
      showLoginError('Access denied: Admin only.');
      return;
    }
    await enterApp(profile.username);
  } catch (err) {
    console.error(err);
    showLoginError('Unable to sign in or load database. Please try again.');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Log in';
  }
});

/* ---------- Navigation & UI Helpers ---------- */
const navGroups = [
  ['Workspace', [
    ['dashboard', '◈', 'Overview'],
    ['tasks', '☑', 'Checklist'],
    ['budget', '◉', 'Budget & payments'],
    ['calendar', '▦', 'Calendar & cash flow'],
    ['log', '≡', 'Payment log']
  ]],
  ['Wedding operations', [
    ['guests', '♧', 'Guests & RSVP'],
    ['seating', '▤', 'Seating plan'],
    ['timeline', '◷', 'Run of show'],
    ['contacts', '♙', 'Vendors & contacts'],
    ['honeymoon', '✧', 'Honeymoon']
  ]],
  ['Administration', [
    ['catalog', '▧', 'Expense library'],
    ['settings', '⚙', 'Settings & backup'],
    ['sources', '▣', 'Workbook reference']
  ]]
];

function nav() {
  $('nav').innerHTML = navGroups.map(([group, items]) =>
    `<div class="navlabel">${group}</div>` +
    items.map(([k, icon, label]) =>
      `<button class="nav ${page === k ? 'active' : ''}" onclick="go('${k}')"><span class="ic">${icon}</span>${label}</button>`
    ).join('')
  ).join('');
  $('breadcrumb').textContent = navGroups.flatMap(x => x[1]).find(x => x[0] === page)?.[2] || page;
}

function toggleMenu() { $('sidebar').classList.toggle('open'); }
function go(p) { page = p; nav(); $('sidebar').classList.remove('open'); render(); window.scrollTo(0, 0); }
function notify(t) {
  $('toast').textContent = t;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').hidden = true, 3200);
}

function f(k, d = '') { return filters[page]?.[k] ?? d; }
function setF(k, v) {
  const fs = filters[page] ??= {};
  fs[k] = v;
  if (k === 'list') { delete fs.category; delete fs.group; delete fs.status; delete fs.due; }
  if (k === 'event' && page === 'guests') { delete fs.side; delete fs.rsvp; delete fs.invite; }
  render();
}
function search(v, el) {
  const pos = el.selectionStart;
  (filters[page] ??= {}).q = v;
  render();
  const e = $('query');
  if (e) { e.focus(); e.setSelectionRange(pos, pos); }
}
function query() { return `<input class="search" id="query" type="search" placeholder="Search records…" value="${esc(f('q'))}" oninput="search(this.value,this)">`; }
function select(k, options, def = '', label = 'All') {
  return `<select aria-label="${esc(k)}" onchange="setF('${k}',this.value)">${(label ? [['', label]] : []).concat(options.map(o => Array.isArray(o) ? o : [o, o])).map(([v, t]) => `<option value="${esc(v)}" ${String(f(k, def)) === String(v) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
}
function matches(r) {
  const q = f('q').trim().toLowerCase();
  return !q || Object.values(r).join(' ').toLowerCase().includes(q);
}
function uniq(a, k) { return [...new Set(a.map(r => r[k]).filter(Boolean))].sort((a, b) => a.localeCompare(b)); }
function tab(k, options, def) {
  return `<div class="tabs">${options.map(o => {
    const [v, label] = Array.isArray(o) ? o : [o, o];
    return `<button class="${f(k, def) === v ? 'active' : ''}" onclick="setF('${k}','${esc(v)}')">${esc(label)}</button>`;
  }).join('')}</div>`;
}
function heading(title, sub, action = '') { return `<div class="heading"><div><div class="eyebrow">Wedding planning studio</div><h1>${title}</h1><p>${sub}</p></div>${action}</div>`; }
function metric(label, value, sub = '') { return `<div class="card metric"><div class="label">${label}</div><div class="value">${value}</div><div class="sub">${sub}</div></div>`; }
function progress(a, b) { return `<div class="progress"><i style="width:${Math.max(0, Math.min(100, pct(a, b)))}%"></i></div>`; }
function badge(s) {
  const color = /overdue|overpaid|over capacity|declined|cancelled|conflict/i.test(s) ? 'red'
    : /done|fully paid|booked$|confirmed|paid$|accepted|sent$/i.test(s) && !/not |part|unpaid/i.test(s) ? 'green'
    : /progress|waiting|pending|due soon|part.paid|unverified/i.test(s) ? 'amber'
    : /upcoming|scheduled/i.test(s) ? 'blue' : '';
  return `<span class="tag ${color}">${esc(s || '—')}</span>`;
}
function table(headers, body) {
  return `<div class="tablewrap"><table><thead><tr>${headers.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${body.length ? body.join('') : `<tr><td class="empty" colspan="${headers.length}">No matching records. Add one or adjust your filters.</td></tr>`}</tbody></table></div>`;
}
function act(k, id) { return `<button class="small" onclick="edit('${k}','${esc(id)}')">Edit</button>`; }
function add(k, label = 'Add new') { return `<button class="primary" onclick="edit('${k}')">＋ ${label}</button>`; }
function srcLine(r) { return `<span class="tiny">${esc(r.source || 'Added in app')}</span>`; }
function nameCell(r, name, detail = '') { return `<span class="name">${esc(name || 'Untitled')}</span>${detail ? `<span class="tiny">${esc(detail)}</span>` : ''}`; }

/* ---------- Domain Calculations ---------- */
function taskDue(r) { return r.due || (has(r.offset) ? shift(db.settings.date, -n(r.offset)) : ''); }
function done(r) { return ['Done', 'Not applicable'].includes(r.status); }
function taskLate(r) { const d = taskDue(r); return !done(r) && d && d < today(); }

function total(r) {
  return r.autoBuffet
    ? (n(db.settings.plates) > 0 ? n(db.settings.plates) * n(db.settings.rate) : null)
    : (has(r.total) ? n(r.total) : null);
}
function paid(r) { return n(r.advancePaid) + n(r.otherPaid); }
function balance(r) { return has(total(r)) ? total(r) - paid(r) : null; }
function advanceRemaining(r) { return Math.max(0, n(r.advance) - n(r.advancePaid)); }
function finalRemaining(r) { return has(total(r)) ? Math.max(0, total(r) - n(r.advance) - n(r.otherPaid) - Math.max(0, n(r.advancePaid) - n(r.advance))) : null; }
function payStatus(r) {
  if (has(total(r)) && paid(r) > total(r)) return 'Overpaid';
  if ((r.advanceStatus === 'Paid' && !n(r.advancePaid)) || (r.finalStatus === 'Paid' && !n(r.otherPaid))) return 'Paid flag · verify amount';
  if (!has(total(r)) || (r.autoBuffet && !n(db.settings.plates))) return 'Not priced';
  if (balance(r) <= 0) return total(r) === 0 ? 'No cost' : 'Fully paid';
  if ((advanceRemaining(r) > 0 && r.advanceDue && r.advanceDue < today()) || (n(finalRemaining(r)) > 0 && r.finalDue && r.finalDue < today())) return 'Overdue';
  if (paid(r) > 0) return 'Part-paid';
  return r.booking === 'Booked' ? 'Advance pending' : 'Not paid';
}
function paySchedule() {
  const a = [];
  for (const r of db.expenses) {
    if (n(r.advance) > 0 || r.advanceDue || r.advanceStatus === 'Paid') {
      a.push({
        id: r.id, title: r.title, category: r.category, event: r.event, type: 'Advance',
        date: r.advanceDue, amount: has(r.advance) ? n(r.advance) : null,
        paid: n(r.advancePaid), remaining: has(r.advance) ? advanceRemaining(r) : null, flag: r.advanceStatus
      });
    }
    if (has(total(r)) || r.finalDue || r.finalStatus === 'Paid') {
      a.push({
        id: r.id, title: r.title, category: r.category, event: r.event, type: 'Final / other',
        date: r.finalDue, amount: has(total(r)) ? Math.max(0, total(r) - n(r.advance)) : null,
        paid: n(r.otherPaid), remaining: finalRemaining(r), flag: r.finalStatus
      });
    }
  }
  return a;
}
function schedStatus(r) {
  if (r.flag === 'Paid' && !r.paid) return 'Unverified paid flag';
  if (!has(r.amount) || !has(r.remaining)) return 'Not priced';
  if (!r.remaining) return r.amount ? 'Paid' : 'No cost';
  if (!r.date) return 'No due date';
  if (r.date < today()) return 'Overdue';
  if (days(r.date) <= 30) return 'Due soon';
  return 'Upcoming';
}
function paymentLog() {
  return db.expenses
    .flatMap(r => [
      ['Advance', r.advancePaid, r.advancePaidDate, r.advanceDue],
      ['Final / other', r.otherPaid, r.otherPaidDate, r.finalDue]
    ].filter(a => n(a[1]) > 0).map(([type, amount, date, due]) => ({
      id: r.id, title: r.title, category: r.category, event: r.event, type, amount, date: date || '', due: due || ''
    })))
    .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));
}
function stats() {
  const rows = db.expenses;
  const scheduled = paySchedule();
  const planned = sum(rows, total);
  const actual = sum(rows, paid);
  return {
    planned,
    actual,
    remaining: sum(rows, r => Math.max(0, n(balance(r)))),
    unknown: rows.filter(r => !has(total(r)) || (r.autoBuffet && !n(db.settings.plates))).length,
    overdue: sum(scheduled.filter(r => r.date && r.date < today()), r => r.remaining),
    soon: sum(scheduled.filter(r => r.date && days(r.date) >= 0 && days(r.date) <= 30), r => r.remaining),
    undated: sum(scheduled.filter(r => !r.date), r => r.remaining),
    flagged: rows.filter(r => payStatus(r).includes('verify')).length
  };
}
function primaryTasks() { return db.tasks.filter(r => r.list === 'Checklist'); }
function weddingGuests() { return db.guests.filter(r => r.event === 'Wedding'); }
function attending(r) {
  if (isHousehold(r)) return r.members.filter(m => m.rsvp === 'Confirmed').length;
  return r.rsvp === 'Declined' ? 0 : has(r.attending) ? n(r.attending) : r.rsvp === 'Accepted' ? n(r.invited) : 0;
}

/* ---------- Views ---------- */
function dashboard() {
  const s = db.settings;
  const m = stats();
  const tasks = primaryTasks();
  const complete = tasks.filter(done).length;
  const late = tasks.filter(taskLate);
  const g = weddingGuests();
  const guestCount = sum(g, attending);
  const up = tasks.filter(r => !done(r) && taskDue(r)).sort((a, b) => taskDue(a).localeCompare(taskDue(b))).slice(0, 6);
  const pays = paySchedule().filter(r => n(r.remaining) > 0).sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999')).slice(0, 5);
  const cats = uniq(db.expenses, 'category').map(c => ({ c, v: sum(db.expenses.filter(r => r.category === c), total) })).sort((a, b) => b.v - a.v);
  const d = days(s.date);
  return heading('Your wedding at a glance', 'One place for every detail, from the first booking to the final celebration.', `<button onclick="go('settings')">Edit wedding details</button>`) +
    `<div class="hero"><div><div class="eyebrow">The big day</div><h2>${esc(s.couple || 'Our wedding')}</h2><p>${datefmt(s.date)} ${s.venue ? ' · ' + esc(s.venue) : ' · Wedding & registration'}</p></div><div class="countdown"><b>${d === null ? '—' : Math.abs(d)}</b><small>${d === null ? 'Date not set' : d < 0 ? 'days since wedding' : d === 0 ? 'Wedding day' : 'days to go'}</small></div></div>` +
    `<div class="notice"><strong>Original workbook review:</strong> the Dashboard date is 21 Dec 2027, while payment notes and dates point to a different schedule and honeymoon dates are in Nov–Dec 2027. ${m.flagged} active payment items have a paid flag without a recorded amount. <button class="link" onclick="go('sources')">View source findings →</button></div>` +
    `<div class="grid metrics">${metric('Known planned cost', money(m.planned), `${m.unknown} items need pricing`)}${metric('Recorded payments', money(m.actual), `${pct(m.actual, m.planned)}% of known cost`)}${metric('Checklist progress', `${complete} / ${tasks.length}`, `${late.length} overdue · primary checklist`)}${metric('Wedding guests confirmed', number(guestCount), `${number(sum(g, r => isHousehold(r) ? r.members.length : r.invited))} invited · ${s.plates} buffet plates`)}</div>` +
    `<div class="grid twocol"><div class="card"><div class="cardhead"><h2>Budget position</h2><button class="small" onclick="go('budget')">Manage budget →</button></div><div class="rowline"><span>Target budget</span><strong>${money(s.budget)}</strong></div>${progress(m.planned, n(s.budget))}<div class="rowline"><span>Known outstanding</span><strong>${money(m.remaining)}</strong></div><div class="rowline"><span>Cash in hand</span><strong>${money(s.cash)}</strong></div><div class="rowline"><span>Known funding gap (remaining − cash)</span><strong>${money(Math.max(0, m.remaining - n(s.cash)))}</strong></div><div class="rowline"><span>Due within 30 days / overdue</span><strong>${money(m.soon)} / ${money(m.overdue)}</strong></div><div class="sectiongap"><div class="eyebrow">Known cost by category</div>${cats.some(x => x.v > 0) ? cats.filter(x => x.v > 0).slice(0, 8).map(x => `<div class="barrow"><span>${esc(x.c)}</span>${progress(x.v, cats[0].v)}<strong class="num">${money(x.v)}</strong></div>`).join('') : '<p class="muted">Enter quotes and buffet plate count to populate this breakdown.</p>'}</div></div>` +
    `<div class="card"><div class="cardhead"><h2>Next tasks</h2><button class="small" onclick="go('tasks')">Checklist →</button></div>${progress(complete, tasks.length)}${up.length ? up.map(r => `<div class="itemline"><div>${nameCell(r, r.title, r.category + ' · ' + datefmt(taskDue(r)))}</div>${taskLate(r) ? badge('Overdue') : act('tasks', r.id)}</div>`).join('') : '<p class="muted">No dated open tasks.</p>'}</div>` +
    `<div class="card"><div class="cardhead"><h2>Payment watch</h2><button class="small" onclick="go('calendar')">Calendar →</button></div>${pays.length ? pays.map(r => `<div class="itemline"><div>${nameCell(r, r.title, r.type + ' · ' + datefmt(r.date))}</div><div>${money(r.remaining)} ${badge(schedStatus(r))}</div></div>`).join('') : '<p class="muted">No quantified pending payments yet. Review the unpaid and unpriced items.</p>'}</div>` +
    `<div class="card"><div class="cardhead"><h2>Planning collections</h2></div>${[['tasks', 'Master and detailed checklists', db.tasks.length], ['timeline', 'Week, day & session activities', db.timeline.length], ['catalog', 'Expense references to review', db.catalog.length], ['honeymoon', 'Honeymoon stay entries', db.honeymoon.length]].map(([p, t, v]) => `<div class="itemline"><button class="link" onclick="go('${p}')">${t}</button><strong>${v}</strong></div>`).join('')}</div></div>`;
}

function filtered(a, keys) { return a.filter(r => matches(r) && keys.every(k => !f(k) || String(r[k]) === f(k))); }

function checklist() {
  const l = f('list', 'Checklist');
  const all = db.tasks.filter(r => r.list === l);
  const a = filtered(all, ['category', 'status']).filter(r =>
    !f('due') ||
    (f('due') === 'Overdue' && taskLate(r)) ||
    (f('due') === 'Undated' && !taskDue(r)) ||
    (f('due') === 'Next 30 days' && !done(r) && days(taskDue(r)) !== null && days(taskDue(r)) >= 0 && days(taskDue(r)) <= 30)
  );
  if (f('sort') === 'Date') a.sort((x, y) => (taskDue(x) || '9999').localeCompare(taskDue(y) || '9999'));
  const c = all.filter(done).length;
  return heading('Wedding checklist', 'Track preparation, ownership, due dates and completion.', add('tasks', 'Add task')) +
    tab('list', lists, 'Checklist') +
    `<div class="grid metrics">${metric('Tasks', all.length, l)}${metric('Done / N/A', c, `${pct(c, all.length)}% complete`)}${metric('Open', all.length - c, 'Not completed')}${metric('Overdue', all.filter(taskLate).length, 'Target date passed')}</div>` +
    `<div class="notice">The three source checklists are kept separate because they overlap and their completion statuses disagree. The primary dashboard follows <strong>Checklist</strong>. Relative dates change with the wedding date; a manually entered target date overrides the relative date.</div>` +
    `<div class="toolbar">${query()}${select('category', uniq(all, 'category'))}${select('status', taskStatuses)}${select('due', ['Overdue', 'Undated', 'Next 30 days'], '', 'Any due date')}${select('sort', ['Date'], '', 'Source order')}<button onclick="exportView()">↓ CSV</button></div>` +
    `<div class="footnote">Showing ${a.length} of ${all.length} tasks</div>` +
    table(['Done', 'Task / category', 'Owner', 'Target date', 'Status', 'Notes', ''], a.map(r =>
      `<tr><td><input class="checkbox" type="checkbox" aria-label="Mark task ${esc(r.title)} complete" ${done(r) ? 'checked' : ''} onchange="quickTask('${esc(r.id)}',this.checked)"></td><td>${nameCell(r, r.title, r.category)}${srcLine(r)}</td><td>${esc(r.owner || '—')}</td><td class="nowrap">${datefmt(taskDue(r))}${taskLate(r) ? '<div class="tiny" style="color:var(--red)">Overdue</div>' : ''}</td><td>${badge(r.status)}</td><td>${esc(r.notes || '—')}</td><td class="actions">${act('tasks', r.id)}</td></tr>`
    ));
}

async function quickTask(id, checked) {
  const r = db.tasks.find(x => x.id === id);
  if (!r) return;
  const prevStatus = r.status;
  const prevDone = r.done;
  r.status = checked ? 'Done' : 'Not started';
  r.done = checked ? today() : '';
  render();
  const ok = await saveRowToSupabase('tasks', r);
  if (ok) {
    notify(checked ? 'Task completed' : 'Task reopened');
  } else {
    r.status = prevStatus;
    r.done = prevDone;
    render();
  }
}

function budget() {
  const m = stats();
  const a = filtered(db.expenses, ['event', 'category', 'booking']).filter(r => !f('status') || payStatus(r) === f('status'));
  return heading('Budget & payments', 'Your active expense register. Enter quotes, actual payments and confirmed dates.', add('expenses', 'Add expense')) +
    `<div class="grid metrics">${metric('Known planned', money(m.planned), `${m.unknown} not priced`)}${metric('Actual paid', money(m.actual), 'Entered amounts only')}${metric('Known outstanding', money(m.remaining), 'Excludes unknown totals')}${metric('Against target', money(n(db.settings.budget) - m.planned), 'Target less known cost')}</div>` +
    `<div class="notice"><strong>Single financial register:</strong> 50 original items from Payments were imported as active records. Other budget/tracker rows are in the Expense library for review before adding, to avoid duplicate costs. Source notes are not automatically converted into confirmed amounts. A paid flag without an amount is not counted.</div>` +
    `<div class="toolbar">${query()}${select('event', events)}${select('category', uniq(db.expenses, 'category'))}${select('status', uniq(db.expenses.map(r => ({ s: payStatus(r) })), 's'))}${select('booking', bookings)}<button onclick="exportView()">↓ CSV</button><button onclick="go('catalog')">Expense library →</button></div>` +
    `<div class="footnote">Showing ${a.length} of ${db.expenses.length} active expenses · totals above include all active expenses.</div>` +
    table(['Expense', 'Event / booking', 'Agreed total', 'Paid', 'Outstanding', 'Advance due', 'Final due', 'Payment status', ''], a.map(r =>
      `<tr><td>${nameCell(r, r.title, r.category + (r.vendor ? ' · ' + r.vendor : ''))}${r.autoBuffet ? '<span class="tiny">Linked to buffet settings</span>' : ''}${srcLine(r)}</td><td>${esc(r.event)}<br>${badge(r.booking)}</td><td class="num">${r.autoBuffet && !n(db.settings.plates) ? '—' : money(total(r))}</td><td class="num">${money(paid(r))}</td><td class="num">${r.autoBuffet && !n(db.settings.plates) ? '—' : money(balance(r))}</td><td class="nowrap">${datefmt(r.advanceDue)}</td><td class="nowrap">${datefmt(r.finalDue)}</td><td>${badge(payStatus(r))}</td><td class="actions">${act('expenses', r.id)}</td></tr>`
    ));
}

function catalog() {
  const a = filtered(db.catalog, ['event', 'category']).filter(r => !f('source') || r.source.startsWith(f('source')));
  return heading('Expense library', 'Review secondary source rows before activating them in your budget.') +
    `<div class="notice"><strong>Not included in live totals.</strong> This library retains the alternate Payment Tracker, original Budget and template Budget entries. Many are duplicates, packages, or engagement expenses. Activate only genuinely separate items; for existing expenses, edit the active record instead.</div>` +
    `<div class="toolbar">${query()}${select('event', events)}${select('source', ['Fully / Payment Tracker', 'Fully / Budget', 'Template / Budget'], '', 'All source sheets')}${select('category', uniq(db.catalog, 'category'))}<button onclick="exportView()">↓ CSV</button></div>` +
    table(['Expense / source', 'Event', 'Estimate / unit', 'Agreed total', 'Notes', ''], a.map(r =>
      `<tr><td>${nameCell(r, r.title, r.category)}${srcLine(r)}</td><td>${esc(r.event)}</td><td class="num">${money(r.estimate)}${has(r.unit) ? `<span class="tiny">Unit ${money(r.unit)} × ${esc(r.quantity ?? '—')}</span>` : ''}</td><td class="num">${money(r.total)}</td><td>${esc(r.notes)}</td><td>${db.expenses.some(x => x.catalogId === r.id) ? badge('Activated') : `<button class="small" onclick="activate('${esc(r.id)}')">Review & add</button>`}</td></tr>`
    ));
}

function activate(id) {
  const r = db.catalog.find(x => x.id === id);
  if (!r) return;
  edit('expenses', null, {
    ...r,
    id: uid(),
    catalogId: r.id,
    advanceStatus: n(r.advancePaid) > 0 ? 'Part-paid' : 'Not paid',
    finalStatus: n(r.otherPaid) > 0 ? 'Part-paid' : 'Not paid',
    autoBuffet: false
  });
}

function log() {
  const all = paymentLog();
  const a = all.filter(r => matches(r) && (!f('event') || r.event === f('event')) && (!f('date') || r.date.startsWith(f('date'))));
  let running = 0;
  return heading('Payment log', 'Automatically generated from actual recorded advance and other payment amounts.', `<button onclick="go('budget')">Record a payment →</button>`) +
    `<div class="grid metrics">${metric('All payments', money(sum(all, r => r.amount)), 'All active expense records')}${metric('Entries', all.length, 'Advance and other payment totals')}${metric('Missing actual date', all.filter(r => !r.date).length, 'Enter payment dates')}${metric('Unverified flags', stats().flagged, 'Review source notes')}</div>` +
    `<div class="notice">The source workbook used due dates as log dates. This app keeps actual payment dates separate. Each expense has two accumulated payment buckets (advance and other), not a transaction-by-transaction bank ledger.</div>` +
    `<div class="toolbar">${query()}${select('event', events)}<input type="month" aria-label="Actual payment month" value="${esc(f('date'))}" onchange="setF('date',this.value)"><button onclick="exportView()">↓ CSV</button></div>` +
    table(['Payment date', 'Expense', 'Type', 'Scheduled due', 'Amount', 'Filtered running total', ''], a.map(r => {
      running += r.amount;
      return `<tr><td>${datefmt(r.date)}</td><td>${nameCell(r, r.title, r.category + ' · ' + r.event)}</td><td>${esc(r.type)}</td><td>${datefmt(r.due)}</td><td class="num">${money(r.amount)}</td><td class="num">${money(running)}</td><td>${act('expenses', r.id)}</td></tr>`;
    }));
}

function dateEvents() {
  const a = [];
  if (validDate(db.settings.date)) a.push({ date: db.settings.date, title: 'Wedding & registration', type: 'Wedding', kind: 'settings', id: '', urgent: false });
  for (const r of primaryTasks()) if (taskDue(r) && !done(r)) a.push({ date: taskDue(r), title: r.title, type: 'Task', kind: 'tasks', id: r.id, urgent: taskLate(r) });
  for (const r of paySchedule()) if (validDate(r.date) && (r.remaining !== 0 || (r.flag === 'Paid' && !r.paid))) a.push({ date: r.date, title: r.title + ' · ' + r.type, type: 'Payment', kind: 'expenses', id: r.id, urgent: schedStatus(r) === 'Overdue', detail: money(r.remaining) + ' · ' + schedStatus(r) });
  for (const r of db.timeline.filter(r => r.list === 'Wedding Week Plan' || r.list === 'Wedding Day Plan')) {
    const d = r.date || (r.list === 'Wedding Day Plan' ? db.settings.date : '');
    if (validDate(d)) a.push({ date: d, title: r.title, type: 'Run of show', kind: 'timeline', id: r.id, detail: r.time || 'Time not set' });
  }
  for (const r of db.honeymoon) if (validDate(r.checkin)) a.push({ date: r.checkin, title: r.hotel || r.place || 'Honeymoon stay', type: 'Honeymoon', kind: 'honeymoon', id: r.id });
  return a;
}

function changeMonth(delta) {
  const d = parse(month + '-01');
  d.setMonth(d.getMonth() + delta);
  month = iso(d).slice(0, 7);
  selectedDay = month + '-01';
  render();
}
function pickDay(d) {
  if (!validDate(d)) d = today();
  selectedDay = d;
  month = d.slice(0, 7);
  render();
}
function calendar() {
  const view = f('view', 'Calendar');
  const sch = paySchedule().filter(r => matches(r) && (!f('event') || r.event === f('event')) && (!f('status') || schedStatus(r) === f('status'))).sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));
  const all = paySchedule();
  const m = stats();
  const months = [...new Set(all.filter(r => validDate(r.date)).map(r => r.date.slice(0, 7)))].sort();
  const monthRows = months.map(x => ({
    month: x,
    scheduled: sum(all.filter(r => r.date?.startsWith(x)), r => r.amount),
    paid: sum(all.filter(r => r.date?.startsWith(x)), r => r.paid),
    outstanding: sum(all.filter(r => r.date?.startsWith(x)), r => r.remaining)
  }));
  const out = heading('Calendar & cash flow', 'See deadlines, wedding activities and payment schedules in one place.') +
    tab('view', ['Calendar', 'Payment schedule', 'Monthly cash flow'], 'Calendar') +
    `<div class="grid metrics">${metric('Overdue', money(m.overdue), 'Known unpaid amounts')}${metric('Next 30 days', money(m.soon), 'Known amounts due')}${metric('No payment date', money(m.undated), 'Known unscheduled amounts')}${metric('Unpriced items', m.unknown, 'Totals not yet confirmed')}</div>`;
  if (view === 'Payment schedule') {
    return out +
      `<div class="toolbar">${query()}${select('event', events)}${select('status', ['Unverified paid flag', 'Not priced', 'Paid', 'No cost', 'No due date', 'Overdue', 'Due soon', 'Upcoming'])}<button onclick="exportView()">↓ CSV</button></div>` +
      table(['Due date', 'Expense', 'Stage', 'Scheduled', 'Paid', 'Remaining', 'Status', ''], sch.map(r =>
        `<tr><td>${datefmt(r.date)}</td><td>${nameCell(r, r.title, r.category + ' · ' + r.event)}</td><td>${r.type}</td><td class="num">${money(r.amount)}</td><td class="num">${money(r.paid)}</td><td class="num">${money(r.remaining)}</td><td>${badge(schedStatus(r))}</td><td>${act('expenses', r.id)}</td></tr>`
      ));
  }
  if (view === 'Monthly cash flow') {
    return out +
      `<div class="notice">Month totals use scheduled due dates, not actual transaction dates. Payments without dates are excluded from monthly rows and shown in the metric above.</div>` +
      table(['Month', 'Scheduled amount', 'Recorded paid', 'Remaining', 'Outstanding share'], monthRows.map(r =>
        `<tr><td>${esc(parse(r.month + '-01').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }))}</td><td class="num">${money(r.scheduled)}</td><td class="num">${money(r.paid)}</td><td class="num">${money(r.outstanding)}</td><td style="min-width:120px">${progress(r.outstanding, r.scheduled)}</td></tr>`
      ));
  }
  const ev = dateEvents().filter(r => !f('type') || r.type === f('type'));
  const first = parse(month + '-01');
  const start = new Date(first);
  start.setDate(1 - (first.getDay() + 6) % 7);
  const cells = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const di = iso(d);
    const e = ev.filter(x => x.date === di);
    cells.push(`<button class="day ${di === today() ? 'today' : ''} ${di === selectedDay ? 'selected' : ''} ${di.slice(0, 7) !== month ? 'other' : ''}" onclick="pickDay('${di}')"><strong>${d.getDate()}</strong>${e.slice(0, 3).map(r => `<span class="dot ${r.type === 'Payment' ? 'pay' : ''} ${r.urgent ? 'urgent' : ''}">${esc(r.title)}</span>`).join('')}${e.length > 3 ? `<span class="tiny">+${e.length - 3} more</span>` : ''}</button>`);
  }
  const list = ev.filter(r => r.date === selectedDay);
  return out +
    `<div class="card"><div class="cardhead"><div style="display:flex;align-items:center;gap:10px"><button onclick="changeMonth(-1)">‹</button><h2>${first.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</h2><button onclick="changeMonth(1)">›</button></div><div class="toolbar" style="margin:0">${select('type', ['Task', 'Payment', 'Run of show', 'Wedding', 'Honeymoon'], '', 'All types')}<button onclick="pickDay(today())">Today</button><button onclick="pickDay(db.settings.date||today())">Wedding</button></div></div><div class="calendar">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(x => `<div class="weekday">${x}</div>`).join('')}${cells.join('')}</div></div>` +
    `<div class="card sectiongap"><div class="cardhead"><h2>${datefmt(selectedDay)}</h2><span class="muted">${list.length} entries</span></div>${list.length ? list.map(r => `<div class="itemline"><div>${nameCell(r, r.title, r.type + (r.detail ? ' · ' + r.detail : ''))}</div>${r.kind === 'settings' ? `<button class="small" onclick="go('settings')">Edit</button>` : act(r.kind, r.id)}</div>`).join('') : '<p class="muted">No entries for this date.</p>'}</div>`;
}

/* ---------- Guests & Households ---------- */
const guestSides = ['Bride', 'Groom', 'Both'];
const guestCategories = ["Family - Father's side", "Family - Mother's side", 'School friends', 'University friends', 'Work colleagues', 'Neighbours', 'Family friends', 'Other'];
const guestPriorities = ['Must invite', 'Should invite', 'Optional'];
const memberRSVP = ['Pending', 'Confirmed', 'Declined'];
let householdEdit = null;
let memberSerial = 0;

function isHousehold(g) { return Array.isArray(g.members); }
function householdRSVP(g) {
  if (!isHousehold(g)) return g.rsvp === 'Accepted' ? 'Confirmed' : g.rsvp || 'Pending';
  const a = [...new Set(g.members.map(m => m.rsvp))];
  return a.length === 1 ? a[0] : a.length ? 'Mixed' : 'Pending';
}
function guestSide(g) { return g.side || 'Unspecified'; }
function guestStats(all) {
  const detailed = all.filter(isHousehold);
  const members = detailed.flatMap(g => g.members);
  const legacy = all.filter(g => !isHousehold(g));
  const adults = members.filter(m => m.type === 'Adult');
  const children = members.filter(m => m.type === 'Child');
  const alc = v => adults.filter(m => m.alcohol === v).length;
  return {
    members, adults, children, legacy,
    legacyCount: sum(legacy, g => g.invited),
    total: sum(all, g => isHousehold(g) ? g.members.length : g.invited),
    confirmed: sum(all, attending),
    pending: members.filter(m => m.rsvp === 'Pending').length + sum(legacy.filter(g => g.rsvp === 'Pending'), g => g.invited),
    declined: members.filter(m => m.rsvp === 'Declined').length + sum(legacy.filter(g => g.rsvp === 'Declined'), g => g.invited),
    alcohol: ['Yes', 'No', 'Unknown'].map(alc),
    confirmedAlcohol: adults.filter(m => m.rsvp === 'Confirmed' && m.alcohol === 'Yes').length
  };
}
function cateringRates(event) {
  const r = db.settings.guestRates?.[event] || {};
  return {
    adult: has(r.adult) ? r.adult : (event === 'Wedding' && has(db.settings.rate) ? db.settings.rate : null),
    child: has(r.child) ? r.child : null
  };
}
async function saveGuestRates(e, event) {
  e.preventDefault();
  const fd = new FormData(e.target);
  const out = {};
  for (const k of ['adult', 'child']) {
    const v = fd.get(k);
    out[k] = v === '' ? null : Math.max(0, n(v));
  }
  if (!db.settings.guestRates || typeof db.settings.guestRates !== 'object') db.settings.guestRates = {};
  db.settings.guestRates[event] = out;
  if (await saveSettingsToSupabase()) {
    render();
    notify('Catering rates saved to Supabase');
  }
}
function guestCost(a, c, r) {
  if ((a && !has(r.adult)) || (c && !has(r.child))) return null;
  return a * n(r.adult) + c * n(r.child);
}
function guestMatches(g) {
  const q = f('q').trim().toLowerCase();
  return !q || [g.name, g.phone, g.side, g.group, g.priority, g.notes, g.diet, ...(g.members || []).flatMap(m => [m.name, m.relation, m.type, m.rsvp, m.alcohol, m.diet])].join(' ').toLowerCase().includes(q);
}
function guestOptions(options, value) { return [...new Set([...options, ...(value && !options.includes(value) ? [value] : [])])]; }

function guests() {
  const event = f('event', 'Wedding');
  const all = db.guests.filter(g => g.event === event);
  const st = guestStats(all);
  const r = cateringRates(event);
  const a = all.filter(g =>
    guestMatches(g) &&
    (!f('side') || guestSide(g) === f('side')) &&
    (!f('rsvp') || householdRSVP(g) === f('rsvp')) &&
    (!f('invite') || g.invite === f('invite')) &&
    (!f('category') || g.group === f('category')) &&
    (!f('priority') || g.priority === f('priority'))
  );
  const est = guestCost(st.adults.length, st.children.length, r);
  const confirmedEst = guestCost(st.adults.filter(m => m.rsvp === 'Confirmed').length, st.children.filter(m => m.rsvp === 'Confirmed').length, r);
  const sideCounts = guestSides.map(side => sum(all.filter(g => g.side === side), g => isHousehold(g) ? g.members.length : g.invited));
  return heading('Guests & RSVP', 'Households, individual guests, invitations, alcohol preferences and catering.', `<button class="primary" onclick="openHousehold()">＋ Add household</button>`) +
    tab('event', events, 'Wedding') +
    `<div class="grid metrics guest-metrics">${metric('Guests', number(st.total), `${all.length} households / parties`)}${metric('Adults / children', `${st.adults.length} / ${st.children.length}`, st.legacyCount ? `${st.legacyCount} unclassified legacy guests` : 'Named people only')}${metric('Confirmed', number(st.confirmed), `${st.pending} pending · ${st.declined} declined`)}${metric('Bride / Groom / Both', sideCounts.join(' / '), 'Named sides only')}${metric('Alcohol · Yes / No / Unknown', st.alcohol.join(' / '), 'Adults only · individual records')}${metric('Confirmed alcohol · Yes', st.confirmedAlcohol, 'Confirmed adults only')}${metric('Estimated catering', est === null ? 'Rates not set' : money(est), st.legacyCount ? 'Excludes legacy headcounts' : 'All named guests, including pending')}${metric('Confirmed catering', confirmedEst === null ? 'Rates not set' : money(confirmedEst), 'Confirmed named guests only')}</div>` +
    `<div class="card" style="margin-bottom:16px"><div class="cardhead"><h2>Catering rates · ${esc(event)}</h2></div><form class="guest-rate-form" onsubmit="saveGuestRates(event,'${esc(event)}')">${field('adult', 'Adult rate (LKR)', 'number', r.adult)}${field('child', 'Child rate (LKR)', 'number', r.child)}<button type="submit">Save rates</button></form><p class="tiny muted">Wedding adult rate defaults to the buffet price in Settings until overridden. Blank child rate means not set; enter 0 for free child meals. These estimates do not change your budget automatically.</p>${event === 'Wedding' ? `<button class="small" onclick="syncPlates()">Set buffet plates to ${st.confirmed} confirmed wedding guests</button>` : ''}</div>` +
    `${st.legacy.length ? `<div class="notice"><strong>${st.legacy.length} original party records preserved.</strong> Their existing counts, RSVP, notes and seating remain intact. Edit counts as before, or use “Add individual details” to convert a party into a household. Age, alcohol preference and names were not invented for these records.</div>` : ''}` +
    `<div class="toolbar"><input class="search guest-search" id="query" type="search" placeholder="Search names, phone, relationship…" value="${esc(f('q'))}" oninput="search(this.value,this)">${select('side', guestOptions(guestSides, '').concat(uniq(all, 'side').filter(x => !guestSides.includes(x)), all.some(g => !g.side) ? ['Unspecified'] : []), '', 'All sides')}${select('rsvp', guestOptions(['Pending', 'Confirmed', 'Declined', 'Mixed'], all.some(g => householdRSVP(g) === 'Maybe') ? 'Maybe' : ''), '', 'All RSVP')}${select('category', [...new Set([...guestCategories, ...uniq(all, 'group')])], '', 'All categories')}${select('priority', guestPriorities, '', 'All priorities')}${select('invite', ['Not sent', 'Sent', 'Delivered'], '', 'All invitations')}<button onclick="refreshGuests()">Refresh</button><button onclick="exportGuests()">↓ Export CSV</button></div>` +
    `<p class="tiny muted">Showing ${a.length} of ${all.length} households / parties · synced online in Supabase</p>` +
    `<div class="guest-cards">${a.map(guestCard).join('') || '<div class="card empty">No matching households. Add a household or adjust your filters.</div>'}</div>`;
}

function guestCard(g) {
  const legacy = !isHousehold(g);
  const count = legacy ? n(g.invited) : g.members.length;
  return `<article class="card guest-card"><div class="cardhead"><div><h3>${esc(g.name || 'Unnamed household')}</h3><div class="muted guest-meta">${esc(guestSide(g))} · ${esc(g.group || 'Uncategorised')} · ${count} guests · ${attending(g)} confirmed</div></div><div class="guest-actions"><button class="small" onclick="edit('guests','${esc(g.id)}')">Edit</button>${legacy ? `<button class="small" onclick="openHousehold('${esc(g.id)}')">Add individual details</button>` : ''}<button class="small danger" onclick="removeGuest('${esc(g.id)}')">Remove</button></div></div><div class="guest-tags">${badge(householdRSVP(g))}${badge(g.invite || 'Not sent')}${g.priority ? badge(g.priority) : ''}${legacy ? badge('Legacy count record') : ''}</div><div class="tiny muted guest-meta">${[g.phone ? 'Phone: ' + g.phone : '', g.table ? 'Table: ' + (db.tables.find(t => t.id === g.table)?.name || 'Unknown') : 'Unassigned table', g.diet ? 'Diet: ' + g.diet : '', g.notes ? 'Remarks: ' + g.notes : ''].filter(Boolean).map(esc).join(' · ')}</div>${legacy ? `<p class="tiny muted">${esc(g.source || 'Original count-only record')}${has(g.liquor) ? ' · Recorded liquor count: ' + esc(g.liquor) : ''}</p>` : `<div class="guest-tree">${g.members.map(m => `<div class="guest-person"><div><strong>${esc(m.name)}</strong><div class="tiny muted">${esc([m.type, m.relation, m.diet].filter(Boolean).join(' · '))}</div></div><div>${badge(m.rsvp)}</div><div class="tiny">Alcohol: <strong>${esc(m.alcohol)}</strong></div><div class="tiny muted">${m.rsvp === 'Confirmed' ? 'Attending' : m.rsvp === 'Declined' ? 'Not attending' : 'Awaiting reply'}</div></div>`).join('')}</div>`}</article>`;
}

async function refreshGuests() {
  setSyncStatus('saving', '● Refreshing guests…');
  try {
    const [guestRows, tableRows] = await Promise.all([
      fetchAllRows('wedding_guests'),
      fetchAllRows('wedding_tables')
    ]);
    sortOrders.guests.clear();
    db.guests = guestRows.map(r => {
      sortOrders.guests.set(r.id, r.sort_order ?? 0);
      return mappers.guests.fromRow(r);
    });
    sortOrders.tables.clear();
    db.tables = tableRows.map(r => {
      sortOrders.tables.set(r.id, r.sort_order ?? 0);
      return mappers.tables.fromRow(r);
    });
    setSyncStatus('synced');
    render();
    notify('Guest register refreshed from Supabase');
  } catch (err) {
    console.error(err);
    setSyncStatus('error');
    notify('Could not refresh from Supabase; current data retained');
  }
}

function guestField(key, label, type, value, opts = [], extra = '') { return field('hh-' + key, label, type, value, opts, extra); }
function guestTableOptions(ev) { return [['', 'Unassigned'], ...db.tables.filter(t => t.event === ev).map(t => [t.id, t.name])]; }
function updateGuestTables() {
  const e = $('field-hh-event').value;
  const t = $('field-hh-table');
  const old = t.value;
  t.innerHTML = guestTableOptions(e).map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('');
  if ([...t.options].some(o => o.value === old)) t.value = old;
}

function openHousehold(id = null) {
  const g = id ? db.guests.find(x => x.id === id) : null;
  if (id && !g) return;
  householdEdit = { id, legacy: !!g && !isHousehold(g) };
  const ev = g?.event || (page === 'guests' || page === 'seating' ? f('event', 'Wedding') : 'Wedding');
  $('guestModalTitle').textContent = g ? (householdEdit.legacy ? 'Add individual details' : 'Edit household') : 'New household';
  $('householdBody').innerHTML =
    guestField('event', 'Event', 'select', ev, events) +
    guestField('name', 'Household / representative', 'text', g?.name || '', [], 'Required') +
    guestField('side', 'Side', 'select', g?.side || 'Bride', guestOptions(guestSides, g?.side)) +
    guestField('group', 'Category', 'select', g?.group || guestCategories[0], guestOptions(guestCategories, g?.group)) +
    guestField('phone', 'Phone', 'tel', g?.phone || '') +
    guestField('priority', 'Priority', 'select', g?.priority || 'Must invite', guestPriorities) +
    guestField('invite', 'Invitation', 'select', g?.invite || 'Not sent', ['Not sent', 'Sent', 'Delivered']) +
    guestField('table', 'Assigned table', 'select', g?.table || '', guestTableOptions(ev)) +
    guestField('diet', 'Household dietary notes', 'text', g?.diet || '') +
    `<section class="field full"><div class="cardhead" style="margin:0"><h2>Family members</h2><button type="button" class="small" onclick="addGuestMember()">＋ Add person</button></div><small>One person per row. Children are automatically marked No for alcohol. RSVP is tracked for each person.</small>${householdEdit.legacy ? `<div class="notice">Original party count: ${n(g.invited)} invited, ${attending(g)} confirmed. Enter the actual people and their details. Saving replaces aggregate counts with the individual records; any difference will require confirmation.</div>` : ''}<div id="guestMemberRows"></div></section>` +
    guestField('notes', 'Remarks', 'textarea', g?.notes || '') +
    `<div class="guest-form-error" id="guestFormError" role="alert"></div>`;
  $('field-hh-event').onchange = updateGuestTables;
  $('guestDelete').hidden = !g;
  if (g && isHousehold(g)) g.members.forEach(addGuestMember);
  else addGuestMember();
  $('guestModal').showModal();
}

function addGuestMember(m = {}) {
  const id = ++memberSerial;
  const row = document.createElement('div');
  row.className = 'guest-member-row';
  row.innerHTML =
    `<div class="field guest-member-name"><label for="gm-name-${id}">Full name</label><input id="gm-name-${id}" data-member="name" maxlength="150" required value="${esc(m.name || '')}" placeholder="Full name"></div>` +
    `<div class="field"><label for="gm-type-${id}">Age group</label><select id="gm-type-${id}" data-member="type"><option>Adult</option><option>Child</option></select></div>` +
    `<div class="field"><label for="gm-relation-${id}">Relationship</label><input id="gm-relation-${id}" data-member="relation" value="${esc(m.relation || '')}" placeholder="Relationship"></div>` +
    `<div class="field"><label for="gm-rsvp-${id}">RSVP</label><select id="gm-rsvp-${id}" data-member="rsvp">${memberRSVP.map(v => `<option>${v}</option>`).join('')}</select></div>` +
    `<div class="field"><label for="gm-alcohol-${id}">Alcohol preference</label><select id="gm-alcohol-${id}" data-member="alcohol"><option>Unknown</option><option>Yes</option><option>No</option></select></div>` +
    `<button type="button" class="small danger" aria-label="Remove person">×</button>` +
    `<div class="field guest-diet"><label for="gm-diet-${id}">Dietary requirements (optional)</label><input id="gm-diet-${id}" data-member="diet" value="${esc(m.diet || '')}"></div>`;
  const type = row.querySelector('[data-member="type"]');
  const alcohol = row.querySelector('[data-member="alcohol"]');
  type.value = m.type === 'Child' ? 'Child' : 'Adult';
  row.querySelector('[data-member="rsvp"]').value = memberRSVP.includes(m.rsvp) ? m.rsvp : 'Pending';
  alcohol.value = ['Yes', 'No', 'Unknown'].includes(m.alcohol) ? m.alcohol : 'Unknown';
  function sync() {
    if (type.value === 'Child') { alcohol.value = 'No'; alcohol.disabled = true; }
    else alcohol.disabled = false;
  }
  type.onchange = () => { if (type.value === 'Adult') alcohol.value = 'Unknown'; sync(); };
  sync();
  row.querySelector('button').onclick = () => row.remove();
  row.dataset.memberId = m.id || uid();
  $('guestMemberRows').append(row);
}

function closeHousehold() { $('guestModal').close(); householdEdit = null; }
$('guestModal').addEventListener('close', () => { householdEdit = null; });

async function removeGuest(id) {
  const g = db.guests.find(x => x.id === id);
  if (!g || !confirm('Remove ' + g.name + ' and its guest details?')) return;
  if (await deleteRowFromSupabase('guests', id)) {
    db.guests = db.guests.filter(x => x.id !== id);
    render();
    notify('Household / party removed');
  }
}

async function deleteHousehold() {
  const g = db.guests.find(x => x.id === householdEdit?.id);
  if (!g || !confirm('Remove ' + g.name + ' and all its members?')) return;
  if (await deleteRowFromSupabase('guests', g.id)) {
    db.guests = db.guests.filter(x => x.id !== g.id);
    closeHousehold();
    render();
    notify('Household removed');
  }
}

function normalizeGuestName(v) { return String(v || '').trim().toLocaleLowerCase().replace(/\s+/g, ' '); }
function guestDuplicates(g) {
  const names = new Set([g.name, ...g.members.map(m => m.name)].map(normalizeGuestName).filter(Boolean));
  const phone = v => String(v || '').replace(/\D/g, '').replace(/^94(?=\d{9}$)/, '0');
  const p = phone(g.phone);
  const duplicates = db.guests.filter(x =>
    x.id !== g.id && x.event === g.event &&
    ([x.name, ...(x.members || []).map(m => m.name)].some(v => names.has(normalizeGuestName(v))) || (p.length >= 7 && phone(x.phone) === p))
  ).map(x => x.name);
  const memberNames = g.members.map(m => normalizeGuestName(m.name));
  if (new Set(memberNames).size < memberNames.length) duplicates.push('repeated member name in this household');
  return duplicates;
}

$('householdForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (!householdEdit) return;
  const err = $('guestFormError');
  err.textContent = '';
  const { id, legacy } = householdEdit;
  const old = id ? db.guests.find(g => g.id === id) : null;
  if (id && !old) { err.textContent = 'This household no longer exists.'; return; }

  const out = { ...old, id: id || uid() };
  for (const k of ['event', 'name', 'side', 'group', 'phone', 'priority', 'invite', 'table', 'diet', 'notes']) {
    out[k] = $('field-hh-' + k).value.trim();
  }
  out.members = [...$('guestMemberRows').children].map(row => {
    const m = { id: row.dataset.memberId };
    for (const el of row.querySelectorAll('[data-member]')) m[el.dataset.member] = el.value.trim();
    if (m.type === 'Child') m.alcohol = 'No';
    return m;
  });
  if (!out.name || !out.members.length || out.members.some(m => !m.name)) {
    err.textContent = 'Enter a household name and at least one named person.';
    return;
  }
  out.invited = out.members.length;
  out.attending = out.members.filter(m => m.rsvp === 'Confirmed').length;
  out.rsvp = householdRSVP(out) === 'Confirmed' ? 'Accepted' : householdRSVP(out);
  out.liquor = out.members.filter(m => m.type === 'Adult' && m.alcohol === 'Yes').length;

  if (legacy && (n(old.invited) !== out.invited || attending(old) !== out.attending || (has(old.liquor) && n(old.liquor) !== out.liquor)) &&
    !confirm('Original party: ' + n(old.invited) + ' invited, ' + attending(old) + ' confirmed. New household: ' + out.invited + ' invited, ' + out.attending + ' confirmed. Replace original counts with individual details?')) return;

  const duplicates = guestDuplicates(out);
  if (duplicates.length && !confirm('Possible duplicate in this event: ' + duplicates.join(', ') + '\nSave anyway?')) {
    err.textContent = 'Not saved. Review possible duplicates.';
    return;
  }
  if (out.table) {
    const t = db.tables.find(x => x.id === out.table);
    if (!t || t.event !== out.event) { err.textContent = 'Choose a table for the same event.'; return; }
    const used = sum(db.guests.filter(x => x.id !== out.id && x.table === t.id), attending);
    if (used + out.attending > n(t.capacity) && !confirm('Table capacity will be exceeded. Save anyway?')) return;
  }

  out.updated = new Date().toISOString();
  if (legacy) out.legacyCounts = { invited: old.invited, attending: old.attending, rsvp: old.rsvp, liquor: old.liquor };

  const submitBtn = $('householdForm').querySelector('button[type="submit"]');
  submitBtn.disabled = true;
  const ok = await saveRowToSupabase('guests', out);
  submitBtn.disabled = false;
  if (!ok) { err.textContent = 'Failed to save to Supabase.'; return; }

  if (old) db.guests[db.guests.findIndex(g => g.id === id)] = out;
  else db.guests.push(out);
  if (page === 'guests' || page === 'seating') (filters[page] ??= {}).event = out.event;
  closeHousehold();
  render();
  notify('Household saved to Supabase');
});

function exportGuests() {
  const ev = f('event', 'Wedding');
  const all = db.guests.filter(g => g.event === ev);
  const rows = [['Household ID', 'Event', 'Side', 'Household', 'Category', 'Phone', 'Priority', 'Invitation', 'Member', 'Type', 'Relationship', 'RSVP', 'Alcohol preference', 'Dietary requirements', 'Household dietary notes', 'Remarks', 'Table', 'Invited count', 'Confirmed count', 'Legacy liquor count', 'Source']];
  if (!all.length) { notify('No guest records to export'); return; }
  for (const g of all) {
    const common = [g.id, g.event, g.side, g.name, g.group, g.phone, g.priority, g.invite];
    const tail = [g.diet, g.notes, db.tables.find(t => t.id === g.table)?.name || ''];
    if (isHousehold(g)) {
      for (const m of g.members) rows.push([...common, m.name, m.type, m.relation, m.rsvp, m.alcohol, m.diet, ...tail, 1, m.rsvp === 'Confirmed' ? 1 : 0, '', g.source || '']);
    } else {
      rows.push([...common, '', 'Unclassified (legacy)', '', householdRSVP(g), '', '', ...tail, g.invited, attending(g), g.liquor, g.source || '']);
    }
  }
  download(`wedding-guests-${ev.toLowerCase()}-${today()}.csv`, '\ufeff' + rows.map(r => r.map(csvEscape).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
  notify('Full event guest register exported');
}

async function syncPlates() {
  const c = sum(weddingGuests(), attending);
  if (confirm(`Set the buffet plate count to ${c}? This changes the linked hall buffet cost.`)) {
    db.settings.plates = c;
    if (await saveSettingsToSupabase()) {
      render();
      notify('Buffet plates updated');
    }
  }
}

/* ---------- Seating, Timeline, Contacts, Honeymoon, Settings, Sources ---------- */
function seating() {
  const ev = f('event', 'Wedding');
  const tables = db.tables.filter(t => t.event === ev);
  const gs = db.guests.filter(g => g.event === ev && attending(g) > 0);
  const assigned = gs.filter(g => tables.some(t => t.id === g.table));
  const capacity = sum(tables, t => t.capacity);
  const a = gs.filter(g => !tables.some(t => t.id === g.table));
  return heading('Seating plan', 'Assign confirmed guest parties to tables and monitor capacity.', add('tables', 'Add table')) +
    tab('event', events, 'Wedding') +
    `<div class="grid metrics">${metric('Tables', tables.length)}${metric('Seat capacity', capacity)}${metric('Assigned guests', sum(assigned, attending))}${metric('Unassigned', sum(a, attending))}</div>` +
    `<div class="grid tablecards">${tables.map(t => {
      const g = gs.filter(r => r.table === t.id);
      const used = sum(g, attending);
      return `<div class="card"><div class="cardhead"><h3>${esc(t.name)}</h3>${act('tables', t.id)}</div>${badge(used > n(t.capacity) ? 'Over capacity' : `${used} / ${n(t.capacity)} seats`)}${progress(used, t.capacity)}${g.map(r => `<div class="itemline"><span>${esc(r.name)} · ${attending(r)}</span>${act('guests', r.id)}</div>`).join('') || '<p class="muted">No guests assigned.</p>'}<p class="tiny muted">${esc(t.notes)}</p></div>`;
    }).join('') || '<div class="card muted">Create tables to begin seating guests.</div>'}</div>` +
    `<div class="card sectiongap"><div class="cardhead"><h2>Unassigned confirmed parties</h2><button class="small" onclick="go('guests')">Manage guests →</button></div>${a.length ? a.map(r => `<div class="itemline"><span>${esc(r.name)} · ${attending(r)} attending</span><select aria-label="Assign ${esc(r.name)}" onchange="assign('${esc(r.id)}',this.value)"><option value="">Choose table</option>${tables.map(t => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('')}</select></div>`).join('') : '<p class="muted">No unassigned confirmed guest parties.</p>'}</div>`;
}

async function assign(id, tid) {
  const r = db.guests.find(g => g.id === id);
  const t = db.tables.find(x => x.id === tid);
  if (!r || !t || r.event !== t.event) return;
  const used = sum(db.guests.filter(g => g.id !== id && g.table === tid), attending);
  if (used + attending(r) > n(t.capacity) && !confirm('This assignment exceeds table capacity. Assign anyway?')) {
    render();
    return;
  }
  const prev = r.table;
  r.table = tid;
  if (await saveRowToSupabase('guests', r)) {
    render();
    notify('Seat assignment saved');
  } else {
    r.table = prev;
    render();
  }
}

function timeline() {
  const l = f('list', 'Wedding Week Plan');
  const all = db.timeline.filter(r => r.list === l);
  const a = filtered(all, ['group', 'status']);
  if (f('sort') === 'Date & time') a.sort((x, y) => (x.date || '9999').localeCompare(y.date || '9999') || (x.time || '99').localeCompare(y.time || '99'));
  return heading('Run of show', 'Wedding week preparation, wedding day coordination and ceremony sessions.', add('timeline', 'Add activity')) +
    tab('list', plans, 'Wedding Week Plan') +
    `<div class="grid metrics">${metric('Activities', all.length, l)}${metric('Complete', all.filter(done).length)}${metric('Time not set', all.filter(r => !r.time).length)}${metric('Unassigned', all.filter(r => !r.owner).length)}</div>` +
    `<div class="notice">The original row order is retained by default. Wedding Day Plan uses the wedding date unless a different date is entered. The two Sessions Breakdown blocks are alternatives kept separate; the source contains no actual times.</div>` +
    `<div class="toolbar">${query()}${select('group', uniq(all, 'group'))}${select('status', taskStatuses)}${select('sort', ['Date & time'], '', 'Source order')}<button onclick="exportView()">↓ CSV</button></div>` +
    table(['Activity / phase', 'Date & time', 'People involved', 'Responsible person', 'Item checklist / notes', 'Status', ''], a.map(r =>
      `<tr><td>${nameCell(r, r.title, r.group)}${srcLine(r)}</td><td class="nowrap">${datefmt(r.date || (r.list === 'Wedding Day Plan' ? db.settings.date : ''))}<span class="tiny">${esc(r.time || 'No time set')}</span></td><td>${esc(r.people || '—')}<span class="tiny">${esc(r.peoplePhone || '')}</span></td><td>${esc(r.owner || '—')}<span class="tiny">${esc(r.phone)}</span></td><td>${esc([r.items, r.notes].filter(Boolean).join(' · '))}</td><td>${badge(r.status)}</td><td>${act('timeline', r.id)}</td></tr>`
    ));
}

function contacts() {
  const a = filtered(db.contacts, ['role']);
  return heading('Vendors & contacts', 'Keep all service providers, coordinators and responsible people within reach.', add('contacts', 'Add contact')) +
    `<div class="toolbar">${query()}${select('role', uniq(db.contacts, 'role'))}<button onclick="exportView()">↓ CSV</button></div>` +
    table(['Role / vendor', 'Name', 'Phone', 'Email', 'Notes', ''], a.map(r =>
      `<tr><td>${nameCell(r, r.role)}${srcLine(r)}</td><td>${esc(r.name || '—')}</td><td>${r.phone ? `<a href="tel:${esc(String(r.phone).replace(/[^\d+]/g, ''))}">${esc(r.phone)}</a>` : '—'}</td><td>${esc(r.email || '—')}</td><td>${esc(r.notes)}</td><td>${act('contacts', r.id)}</td></tr>`
    ));
}

function honeymoon() {
  const a = filtered(db.honeymoon, ['status']).sort((x, y) => (x.checkin || '9999').localeCompare(y.checkin || '9999'));
  const all = db.honeymoon;
  const linked = all.filter(r => r.expense).length;
  return heading('Honeymoon itinerary', 'Plan stays, check-in times, booking references and accommodation payments.', add('honeymoon', 'Add stay')) +
    `<div class="grid metrics">${metric('Stay entries', all.length, `${linked} linked to expenses`)}${metric('Agreed stay totals', money(sum(all, r => stayTotal(r))), 'Separate itinerary view')}${metric('Paid', money(sum(all, r => stayPaid(r))), 'Linked or itinerary amounts')}${metric('Outstanding', money(sum(all, r => has(stayTotal(r)) ? Math.max(0, stayTotal(r) - stayPaid(r)) : 0)), 'Known values only')}</div>` +
    `<div class="notice">The seven source stays have dates but no named hotels or confirmed prices. Their date range precedes the source Dashboard wedding date. Four named honeymoon expense items exist separately in Payments. Link a stay to an active expense to show the same financial values without double-counting; unlinked stay costs are not in the active wedding budget.</div>` +
    `<div class="toolbar">${query()}${select('status', ['Not booked', 'Booked - advance pending', 'Part-paid', 'Fully paid', 'Cancelled'])}<button onclick="exportView()">↓ CSV</button></div>` +
    table(['Place / hotel', 'Check-in', 'Check-out', 'Agreed total', 'Paid', 'Outstanding', 'Booking', 'Reference / payment date', ''], a.map(r =>
      `<tr><td>${nameCell(r, r.hotel || r.place || 'Unnamed stay', r.hotel ? r.place : '')}${srcLine(r)}${r.expense ? '<span class="tiny">Linked to expense</span>' : ''}</td><td class="nowrap">${datefmt(r.checkin)}<span class="tiny">${esc(r.intime)}</span></td><td class="nowrap">${datefmt(r.checkout)}<span class="tiny">${esc(r.outtime)}</span></td><td class="num">${money(stayTotal(r))}</td><td class="num">${money(stayPaid(r))}</td><td class="num">${has(stayTotal(r)) ? money(stayTotal(r) - stayPaid(r)) : '—'}</td><td>${badge(r.status)}</td><td>${esc(r.reference || '—')}<span class="tiny">${datefmt(r.due)}</span></td><td>${act('honeymoon', r.id)}</td></tr>`
    ));
}
function stayExpense(r) { return db.expenses.find(x => x.id === r.expense); }
function stayTotal(r) { const x = stayExpense(r); return x ? total(x) : r.total; }
function stayPaid(r) { const x = stayExpense(r); return x ? paid(x) : n(r.paid) + n(r.other); }

function settings() {
  const s = db.settings;
  return heading('Settings & backup', 'Control the wedding date, budget and online Supabase data.') +
    `<div class="grid settingsgrid"><div class="card"><div class="cardhead"><h2>Wedding details</h2></div><form id="settingsForm" class="stack" onsubmit="saveSettings(event)">${field('couple', 'Wedding / couple name', 'text', s.couple)}${field('date', 'Wedding date', 'date', s.date)}${field('venue', 'Venue', 'text', s.venue)}${field('budget', 'Target budget (LKR)', 'number', s.budget)}${field('cash', 'Cash currently in hand (LKR)', 'number', s.cash)}${field('plates', 'Buffet plate count', 'number', s.plates)}${field('rate', 'Buffet price per plate (LKR)', 'number', s.rate)}<p class="muted tiny">Linked buffet cost: ${money(n(s.plates) * n(s.rate))}. Date changes shift relative checklist deadlines and wedding-day activities, but do not silently change existing payment or honeymoon dates.</p><button class="primary" type="submit">Save wedding settings</button></form></div>` +
    `<div class="stack"><div class="card"><div class="cardhead"><h2>Data & portability</h2></div><p>All changes save directly online to your Supabase database without local browser storage. Download JSON backups anytime for portability.</p><div class="stack"><button onclick="backup()">↓ Download full JSON backup</button><button onclick="$('importFile').click()">↑ Restore JSON backup</button><button onclick="refreshAllFromSupabase()">↻ Refresh from Supabase</button><button onclick="window.print()">Print this page</button><button class="danger" onclick="resetApp()">Reset to original workbook data</button></div></div>` +
    `<div class="card"><div class="cardhead"><h2>About your data</h2></div><p>Online Admin-protected studio backed by Supabase Auth and PostgreSQL Row Level Security. Only signed-in Admin users can view or modify wedding records.</p><p class="tiny muted">Initial target Rs 800,000 from Fully / Budget D27. Initial cash Rs 200, plate count 0, rate Rs 5,500, wedding date 21 Dec 2027 from Dashboard. Confirm before using these values for commitments.</p><button onclick="go('sources')">Source analysis →</button></div></div></div>`;
}

async function saveSettings(e) {
  e.preventDefault();
  const fd = new FormData(e.target);
  for (const k of ['couple', 'date', 'venue']) db.settings[k] = String(fd.get(k) || '');
  for (const k of ['budget', 'cash', 'plates', 'rate']) db.settings[k] = Math.max(0, n(fd.get(k)));
  if (await saveSettingsToSupabase()) {
    render();
    notify('Wedding settings saved to Supabase');
  }
}

function sources() {
  if (!ARCHIVE.length) {
    return heading('Workbook reference', 'Study notes and read-only source cells from both Excel files.') +
      `<div class="notice">Workbook archive snapshot is not loaded in Supabase yet. Use <strong>Settings & backup → Restore JSON backup</strong> to load the workbook archive if needed.</div>`;
  }
  const bi = Number(f('book', '0')) || 0;
  const b = ARCHIVE[bi] || ARCHIVE[0];
  const s = b.sheets.find(x => x.name === f('sheet')) || b.sheets[0];
  const q = f('q').toLowerCase();
  const rows = s.rows.filter(([i, r]) => !q || String(i).includes(q) || r.some(([c, v, fmla]) => `${c} ${v ?? ''} ${fmla ?? ''}`.toLowerCase().includes(q)));
  return heading('Workbook reference', 'Study notes and read-only source cells from both Excel files.') +
    `<div class="grid metrics">${metric('Workbooks', ARCHIVE.length)}${metric('Worksheets', ARCHIVE.reduce((a, x) => a + x.sheets.length, 0), 'Includes hidden engagement list')}${metric('Imported checklists', SEED_META.tasks)}${metric('Operational activities', SEED_META.timeline)}</div>` +
    `<div class="card"><div class="cardhead"><h2>Source analysis & migration decisions</h2></div><div class="itemline"><div><strong>Financial model</strong><div class="muted">Payments is the active register. Dashboard, Log, Calendar and Calc are replaced with live calculations. The other 130 expense rows remain a review library rather than being summed into the budget.</div></div></div><div class="itemline"><div><strong>Date conflict</strong><div class="muted">Dashboard C4 = 21 Dec 2027. Payments rows reference 1 Sep 2027 and 18 Aug 2027 (notes say wedding day / two weeks before). Honeymoon Tracker dates are 24 Nov–2 Dec 2027. No date was silently corrected.</div></div></div><div class="itemline"><div><strong>Unconfirmed pricing and payments</strong><div class="muted">Many cost and advance cells are blank while notes mention amounts, paid statuses and assumed dates. Paid flags are preserved, but no amounts are inferred from notes. The hall buffet uses plate count × rate; zero plates means unpriced. Review package inclusions before adding individual expenses.</div></div></div><div class="itemline"><div><strong>Checklist overlaps</strong><div class="muted">153 relative-date Checklist tasks, 135 bilingual Master Checklist tasks and 76 template To Do tasks are kept as separate views. Contradictory completion statuses are not reconciled automatically.</div></div></div><div class="itemline"><div><strong>Guests and operations</strong><div class="muted">The wedding guest list has headings and zero totals, not named parties. Hidden engagement guest data remains engagement-only. 50 week activities, 64 day activities and 33 session rows are retained; source order and Sinhala text are preserved.</div></div></div><div class="itemline"><div><strong>Honeymoon</strong><div class="muted">Seven blank-name stay records preserve their dates. Four named honeymoon expense rows are separate until explicitly linked.</div></div></div><p class="tiny muted">Raw archive below includes nonempty cells and available formula text/cached values from all 18 sheets. It is a reference, not an Excel calculation engine; formatting, drawings, macros, blank cells and shared formula expansions are not reproduced. Some numeric dates appear as Excel serials.</p></div>` +
    `<div class="sectiongap toolbar"><select aria-label="Workbook" onchange="changeBook(this.value)">${ARCHIVE.map((x, i) => `<option value="${i}" ${i === bi ? 'selected' : ''}>${esc(x.book)}</option>`).join('')}</select><select aria-label="Worksheet" onchange="setF('sheet',this.value)">${b.sheets.map(x => `<option ${x.name === s.name ? 'selected' : ''} value="${esc(x.name)}">${esc(x.name)}${x.state === 'hidden' ? ' (hidden)' : ''}</option>`).join('')}</select>${query()}</div>` +
    `<div class="footnote">${esc(b.book)} / ${esc(s.name)} · ${rows.length} populated rows · formula text appears after =</div>` +
    `<div class="tablewrap"><table class="archive-table"><thead><tr><th>Row</th><th>Source cells</th></tr></thead><tbody>${rows.map(([i, r]) => `<tr><td>${i}</td><td>${r.map(([c, v, formula]) => `<span class="sourcecell"><b>${esc(c + i)}</b> ${esc(v ?? '')}${formula ? `<br><span class="muted">=${esc(formula)}</span>` : ''}</span>`).join('')}</td></tr>`).join('')}</tbody></table></div>`;
}
function changeBook(v) { (filters[page] ??= {}).book = v; filters[page].sheet = ''; filters[page].q = ''; render(); }

/* ---------- Modal Form & CRUD ---------- */
function field(key, label, type, value, options = [], extra = '') {
  const id = 'field-' + key;
  let control;
  if (type === 'select') {
    control = `<select id="${id}" name="${key}">${options.map(o => {
      const [v, t] = Array.isArray(o) ? o : [o, o];
      return `<option value="${esc(v)}" ${String(value ?? '') === String(v) ? 'selected' : ''}>${esc(t)}</option>`;
    }).join('')}</select>`;
  } else if (type === 'textarea') {
    control = `<textarea id="${id}" name="${key}">${esc(value)}</textarea>`;
  } else if (type === 'checkbox') {
    control = `<input id="${id}" type="checkbox" class="checkbox" name="${key}" ${value ? 'checked' : ''}>`;
  } else {
    control = `<input id="${id}" name="${key}" type="${type}" value="${esc(value)}" ${type === 'number' ? 'min="0" step="any"' : ''} ${extra.includes('Required') ? 'required' : ''}>`;
  }
  return `<div class="field ${type === 'textarea' ? 'full' : ''}"><label for="${id}">${esc(label)}</label>${control}${extra ? `<small>${esc(extra)}</small>` : ''}</div>`;
}

const schemas = {
  tasks: [['list', 'Checklist', 'select', lists], ['category', 'Category', 'text'], ['title', 'Task', 'textarea', [], 'Required'], ['status', 'Current status', 'select', taskStatuses], ['offset', 'Days before wedding', 'number', [], 'Optional; target date is calculated from the wedding date.'], ['due', 'Override target date', 'date'], ['done', 'Completed date', 'date'], ['owner', 'Responsible person', 'text'], ['vendor', 'Vendor / person', 'text'], ['estimate', 'Estimated cost (reference only)', 'number'], ['actual', 'Actual cost (reference only)', 'number'], ['checked', 'Checked / confirmed?', 'select', yn], ['booked', 'Ordered / booked?', 'select', yn], ['notes', 'Notes / next action', 'textarea']],
  expenses: [['event', 'Event', 'select', events], ['category', 'Category', 'text'], ['title', 'Expense / service', 'text', [], 'Required'], ['vendor', 'Vendor / supplier', 'text'], ['phone', 'Vendor phone', 'tel'], ['booking', 'Order / booking status', 'select', bookings], ['quote', 'Quote received?', 'select', yn], ['receipt', 'Receipt / proof saved?', 'select', yn], ['estimate', 'Source estimate (LKR)', 'number'], ['autoBuffet', 'Use plate count × rate from settings', 'checkbox'], ['total', 'Agreed total (LKR)', 'number', [], 'Leave blank if unpriced. Ignored while automatic buffet is on.'], ['advance', 'Agreed advance (LKR)', 'number'], ['advanceDue', 'Advance due date', 'date'], ['advanceStatus', 'Advance source / payment flag', 'select', ['Not paid', 'In progress', 'Part-paid', 'Paid']], ['advancePaid', 'Actual advance paid (LKR)', 'number'], ['advancePaidDate', 'Actual advance payment date', 'date'], ['finalDue', 'Final balance due date', 'date'], ['finalStatus', 'Final source / payment flag', 'select', ['Not paid', 'In progress', 'Part-paid', 'Paid']], ['otherPaid', 'Actual other payments (LKR)', 'number'], ['otherPaidDate', 'Actual other payment date', 'date'], ['notes', 'Notes / inclusions / quote details', 'textarea']],
  guests: [['event', 'Event', 'select', events], ['name', 'Name / household', 'text', [], 'Required'], ['side', 'Family side', 'text', [], 'Bride / groom, or another grouping.'], ['group', 'Group', 'text'], ['invited', 'Invited count', 'number'], ['rsvp', 'RSVP status', 'select', ['Pending', 'Accepted', 'Declined', 'Maybe']], ['attending', 'Actual attending count', 'number', [], 'Leave blank to use invited count for accepted parties.'], ['liquor', 'Liquor count', 'number'], ['invite', 'Invitation status', 'select', ['Not sent', 'Sent', 'Delivered']], ['table', 'Assigned table', 'select', () => [['', 'Unassigned'], ...db.tables.map(t => [t.id, `${t.name} (${t.event})`])]], ['phone', 'Contact number', 'tel'], ['diet', 'Dietary requirements', 'text'], ['notes', 'Notes', 'textarea']],
  tables: [['event', 'Event', 'select', events], ['name', 'Table name / number', 'text', [], 'Required'], ['capacity', 'Number of seats', 'number'], ['notes', 'Notes', 'textarea']],
  timeline: [['list', 'Plan', 'select', plans], ['group', 'Main task / phase', 'text'], ['title', 'Activity / subtask', 'textarea', [], 'Required'], ['date', 'Date', 'date'], ['time', 'Time', 'time'], ['people', 'Persons involved', 'text'], ['peoplePhone', 'Persons involved contact', 'tel'], ['owner', 'Responsible person', 'text'], ['phone', 'Responsible contact number', 'tel'], ['status', 'Status', 'select', taskStatuses], ['items', 'Item checklist', 'textarea'], ['notes', 'Comments', 'textarea']],
  contacts: [['role', 'Role / vendor', 'text', [], 'Required'], ['name', 'Name', 'text'], ['phone', 'Phone', 'tel'], ['email', 'Email', 'email'], ['notes', 'Notes', 'textarea']],
  honeymoon: [['place', 'Place', 'text'], ['hotel', 'Hotel / accommodation', 'text'], ['checkin', 'Check-in date', 'date'], ['intime', 'Check-in time', 'time'], ['checkout', 'Check-out date', 'date'], ['outtime', 'Check-out time', 'time'], ['expense', 'Link active honeymoon expense', 'select', () => [['', 'No link (separate)'], ...db.expenses.filter(x => x.event === 'Honeymoon').map(x => [x.id, x.title])]], ['estimate', 'Source estimate (LKR)', 'number'], ['total', 'Agreed total (LKR)', 'number'], ['advance', 'Advance required (LKR)', 'number'], ['paid', 'Advance paid (LKR)', 'number'], ['other', 'Other paid (LKR)', 'number'], ['status', 'Booking status', 'select', ['Not booked', 'Booked - advance pending', 'Part-paid', 'Fully paid', 'Cancelled']], ['due', 'Payment due date', 'date'], ['terms', 'Cancellation / refund terms', 'textarea'], ['reference', 'Confirmation / booking reference', 'text'], ['notes', 'Notes', 'textarea']]
};
const labels = { tasks: 'task', expenses: 'expense', guests: 'guest party', tables: 'table', timeline: 'activity', contacts: 'contact', honeymoon: 'stay' };

function defaults(k) {
  return ({
    tasks: { list: f('list', 'Checklist'), status: 'Not started', checked: 'No', booked: 'No' },
    expenses: { event: 'Wedding', booking: 'Not started', quote: 'No', receipt: 'No', advanceStatus: 'Not paid', finalStatus: 'Not paid', advancePaid: 0, otherPaid: 0 },
    guests: { event: f('event', 'Wedding'), invited: 1, rsvp: 'Pending', invite: 'Not sent' },
    tables: { event: f('event', 'Wedding'), capacity: 10 },
    timeline: { list: f('list', 'Wedding Week Plan'), status: 'Not started' },
    contacts: {},
    honeymoon: { status: 'Not booked', paid: 0, other: 0 }
  })[k] || {};
}

function edit(k, id = null, prefill = null) {
  if (k === 'guests' && (!id || isHousehold(db.guests.find(g => g.id === id) || {}))) {
    openHousehold(id);
    return;
  }
  const existing = id ? db[k].find(r => r.id === id) : null;
  if (id && !existing) return;
  const r = existing || { ...defaults(k), ...prefill, id: prefill?.id || uid() };
  activeEdit = { k, id, r };
  $('modalTitle').textContent = (id ? 'Edit ' : 'Add ') + labels[k];
  $('formbody').innerHTML = schemas[k].map(([key, label, type, opts, extra]) => {
    let options = typeof opts === 'function' ? opts() : opts || [];
    const v = r[key];
    if (type === 'select' && has(v) && !options.some(o => (Array.isArray(o) ? o[0] : o) === v)) options = [...options, [v, v]];
    return field(key, label, type, v, options, extra || '');
  }).join('') +
    (r.source ? `<div class="field full"><small>Source: ${esc(r.source)}</small></div>` : '') +
    (k === 'expenses' ? `<div class="notice field full">Amounts are authoritative; flags preserve the source status but do not create payments. To record a payment, enter the actual amount and date. If a source note mentions a payment but amount is blank, verify it before typing it.</div>` : '') +
    (k === 'honeymoon' ? `<div class="notice field full">Linked expenses override itinerary cost values; edit linked expense amounts in Budget & payments.</div>` : '');
  $('deleteBtn').hidden = !id;
  $('deleteBtn').onclick = deleteRecord;
  $('modal').showModal();
}

function closeModal() { $('modal').close(); activeEdit = null; }

async function deleteRecord() {
  if (!activeEdit?.id) return;
  const { k, id } = activeEdit;
  if (!confirm('Delete this record? This cannot be undone without a backup.')) return;
  if (await deleteRowFromSupabase(k, id)) {
    db[k] = db[k].filter(r => r.id !== id);
    if (k === 'tables') db.guests.forEach(r => { if (r.table === id) r.table = ''; });
    if (k === 'expenses') db.honeymoon.forEach(r => { if (r.expense === id) r.expense = ''; });
    closeModal();
    render();
    notify('Record deleted from Supabase');
  }
}

$('editForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (!activeEdit) return;
  const { k, id, r } = activeEdit;
  const fd = new FormData(e.target);
  const out = { ...r };
  for (const [key, , type] of schemas[k]) {
    const v = fd.get(key);
    out[key] = type === 'number' ? (v === '' || v === null ? null : n(v)) : type === 'checkbox' ? fd.has(key) : String(v ?? '').trim();
  }
  const required = { tasks: 'title', expenses: 'title', guests: 'name', tables: 'name', timeline: 'title', contacts: 'role' }[k];
  if (required && !out[required]) { alert('Please enter ' + required + '.'); return; }
  if (k === 'tasks' && out.status === 'Done' && !out.done) out.done = today();
  if (k === 'expenses') {
    const t = total(out);
    if (has(t) && n(out.advance) > t && !(out.autoBuffet && !n(db.settings.plates)) && !confirm('Agreed advance exceeds total cost. Save for review anyway?')) return;
    if (has(t) && paid(out) > t && !(out.autoBuffet && !n(db.settings.plates)) && !confirm('Actual payments exceed the total cost. Save as overpaid?')) return;
    if (n(out.advancePaid) > 0 && out.advanceStatus === 'Not paid') out.advanceStatus = n(out.advance) > 0 && n(out.advancePaid) >= n(out.advance) ? 'Paid' : 'Part-paid';
    if (n(out.otherPaid) > 0 && out.finalStatus === 'Not paid') out.finalStatus = has(t) && paid(out) >= t ? 'Paid' : 'Part-paid';
  }
  if (k === 'guests') {
    if (!Number.isInteger(n(out.invited)) || (has(out.attending) && !Number.isInteger(n(out.attending))) || (has(out.liquor) && !Number.isInteger(n(out.liquor)))) {
      alert('Guest counts must be whole numbers.');
      return;
    }
    if (has(out.attending) && n(out.attending) > n(out.invited) && !confirm('Attending count exceeds invited count. Save anyway?')) return;
    if (out.table) {
      const t = db.tables.find(x => x.id === out.table);
      if (!t || t.event !== out.event) { alert('Choose a table for the same event.'); return; }
      const used = sum(db.guests.filter(x => x.id !== out.id && x.table === t.id), attending);
      if (used + attending(out) > n(t.capacity) && !confirm('Table capacity will be exceeded. Save anyway?')) return;
    }
  }
  if (k === 'tables' && (!Number.isInteger(n(out.capacity)) || n(out.capacity) < 1)) { alert('Enter a positive whole-number capacity.'); return; }
  if (k === 'tables' && id && out.event !== r.event && db.guests.some(g => g.table === id)) { alert('Unassign guests before changing this table’s event.'); return; }
  if (k === 'honeymoon') {
    if (out.checkin && out.checkout && out.checkout < out.checkin) { alert('Check-out cannot be before check-in.'); return; }
    if (out.expense && db.honeymoon.some(x => x.id !== out.id && x.expense === out.expense)) { alert('This expense is already linked to another stay.'); return; }
  }

  const submitBtn = $('editForm').querySelector('button[type="submit"]');
  submitBtn.disabled = true;
  const ok = await saveRowToSupabase(k, out);
  submitBtn.disabled = false;
  if (!ok) return;

  if (id) {
    const i = db[k].findIndex(x => x.id === id);
    if (i >= 0) db[k][i] = out;
  } else {
    db[k].push(out);
  }
  closeModal();
  render();
  notify('Changes saved to Supabase');
});

/* ---------- Export, Backup, Restore & Reset ---------- */
function download(filename, content, type) {
  const a = document.createElement('a');
  const url = URL.createObjectURL(new Blob([content], { type }));
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function backup() {
  download(`wedding-atelier-backup-${today()}.json`, JSON.stringify({ version: 1, data: db }, null, 2), 'application/json');
  notify('Backup prepared');
}

$('importFile').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const x = JSON.parse(await file.text());
    const data = x.data || x;
    if (!validDb(data)) throw new Error('Invalid backup schema');
    if (!confirm('Replace current online Supabase planning data with this backup?')) return;

    setSyncStatus('saving', '● Uploading backup to Supabase…');
    const { error } = await sb.rpc('replace_wedding_data', { p_payload: data });
    if (error) throw error;

    if (Array.isArray(x.archive)) {
      const { error: snapErr } = await sb.from('wedding_snapshots').upsert([
        { key: 'seed', data, updated_at: new Date().toISOString() },
        { key: 'archive', data: x.archive, updated_at: new Date().toISOString() }
      ], { onConflict: 'key' });
      if (snapErr) throw snapErr;
    }

    await loadDbFromSupabase();
    render();
    notify('Backup restored to Supabase');
  } catch (err) {
    console.error(err);
    setSyncStatus('error');
    alert('Could not restore this backup: ' + err.message);
  }
});

async function resetApp() {
  if (!confirm('Reset all online data in Supabase to the original workbook data? Download a backup first if you need to retain changes.')) return;
  setSyncStatus('saving', '● Resetting Supabase data…');
  try {
    const { error } = await sb.rpc('reset_wedding_data');
    if (error) throw error;
    await loadDbFromSupabase();
    filters = {};
    render();
    notify('Original workbook data restored in Supabase');
  } catch (err) {
    console.error(err);
    setSyncStatus('error');
    alert('Could not reset data: ' + err.message);
  }
}

function csvEscape(x) {
  let v = String(x ?? '');
  if (/^[=+\-@\t\r]/.test(v)) v = "'" + v;
  return '"' + v.replaceAll('"', '""') + '"';
}

function exportView() {
  let a = [];
  switch (page) {
    case 'tasks': a = db.tasks.filter(r => r.list === f('list', 'Checklist')).map(r => ({ ...r, calculatedDue: taskDue(r) })); break;
    case 'budget': a = db.expenses.map(r => ({ ...r, calculatedTotal: total(r), totalPaid: paid(r), outstanding: balance(r), paymentStatus: payStatus(r) })); break;
    case 'calendar': a = paySchedule().map(r => ({ ...r, status: schedStatus(r) })); break;
    case 'log': a = paymentLog(); break;
    case 'guests': return exportGuests();
    case 'timeline': a = db.timeline.filter(r => r.list === f('list', 'Wedding Week Plan')); break;
    case 'contacts': a = db.contacts; break;
    case 'honeymoon': a = db.honeymoon.map(r => ({ ...r, displayTotal: stayTotal(r), displayPaid: stayPaid(r) })); break;
    case 'catalog': a = db.catalog; break;
  }
  if (!a.length) { notify('No records to export'); return; }
  const keys = [...new Set(a.flatMap(Object.keys))];
  download(`wedding-${page}-${today()}.csv`, '\ufeff' + [keys.map(csvEscape).join(','), ...a.map(r => keys.map(k => csvEscape(r[k])).join(','))].join('\r\n'), 'text/csv;charset=utf-8');
  notify('Full current collection exported (not filtered)');
}

const views = { dashboard, tasks: checklist, budget, calendar, log, guests, seating, timeline, contacts, honeymoon, catalog, settings, sources };

function render() {
  try {
    $('content').innerHTML = views[page]();
  } catch (e) {
    console.error(e);
    $('content').innerHTML = '<div class="notice">This view could not be rendered. Your Supabase data has not been changed. Try refreshing or switching pages.</div>';
  }
}

(async function bootstrap() {
  try {
    const { data: { session } } = await sb.auth.getSession();
    if (session?.user) {
      const profile = await verifyAdminSession(session.user.id);
      if (profile) {
        await enterApp(profile.username);
        return;
      }
    }
  } catch (err) {
    console.error(err);
  }
  showLoginScreen();
})();
