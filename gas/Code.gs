/**
 * Marketing Stack Manager - Google Apps Script backend
 * Google Sheet IS the database. Static GitHub Pages frontend calls /exec via GET.
 *
 * Auth: anonymous web app (deployed as ANYONE). Identity is a lightweight
 * profile (email + display name + role) chosen by the user and stored
 * in localStorage on the client, passed as userId on every action.
 */
/**
 * Gas entry points (doGet/doPost) MUST be global - no IIFE wrapper.
 */
'use strict';

  var PROPS = PropertiesService.getScriptProperties();
  var SHEET_NAME = 'MarketingStackDB';
  var VERSION = 'mstack-v1';
  var ADMIN_ROLE = 'Marketing Technician';
  var ADMIN_KEY = 'MPVTL-ADM-GKK8QNI5MHQD'; // server-side only; never sent to the browser
  var DEFAULT_PASS = 'mpvtl2026'; // existing accounts sign in with this once, then it is replaced by their own

  /* ---- auth helpers ---- */
  function hashPassword(salt, pass) {
    var raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s(salt) + ':' + s(pass));
    return raw.map(function (b) { return ('0' + (b & 0xFF).toString(16)).slice(-2); }).join('');
  }
  function newSalt() {
    // getRandomBytes is not available in this GAS runtime - two uuids give 48
    // hex chars of platform randomness, plenty for a per-user salt
    return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  }
  /* the Users sheet predates salt/passHash - append missing schema columns to the
     header row exactly once so upsert/rowsToObjects keep working */
  function ensureColumns(name) {
    var sh = getDb().getSheetByName(name);
    var cols = SCHEMA[name];
    var lastCol = Math.max(sh.getLastColumn(), 1);
    var header = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return s(h); });
    cols.forEach(function (c) {
      if (header.indexOf(c) === -1) {
        header.push(c);
        sh.getRange(1, header.length).setValue(c);
      }
    });
  }

  /* ---------------- schema (single source of truth) ---------------- */
  var SCHEMA = {
    Users:      ['id', 'email', 'name', 'role', 'customRole', 'company', 'isAdmin', 'salt', 'passHash', 'createdAt', 'updatedAt'],
    Tools:      ['id', 'slug', 'name', 'category', 'website', 'pricing', 'price', 'tags', 'integrations', 'verified', 'createdAt'],
    StackTools: ['id', 'userId', 'toolId', 'status', 'monthlyCost', 'seats', 'notes', 'startedAt', 'renewedAt', 'createdAt', 'updatedAt'],
    Meta:       ['key', 'value']
  };

  var CATEGORIES = [
    'ANALYTICS','SEO','CONTENT_CREATION','EMAIL_MARKETING','SOCIAL_MEDIA',
    'PAID_ADVERTISING','CRM','MARKETING_AUTOMATION','PROJECT_MANAGEMENT',
    'DESIGN','VIDEO','A_B_TESTING','CUSTOMER_FEEDBACK','AFFILIATE',
    'INFLUENCER','EVENTS','PR','COMPETITIVE_INTEL','ATTRIBUTION',
    'DATA_ENRICHMENT','OTHER'
  ];

  var ROLES = [
    'CMO','VP_MARKETING','GROWTH_LEAD','CONTENT_MARKETER','SEO_SPECIALIST',
    'PAID_ADS_MANAGER','EMAIL_MARKETER','MARKETING_OPS','SOCIAL_MEDIA_MANAGER',
    'PRODUCT_MARKETER','BRAND_MANAGER','MARKETING_ANALYST','OTHER'
  ];

  var SEED_TOOLS = [
    ['ahrefs','Ahrefs','SEO','https://ahrefs.com','paid',199,'keywords,backlinks,site-audit',''],
    ['semrush','Semrush','SEO','https://semrush.com','paid',129,'keywords,competitor,ppc','semrush'],
    ['gsc','Google Search Console','SEO','https://search.google.com/search-console','free',0,'indexing,performance',''],
    ['screaming-frog','Screaming Frog','SEO','https://screamingfrog.co.uk','paid',209,'crawl,technical',''],
    ['surfer','Surfer SEO','SEO','https://surferseo.com','paid',89,'content,optimization',''],
    ['notion','Notion','CONTENT_CREATION','https://notion.so','freemium',10,'docs,wiki,projects','notion'],
    ['google-docs','Google Docs','CONTENT_CREATION','https://docs.google.com','free',0,'writing,collaboration','googledocs'],
    ['grammarly','Grammarly','CONTENT_CREATION','https://grammarly.com','freemium',12,'writing,editing',''],
    ['canva','Canva','DESIGN','https://canva.com','freemium',12,'design,social-media','canva'],
    ['figma','Figma','DESIGN','https://figma.com','freemium',12,'ui-design,prototyping',''],
    ['klaviyo','Klaviyo','EMAIL_MARKETING','https://klaviyo.com','paid',45,'ecommerce,automation',''],
    ['mailchimp','Mailchimp','EMAIL_MARKETING','https://mailchimp.com','freemium',13,'newsletter,automation',''],
    ['convertkit','ConvertKit','EMAIL_MARKETING','https://convertkit.com','freemium',15,'creators,automation',''],
    ['customerio','Customer.io','EMAIL_MARKETING','https://customer.io','paid',100,'behavioral,automation',''],
    ['buffer','Buffer','SOCIAL_MEDIA','https://buffer.com','freemium',6,'scheduling,analytics','buffer'],
    ['later','Later','SOCIAL_MEDIA','https://later.com','freemium',18,'visual,instagram',''],
    ['typefully','Typefully','SOCIAL_MEDIA','https://typefully.com','freemium',12,'twitter,linkedin',''],
    ['meta-ads','Meta Ads Manager','PAID_ADVERTISING','https://business.facebook.com/adsmanager','free',0,'facebook,instagram',''],
    ['google-ads','Google Ads','PAID_ADVERTISING','https://ads.google.com','free',0,'search,display',''],
    ['tiktok-ads','TikTok Ads Manager','PAID_ADVERTISING','https://ads.tiktok.com','free',0,'tiktok,short-form',''],
    ['linkedin-ads','LinkedIn Campaign Manager','PAID_ADVERTISING','https://linkedin.com/campaignmanager','free',0,'b2b,linkedin',''],
    ['ga4','Google Analytics 4','ANALYTICS','https://analytics.google.com','free',0,'web-analytics,events',''],
    ['mixpanel','Mixpanel','ANALYTICS','https://mixpanel.com','freemium',28,'product-analytics,funnels',''],
    ['amplitude','Amplitude','ANALYTICS','https://amplitude.com','freemium',49,'product-analytics,retention',''],
    ['posthog','PostHog','ANALYTICS','https://posthog.com','freemium',0,'open-source,feature-flags',''],
    ['fathom','Fathom Analytics','ANALYTICS','https://usefathom.com','paid',14,'privacy,cookie-less',''],
    ['hubspot','HubSpot','CRM','https://hubspot.com','freemium',50,'crm,marketing,sales',''],
    ['pipedrive','Pipedrive','CRM','https://pipedrive.com','paid',24,'sales,pipeline',''],
    ['attio','Attio','CRM','https://attio.com','freemium',18,'modern,flexible',''],
    ['zapier','Zapier','MARKETING_AUTOMATION','https://zapier.com','freemium',19,'automation,integration',''],
    ['make','Make','MARKETING_AUTOMATION','https://make.com','freemium',9,'visual,automation','make'],
    ['n8n','n8n','MARKETING_AUTOMATION','https://n8n.io','free',0,'open-source,self-hosted',''],
    ['linear','Linear','PROJECT_MANAGEMENT','https://linear.app','freemium',8,'issues,sprints','linear'],
    ['asana','Asana','PROJECT_MANAGEMENT','https://asana.com','freemium',13,'tasks,timelines',''],
    ['trello','Trello','PROJECT_MANAGEMENT','https://trello.com','freemium',5,'kanban,simple',''],
    ['vwo','VWO','A_B_TESTING','https://vwo.com','paid',199,'testing,personalization',''],
    ['optimizely','Optimizely','A_B_TESTING','https://optimizely.com','paid',500,'experimentation',''],
    ['hotjar','Hotjar','CUSTOMER_FEEDBACK','https://hotjar.com','freemium',32,'heatmaps,recordings',''],
    ['clarity','Microsoft Clarity','CUSTOMER_FEEDBACK','https://clarity.microsoft.com','free',0,'heatmaps,recordings',''],
    ['typeform','Typeform','CUSTOMER_FEEDBACK','https://typeform.com','freemium',25,'forms,surveys','typeform'],
    ['similarweb','Similarweb','COMPETITIVE_INTEL','https://similarweb.com','paid',199,'traffic,competitors',''],
    ['spyfu','SpyFu','COMPETITIVE_INTEL','https://spyfu.com','paid',39,'keywords,ppc',''],
    ['builtwith','BuiltWith','COMPETITIVE_INTEL','https://builtwith.com','freemium',295,'tech-stack,detection',''],
    ['triple-whale','Triple Whale','ATTRIBUTION','https://triplewhale.com','paid',129,'ecommerce,attribution',''],
    ['clearbit','Clearbit','DATA_ENRICHMENT','https://clearbit.com','paid',99,'enrichment,prospecting',''],
    ['apollo','Apollo.io','DATA_ENRICHMENT','https://apollo.io','freemium',49,'leads,enrichment',''],
    ['resend','Resend','EMAIL_MARKETING','https://resend.com','freemium',0,'transactional,email','resend'],
    ['elevenlabs','ElevenLabs','VIDEO','https://elevenlabs.io','freemium',0,'voice,ai','elevenlabs'],
    ['sentry','Sentry','PROJECT_MANAGEMENT','https://sentry.io','freemium',0,'monitoring,errors','sentry'],
    ['slack','Slack','MARKETING_AUTOMATION','https://slack.com','freemium',0,'chat,notifications','slack']
  ];

  /* ---------------- utility ---------------- */
  function s(v) { return v === null || typeof v === 'undefined' ? '' : String(v).trim(); }
  function json(obj) {
    return ContentService.createTextOutput(JSON.stringify(obj))
      .setMimeType(ContentService.MimeType.JSON);
  }
  function ok(result) { return { ok: true, result: result, version: VERSION }; }
  function fail(message) { return { ok: false, error: String(message), version: VERSION }; }
  function uid(prefix) {
    return (prefix || 'id') + '_' + Utilities.getUuid().replace(/-/g, '').slice(0, 16);
  }
  function nowIso() { return new Date().toISOString(); }

  /* ---------------- sheet layer ---------------- */
  function getDb() {
    var id = PROPS.getProperty('DB_SHEET_ID');
    var ss;
    if (!id) {
      ss = SpreadsheetApp.create(SHEET_NAME);
      PROPS.setProperty('DB_SHEET_ID', ss.getId());
      initSchema(ss);
      seed(ss);
      return ss;
    }
    ss = SpreadsheetApp.openById(id);
    initSchema(ss); // idempotent: only writes when header differs
    return ss;
  }

  function initSchema(ss) {
    Object.keys(SCHEMA).forEach(function (name) {
      var sh = ss.getSheetByName(name) || ss.insertSheet(name);
      var cols = SCHEMA[name];
      var last = sh.getLastColumn();
      var header = last > 0 ? sh.getRange(1, 1, 1, last).getValues()[0] : [];
      var differs = header.length !== cols.length;
      if (!differs) {
        for (var i = 0; i < cols.length; i++) {
          if (s(header[i]) !== cols[i]) { differs = true; break; }
        }
      }
      if (differs) {
        sh.getRange(1, 1, 1, cols.length).setValues([cols]);
      }
      // force plain text on data columns so leading zeros / IDs survive
      var rows = Math.max(1, sh.getMaxRows() - 1);
      sh.getRange(2, 1, rows, cols.length).setNumberFormat('@');
    });
  }

  function seed(ss) {
    var sh = ss.getSheetByName('Tools');
    var head = sh.getRange(1, 1, 1, SCHEMA.Tools.length).getValues()[0];
    var idx = {};
    SCHEMA.Tools.forEach(function (c, i) { idx[c] = i; });
    var rows = SEED_TOOLS.map(function (t, n) {
      var row = new Array(SCHEMA.Tools.length).fill('');
      row[idx.id] = 'tool_' + t[0];
      row[idx.slug] = t[0];
      row[idx.name] = t[1];
      row[idx.category] = t[2];
      row[idx.website] = t[3];
      row[idx.pricing] = t[4];
      row[idx.price] = t[5];
      row[idx.tags] = t[6];
      row[idx.integrations] = t[7];
      row[idx.verified] = 'true';
      row[idx.createdAt] = nowIso();
      return row;
    });
    if (sh.getLastRow() <= 1 && rows.length) {
      sh.getRange(2, 1, rows.length, SCHEMA.Tools.length).setValues(rows);
    }
    var meta = ss.getSheetByName('Meta');
    meta.getRange(1, 1, 1, 2).setValues([['key', 'value']]);
    meta.appendRow(['seededAt', nowIso()]);
  }

  function rowsToObjects(name) {
    var ss = getDb();
    var sh = ss.getSheetByName(name);
    if (!sh) return [];
    var cols = SCHEMA[name];
    var last = sh.getLastRow();
    if (last <= 1) return [];
    var data = sh.getRange(1, 1, last, cols.length).getValues();
    var header = data[0].map(function (h) { return s(h); });
    var out = [];
    for (var r = 1; r < data.length; r++) {
      var o = {};
      cols.forEach(function (c) { o[c] = ''; });
      header.forEach(function (h, i) { if (cols.indexOf(h) >= 0) o[h] = data[r][i]; });
      o._row = r + 1;
      out.push(o);
    }
    return out;
  }

  function findRow(name, field, value) {
    var rows = rowsToObjects(name);
    var want = s(value);
    for (var i = 0; i < rows.length; i++) {
      if (s(rows[i][field]) === want) return rows[i];
    }
    return null;
  }

  function upsert(name, obj, keyField) {
    var ss = getDb();
    var sh = ss.getSheetByName(name);
    var cols = SCHEMA[name];
    var header = sh.getRange(1, 1, 1, cols.length).getValues()[0].map(function (h) { return s(h); });
    var existing = findRow(name, keyField, obj[keyField]);
    var row = cols.map(function (c) {
      var v = obj[c];
      return typeof v === 'undefined' || v === null ? '' : v;
    });
    if (existing) {
      sh.getRange(existing._row, 1, 1, cols.length).setValues([row]);
    } else {
      sh.appendRow(row);
    }
    return obj;
  }

  function deleteRow(name, field, value) {
    var found = findRow(name, field, value);
    if (!found) return false;
    getDb().getSheetByName(name).deleteRow(found._row);
    return true;
  }

  /* ---------------- actions ---------------- */
  function actionPing() {
    var id = PROPS.getProperty('DB_SHEET_ID') || '(not created)';
    return ok({ pong: true, dbSheetId: id, serverTime: nowIso(), version: VERSION });
  }

  function actionBootstrap(args) {
    var userId = s(args.userId);
    if (!userId) return fail('userId required');
    var tools = rowsToObjects('Tools').map(function (t) {
      return {
        id: s(t.id), slug: s(t.slug), name: s(t.name), category: s(t.category),
        website: s(t.website), pricing: s(t.pricing), price: Number(t.price) || 0,
        tags: s(t.tags), integrations: s(t.integrations), verified: s(t.verified) === 'true'
      };
    });
    var profile = findRow('Users', 'id', userId);
    var stack = rowsToObjects('StackTools').filter(function (x) {
      return s(x.userId) === userId;
    }).map(function (x) {
      return {
        id: s(x.id), userId: s(x.userId), toolId: s(x.toolId), status: s(x.status) || 'ACTIVE',
        monthlyCost: Number(x.monthlyCost) || 0, seats: Number(x.seats) || 1,
        notes: s(x.notes), startedAt: s(x.startedAt), renewedAt: s(x.renewedAt)
      };
    });
    return ok({
      categories: CATEGORIES, roles: ROLES, tools: tools,
      profile: profile ? {
        id: s(profile.id), email: s(profile.email), name: s(profile.name),
        role: s(profile.role), customRole: s(profile.customRole), company: s(profile.company),
        isAdmin: s(profile.isAdmin) === 'true'
      } : null,
      stack: stack,
      dbSheetId: PROPS.getProperty('DB_SHEET_ID') || ''
    });
  }

  function validRole(role) { return ROLES.indexOf(role) !== -1; }

  function actionSaveProfile(args) {
    var userId = s(args.userId);
    if (!userId) return fail('userId required');
    var role = s(args.role);
    if (!role) return fail('role is required');
    if (!validRole(role)) return fail('Pick a role from the list.');
    var customRole = s(args.customRole);
    if (role === 'OTHER') {
      if (!customRole) return fail('Type your role to continue.');
      if (customRole.length > 80) return fail('Role must be 80 characters or fewer');
    }
    var isAdminRole = role.toLowerCase() === ADMIN_ROLE.toLowerCase();
    if (isAdminRole && s(args.adminKey) !== ADMIN_KEY) {
      return fail('That role is restricted. Admin access requires the administrator key.');
    }
    var p = {
      id: userId, email: s(args.email), name: s(args.name), role: role,
      customRole: role === 'OTHER' ? customRole : '', company: s(args.company) || 'MOA Professional Institute (MPVTL)',
      isAdmin: isAdminRole ? 'true' : 'false',
      createdAt: nowIso(), updatedAt: nowIso()
    };
    var existing = findRow('Users', 'id', userId);
    if (existing) { p.createdAt = existing.createdAt; }
    upsert('Users', p, 'id');
    return ok({
      id: p.id, email: p.email, name: p.name, role: p.role,
      customRole: p.customRole, company: p.company, isAdmin: isAdminRole
    });
  }

  /* ---- accounts: register / login / change password ---- */
  function actionRegister(args) {
    var name = s(args.name), email = s(args.email).toLowerCase();
    var role = s(args.role), customRole = s(args.customRole);
    var pass = s(args.password);
    if (!name) return fail('Name is required');
    if (!email || email.indexOf('@') === -1) return fail('A valid email is required');
    if (!role) return fail('Role is required');
    if (!validRole(role)) return fail('Pick a role from the list.');
    if (role === 'OTHER' && !customRole) return fail('Type your role to continue.');
    if (!pass || pass.length < 6) return fail('Password must be at least 6 characters.');
    if (findRow('Users', 'email', email)) return fail('That email is already registered. Sign in instead.');
    var isAdminRole = role.toLowerCase() === ADMIN_ROLE.toLowerCase();
    if (isAdminRole) return fail('That role is restricted. Admin access requires the administrator key.');
    var salt = newSalt();
    var p = {
      id: s(args.userId) || Utilities.getUuid(), email: email, name: name, role: role,
      customRole: role === 'OTHER' ? customRole : '',
      company: s(args.company) || 'MOA Professional Institute (MPVTL)',
      isAdmin: 'false', salt: salt, passHash: hashPassword(salt, pass),
      createdAt: nowIso(), updatedAt: nowIso()
    };
    upsert('Users', p, 'id');
    return ok({ userId: p.id, email: p.email, name: p.name, role: p.role, customRole: p.customRole, company: p.company, isAdmin: false });
  }

  function actionLogin(args) {
    var email = s(args.email).toLowerCase(), pass = s(args.password);
    if (!email || !pass) return fail('Email and password are required.');
    var u = findRow('Users', 'email', email);
    if (!u) return fail('No account with that email. Create one first.');
    var storedHash = s(u.passHash);
    var supplied = '';
    if (storedHash) {
      supplied = hashPassword(s(u.salt), pass);
      if (supplied !== storedHash) return fail('Wrong password. Try again.');
    } else {
      // pre-login era account: the shared default password unlocks it once,
      // and the account is immediately migrated to its own private hash
      if (pass !== DEFAULT_PASS) return fail('Use your default password (mpvtl2026), then set your own.');
      var salt = newSalt();
      u.salt = salt;
      u.passHash = hashPassword(salt, pass);
      getDb().getSheetByName('Users').getRange(u._row, 1, 1, SCHEMA.Users.length).setValues([
        SCHEMA.Users.map(function (c) { return typeof u[c] === 'undefined' ? '' : u[c]; })
      ]);
    }
    return ok({
      userId: s(u.id), email: s(u.email), name: s(u.name), role: s(u.role),
      customRole: s(u.customRole), company: s(u.company), isAdmin: s(u.isAdmin) === 'true'
    });
  }

  function actionChangePassword(args) {
    var userId = s(args.userId);
    if (!userId) return fail('userId required');
    var u = findRow('Users', 'id', userId);
    if (!u) return fail('Account not found.');
    var current = s(args.currentPassword), next = s(args.newPassword);
    if (s(u.passHash)) {
      if (hashPassword(s(u.salt), current) !== s(u.passHash)) return fail('Current password is wrong.');
    } else if (current !== DEFAULT_PASS) {
      return fail('Use your default password (mpvtl2026) first.');
    }
    if (!next || next.length < 6) return fail('New password must be at least 6 characters.');
    var salt = newSalt();
    u.salt = salt;
    u.passHash = hashPassword(salt, next);
    u.updatedAt = nowIso();
    getDb().getSheetByName('Users').getRange(u._row, 1, 1, SCHEMA.Users.length).setValues([
      SCHEMA.Users.map(function (c) { return typeof u[c] === 'undefined' ? '' : u[c]; })
    ]);
    return ok({ changed: true });
  }

  function isAdmin(args) {
    var uid = s(args.adminUserId || args.userId);
    if (!uid || s(args.adminKey) !== ADMIN_KEY) return false;
    var u = findRow('Users', 'id', uid);
    return !!u && s(u.isAdmin) === 'true';
  }

  function actionClaimAdmin(args) {
    var userId = s(args.userId);
    if (!userId) return fail('userId required');
    if (s(args.adminKey) !== ADMIN_KEY) return fail('Invalid administrator key.');
    var existing = findRow('Users', 'id', userId);
    if (!existing) return fail('Complete registration first.');
    var p = {
      id: userId, email: s(existing.email), name: s(existing.name), role: ADMIN_ROLE,
      customRole: '', company: s(existing.company) || 'MOA Professional Institute (MPVTL)',
      isAdmin: 'true', createdAt: s(existing.createdAt), updatedAt: nowIso()
    };
    upsert('Users', p, 'id');
    return ok({ id: p.id, role: p.role, isAdmin: true, email: p.email, name: p.name, company: p.company });
  }

  function actionAdminDeleteUser(args) {
    if (!isAdmin(args)) return fail('Administrator access denied.');
    var target = s(args.userId);
    if (!target) return fail('userId required');
    if (target === s(args.callerId)) return fail('You cannot delete your own account.');
    var rows = rowsToObjects('StackTools').filter(function (x) { return s(x.userId) === target; });
    for (var i = rows.length - 1; i >= 0; i--) deleteRow('StackTools', 'id', s(rows[i].id));
    var removed = deleteRow('Users', 'id', target);
    return ok({ removed: removed, stackRowsRemoved: rows.length, userId: target });
  }

  function actionAdminData(args) {
    if (!isAdmin(args)) return fail('Administrator access denied.');
    var users = rowsToObjects('Users').map(function (u) {
      return {
        id: s(u.id), name: s(u.name), email: s(u.email), role: s(u.role),
        company: s(u.company), isAdmin: s(u.isAdmin) === 'true', createdAt: s(u.createdAt)
      };
    });
    var tools = rowsToObjects('Tools').map(function (t) {
      return { id: s(t.id), slug: s(t.slug), name: s(t.name), category: s(t.category),
        pricing: s(t.pricing), price: Number(t.price) || 0, verified: s(t.verified) === 'true' };
    });
    var toolMap = {}, userMap = {};
    tools.forEach(function (t) { toolMap[t.id] = t; });
    users.forEach(function (u) { userMap[u.id] = u; });
    var stacks = rowsToObjects('StackTools').map(function (x) {
      var t = toolMap[s(x.toolId)] || {};
      var u = userMap[s(x.userId)] || {};
      return {
        id: s(x.id), userId: s(x.userId), userName: u.name || s(x.userId),
        userEmail: u.email || '', role: u.role || 'Unknown', company: u.company || '',
        toolId: s(x.toolId), toolName: t.name || s(x.toolId), category: t.category || 'OTHER',
        status: s(x.status) || 'ACTIVE', monthlyCost: Number(x.monthlyCost) || 0,
        seats: Number(x.seats) || 1, notes: s(x.notes), renewedAt: s(x.renewedAt)
      };
    });
    var roles = {};
    users.forEach(function (u) {
      if (!roles[u.role]) roles[u.role] = { role: u.role, users: 0, tools: {}, spend: 0 };
      roles[u.role].users++;
    });
    stacks.forEach(function (x) {
      if (!roles[x.role]) roles[x.role] = { role: x.role, users: 0, tools: {}, spend: 0 };
      roles[x.role].tools[x.toolName] = (roles[x.role].tools[x.toolName] || 0) + 1;
      roles[x.role].spend += x.monthlyCost;
    });
    var byRole = Object.keys(roles).map(function (r) {
      return {
        role: r, users: roles[r].users, spend: roles[r].spend,
        tools: Object.keys(roles[r].tools).map(function (n) {
          return { name: n, count: roles[r].tools[n] };
        }).sort(function (a, b) { return b.count - a.count; })
      };
    }).sort(function (a, b) { return b.users - a.users; });
    var totalSpend = stacks.reduce(function (a, x) { return a + x.monthlyCost; }, 0);
    return ok({
      users: users, stacks: stacks, byRole: byRole,
      stats: {
        users: users.length, roles: byRole.length, stackEntries: stacks.length,
        toolsInCatalog: tools.length, totalMonthlySpend: totalSpend
      }
    });
  }

  function actionAddToStack(args) {
    var userId = s(args.userId);
    var toolId = s(args.toolId);
    if (!userId || !toolId) return fail('userId and toolId required');
    var existing = rowsToObjects('StackTools').filter(function (x) {
      return s(x.userId) === userId && s(x.toolId) === toolId;
    })[0];
    if (existing) return fail('already in stack');
    var row = {
      id: uid('st'), userId: userId, toolId: toolId,
      status: s(args.status) || 'ACTIVE',
      monthlyCost: Number(args.monthlyCost) || 0,
      seats: Number(args.seats) || 1,
      notes: s(args.notes), startedAt: s(args.startedAt), renewedAt: s(args.renewedAt),
      createdAt: nowIso(), updatedAt: nowIso()
    };
    upsert('StackTools', row, 'id');
    return ok(row);
  }

  function actionUpdateStack(args) {
    var id = s(args.id);
    var userId = s(args.userId);
    var found = findRow('StackTools', 'id', id);
    if (!found) return fail('stack item not found');
    if (s(found.userId) !== userId) return fail('not owner');
    var fields = ['status','monthlyCost','seats','notes','startedAt','renewedAt'];
    fields.forEach(function (f) {
      if (typeof args[f] !== 'undefined' && args[f] !== null) found[f] = args[f];
    });
    found.updatedAt = nowIso();
    upsert('StackTools', found, 'id');
    return ok(found);
  }

  function actionRemoveStack(args) {
    var id = s(args.id);
    var userId = s(args.userId);
    var found = findRow('StackTools', 'id', id);
    if (!found) return fail('stack item not found');
    if (s(found.userId) !== userId) return fail('not owner');
    deleteRow('StackTools', 'id', id);
    return ok({ removed: id });
  }

  function actionAddCustomTool(args) {
    var name = s(args.name);
    if (!name) return fail('tool name required');
    var slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || uid('tool');
    var existing = findRow('Tools', 'slug', slug);
    if (existing) return fail('tool already exists: ' + slug);
    var t = {
      id: 'tool_' + slug, slug: slug, name: name,
      category: s(args.category) || 'OTHER', website: s(args.website),
      pricing: s(args.pricing) || 'custom', price: Number(args.price) || 0,
      tags: s(args.tags), integrations: '', verified: 'false', createdAt: nowIso()
    };
    upsert('Tools', t, 'id');
    return ok(t);
  }

  function actionPeerStats(args) {
    var toolId = s(args.toolId);
    if (!toolId) return fail('toolId required');
    var count = rowsToObjects('StackTools').filter(function (x) {
      return s(x.toolId) === toolId;
    }).length;
    return ok({ toolId: toolId, users: count });
  }

  function dispatch(action, args) {
    args = args || {};
    ensureColumns('Users');
    switch (action) {
      case 'ping':            return actionPing();
      case 'bootstrap':       return actionBootstrap(args);
      case 'saveProfile':     return actionSaveProfile(args);
      case 'register':        return actionRegister(args);
      case 'login':           return actionLogin(args);
      case 'changePassword':  return actionChangePassword(args);
      case 'claimAdmin':      return actionClaimAdmin(args);
      case 'adminData':       return actionAdminData(args);
      case 'adminDeleteUser': return actionAdminDeleteUser(args);
      case 'addToStack':      return actionAddToStack(args);
      case 'updateStack':     return actionUpdateStack(args);
      case 'removeStack':     return actionRemoveStack(args);
      case 'addCustomTool':   return actionAddCustomTool(args);
      case 'peerStats':       return actionPeerStats(args);
      default:                return fail('Unknown action: ' + action);
    }
  }

  /* ---------------- web entry points ---------------- */
  function doGet(e) {
    try {
      var action = e && e.parameter ? s(e.parameter.action) : '';
      var raw = e && e.parameter ? s(e.parameter.data) : '';
      var args = {};
      if (raw) { try { args = JSON.parse(raw); } catch (err) { args = {}; } }
      // allow flat params too
      if (e && e.parameter) {
        Object.keys(e.parameter).forEach(function (k) {
          if (k !== 'action' && k !== 'data' && k !== '_origin') args[k] = e.parameter[k];
        });
      }
      return json(dispatch(action, args));
    } catch (err) {
      return json(fail(err && err.message ? err.message : String(err)));
    }
  }

  function doPost(e) {
    try {
      var args = {};
      if (e && e.postData && e.postData.contents) {
        var body = JSON.parse(e.postData.contents);
        args = body.payload || body.args || body;
      }
      var action = s(args.action || (e && e.parameter ? e.parameter.action : ''));
      return json(dispatch(action, args));
    } catch (err) {
      return json(fail(err && err.message ? err.message : String(err)));
    }
  }

  // global entry points: doGet and doPost are declared above.
