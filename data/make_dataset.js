// Builds the MailMend dataset: pairs of (rough email draft -> clear, professional rewrite).
// Run: node make_dataset.js   -> writes emails_train.csv, emails_test.csv, emails_all.csv
//
// Rules the data follows, so the model learns them:
// - The rewrite only contains facts that are in the draft (names, dates, amounts, reasons).
//   No recipient name in the draft -> "Hi,". The sender is always signed as "[Your Name]".
// - English and Hinglish drafts both map to an English rewrite.
// - One phrasing per situation (marked test: true) is never used for training, so the
//   test score measures phrasings the model has not seen.
const fs = require("fs");
const path = require("path");

// Seeded RNG so the dataset is reproducible
let seed = 7;
function rand() {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
}
const pick = (arr) => arr[Math.floor(rand() * arr.length)];

const SLOTS = {
  name: ["Priya", "Rahul", "Ananya", "Vikram", "Sneha", "Arjun", "Meera", "Karan", "Neha", "Rohan", "Sara", "David", "Aisha", "Imran", "Kavya", "John"],
  day: ["tomorrow", "on Monday", "on Tuesday", "on Wednesday", "on Thursday", "on Friday", "next Monday"],
  time: ["10 AM", "11:30 AM", "2 PM", "3 PM", "4:30 PM", "5 PM"],
  project: ["the website redesign", "the mobile app launch", "the Q4 report", "the client dashboard", "the payment integration", "the onboarding flow", "the marketing campaign", "the data migration"],
  company: ["Acme Corp", "BrightPath", "Nova Retail", "GreenLeaf Foods", "Skyline Logistics", "Pixel Studio"],
  item: ["invoice", "contract", "design files", "test report", "presentation", "sales figures"],
  product: ["order", "laptop", "headphones", "office chair", "phone", "printer"],
  amount: ["Rs 25,000", "Rs 48,500", "$1,200", "$3,750", "Rs 1,20,000"],
  n: ["2", "3", "5", "7", "10"],
  reason: ["fever", "a family function", "a doctor's appointment", "a personal emergency", "my sister's wedding"],
};

function fill(text, vals) {
  return text.replace(/\{(\w+)\}/g, (_, k) => vals[k]).replace(/\b([Tt])he the\b/g, "$1he");
}

