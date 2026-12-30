require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const { Org, User, Report } = require('./models');
const { initialOrgs, initialUsers, initialReports } = require('./seedData');

const app = express();
app.use(cors());
app.use(express.json());

const normName = s => (s || '').trim().replace(/\s+/g, ' ').toLowerCase();
const isBcryptHash = s => typeof s === 'string' && /^\$2[aby]\$\d{2}\$/.test(s);
const safeUser = u => {
  const obj = u.toObject ? u.toObject() : { ...u };
  delete obj.pw;
  return obj;
};
const ROOM_LIMITS = {
  hostel: 4,
  college: 60,
  apartment: 10,
  office: 4,
  hospital: { ward: 10, room: 2 }
};
const getRoomLimit = (orgType, roomKind) => {
  if (orgType === 'hospital') return ROOM_LIMITS.hospital[roomKind === 'ward' ? 'ward' : 'room'];
  return ROOM_LIMITS[orgType] || 0;
};
const getUnitLabel = (orgType, roomKind) => {
  if (orgType === 'hospital') return roomKind === 'ward' ? 'Ward' : 'Room';
  if (orgType === 'apartment') return 'Flat';
  if (orgType === 'office') return 'Cabin';
  return 'Room';
};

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
    const hashedUsers = await Promise.all(
      initialUsers.map(async u => ({ ...u, pw: await bcrypt.hash(u.pw, 10) }))
    );
    await User.insertMany(hashedUsers);
    await Report.insertMany(initialReports());
    console.log('Demo organizations, users, and reports seeded to MongoDB!');
  }
  for (const o of initialOrgs) {
    await Org.updateOne({ id: o.id }, { $setOnInsert: o }, { upsert: true });
  }
  for (const u of initialUsers) {
    const exists = await User.findOne({ email: u.email });
    if (!exists) {
      await User.create({ ...u, pw: await bcrypt.hash(u.pw, 10) });
    }
  }
  if ((await Report.countDocuments({ org: 'o5' })) === 0) {
    const officeReports = initialReports().filter(r => r.org === 'o5');
    for (const r of officeReports) {
      await Report.updateOne({ id: r.id }, { $setOnInsert: r }, { upsert: true });
    }
  }
  const allUsers = await User.find({});
  for (const u of allUsers) {
    if (u.pw && !isBcryptHash(u.pw)) {
      u.pw = await bcrypt.hash(u.pw, 10);
      await u.save();
    }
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

// Send email via Brevo HTTPS API to each organization's real admin email(s)
async function sendAlertEmail(toList, subject, text) {
  if (!process.env.BREVO_API_KEY) {
    console.log('BREVO_API_KEY missing; skipping external email send.');
    return false;
  }

  const recipients = toList.filter(e => e && !e.endsWith('@urbix.demo'));
  if (!recipients.length) return false;

  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'accept': 'application/json',
      'api-key': process.env.BREVO_API_KEY,
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      sender: {
        name: 'Urbix AI Assistant',
        email: process.env.BREVO_SENDER_EMAIL
      },
      to: recipients.map(email => ({ email })),
      subject,
      textContent: text
    })
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Brevo API error (${response.status}): ${errText}`);
  }
  console.log(`AI Alert Email sent via Brevo to: ${recipients.join(', ')}`);
  return true;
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

app.get('/api/orgs/:id/rooms', async (req, res) => {
  const users = await User.find(
    { org: req.params.id, role: 'occupant', room: { $exists: true, $ne: '' } },
    { room: 1, roomKind: 1 }
  );
  const counts = {};
  const kinds = {};
  for (const u of users) {
    const rm = (u.room || '').trim();
    if (!rm) continue;
    counts[rm] = (counts[rm] || 0) + 1;
    if (u.roomKind === 'room') kinds[rm] = 'room';
    else if (!kinds[rm] && u.roomKind) kinds[rm] = u.roomKind;
  }
  res.json({ counts, kinds });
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
  try {
    const { email, pw } = req.body;
    if (!email || !pw) return res.status(401).json({ error: 'Incorrect email or password.' });
    const user = await User.findOne({ email: email.trim().toLowerCase() });
    if (!user || !user.pw) return res.status(401).json({ error: 'Incorrect email or password.' });

    let ok = false;
    if (isBcryptHash(user.pw)) {
      ok = await bcrypt.compare(pw, user.pw);
    } else if (user.pw === pw) {
      user.pw = await bcrypt.hash(pw, 10);
      await user.save();
      ok = true;
    }

    if (!ok) return res.status(401).json({ error: 'Incorrect email or password.' });
    res.json(safeUser(user));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/auth/signup', async (req, res) => {
  try {
    const { name, email, pw, role, type, spaceName, floors, rooms, room, roomKind, orgId } = req.body;
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!cleanEmail || !pw || pw.length < 6) {
      return res.status(400).json({ error: 'Enter a valid email and a password of at least 6 characters.' });
    }
    const existing = await User.findOne({ email: cleanEmail });
    if (existing) return res.status(400).json({ error: 'An account with this email already exists.' });

    const cleanSpaceName = (spaceName || '').trim().replace(/\s+/g, ' ');
    const normSpace = normName(cleanSpaceName);

    let targetOrg = orgId ? await Org.findOne({ id: orgId }) : null;
    if (!targetOrg && normSpace) {
      const allOrgs = await Org.find({});
      targetOrg = allOrgs.find(o => normName(o.name) === normSpace) || null;
    }

    const finalOrgType = targetOrg ? targetOrg.type : type;
    const cleanRoom = role === 'occupant' ? (room || '').trim().replace(/\s+/g, ' ') : '';
    const cleanRoomKind = (role === 'occupant' && finalOrgType === 'hospital')
      ? (roomKind === 'ward' ? 'ward' : 'room')
      : '';

    if (targetOrg && role === 'occupant' && cleanRoom) {
      const existingInRoom = await User.find(
        { org: targetOrg.id, role: 'occupant', room: cleanRoom },
        { roomKind: 1 }
      );
      const occupiedCount = existingInRoom.length;
      const effectiveKind = (finalOrgType === 'hospital' && existingInRoom.some(u => u.roomKind === 'room'))
        ? 'room'
        : cleanRoomKind;
      const maxCap = getRoomLimit(finalOrgType, effectiveKind);
      if (maxCap && occupiedCount >= maxCap) {
        const unitLabel = getUnitLabel(finalOrgType, effectiveKind);
        return res.status(400).json({
          field: 'room',
          error: `${unitLabel} ${cleanRoom} is full (${occupiedCount}/${maxCap}). Please choose another ${unitLabel.toLowerCase()}.`
        });
      }
    }

    let finalOrgId = targetOrg ? targetOrg.id : '';
    if (!finalOrgId) {
      if (cleanSpaceName.length < 3) {
        return res.status(400).json({ error: 'Enter a valid organization name.' });
      }
      const fl = Number(floors);
      const rm = Number(rooms);
      if (!Number.isInteger(fl) || fl < 1 || fl > 20) {
        return res.status(400).json({ field: 'floors', error: 'Number of floors must be a whole number from 1 to 20.' });
      }
      if (!Number.isInteger(rm) || rm < 1 || rm > 50) {
        return res.status(400).json({ field: 'rooms', error: 'Rooms per floor must be a whole number from 1 to 50.' });
      }
      finalOrgId = 'o' + Date.now();
      await Org.create({
        id: finalOrgId,
        name: cleanSpaceName,
        type,
        floors: fl,
        rooms: rm,
        occ: {}
      });
    }

    const hashedPw = await bcrypt.hash(pw, 10);
    const newUser = await User.create({
      name: (name || '').trim(),
      email: cleanEmail,
      pw: hashedPw,
      role,
      org: finalOrgId,
      room: cleanRoom,
      roomKind: cleanRoomKind
    });

    const orgs = await Org.find({});
    res.json({ user: safeUser(newUser), orgs });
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
    const reporterEmail = (req.body.by || '').trim().toLowerCase();
    const reporter = reporterEmail ? await User.findOne({ email: reporterEmail }) : null;
    const isCommon = !!req.body.common;
    const reportRoom = (req.body.room || '').trim().replace(/\s+/g, ' ');
    const userRoom = (reporter?.room || '').trim().replace(/\s+/g, ' ');
    if (reporter && reporter.role === 'occupant' && userRoom && !isCommon && reportRoom !== userRoom) {
      return res.status(403).json({
        error: `You are registered to room ${userRoom}. You can only report issues for room ${userRoom} or common areas.`
      });
    }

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
    const recipientEmails = recipientEmailsList.join(', ');

    const draftReport = { ...req.body, id: newId, t: now };
    const emailDraft = await generateReportEmail(draftReport, org || { name: 'Facility' }, primaryAdmin);

    let emailSent = false;
    try {
      emailSent = await sendAlertEmail(recipientEmailsList, emailDraft.subject, emailDraft.body);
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
        sentAt: emailSent ? now : null,
        sent: emailSent
      },
      hist: [{
        s: 0,
        t: now,
        note: emailSent
          ? `Report logged. AI notification email sent to ${primaryAdmin.name} (${recipientEmails}).`
          : `Report logged. Email draft prepared for ${primaryAdmin.name} (${recipientEmails}) (email not sent).`
      }]
    });

    res.json(created);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/reports/:id/vote', async (req, res) => {
  try {
    const cleanEmail = (req.body.email || '').trim().toLowerCase();
    if (!cleanEmail) return res.status(400).json({ error: 'Email is required to vote.' });
    const rep = await Report.findOne({ id: req.params.id });
    if (!rep) return res.status(404).json({ error: 'Not found' });
    if ((rep.by || '').trim().toLowerCase() === cleanEmail) {
      return res.status(400).json({ error: 'You cannot upvote your own report.' });
    }
    rep.voters = rep.voters.some(v => v.toLowerCase() === cleanEmail)
      ? rep.voters.filter(v => v.toLowerCase() !== cleanEmail)
      : [...rep.voters, cleanEmail];
    await rep.save();
    res.json(rep);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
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
  if (/\b(fans?|lights?|bulbs?|switches?|switchboard|power|sockets?|sparks?|sparking|projectors?|electric\w*)\b/.test(text)) cat = 'electrical';
  else if (/\b(wifi|wi-fi|internet|network\w*|routers?|disconnect\w*|lan)\b/.test(text)) cat = 'wifi';
  else if (/\b(ac|a\/c|air condition\w*|cool\w*|hot)\b/.test(text)) cat = 'ac';
  else if (/\b(washrooms?|toilets?|bathrooms?|urinals?)\b/.test(text)) cat = 'washroom';
  else if (/\b(water|taps?|leaks?|leaking|leaked|leakage|pipes?|plumb\w*|drains?|draining|drained)\b/.test(text)) cat = 'plumbing';
  else if (/\b(garbage|trash|bins?|waste|smells?|smelly|smelling)\b/.test(text)) cat = 'garbage';
  else if (/\b(clean\w*|sweeps?|sweeping|mops?|mopping|mopped|dirty|dust|dusty)\b/.test(text)) cat = 'cleaning';
  else if (/\b(beds?|chairs?|tables?|locks?|locked|locking|cupboards?|doors?|windows?)\b/.test(text)) cat = 'furniture';
  else if (/\b(food|mess|canteens?|dinner|lunch|rice|stale)\b/.test(text)) cat = 'food';
  else if (/\b(rooms?|books?|booked|booking|occupan\w*|allot\w*)\b/.test(text)) cat = 'occupancy';

  const urgent = /\b(sparks?|sparking|fire|shocks?|shocking|no water|overflow\w*|sick|unwell|safety|emergenc\w*|danger\w*)\b/.test(text);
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