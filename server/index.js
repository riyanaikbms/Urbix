require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const { Org, User, Report } = require('./models');
const { initialOrgs, initialUsers, initialReports } = require('./seedData');

const app = express();
app.use(cors());
app.use(express.json());

// Cached MongoDB connection for Vercel Serverless + Local execution
let isConnected = false;
async function connectDB() {
  if (isConnected && mongoose.connection.readyState === 1) return;
  await mongoose.connect(process.env.MONGO_URI);
  isConnected = true;
  console.log('Connected to MongoDB Atlas!');

  const orgCount = await Org.countDocuments();
  if (orgCount === 0) {
    await Org.insertMany(initialOrgs);
    await User.insertMany(initialUsers);
    await Report.insertMany(initialReports());
    console.log('Demo organizations, users, and reports seeded to MongoDB!');
  }
  for (const u of initialUsers) {
    await User.updateOne({ email: u.email }, { $setOnInsert: u }, { upsert: true });
  }
}

// Ensure DB is connected before any API route executes
app.use('/api', async (req, res, next) => {
  try {
    await connectDB();
    next();
  } catch (err) {
    console.error('MongoDB connection error:', err);
    res.status(500).json({ error: 'Database connection failed: ' + err.message });
  }
});

// Send email via Resend HTTPS API (works on Vercel without blocked SMTP ports)
async function sendAlertEmail(toList, subject, text) {
  if (!process.env.RESEND_API_KEY) {
    console.log('RESEND_API_KEY missing; skipping external email send.');
    return;
  }

  // On Resend free tier without a custom domain, emails deliver to ALERT_EMAIL (your Resend signup Gmail)
  const recipients = process.env.ALERT_EMAIL
    ? [process.env.ALERT_EMAIL]
    : toList.filter(e => e && !e.endsWith('@urbix.demo'));

  if (!recipients.length) return;

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      from: 'Urbix AI Assistant <onboarding@resend.dev>',
      to: recipients,
      subject,
      text
    })
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Resend API error (${response.status}): ${errText}`);
  }
  console.log(`AI Alert Email sent via Resend to: ${recipients.join(', ')}`);
}

const toTitleCase = str => (str || '').replace(/\b\w/g, c => c.toUpperCase());

async function generateReportEmail(report, org, adminUser) {
  const loc = report.common
    ? `Floor ${report.floor}, ${report.area}`
    : `Floor ${report.floor}, Room/Unit ${report.room}`;
  const isUrgent = !!report.urgent;
  const priorityLabel = isUrgent ? 'URGENT / HIGH PRIORITY' : 'Standard Priority';
  const slaText = isUrgent
    ? 'within 6 hours of receipt due to safety/operational urgency'
    : 'within 48 hours under standard facility maintenance guidelines';
  const dateStr = new Date(report.t || Date.now()).toLocaleDateString('en-IN', {
    day: '2-digit', month: 'long', year: 'numeric'
  });

  const adminName = toTitleCase(adminUser.name || 'Facility Administrator');
  const orgName = toTitleCase(org.name || 'Facility');
  const reporterName = toTitleCase(report.byName || 'Occupant');

  try {
    if (process.env.GEMINI_API_KEY) {
      const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
      const model = genAI.getGenerativeModel({ model: 'gemini-2.5-flash' });
      const prompt = `Draft a formal, official maintenance requisition letter via email to the Facility Administrator.
Format it strictly like a formal official letter with:
- Reference ID (${report.id}) and Date (${dateStr})
- Formal "To:" block addressed to ${adminName}, Facility Administrator, ${orgName}
- Formal "Subject:" line
- Respectful salutation ("Respected ${adminName},")
- Well-written formal paragraphs requesting inspection, technician assignment, and resolution (${slaText})
- A neat summary block of the incident details:
  - Ticket Reference: ${report.id}
  - Department / Category: ${report.cat.toUpperCase()}
  - Exact Location: ${loc}
  - Priority Level: ${priorityLabel}
  - Reported By: ${reporterName} (${report.by})
  - Issue Title: ${report.title}
  - Detailed Description: ${report.desc}
- Closing paragraph requesting status update on the Urbix Portal once resolved
- Formal sign-off ("Yours faithfully, Urbix Automated Facility Management System, ${orgName}")

