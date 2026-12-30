const Ni = 36e5;
const makeReport = (num, d) => {
  const t = Date.now() - d.age * Ni;
  const [by, byName] = d.who;
  return {
    id: 'UX-' + num,
    org: d.org,
    cat: d.cat,
    title: d.title,
    desc: d.desc,
    floor: d.floor,
    room: d.room || '',
    area: d.area || '',
    common: !!d.area,
    urgent: !!d.urgent,
    by,
    byName,
    t,
    status: d.st,
    assignee: d.assignee || '',
    voters: Array.from({ length: d.votes || 0 }, (_, i) => 'seed' + i),
    hist: Array.from({ length: d.st + 1 }, (_, i) => ({
      s: i,
      t: t + (i * d.age * Ni) / (d.st + 1),
      note: (d.notes || [])[i] || (i ? '' : 'Report received and logged.')
    }))
  };
};

const initialOrgs = [
  { id: 'o1', name: 'Sahyadri Boys Hostel', type: 'hostel', floors: 4, rooms: 8, occ: { 105: 'vacant', 206: 'vacant', 308: 'maint', 402: 'vacant' } },
  { id: 'o2', name: 'Lotus General Hospital', type: 'hospital', floors: 3, rooms: 6, occ: { 103: 'vacant', 204: 'maint', 302: 'vacant' } },
  { id: 'o3', name: 'Greenfield Institute of Technology', type: 'college', floors: 4, rooms: 8, occ: { 108: 'vacant', 305: 'maint' } },
  { id: 'o4', name: 'Palm Residency', type: 'apartment', floors: 5, rooms: 4, occ: { 504: 'vacant' } },
  { id: 'o5', name: 'Vertex Tech Park', type: 'office', floors: 4, rooms: 6, occ: { 104: 'vacant', 302: 'maint' } }
];

const initialUsers = [
  { name: 'Arjun Kumar', email: 'student@urbix.demo', pw: 'urbix123', role: 'occupant', org: 'o1', room: '304' },
  { name: 'Warden Ramesh', email: 'warden@urbix.demo', pw: 'urbix123', role: 'staff', org: 'o1', room: '' },
  { name: 'Meera Menon', email: 'patient@urbix.demo', pw: 'urbix123', role: 'occupant', org: 'o2', room: '205' },
  { name: 'Hospital Admin', email: 'hospital@urbix.demo', pw: 'urbix123', role: 'staff', org: 'o2', room: '' },
  { name: 'Ananya Rao', email: 'college.student@urbix.demo', pw: 'urbix123', role: 'occupant', org: 'o3', room: '204' },
  { name: 'College Admin', email: 'college@urbix.demo', pw: 'urbix123', role: 'staff', org: 'o3', room: '' },
  { name: 'Kavya Nair', email: 'flat@urbix.demo', pw: 'urbix123', role: 'occupant', org: 'o4', room: '302' },
  { name: 'Apartment Manager', email: 'manager@urbix.demo', pw: 'urbix123', role: 'staff', org: 'o4', room: '' },
  { name: 'Rohan Desai', email: 'employee@urbix.demo', pw: 'urbix123', role: 'occupant', org: 'o5', room: '203' },
  { name: 'Office Admin', email: 'office@urbix.demo', pw: 'urbix123', role: 'staff', org: 'o5', room: '' }
];

