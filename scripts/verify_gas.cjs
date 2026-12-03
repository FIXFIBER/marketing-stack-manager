/* Ad-hoc GAS VM verification: stub GAS services, run Code.gs, exercise actions.
 * Run: node scripts/verify_gas.cjs */
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'gas', 'Code.gs'), 'utf8');

function makeSheet(headers) {
  const rows = [headers.slice()];
  return {
    _rows: rows,
    getLastRow() { return rows.length; },
    getLastColumn() { return rows[0].length; },
    getMaxRows() { return Math.max(1000, rows.length); },
    getRange(r, c, nr, nc) {
      if (nr === undefined && nc === undefined) {
        return {
          getValue() { return (rows[r - 1] || [])[c - 1] || ''; },
          setValue(v) { while (rows.length < r) rows.push([]); while (rows[r - 1].length < c) rows[r - 1].push(''); rows[r - 1][c - 1] = v; return this; }
        };
      }
      if (r === 1 && nr === 1) {
        return {
          getValues() { return [rows[0].slice(c - 1, c - 1 + nc)]; },
          setValues(v) { rows[0] = v[0].slice(); return this; },
          setNumberFormat() { return this; }
        };
      }
      const start = r - 1, count = nr;
      return {
        getValues() {
          const out = [];
          for (let i = 0; i < count; i++) out.push((rows[start + i] || []).slice(c - 1, c - 1 + nc));
          return out;
        },
        setValues(vals) {
          vals.forEach((v, i) => {
            const idx = start + i;
            while (rows.length <= idx) rows.push([]);
            rows[idx] = v.slice();
          });
          return this;
        },
        setNumberFormat() { return this; }
      };
    },
    appendRow(row) { rows.push(row.slice()); },
    deleteRow(r) { rows.splice(r - 1, 1); },
    _dump() { return rows; }
  };
}

const sheets = {};
const props = {};
const ctx = {
  console,
  PropertiesService: { getScriptProperties() { return {
    getProperty(k) { return props[k] || null; },
    setProperty(k, v) { props[k] = String(v); }
  }; } },
  SpreadsheetApp: {
    create() { return makeDb(); },
    openById() { return makeDb(); }
  },
  Utilities: { getUuid() { return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16);
  }); },
    DigestAlgorithm: { SHA_256: 'SHA_256' },
    computeDigest(algo, str) {
      // deterministic stand-in for SHA-256: enough for VM behaviour tests
      const h = str => { let a = 2166136261; for (let i = 0; i < str.length; i++) { a ^= str.charCodeAt(i); a = Math.imul(a, 16777619) >>> 0; } return a; };
      const out = [];
      for (let i = 0; i < 32; i++) out.push(h(str + ':' + i) & 255);
      return out;
    },
    getRandomBytes(n) { const out = []; for (let i = 0; i < n; i++) out.push(Math.floor(Math.random() * 256)); return out; } },
  ContentService: {
    createTextOutput(v) { return { v, setMimeType(m) { this.mime = m; return this; } }; },
    MimeType: { JSON: 'application/json' }
  }
};
function makeDb() {
  return {
    getId() { return 'sheet_test_id'; },
    getSheetByName(n) { return sheets[n] || null; },
    insertSheet(n) { sheets[n] = makeSheet([]); return sheets[n]; }
  };
}
vm.createContext(ctx);
vm.runInContext(src, ctx, { filename: 'Code.gs' });

function call(action, args) {
  const res = ctx.doGet({ parameter: { action, data: JSON.stringify(args || {}) } });
  return JSON.parse(res.v);
}
let pass = 0, fail = 0;
function check(label, cond, extra) {
  if (cond) { pass++; console.log('  PASS', label); }
  else { fail++; console.log('  FAIL', label, extra || ''); }
}

console.log('== GAS VM verification ==');
let r = call('bootstrap', { userId: 'user_test' });
check('bootstrap ok', r.ok === true, JSON.stringify(r));
check('sheet id created', !!r.result.dbSheetId, r.result.dbSheetId);
r = call('ping', {});
check('ping ok', r.ok === true && r.result.pong === true, JSON.stringify(r));
r = call('bootstrap', { userId: 'user_test' });
check('seed tools >= 40', r.result.tools.length >= 40, 'tools=' + r.result.tools.length);
check('categories present', r.result.categories.length >= 15);
check('roles present', r.result.roles.length >= 12);
check('stack empty initially', r.result.stack.length === 0);

