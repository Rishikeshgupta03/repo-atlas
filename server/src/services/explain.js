// File explanation: one Gemini call per file, cached on the RepoFile document.
import { Repository } from '../models/Repository.js';
import { RepoFile } from '../models/RepoFile.js';
import { LIMITS } from '../config/limits.js';
import { generateAnswer, GeminiError, isGeminiConfigured } from './gemini.js';

const SYSTEM_PROMPT = [
  'You explain one source file to a new developer.',
  'Use ONLY the file content provided. Do not invent files, behavior or features.',
  'Write 2 to 4 short sentences: what the file is for and its main parts.',
  'Plain text only: no markdown, no code fences, no lists.',
  'Write in English.',
].join('\n');

function buildPrompt(repo, file) {
  const content = String(file.content || '');
  const body =
    content.length > LIMITS.EXPLAIN_MAX_CHARS
      ? `${content.slice(0, LIMITS.EXPLAIN_MAX_CHARS)}\n(file cut after ${LIMITS.EXPLAIN_MAX_CHARS} characters)`
      : content;
  return `Repository: ${repo.fullName}\nFile: ${file.path} (${file.lines || 0} lines)\n\nFile content:\n${body}`;
}

async function buildExplanation(repo, file) {
  if (!isGeminiConfigured()) {
    throw new GeminiError(
      'The file explanation is not set up. Add a free GEMINI_API_KEY on the server to turn it on.',
      503
    );
  }

  const answer = await generateAnswer({ system: SYSTEM_PROMPT, user: buildPrompt(repo, file) });
  const explanation = {
    text: answer.slice(0, LIMITS.EXPLAIN_MAX_ANSWER_CHARS),
    generatedAt: new Date(),
  };
  await RepoFile.updateOne({ _id: file._id }, { $set: { explanation } });
  console.log(`[explain] generated for ${repo.fullName}: ${file.path}`);
  return explanation;
}

const inFlight = new Map();

/** Returns the cached explanation, or generates it once with Gemini and saves it on the file. */
export async function getFileExplanation(repoId, path) {
  const repo = await Repository.findById(repoId).select('fullName status').lean();
  if (!repo) throw new GeminiError('Repository not found.', 404);
  if (repo.status !== 'ready') throw new GeminiError('Repository is not ready yet.', 409);

  const file = await RepoFile.findOne({ repoId, path })
    .select('path lines content explanation')
    .lean();
  if (!file) throw new GeminiError('File not found in this repository.', 404);

  if (file.explanation?.text) {
    return {
      text: file.explanation.text,
      generatedAt: file.explanation.generatedAt,
      cached: true,
    };
  }

  const key = `${repoId}:${path}`;
  let job = inFlight.get(key);
  const isNew = !job;
  if (isNew) {
    job = buildExplanation(repo, file).finally(() => inFlight.delete(key));
    inFlight.set(key, job);
  }
  const explanation = await job;
  return {
    text: explanation.text,
    generatedAt: explanation.generatedAt,
    cached: !isNew,
  };
}