// Each variant pairs one way of writing the draft with a rewrite that uses exactly the
// same slots. The greeting is added automatically from whether the draft names someone.
const SCENARIOS = [
  {
    category: "leave_request",
    sign: "Best regards",
    variants: [
      { d: "hi {name} i wont come {day}, {reason}. pls manage", r: "I would like to request leave {day} due to {reason}. I will make sure my pending work is covered and will catch up on anything urgent when I return.\n\nPlease let me know if this is okay." },
      { d: "need leave {day}. {reason}. will finish pending work later", r: "I would like to request leave {day} due to {reason}. I will complete my pending work as soon as I am back.\n\nPlease let me know if this is okay." },
      { d: "{name} sir/mam {reason} hai, {day} nahi aa paunga. sorry", r: "Due to {reason}, I will not be able to come to work {day}. I apologise for the short notice and will make sure nothing urgent is left pending.\n\nPlease let me know if this is okay." },
      { d: "not coming {day} bcoz of {reason}, sorry for late info", r: "Due to {reason}, I will not be able to come in {day}. I apologise for the late notice and will make sure my pending work is covered.\n\nPlease let me know if this is okay.", test: true },
    ],
  },
  {
    category: "deadline_extension",
    sign: "Best regards",
    variants: [
      { d: "{name} {project} will not be done by {day}. need {n} more days", r: "{project_cap} will not be ready by {day}. We need {n} more days to finish it properly.\n\nI will share daily progress updates. Please let me know if this extension works for you." },
      { d: "hey {project} is delayed, can we push deadline by {n} days", r: "{project_cap} is running behind schedule. Could we extend the deadline by {n} days?\n\nI will keep you updated on progress. Please let me know if this works for you." },
      { d: "{project} late ho gaya hai, {n} din aur chahiye", r: "{project_cap} has been delayed, and we need {n} more days to complete it.\n\nI will keep you updated on progress. Please let me know if this works for you." },
      { d: "sorry {name} we are late on {project}, give us {n} days more pls", r: "I am sorry, but we are behind schedule on {project}. Could you give us {n} more days to complete it?\n\nI will keep you updated on progress. Please let me know if this works for you.", test: true },
    ],
  },
  {
    category: "meeting_request",
    sign: "Thanks",
    variants: [
      { d: "{name} can we meet {day} {time}? want to discuss {project}", r: "Could we meet {day} at {time} to discuss {project}?\n\nIf that time does not suit you, please suggest another slot." },
      { d: "lets do a call {day} at {time} regarding {project}. ok?", r: "Could we have a call {day} at {time} regarding {project}?\n\nIf that time does not work for you, please suggest another slot." },
      { d: "{name} {day} {time} pe {project} ke baare mein call kar sakte hai?", r: "Could we have a call {day} at {time} to discuss {project}?\n\nIf that time does not suit you, please suggest another slot." },
      { d: "need 30 min with you abt {project}. {day} {time} fine??", r: "Could I have 30 minutes of your time {day} at {time} to discuss {project}?\n\nIf that does not suit you, please suggest another slot.", test: true },
    ],
  },
  {
    category: "follow_up",
    sign: "Thank you",
    variants: [
      { d: "{name} any update on {project}?? no reply since last week", r: "I am following up on my email from last week about {project}. Could you share an update when you have a moment?" },
      { d: "hello following up again on {project}. pls reply asap", r: "I am following up again on {project}. Could you please reply when you get a chance? Your response will help us plan the next steps." },
      { d: "{project} ka kya hua? reply nahi aaya abhi tak", r: "I am following up on {project}, as I have not received a reply yet. Could you share an update when you have a moment?" },
      { d: "reminder!!! still waiting for ur response on {project}", r: "This is a gentle reminder that I am still waiting for your response on {project}. Could you share an update when you have a moment?", test: true },
    ],
  },
  {
    category: "payment_reminder",
    sign: "Best regards",
    variants: [
      { d: "{name} payment of {amount} still pending. pls clear it", r: "This is a friendly reminder that the payment of {amount} is still pending. Could you please confirm when it will be processed?\n\nIf it has already been paid, kindly share the transaction details." },
      { d: "{company} has not paid {amount} for {n} weeks. pls check", r: "The payment of {amount} from {company} has been pending for {n} weeks. Could you please look into this and confirm when it will be processed?" },
      { d: "{name} {amount} ka payment abhi tak nahi aaya", r: "I wanted to let you know that the payment of {amount} has not been received yet. Could you please confirm when it will be processed?" },
      { d: "hi invoice of {amount} not paid yet. when u will pay", r: "This is a reminder that the invoice for {amount} has not been paid yet. Could you please let me know when we can expect the payment?", test: true },
    ],
  },
  {
    category: "payment_delay",
    sign: "Best regards",
    variants: [
      { d: "{name} sorry payment of {amount} will be late by {n} days", r: "I am sorry to inform you that the payment of {amount} will be delayed by {n} days. I will make sure it is completed within that time.\n\nThank you for your understanding." },
      { d: "sorry sir payment late hoga {n} din", r: "I am sorry, but the payment will be delayed by {n} days. I will make sure it is completed within that time.\n\nThank you for your understanding." },
      { d: "cant pay {amount} today, will pay in {n} days", r: "I will not be able to pay {amount} today. I will complete the payment within {n} days.\n\nThank you for your understanding." },
      { d: "{name} {amount} {n} din baad bhej dunga, abhi thoda issue hai", r: "Due to a temporary issue, I will send the payment of {amount} in {n} days. I apologise for the delay.\n\nThank you for your understanding.", test: true },
    ],
  },
  {
    category: "apology",
    sign: "Best regards",
    variants: [
      { d: "sorry {name} my mistake, sent wrong {item}. will fix", r: "I apologise for sending the wrong {item}. That was my mistake, and I will send the correct version shortly.\n\nThank you for your patience." },
      { d: "oops sent the wrong {item} yesterday. sorry. correct one coming", r: "I apologise for sending the wrong {item} yesterday. I will send the correct one shortly.\n\nThank you for your patience." },
      { d: "galti se galat {item} bhej diya, sorry", r: "I apologise, I sent the wrong {item} by mistake. I will send the correct one shortly.\n\nThank you for your patience." },
      { d: "my bad abt the {item} issue {name}. wont happen again", r: "I apologise for the issue with the {item}. I will make sure it does not happen again.\n\nThank you for your patience.", test: true },
    ],
  },
  {
    category: "status_update",
    sign: "Best regards",
    variants: [
      { d: "{name} fyi {project} almost done, few things left, will finish {day}", r: "Here is a quick update: {project} is almost complete, with a few items remaining. We expect to finish {day}.\n\nI will let you know if anything changes." },
      { d: "{project} status - backend done, frontend pending, ETA {day}", r: "Here is the current status of {project}:\n\n- Backend: complete\n- Frontend: in progress\n- Expected completion: {day}\n\nI will let you know if anything changes." },
      { d: "{project} ka kaam {day} tak ho jayega, testing chal rahi hai", r: "Testing is in progress on {project}, and we expect to complete it {day}.\n\nI will let you know if anything changes." },
      { d: "update: {project} testing going on, some bugs, done by {day}", r: "Here is an update on {project}: testing is in progress and we are fixing a few bugs. We expect to finish {day}.\n\nI will let you know if anything changes.", test: true },
    ],
  },
  {
    category: "request_info",
    sign: "Thanks in advance",
    variants: [
      { d: "{name} send me the {item} asap need it", r: "Could you please send me the {item} as soon as possible? I need it to move forward." },
      { d: "pls share {item} for {project}. urgent", r: "Could you please share the {item} for {project}? It is urgent, so an early reply would be a great help." },
      { d: "{item} bhej do jaldi, aaj chahiye", r: "Could you please send the {item}? I need it today, so an early reply would be a great help." },
      { d: "where is the {item}?? need today", r: "Could you please share the {item}? I need it today, so receiving it soon would be a great help.", test: true },
    ],
  },
  {
    category: "decline",
    sign: "Best regards",
    variants: [
      { d: "{name} cant take {project} now, too much work", r: "Thank you for thinking of me for {project}. Unfortunately, I have too much on my plate right now to take it on.\n\nI would be happy to help once my current work is finished." },
      { d: "no bandwidth for {project}. ask someone else", r: "Unfortunately, I do not have the bandwidth to take on {project} at the moment. It may be better to check with someone else on the team.\n\nI hope you understand." },
      { d: "{project} abhi nahi ho payega mujhse, bahut kaam hai", r: "Unfortunately, I will not be able to take on {project} right now, as I already have a lot of work.\n\nI would be happy to help once my current work is finished." },
      { d: "sorry not possible for me {day}. busy", r: "Unfortunately, I will not be available {day}, as I am already committed elsewhere.\n\nI hope you understand.", test: true },
    ],
  },
  {
    category: "thank_you",
    sign: "Best regards",
    variants: [
      { d: "thanks {name} for help on {project}", r: "Thank you for your help with {project}. I really appreciate the time and effort you put in." },
      { d: "thx for help on {project}, it was v helpful", r: "Thank you for your help with {project}. It was very helpful, and I really appreciate it." },
      { d: "{name} {project} mein help ke liye thanks", r: "Thank you for your help with {project}. I really appreciate your support." },
      { d: "{name} great job on {project} thanks man", r: "Great job on {project}, and thank you for all your work on it. I really appreciate it.", test: true },
    ],
  },
  {
    category: "complaint",
    sign: "Thank you",
    variants: [
      { d: "{company} your service is very bad. {product} not delivered since {n} days", r: "My {product} has not been delivered, even though it has been {n} days. Could you please check the status and let me know when I can expect delivery?" },
      { d: "very disappointed. ordered {product} {n} days back still nothing. fix this", r: "I ordered a {product} {n} days ago and have not received it yet. Could you please look into this and let me know when it will be delivered?" },
      { d: "{product} {n} din se nahi aaya, koi reply bhi nahi", r: "My {product} has not arrived in {n} days, and I have not received any response. Could you please check the status and update me?" },
      { d: "worst support ever. no one replies abt my {product}", r: "I have not received any reply about my {product}. Could you please look into this and update me on its status?", test: true },
    ],
  },
  {
    category: "reschedule",
    sign: "Best regards",
    variants: [
      { d: "{name} cant make it to meeting {day}. can we shift", r: "I will not be able to attend our meeting {day}. Could we move it to another time that works for you?\n\nI apologise for the inconvenience." },
      { d: "meeting at {time} not possible for me. change pls", r: "I will not be able to make the meeting at {time}. Could we reschedule to another time?\n\nI apologise for the inconvenience." },
      { d: "{time} wali meeting shift kar sakte hai? kuch kaam aa gaya", r: "Something has come up, so I will not be able to attend the {time} meeting. Could we move it to another time?\n\nI apologise for the inconvenience." },
      { d: "something came up, lets move our call {day} to some other day", r: "Something has come up, so I will not be able to join our call {day}. Could we move it to another day?\n\nI apologise for the inconvenience.", test: true },
    ],
  },
  {
    category: "issue_report",
    sign: "Thanks",
    variants: [
      { d: "{name} {project} is broken. users cant login. fix asap", r: "Users are unable to log in to {project}. Could you please look into this as a priority?\n\nI can share logs or screenshots if needed." },
      { d: "getting error in {project} since morning. pls look", r: "We have been seeing an error in {project} since this morning. Could you please take a look?\n\nI can share logs or screenshots if needed." },
      { d: "{project} mein subah se error aa raha hai, check karo", r: "We have been getting an error in {project} since this morning. Could you please check it?\n\nI can share logs or screenshots if needed." },
      { d: "{name} {project} down!!! check now", r: "{project_cap} is down. Could you please check it right away?\n\nI can share logs or screenshots if needed.", test: true },
    ],
  },
];