const initialReports = () => [
  makeReport(1001, { org: 'o1', cat: 'electrical', title: 'Ceiling fan not working', desc: 'The fan stopped completely two days ago. The room gets very hot at night and it is affecting study time.', floor: 3, room: '304', who: ['student@urbix.demo', 'Arjun Kumar'], age: 30, st: 1, assignee: 'Suresh (electrician)', notes: ['', 'Assigned to Suresh (electrician).'] }),
  makeReport(1002, { org: 'o1', cat: 'wifi', title: 'Wifi keeps disconnecting on the third floor', desc: 'The connection drops every few minutes in the evening and online classes get interrupted.', floor: 3, area: 'Corridor', who: ['seed-a', 'Rohan S'], age: 50, st: 2, votes: 11, notes: ['', 'Assigned to the IT team.', 'Router replacement in progress.'] }),
  makeReport(1003, { org: 'o1', cat: 'washroom', title: 'No water and dirty washroom on the second floor', desc: 'The washroom has had no running water since morning and has not been cleaned.', floor: 2, area: 'Washroom', urgent: true, who: ['seed-b', 'Vikram P'], age: 9, st: 0, votes: 7 }),
  makeReport(1004, { org: 'o1', cat: 'food', title: 'Dinner served cold and rice undercooked', desc: "Last night's dinner was served cold and the rice was not cooked through. Many students skipped the meal.", floor: 1, area: 'Canteen or mess', who: ['seed-c', 'Karthik N'], age: 20, st: 0, votes: 15 }),
  makeReport(1005, { org: 'o1', cat: 'garbage', title: 'Garbage bags piled up near the stairwell', desc: 'Bags have been left near the stairs for days and the smell is spreading to the first floor rooms.', floor: 1, area: 'Lift or stairs', who: ['seed-d', 'Nikhil R'], age: 70, st: 3, votes: 5, notes: ['', 'Assigned to housekeeping.', 'Collection started.', 'Area cleared and bins replaced.'] }),
  makeReport(1006, { org: 'o1', cat: 'furniture', title: 'Cupboard lock is broken', desc: 'The lock on the cupboard does not work, so belongings cannot be secured.', floor: 2, room: '207', who: ['seed-b', 'Vikram P'], age: 40, st: 1, notes: ['', 'Carpenter requested.'] }),
  makeReport(1007, { org: 'o1', cat: 'plumbing', title: 'Tap leaking in the room', desc: 'The wash basin tap drips constantly and wastes water.', floor: 4, room: '403', who: ['seed-c', 'Karthik N'], age: 120, st: 4, assignee: 'Plumbing team', notes: ['', 'Assigned to the plumber.', 'Washer being replaced.', 'Tap repaired.', 'Confirmed fixed by reporter.'] }),
  makeReport(1008, { org: 'o1', cat: 'electrical', title: 'Bulb flickering over the study desk', desc: 'The bulb above the desk flickers and sometimes goes off completely.', floor: 3, room: '304', who: ['student@urbix.demo', 'Arjun Kumar'], age: 72, st: 3, assignee: 'Suresh (electrician)', notes: ['', 'Assigned to Suresh (electrician).', 'Bulb and holder being replaced.', 'Bulb and holder replaced.'] }),
  makeReport(1009, { org: 'o2', cat: 'ac', title: 'Ward AC not cooling', desc: 'The AC in the ward is running but not cooling. Patients are uncomfortable.', floor: 2, room: '205', urgent: true, who: ['seed-n', 'Nurse Priya'], age: 30, st: 2, assignee: 'Maintenance team', notes: ['', 'Assigned to the maintenance team.', 'Gas refill scheduled.'] }),
  makeReport(1012, { org: 'o3', cat: 'wifi', title: 'Wifi down in the computer lab', desc: 'The lab network has been unreachable since morning, so practical sessions cannot run.', floor: 2, room: '204', who: ['seed-l', 'Prof. Lakshmi'], age: 6, st: 1, notes: ['', 'Assigned to the IT team.'] }),
  makeReport(1017, { org: 'o4', cat: 'plumbing', title: 'Water leaking from the ceiling', desc: 'Water is dripping from the ceiling of the bathroom. It seems to come from the flat above.', floor: 3, room: '302', who: ['flat@urbix.demo', 'Kavya Nair'], age: 20, st: 1, assignee: 'Plumber Mohan', notes: ['', 'Assigned to Plumber Mohan.'] }),
  makeReport(1018, { org: 'o5', cat: 'ac', title: 'AC blowing warm air in cabin', desc: 'The air conditioner in cabin 203 has been blowing warm air since morning and the team cannot work comfortably.', floor: 2, room: '203', who: ['employee@urbix.demo', 'Rohan Desai'], age: 12, st: 1, assignee: 'HVAC team', notes: ['', 'Assigned to the HVAC team.'] })
];

module.exports = { initialOrgs, initialUsers, initialReports };