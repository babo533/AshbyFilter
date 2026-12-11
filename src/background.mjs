import { extractExperience } from './core/experience.mjs';
import { fetchListedJobs, routeFromUrl } from './providers/ashby.mjs';

const cache = new Map();
const pending = new Map();
const cacheDuration = 5 * 60 * 1000;
const maximumBoards = 20;

function boardExperience(board) {
  const key = board.toLowerCase();
  const cached = cache.get(key);
  if (cached?.expires > Date.now()) return Promise.resolve(cached.jobs);
  if (pending.has(key)) return pending.get(key);

  const request = fetchListedJobs(board).then(listings => {
    const jobs = listings.map(job => ({ id: job.id, ...extractExperience(job.description) }));
    cache.delete(key);
    cache.set(key, { jobs, expires: Date.now() + cacheDuration });
    if (cache.size > maximumBoards) cache.delete(cache.keys().next().value);
    return jobs;
  }).finally(() => pending.delete(key));
  pending.set(key, request);
  return request;
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (
    message?.type !== 'ashbyfilter:get-experience' ||
    sender.id !== chrome.runtime.id ||
    !sender.tab ||
    sender.frameId !== 0
  ) {
    return;
  }
  const route = routeFromUrl(sender.url);
  if (!route) {
    respond({ ok: false });
    return;
  }

  boardExperience(route.board).then(
    jobs => {
      if (route.kind === 'job') {
        const match = jobs.find(job => job.id === route.jobId);
        respond({ ok: true, route, jobs: match ? [match] : [] });
        return;
      }
      respond({ ok: true, route, jobs });
    },
    () => respond({ ok: false }),
  );
  return true;
});