const toolId = r.result.tools.find(t => t.slug === 'ahrefs').id;
r = call('saveProfile', { userId: 'user_test', name: 'Test User', email: 't@x.com', role: 'SEO_SPECIALIST' });
check('saveProfile ok', r.ok === true, JSON.stringify(r));
r = call('bootstrap', { userId: 'user_test' });
check('profile persisted', r.result.profile && r.result.profile.role === 'SEO_SPECIALIST');

r = call('saveProfile', { userId: 'user_custom', name: 'Custom User', email: 'c@x.com', role: 'OTHER', customRole: 'Brand Strategist / Content Lead' });
check('OTHER with customRole accepted', r.ok === true, JSON.stringify(r));
check('customRole persisted', r.ok && r.result.customRole === 'Brand Strategist / Content Lead', JSON.stringify(r.result));
r = call('saveProfile', { userId: 'user_other_nocustom', name: 'No Custom', email: 'nc@x.com', role: 'OTHER' });
check('OTHER without customRole rejected', r.ok === false, JSON.stringify(r));
r = call('saveProfile', { userId: 'user_badrole', name: 'Bad Role', email: 'br@x.com', role: 'Free Text nonsense' });
check('free-text role rejected', r.ok === false, JSON.stringify(r));
r = call('saveProfile', { userId: 'user_bad', name: 'Bad User', email: 'b@x.com', role: '' });
check('empty role rejected', r.ok === false, JSON.stringify(r));

// admin role is locked behind the server-side key
r = call('saveProfile', { userId: 'user_fake_admin', name: 'Fake', email: 'f@x.com', role: 'CMO' });
check('normal role saves fine', r.ok === true, JSON.stringify(r));
r = call('saveProfile', { userId: 'user_fake_admin2', name: 'Fake Admin', email: 'fa@x.com', role: 'Marketing Technician' });
check('admin role rejected without key', r.ok === false, JSON.stringify(r));
r = call('adminData', { userId: 'user_fake_admin', adminKey: 'wrong' });
check('adminData rejected without key', r.ok === false, JSON.stringify(r));
r = call('claimAdmin', { userId: 'user_custom', adminKey: 'MPVTL-ADM-GKK8QNI5MHQD' });
check('claimAdmin with key succeeds', r.ok === true && r.result.isAdmin === true, JSON.stringify(r));
r = call('adminData', { userId: 'user_custom', adminUserId: 'user_custom', adminKey: 'MPVTL-ADM-GKK8QNI5MHQD' });
check('adminData returns all users', r.ok === true && r.result.stats.users >= 2, JSON.stringify(r && r.result && r.result.stats));
r = call('adminDeleteUser', { userId: 'user_custom', adminUserId: 'user_custom', adminKey: 'MPVTL-ADM-GKK8QNI5MHQD', callerId: 'user_custom' });
check('admin cannot delete self', r.ok === false, JSON.stringify(r));
r = call('adminDeleteUser', { userId: 'user_test', adminUserId: 'user_custom', adminKey: 'MPVTL-ADM-GKK8QNI5MHQD', callerId: 'user_custom' });
check('admin deletes another user', r.ok === true && r.result.removed === true, JSON.stringify(r));
r = call('adminData', { userId: 'user_custom', adminUserId: 'user_custom', adminKey: 'MPVTL-ADM-GKK8QNI5MHQD' });
check('deleted user gone from admin data', r.result.users.every(function (u) { return u.id !== 'user_test'; }));

r = call('addToStack', { userId: 'user_test', toolId, status: 'ACTIVE', monthlyCost: 199, seats: 3 });
check('addToStack ok', r.ok === true, JSON.stringify(r));
const stackId = r.result && r.result.id;
r = call('bootstrap', { userId: 'user_test' });
check('stack has tool', r.result.stack.length === 1 && r.result.stack[0].monthlyCost === 199, JSON.stringify(r.result.stack));
check('numeric cost preserved', r.result.stack[0].monthlyCost === 199);

