// Builds the MailMend dataset: pairs of (rough email draft -> clear, professional rewrite).
// Run: node make_dataset.js   -> writes emails_train.csv, emails_test.csv, emails_all.csv
const fs = require("fs");
const path = require("path");

// Seeded RNG so the dataset is reproducible
let seed = 42;
function rand() {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
}
const pick = (arr) => arr[Math.floor(rand() * arr.length)];

const SLOTS = {
  name: ["Priya", "Rahul", "Ananya", "Vikram", "Sneha", "Arjun", "Meera", "Karan", "Neha", "Rohan", "Sara", "David", "Aisha", "Imran", "Kavya", "John"],
  me: ["Tahir", "Aman", "Riya", "Sahil", "Pooja", "Nikhil", "Zoya", "Dev"],
  day: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "tomorrow", "next Monday"],
  time: ["10 AM", "11:30 AM", "2 PM", "3 PM", "4:30 PM", "5 PM"],
  project: ["the website redesign", "the mobile app launch", "the Q4 report", "the client dashboard", "the payment integration", "the onboarding flow", "the marketing campaign", "the data migration"],
  company: ["Acme Corp", "BrightPath", "Nova Retail", "GreenLeaf Foods", "Skyline Logistics", "Pixel Studio"],
  item: ["laptop", "invoice", "contract", "design files", "test report", "access card", "presentation"],
  amount: ["Rs 25,000", "Rs 48,500", "$1,200", "$3,750", "Rs 1,20,000"],
  n: ["2", "3", "5", "7", "10"],
  product: ["order", "laptop", "headphones", "office chair", "phone", "printer"],
};

function fill(text, vals) {
  return text.replace(/\{(\w+)\}/g, (_, k) => vals[k]).replace(/\b([Tt])he the\b/g, "$1he");
}

