import { brand, html, set } from '../lib.js';

const header = html`<header class="site-head">
  <a href="#/">${brand}</a>
  <nav aria-label="Account"><a class="btn quiet" href="#/login">Sign in</a><a class="btn" href="#/signup">Sign up</a></nav>
</header>`;
const footer = html`<footer class="site-foot"><span>StudyMentor</span><span>One student. One AI mentor. One task at a time.</span><a href="#/privacy">Privacy</a></footer>`;

const STEPS = [
  ['Share your marks', 'Upload a marksheet or type your marks. You check them before anything is saved.'],
  ['Talk to your mentor', 'Answer a few friendly questions, one at a time, about what makes studying hard.'],
  ['Add your syllabus', 'See which topics deserve attention first and why.'],
  ['Study one task', 'Learn, practise and take a short check. Your next task depends on how it went.'],
];
const FEATURES = [
  ['Marksheet analysis', 'Strong and weak subjects, and changes between exams, calculated from your real marks.'],
  ['Important topics', 'Priorities based on your syllabus, your marks and any past papers you upload. No promises about what will be in the exam.'],
  ['A timetable that adjusts', 'Planned around school, sleep and your preferred time. Missed tasks move forward.'],
  ['Reminders', 'Browser notifications when a study session is due, on supported devices.'],
  ['AI tutor', 'Ask anything about your studies and get an explanation suited to your class.'],
  ['Weekly report', 'What you studied, what needs another look and what comes next.'],
];

export function landing(el) {
  set(el, html`${header}
  <main id="main">
    <section class="hero wrap">
      <div>
        <h1>Better marks, one clear task at a time.</h1>
        <p>StudyMentor learns where you find things hard, plans your revision, and shows you only the next thing to do.</p>
        <div class="row"><a class="btn big" href="#/signup">Create your account</a><a class="btn big quiet" href="#/login">Sign in</a></div>
      </div>
      <div class="deck" aria-label="Example of a daily task">
        <article class="mission">
          <p class="mission-meta"><span class="chip">Example task</span><span>30 min</span></p>
          <h2>Linear Equations</h2>
          <p class="mission-subject">Mathematics</p>
          <ul class="checks"><li>Understand the basic concept</li><li>Study two solved examples</li><li>Solve five practice questions</li></ul>
          <a class="btn big block" href="#/signup">Start studying</a>
        </article>
      </div>
    </section>
    <section class="band"><div class="wrap">
      <h2>How it works</h2>
      <ol class="steps">${STEPS.map(([t, d]) => html`<li><h3>${t}</h3><p>${d}</p></li>`)}</ol>
    </div></section>
    <section class="wrap section">
      <h2>What your mentor does</h2>
      <dl class="features">${FEATURES.map(([t, d]) => html`<div><dt>${t}</dt><dd>${d}</dd></div>`)}</dl>
    </section>
    <section class="wrap section closing">
      <h2>Start with one task today</h2>
      <a class="btn big" href="#/signup">Sign up</a>
    </section>
  </main>${footer}`);
}

export function privacy(el) {
  set(el, html`${header}<main id="main" class="wrap section prose">
    <h1>Privacy</h1>
    <h2>What is stored</h2><p>Your name, email, study profile, saved marks, interview answers, topics, tasks, quiz results, tutor messages and reminder settings. Passwords are stored only as secure hashes.</p>
    <h2>Uploaded files</h2><p>Marksheets, syllabi and papers are sent to the AI provider (Anthropic) to be read. StudyMentor does not save the files themselves. Cover your roll number, address and photo before uploading if you can.</p>
    <h2>AI processing</h2><p>To personalise help, relevant study details (such as your class, marks, answers and tutor messages) are sent to the AI provider. AI can make mistakes, so check important facts with your textbook or teacher.</p>
    <h2>Who can see your records</h2><p>Only you can see them through the website. The people who run the server can access its database for maintenance.</p>
    <h2>Your choices</h2><p>In Settings you can download your data, or delete your account and its records. If you are under 18, use StudyMentor with a parent or guardian's permission.</p>
  </main>${footer}`);
}