r = call('updateStack', { userId: 'user_test', id: stackId, status: 'EVALUATING', monthlyCost: 0, seats: 1, notes: 'cheaper alt' });
check('updateStack ok', r.ok === true, JSON.stringify(r));
r = call('bootstrap', { userId: 'user_test' });
check('update persisted', r.result.stack[0].status === 'EVALUATING' && r.result.stack[0].notes === 'cheaper alt');

r = call('peerStats', { toolId });
check('peerStats count 1', r.ok && r.result.users === 1, JSON.stringify(r));

r = call('addCustomTool', { name: 'Internal CRM', category: 'CRM', price: 25 });
check('addCustomTool ok', r.ok === true, JSON.stringify(r));
const customId = r.result.id;
r = call('bootstrap', { userId: 'user_test' });
check('custom tool in catalog', r.result.tools.some(t => t.id === customId));

r = call('removeStack', { userId: 'user_test', id: stackId });
check('removeStack ok', r.ok === true, JSON.stringify(r));
r = call('bootstrap', { userId: 'user_test' });
check('stack empty after removal', r.result.stack.length === 0);

r = call('removeStack', { userId: 'attacker', id: 'st_none' });
check('non-owner removal rejected', r.ok === false, JSON.stringify(r));

r = call('doSomethingUnknown', {});
check('unknown action rejected', r.ok === false && /Unknown action/.test(r.error));

console.log('\n== auth: register / login / default-password migration ==');
r = call('register', { name: 'Ada Obi', email: 'ada@mpvtl.com', role: 'SOCIAL_MEDIA_MANAGER', password: 'adanew1' });
check('register ok', r.ok === true, JSON.stringify(r));
check('register returns userId', r.ok && !!r.result.userId, JSON.stringify(r.result));
const adaId = r.ok && r.result.userId;
r = call('register', { name: 'Dup', email: 'ada@mpvtl.com', role: 'CMO', password: 'whatever1' });
check('duplicate email rejected', r.ok === false, JSON.stringify(r));
r = call('register', { name: 'Short', email: 's@x.com', role: 'CMO', password: '123' });
check('short password rejected', r.ok === false, JSON.stringify(r));
r = call('login', { email: 'nosuch@x.com', password: 'whatever' });
check('unknown email rejected', r.ok === false, JSON.stringify(r));
r = call('saveProfile', { userId: 'legacy_user', name: 'Legacy User', email: 'legacy@mpvtl.com', role: 'GROWTH_LEAD' });
check('legacy account created (no password)', r.ok === true, JSON.stringify(r));
r = call('login', { email: 'legacy@mpvtl.com', password: 'wrongpass' });
check('legacy wrong default pass rejected', r.ok === false, JSON.stringify(r));
r = call('login', { email: 'legacy@mpvtl.com', password: 'mpvtl2026' });
check('legacy default pass migrates account', r.ok === true, JSON.stringify(r));
check('migration returns userId', r.ok && r.result.userId === 'legacy_user', JSON.stringify(r.result));
r = call('login', { email: 'legacy@mpvtl.com', password: 'mpvtl2026' });
check('migrated account still signs in', r.ok === true, JSON.stringify(r));
r = call('login', { email: 'ada@mpvtl.com', password: 'adanew1' });
check('registered account signs in', r.ok === true, JSON.stringify(r));
r = call('login', { email: 'ada@mpvtl.com', password: 'wrongpass' });
check('registered wrong pass rejected', r.ok === false, JSON.stringify(r));
r = call('changePassword', { userId: adaId, currentPassword: 'adanew1', newPassword: 'adanew2' });
check('change password ok', r.ok === true, JSON.stringify(r));
r = call('login', { email: 'ada@mpvtl.com', password: 'adanew2' });
check('new password signs in', r.ok === true, JSON.stringify(r));
r = call('login', { email: 'ada@mpvtl.com', password: 'adanew1' });
check('old password rejected after change', r.ok === false, JSON.stringify(r));

console.log('\nRESULT:', pass, 'passed,', fail, 'failed');
process.exit(fail ? 1 : 0);
