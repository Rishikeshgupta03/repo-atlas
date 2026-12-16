// Tracks which repository jobs are running right now (in-process only).
const running = new Set();

export function registerJob(id, isRunning) {
  if (isRunning) running.add(id);
  else running.delete(id);
}

export function isJobRunning(id) {
  return running.has(id);
}