// Each scenario: several rough drafts (how people actually type) and one clear rewrite.
const SCENARIOS = [
  {
    category: "leave_request",
    drafts: [
      "hi {name} i wont come {day} some personal work is there. pls manage",
      "{name} sir/mam i need leave {day}. family function. will finish pending work later ok",
      "not coming {day}, urgent work at home. sorry for late info",
    ],
    rewrite: "Hi {name},\n\nI would like to request leave on {day} due to a personal commitment. I will make sure my pending tasks are covered before then and will catch up on anything urgent when I return.\n\nPlease let me know if this works.\n\nBest regards,\n{me}",
  },
  {
    category: "deadline_extension",
    drafts: [
      "{name} {project} will not be done by {day}. need {n} more days. lots of bugs",
      "hey the {project} thing is delayed. can we push deadline? {n} days maybe",
      "sorry {name} we are late on {project}, give us {n} days more pls",
    ],
    rewrite: "Hi {name},\n\nI wanted to give you an early update on {project}. We have found a few issues during testing that need to be fixed properly, so we will need {n} more days to deliver it.\n\nI will share a revised timeline and daily progress updates. Please let me know if this extension works for you.\n\nBest regards,\n{me}",
  },
  {
    category: "meeting_request",
    drafts: [
      "{name} can we meet {day} {time}? want to discuss {project}",
      "lets do a call {day} at {time} regarding {project}. ok?",
      "need 30 min with you abt {project}. {day} {time} fine??",
    ],
    rewrite: "Hi {name},\n\nCould we schedule a 30-minute meeting on {day} at {time} to discuss {project}? I would like to review the current status and agree on next steps.\n\nIf that time does not suit you, please suggest another slot.\n\nThanks,\n{me}",
  },
  {
    category: "follow_up",
    drafts: [
      "{name} any update?? sent mail last week no reply",
      "hello following up again on {project}. pls reply asap",
      "reminder!!! still waiting for ur response on {project}",
    ],
    rewrite: "Hi {name},\n\nI am following up on my earlier email about {project}. Could you share an update when you have a moment? Your input will help us plan the next steps.\n\nThank you,\n{me}",
  },
  {
    category: "payment_reminder",
    drafts: [
      "{name} payment of {amount} still pending. pls clear it",
      "hi invoice of {amount} not paid yet. when u will pay",
      "{company} has not paid {amount}. its been {n} weeks. do something",
    ],
    rewrite: "Hi {name},\n\nThis is a friendly reminder that the payment of {amount} is still pending. Could you please confirm when we can expect it to be processed?\n\nIf it has already been paid, kindly share the transaction details so we can update our records.\n\nBest regards,\n{me}",
  },
  {
    category: "apology",
    drafts: [
      "sorry {name} my mistake, sent wrong {item}. will fix",
      "oops sent the wrong {item} yesterday. sorry. correct one coming",
      "my bad abt the {item} issue. wont happen again",
    ],
    rewrite: "Hi {name},\n\nI apologise for sending the wrong {item} yesterday. That was my mistake. I have attached the correct version and added an extra check to make sure this does not happen again.\n\nThank you for your patience.\n\nBest regards,\n{me}",
  },
  {
    category: "status_update",
    drafts: [
      "update: {project} 70% done. testing going on. some issues",
      "{name} fyi {project} almost done, few things left, will finish by {day}",
      "{project} status - backend done, frontend pending, ETA {day}",
    ],
    rewrite: "Hi {name},\n\nHere is a quick update on {project}:\n\n- Most of the work is complete and testing is in progress.\n- A few open issues are being fixed.\n- We expect to finish by {day}.\n\nI will let you know right away if anything changes.\n\nBest regards,\n{me}",
  },
  {
    category: "request_info",
    drafts: [
      "{name} send me the {item} asap need it",
      "pls share {item} for {project}. urgent",
      "where is the {item}?? need today",
    ],
    rewrite: "Hi {name},\n\nCould you please share the {item} for {project}? I need it to complete the next step, so receiving it by end of day would be a great help.\n\nThanks in advance,\n{me}",
  },
  {
    category: "decline",
    drafts: [
      "{name} cant take this {project} now, too much work",
      "no bandwidth for {project}. ask someone else",
      "sorry not possible for me {day}. busy",
    ],
    rewrite: "Hi {name},\n\nThank you for thinking of me for {project}. Unfortunately, I am fully committed to my current tasks and would not be able to give it the attention it needs right now.\n\nI would be happy to help in a smaller way or to take it on once my current work is finished.\n\nBest regards,\n{me}",
  },
  {
    category: "thank_you",
    drafts: [
      "thanks {name} for help on {project}",
      "thx for yesterday, it was helpful",
      "{name} great job on {project} thanks man",
    ],
    rewrite: "Hi {name},\n\nThank you for your help with {project}. Your support made a real difference, and I really appreciate the time you put in.\n\nBest regards,\n{me}",
  },
  {
    category: "complaint",
    drafts: [
      "{company} your service is very bad. {product} not delivered since {n} days",
      "very disappointed. ordered {product} {n} days back still nothing. fix this",
      "worst support ever. no one replies abt my {product}",
    ],
    rewrite: "Hello {company} Support Team,\n\nI am writing about my {product}, which has not been delivered even though it has been {n} days since I placed the order. I have not yet received an update on its status.\n\nCould you please check this and let me know when I can expect delivery?\n\nThank you,\n{me}",
  },
  {
    category: "job_application",
    drafts: [
      "hi i want job in {company}. resume attached. pls check",
      "{name} sir any opening in ur company? i am fresher",
      "applying for developer role. have {n} yrs exp. cv attached",
    ],
    rewrite: "Dear {name},\n\nI am writing to apply for a developer position at {company}. I have attached my resume for your review, which outlines my skills and experience.\n\nI would welcome the opportunity to discuss how I can contribute to your team. Thank you for your time and consideration.\n\nKind regards,\n{me}",
  },
  {
    category: "reschedule",
    drafts: [
      "{name} cant make it to meeting {day}. can we shift",
      "meeting at {time} not possible for me. change pls",
      "something came up, lets move our call to some other day",
    ],
    rewrite: "Hi {name},\n\nI am sorry, but I will not be able to attend our meeting on {day} at {time}. Could we reschedule to another time that works for you?\n\nI apologise for the inconvenience.\n\nBest regards,\n{me}",
  },
  {
    category: "introduction",
    drafts: [
      "{name} meet {me}, he works on {project}. talk to him",
      "connecting u both. discuss {project} directly",
      "adding {me} here. he will help u with {project}",
    ],
    rewrite: "Hi {name},\n\nI would like to introduce you to {me}, who is working on {project}. I think a quick conversation between you two would be useful, so I will let you take it from here.\n\nBest regards",
  },
  {
    category: "issue_report",
    drafts: [
      "{name} the {project} is broken. users cant login. fix asap",
      "site down!!! check now",
      "getting error in {project} since morning. pls look",
    ],
    rewrite: "Hi {name},\n\nWe are seeing an issue in {project}: users have been unable to log in since this morning. This is affecting customers, so could you please look into it as a priority?\n\nI am happy to share logs or screenshots if needed.\n\nThanks,\n{me}",
  },
];

const rows = [];
const seen = new Set();
for (const sc of SCENARIOS) {
  for (let i = 0; i < 60; i++) {
    const vals = {};
    for (const k of Object.keys(SLOTS)) vals[k] = pick(SLOTS[k]);
    const draft = fill(pick(sc.drafts), vals);
    const rewrite = fill(sc.rewrite, vals);
    const key = draft + "||" + rewrite;
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push({ category: sc.category, draft, rewrite });
  }
}

// Shuffle, then hold out 10% for testing
for (let i = rows.length - 1; i > 0; i--) {
  const j = Math.floor(rand() * (i + 1));
  [rows[i], rows[j]] = [rows[j], rows[i]];
}
rows.forEach((r, i) => (r.id = i + 1));
const nTest = Math.round(rows.length * 0.1);

const esc = (s) => '"' + String(s).replace(/"/g, '""') + '"';
function toCsv(list) {
  const lines = ["id,category,draft,rewrite"];
  for (const r of list) lines.push([r.id, r.category, esc(r.draft), esc(r.rewrite)].join(","));
  return lines.join("\n") + "\n";
}

const out = __dirname;
fs.writeFileSync(path.join(out, "emails_all.csv"), toCsv(rows));
fs.writeFileSync(path.join(out, "emails_test.csv"), toCsv(rows.slice(0, nTest)));
fs.writeFileSync(path.join(out, "emails_train.csv"), toCsv(rows.slice(nTest)));
console.log(`total=${rows.length} train=${rows.length - nTest} test=${nTest} categories=${SCENARIOS.length}`);