Return ONLY valid JSON: {"subject":"...","body":"..."}`;
      const result = await model.generateContent(prompt);
      const raw = result.response.text().replace(/```json|```/g, '').trim();
      return JSON.parse(raw);
    }
  } catch (e) {
    console.log('Using formal letter fallback:', e.message);
  }

  return {
    subject: `Formal Maintenance Requisition [${report.id}] – ${report.title} (${loc})`,
    body: `Ref: ${report.id}\nDate: ${dateStr}\n\nTo,\n${adminName}\nFacility Administrator\n${orgName}\n\nSubject: Formal Request for ${report.cat.toUpperCase()} Maintenance & Inspection at ${loc} (Ticket ${report.id})\n\nDear ${adminName},\n\nI am writing to formally bring to your attention a facility maintenance issue reported at ${orgName} that requires prompt inspection and rectification by the concerned maintenance team.\n\nThe particulars of the reported issue are documented below for your official record and action:\n\n  • Ticket Reference ID   : ${report.id}\n  • Date of Reporting     : ${dateStr}\n  • Maintenance Category  : ${report.cat.toUpperCase()}\n  • Exact Location        : ${loc}\n  • Priority Classification : ${priorityLabel}\n  • Reported By           : ${reporterName} (${report.by})\n  • Subject of Complaint  : ${report.title}\n  • Detailed Description  : ${report.desc}\n\nIn accordance with facility upkeep standards, we kindly request you to review this requisition and assign the appropriate technician to resolve the matter ${slaText}.\n\nOnce the repair work has been completed, please update the ticket status on the Urbix Facility Management Portal so the complainant may verify and confirm closure.\n\nThank you for your prompt attention and continued support in maintaining campus/residential standards.\n\nYours faithfully,\n\nUrbix Automated Facility Management System\n${orgName}`
  };
}

app.get(['/', '/api'], (req, res) => res.json({ status: 'Urbix MERN API running' }));

app.get('/api/orgs', async (req, res) => {
  const orgs = await Org.find({});
  res.json(orgs);
});

app.put('/api/orgs/:id/occ', async (req, res) => {
  const { room, status } = req.body;
  const org = await Org.findOne({ id: req.params.id });
  if (!org) return res.status(404).json({ error: 'Org not found' });
  org.occ = { ...org.occ, [room]: status };
  org.markModified('occ');
  await org.save();
  res.json(org);
});

app.post('/api/auth/login', async (req, res) => {
  const { email, pw } = req.body;
  const user = await User.findOne({ email: email.trim().toLowerCase(), pw });
  if (!user) return res.status(401).json({ error: 'Incorrect email or password.' });
  res.json(user);
});

app.post('/api/auth/signup', async (req, res) => {
  try {
    const { name, email, pw, role, type, spaceName, floors, rooms, room, orgId } = req.body;
    const cleanEmail = email.trim().toLowerCase();
    const existing = await User.findOne({ email: cleanEmail });
    if (existing) return res.status(400).json({ error: 'An account with this email already exists.' });

    let finalOrgId = orgId;
    if (!finalOrgId) {
      finalOrgId = 'o' + Date.now();
      await Org.create({
        id: finalOrgId,
        name: spaceName.trim(),
        type,
        floors: Number(floors),
        rooms: Number(rooms),
        occ: {}
      });
    }

    const newUser = await User.create({
      name: name.trim(),
      email: cleanEmail,
      pw,
      role,
      org: finalOrgId,
      room: role === 'occupant' ? room.trim() : ''
    });

    const orgs = await Org.find({});
    res.json({ user: newUser, orgs });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/reports/:orgId', async (req, res) => {
  const reports = await Report.find({ org: req.params.orgId }).sort({ t: -1 });
  res.json(reports);
});

app.post('/api/reports', async (req, res) => {
  try {
    const all = await Report.find({});
    const maxNum = Math.max(1000, ...all.map(r => Number(r.id.slice(3)) || 1000));
    const newId = 'UX-' + (maxNum + 1);
    const now = Date.now();

    const org = await Org.findOne({ id: req.body.org });
    const admins = await User.find({ org: req.body.org, role: 'staff' });
    const realAdmins = admins.filter(a => !a.email.endsWith('@urbix.demo'));
    const targetAdmins = realAdmins.length ? realAdmins : admins;

    const primaryAdmin = targetAdmins[0] || { name: 'Facility Admin', email: 'admin@urbix.demo' };
    const recipientEmailsList = targetAdmins.length
      ? targetAdmins.map(a => a.email)
      : ['admin@urbix.demo'];
    const recipientEmails = process.env.ALERT_EMAIL || recipientEmailsList.join(', ');

    const draftReport = { ...req.body, id: newId, t: now };
    const emailDraft = await generateReportEmail(draftReport, org || { name: 'Facility' }, primaryAdmin);

    try {
      await sendAlertEmail(recipientEmailsList, emailDraft.subject, emailDraft.body);
    } catch (mailErr) {
      console.error('Email dispatch warning:', mailErr.message);
    }

    const created = await Report.create({
      ...draftReport,
      status: 0,
      assignee: '',
      voters: [],
      aiEmail: {
        to: recipientEmails,
        subject: emailDraft.subject,
        body: emailDraft.body,
        previewUrl: '',
        sentAt: now
      },
      hist: [{
        s: 0,
        t: now,
        note: `Report logged. AI notification email dispatched to ${primaryAdmin.name} (${recipientEmails}).`
      }]
    });

    res.json(created);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/reports/:id/vote', async (req, res) => {
  const { email } = req.body;
  const rep = await Report.findOne({ id: req.params.id });
  if (!rep) return res.status(404).json({ error: 'Not found' });
  rep.voters = rep.voters.includes(email)
    ? rep.voters.filter(v => v !== email)
    : [...rep.voters, email];
  await rep.save();
  res.json(rep);
});

app.put('/api/reports/:id/status', async (req, res) => {
  const { status, note = '', assignee } = req.body;
  const rep = await Report.findOne({ id: req.params.id });
  if (!rep) return res.status(404).json({ error: 'Not found' });

  const cleanAssignee = assignee !== undefined && assignee.trim() && assignee.trim() !== rep.assignee
    ? assignee.trim()
    : '';
  const combinedNote = [cleanAssignee && `Assigned to ${cleanAssignee}.`, note].filter(Boolean).join(' ');

  if (rep.status !== status || combinedNote) {
    rep.status = status;
    if (cleanAssignee) rep.assignee = cleanAssignee;
    rep.hist.push({ s: status, t: Date.now(), note: combinedNote });
    await rep.save();
  }
  res.json(rep);
});

app.post('/api/ai/analyze', async (req, res) => {
  const { title = '', desc = '' } = req.body;
  const text = `${title} ${desc}`.toLowerCase();

  try {
    if (process.env.GEMINI_API_KEY) {
      const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
      const model = genAI.getGenerativeModel({ model: 'gemini-2.5-flash' });
      const prompt = `Classify this facility maintenance issue into ONE category from [electrical, wifi, ac, washroom, cleaning, garbage, plumbing, furniture, food, occupancy, general] and whether it is urgent (true/false for safety/health/water outage). Return ONLY valid JSON like {"cat":"electrical","urgent":true,"reason":"short 1-line reason"}. Issue: Title: "${title}", Description: "${desc}"`;
      const result = await model.generateContent(prompt);
      const raw = result.response.text().replace(/```json|```/g, '').trim();
      return res.json(JSON.parse(raw));
    }
  } catch (e) {
    console.log('Gemini fallback used:', e.message);
  }

  let cat = 'general';
  if (/fan|light|bulb|switch|power|socket|spark|projector|electric/.test(text)) cat = 'electrical';
  else if (/wifi|internet|network|router|disconnect|lan/.test(text)) cat = 'wifi';
  else if (/ac|air condition|cooling|hot/.test(text)) cat = 'ac';
  else if (/washroom|toilet|bathroom|urinal/.test(text)) cat = 'washroom';
  else if (/water|tap|leak|pipe|plumb|drain/.test(text)) cat = 'plumbing';
  else if (/garbage|trash|bin|waste|smell/.test(text)) cat = 'garbage';
  else if (/clean|sweep|mop|dirty|dust/.test(text)) cat = 'cleaning';
  else if (/bed|chair|table|lock|cupboard|door|window/.test(text)) cat = 'furniture';
  else if (/food|mess|canteen|dinner|lunch|rice|stale/.test(text)) cat = 'food';
  else if (/room|book|occupan|allot/.test(text)) cat = 'occupancy';

  const urgent = /spark|fire|shock|no water|overflow|sick|unwell|safety|emergency|danger/.test(text);
  res.json({
    cat,
    urgent,
    reason: `AI detected "${cat}" issue${urgent ? ' with high priority/safety impact' : ''}.`
  });
});

// Start local server only when run directly (Vercel imports the exported app)
if (require.main === module) {
  const PORT = process.env.PORT || 5000;
  connectDB().then(() => {
    app.listen(PORT, () => console.log(`Urbix server running on http://localhost:${PORT}`));
  });
}

module.exports = app;