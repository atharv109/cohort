// All visible copy for the landing page and 404, in one place.
// Assumptions (illustrative, labeled as samples on the page): the protocol excerpt, the numbers in the
// sample alert (58 and 70 percent), the sample deviation log rows and the simulated hero data.
// No customers, logos, awards or usage metrics are claimed anywhere.

export const site = {
  name: "Cohort",
  url: process.env.APP_BASE_URL ?? "http://localhost:3000",
  title: "Live checks for wearable and phone sensor studies",
  description:
    "Cohort reads your study protocol, turns each assumption into a live check on band and phone data, and alerts you the moment one breaks.",
};

export const nav = {
  signIn: "Sign in",
  cta: "Open dashboard",
  skipSecondary: "See the checks",
};

export const hero = {
  lines: ["Your study rests", "on assumptions.", "Cohort checks them", "every five seconds."],
  sub: "Upload your protocol. Cohort proposes the assumptions behind it, you approve them, and each one becomes a live check on your participants’ bands and phones.",
  chartLabel: "Strip chart of a simulated study: three assumptions, and the third one breaks",
  caption: "Simulated study, checked every 5 seconds",
  lanes: [
    { id: "A1", name: "Wear at least 10 h a day", what: "Band skin contact" },
    { id: "A2", name: "Groups within 20 points", what: "Gap between groups" },
    { id: "A3", name: "Enough people finish", what: "Group B completion" },
  ],
  states: { ok: "Holding", broken: "Broken" },
  slipLabel: "Alert",
  slip: {
    head: "Assumption 3 broken, since 14:02",
    body: "Group B is dropping out faster than the protocol allows, which puts the comparison between the groups at risk.",
  },
  idle: "All three assumptions are holding.",
};

export const protocol = {
  label: "Read the protocol",
  heading: "It reads your protocol and lists what you are counting on.",
  intro:
    "Cohort uses Gemini to read the PDF and propose about ten assumptions. You approve the ones that matter, and each approved assumption becomes a live check.",
  docLabel: "Sample protocol, page 4",
  // Assumption sentences are marked; the rest is plain protocol text.
  parts: [
    { text: "Adults aged 18 to 35 are recruited from two campus sites and assigned at random to Group A or Group B. " },
    { n: 1, text: "Each participant wears the band at least 10 hours a day. " },
    { text: "Sessions are logged on the participant’s own phone. " },
    { n: 2, text: "Group A and Group B stay within 20 points of each other on completed sessions. " },
    { n: 3, text: "At least 70 percent of enrolled participants finish all 14 days. " },
    { text: "Analysis 2 compares recovery heart rate between the groups at day 14. " },
    { n: 4, text: "Participants carry the phone while awake. " },
    { n: 5, text: "Heart rate is read only while the band touches skin." },
  ],
  listLabel: "Approved checks",
  list: [
    { id: "A1", name: "Wear at least 10 h a day" },
    { id: "A2", name: "Groups within 20 points" },
    { id: "A3", name: "Enough people finish" },
    { id: "A4", name: "Phone moves while awake" },
    { id: "A5", name: "Band reads skin contact" },
  ],
  approved: "Approved",
  pending: "About five more are waiting for your review.",
  pendingState: "Waiting",
};

export type Strip = {
  title: string;
  text: string;
  failure: string;
};

export const streams = {
  label: "Watch the streams",
  heading: "Each check watches a live stream and fires the moment it fails.",
  intro:
    "Participants join by QR code and meet a consent screen first. Their phones stream motion summaries. A wristband with an ESP32 and a heart sensor streams skin contact. Group balance, dropout projection and test validity are checked across the whole study.",
  failureLabel: "Demo failure",
  strips: [
    {
      title: "Band skin contact",
      text: "The band reports skin contact as it happens. When one comes off, non-wear fires within seconds.",
      failure: "Band comes off",
    },
    {
      title: "Phone motion",
      text: "A phone that lies still is not on a person. Motion under 0.006 g for 60 seconds fires non-wear.",
      failure: "Phone left on a table",
    },
    {
      title: "Group balance",
      text: "Groups are compared across the whole study. A gap wider than 20 points breaks the balance assumption.",
      failure: "Dropout in Group B",
    },
  ] satisfies Strip[],
  notes: {
    band: { lost: "Contact lost", fires: "Non-wear fires", level: "Contact" },
    phone: { limit: "0.006 g", span: "60 s under the line", fires: "Non-wear fires" },
    group: { a: "Group A", b: "Group B", gap: "20 points", fires: "Balance breaks" },
  },
};

export const alert = {
  label: "Know what it threatens",
  heading: "An alert says what broke, what it puts at risk, and the usual fix.",
  intro: "Every alert is three sentences in the same order, so you can read one between sessions and know what to do.",
  slipLabel: "Alert",
  slipTitle: "Assumption 3, Enough people finish",
  slipSince: "since 14:02",
  rows: [
    {
      k: "What broke",
      v: "Group B has finished 58 percent of sessions since 14:02, below the 70 percent the protocol assumes.",
    },
    {
      k: "What it threatens",
      v: "Planned analysis 2, the recovery heart rate comparison between groups, loses power if Group B keeps dropping out.",
    },
    {
      k: "Usual fix",
      v: "Contact the Group B participants who stopped, and extend recruitment for that group.",
    },
  ],
  note: "Sample alert",
};

export const exportSec = {
  label: "Export",
  heading: "Export the clean dataset and a log of every deviation.",
  facts: [
    { title: "The clean dataset", text: "The readings from your study, exported as one dataset you can analyze." },
    {
      title: "The deviation log",
      text: "Every assumption that broke, when it broke and what happened, written down as it occurred. Your methods section can cite it.",
    },
  ],
  logCaption: "Deviation log, sample",
  logHead: ["Time", "Check", "What happened", "Status"],
  log: [
    { time: "14:02", id: "A3", what: "Group B completion fell below the share the protocol assumes.", open: true },
    { time: "11:40", id: "A1", what: "Band off for 38 minutes on participant 07.", open: false },
    { time: "09:15", id: "A4", what: "Phone still for 60 seconds on participant 12.", open: false },
  ],
  status: { open: "Open", resolved: "Resolved" },
  ctaHeading: "Start with the protocol you already have.",
  ctaText: "Open the dashboard, upload the PDF and approve the assumptions that matter to you.",
};

export const footer = {
  nav: [
    { label: "Read the protocol", href: "#protocol" },
    { label: "Watch the streams", href: "#streams" },
    { label: "Know what it threatens", href: "#alert" },
    { label: "Export", href: "#export" },
  ],
  ethicsTitle: "Participants",
  ethics:
    "No names are stored. A consent screen comes first. Participants see only their own data and can withdraw at any time. Heart rate from the band is not medical-grade.",
  colophonTitle: "Colophon",
  colophon:
    "Set in Familjen Grotesk and Martian Mono. Built on Tiger Data (TimescaleDB), Auth0, Gemini and Vultr.",
};

export const notFound = {
  code: "404",
  heading: "No trace here.",
  text: "The pen left the paper before this page. The recording starts again at the front.",
  back: "Back to Cohort",
  label: "A strip chart whose trace runs flat, then lifts off the paper",
};
