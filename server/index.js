import { app } from './app.js';
import { config } from './config.js';
import { aiReady } from './ai.js';
import { startScheduler } from './scheduler.js';

app.listen(config.port, () => {
  console.log(`StudyMentor is running on http://localhost:${config.port}`);
  if (!aiReady()) console.log('AI is OFF: set GEMINI_API_KEY (free) or ANTHROPIC_API_KEY to enable marksheet reading, lessons and the tutor.');
  if (config.production && !config.appUrl) console.log('Tip: set APP_URL to your public https address.');
  startScheduler();
});
