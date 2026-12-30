const mongoose = require('mongoose');

const OrgSchema = new mongoose.Schema({
  id: { type: String, unique: true, required: true },
  name: String,
  type: String,
  floors: Number,
  rooms: Number,
  occ: { type: Object, default: {} }
});

const UserSchema = new mongoose.Schema({
  name: String,
  email: { type: String, unique: true, required: true },
  pw: String,
  role: String,
  org: String,
  room: String,
  roomKind: { type: String, default: '' }
});

const ReportSchema = new mongoose.Schema({
  id: { type: String, unique: true, required: true },
  org: String,
  cat: String,
  title: String,
  desc: String,
  floor: Number,
  room: String,
  area: String,
  common: Boolean,
  urgent: Boolean,
  by: String,
  byName: String,
  t: Number,
  status: { type: Number, default: 0 },
  assignee: { type: String, default: '' },
  voters: { type: [String], default: [] },
  hist: [{ s: Number, t: Number, note: String }],
  aiEmail: {
    to: String,
    subject: String,
    body: String,
    previewUrl: String,
    sentAt: Number,
    sent: { type: Boolean, default: false }
  }
});

module.exports = {
  Org: mongoose.model('Org', OrgSchema),
  User: mongoose.model('User', UserSchema),
  Report: mongoose.model('Report', ReportSchema)
};