function greeting(draft, vals, category) {
  if (category === "complaint") return draft.includes("{company}") ? `Hello ${vals.company} Support Team,` : "Hello Support Team,";
  return draft.includes("{name}") ? `Hi ${vals.name},` : "Hi,";
}

const train = [];
const test = [];
const seen = new Set();
for (const sc of SCENARIOS) {
  for (const v of sc.variants) {
    for (let i = 0; i < (v.test ? 8 : 20); i++) {
      const vals = {};
      for (const k of Object.keys(SLOTS)) vals[k] = pick(SLOTS[k]);
      vals.project_cap = vals.project[0].toUpperCase() + vals.project.slice(1);
      const draft = fill(v.d, vals);
      const rewrite = `${greeting(v.d, vals, sc.category)}\n\n${fill(v.r, vals)}\n\n${sc.sign},\n[Your Name]`;
      if (seen.has(draft)) continue;
      seen.add(draft);
      (v.test ? test : train).push({ category: sc.category, draft, rewrite });
    }
  }
}

function shuffle(rows) {
  for (let i = rows.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [rows[i], rows[j]] = [rows[j], rows[i]];
  }
}
shuffle(train);
shuffle(test);
[...train, ...test].forEach((r, i) => (r.id = i + 1));

const esc = (s) => '"' + String(s).replace(/"/g, '""') + '"';
function toCsv(list) {
  const lines = ["id,category,draft,rewrite"];
  for (const r of list) lines.push([r.id, r.category, esc(r.draft), esc(r.rewrite)].join(","));
  return lines.join("\n") + "\n";
}

const out = __dirname;
fs.writeFileSync(path.join(out, "emails_all.csv"), toCsv([...train, ...test]));
fs.writeFileSync(path.join(out, "emails_train.csv"), toCsv(train));
fs.writeFileSync(path.join(out, "emails_test.csv"), toCsv(test));
console.log(`total=${train.length + test.length} train=${train.length} test=${test.length} categories=${SCENARIOS.length}`);
