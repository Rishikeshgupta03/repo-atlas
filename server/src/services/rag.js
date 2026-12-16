// Phase 3 RAG: split stored files into chunks, embed them once per repo,
// then answer questions from the best matching chunks with file citations.
import { Repository } from '../models/Repository.js';
import { RepoFile } from '../models/RepoFile.js';
import { RepoChunk } from '../models/RepoChunk.js';
import { LIMITS } from '../config/limits.js';
import { compareByPriority } from './filter.js';
import {
  currentEmbedModel,
  embedDocuments,
  embedQuery,
  generateAnswer,
  GeminiError,
} from './gemini.js';

/** Splits one file into overlapping line windows. Returns [{ path, startLine, endLine, text }]. */
export function chunkFile(file) {
  const lines = String(file.content || '').split('\n');
  const chunks = [];
  let start = 0;
  while (start < lines.length) {
    let end = start;
    let chars = 0;
    while (end < lines.length && end - start < LIMITS.RAG_CHUNK_LINES) {
      const next = lines[end].length + 1;
      if (end > start && chars + next > LIMITS.RAG_MAX_CHUNK_CHARS) break;
      chars += next;
      end += 1;
    }
    const text = lines.slice(start, end).join('\n').slice(0, LIMITS.RAG_MAX_CHUNK_CHARS);
    if (text.trim()) chunks.push({ path: file.path, startLine: start + 1, endLine: end, text });
    if (end >= lines.length) break;
    start = Math.max(end - LIMITS.RAG_CHUNK_OVERLAP, start + 1);
  }
  return chunks;
}

function toBuffer(values) {
  const f32 = Float32Array.from(values);
  return Buffer.from(f32.buffer, f32.byteOffset, f32.byteLength);
}

function fromBuffer(raw) {
  if (raw instanceof Float32Array) return raw;
  let buf = raw;
  if (raw && !Buffer.isBuffer(raw)) {
    if (raw._bsontype === 'Binary' && Buffer.isBuffer(raw.buffer)) {
      // lean() returns a BSON Binary; position is the written byte count
      buf = Number.isFinite(raw.position) ? raw.buffer.subarray(0, raw.position) : raw.buffer;
    } else if (raw.buffer instanceof ArrayBuffer) {
      buf = Buffer.from(raw.buffer, raw.byteOffset || 0, raw.byteLength);
    } else if (raw instanceof ArrayBuffer) {
      buf = Buffer.from(raw);
    } else {
      return new Float32Array(raw || []);
    }
  }
  return new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
}

function cosine(query, raw) {
  const vec = fromBuffer(raw);
  const len = Math.min(query.length, vec.length);
  let dot = 0;
  let qa = 0;
  let vb = 0;
  for (let i = 0; i < len; i += 1) {
    const q = query[i];
    const v = vec[i];
    dot += q * v;
    qa += q * q;
    vb += v * v;
  }
  if (!qa || !vb) return 0;
  return dot / Math.sqrt(qa * vb);
}

async function createChunks(repoId) {
  const files = await RepoFile.find({ repoId }).select('path ext content').lean();
  // Same order as ingestion: source code first, so the chunk cap keeps code.
  files.sort(compareByPriority);

  const docs = [];
  for (const file of files) {
    if (docs.length >= LIMITS.RAG_MAX_CHUNKS) break;
    for (const chunk of chunkFile(file)) {
      if (docs.length >= LIMITS.RAG_MAX_CHUNKS) break;
      docs.push({ repoId, ...chunk, embedding: null });
    }
  }
  for (let i = 0; i < docs.length; i += 500) {
    await RepoChunk.insertMany(docs.slice(i, i + 500), { ordered: false });
  }
  return docs.length;
}

async function buildIndex(repoId) {
  const repo = await Repository.findById(repoId).select('status ragBuilt ragModel ragDims');
  if (!repo) throw new GeminiError('Repository not found.', 404);
  if (repo.status !== 'ready') throw new GeminiError('Repository is not ready yet.', 409);
  if (repo.ragBuilt) return { chunks: await RepoChunk.countDocuments({ repoId }) };

  const model = currentEmbedModel();
  if (repo.ragModel && repo.ragModel !== model) {
    // A different embedding model makes old vectors useless: rebuild from scratch.
    await RepoChunk.deleteMany({ repoId });
    repo.ragModel = '';
    repo.ragDims = 0;
  }

  if ((await RepoChunk.countDocuments({ repoId })) === 0) {
    await createChunks(repoId);
  }

  const total = await RepoChunk.countDocuments({ repoId });
  let dims = repo.ragDims || LIMITS.RAG_EMBED_DIMS;
  let usedModel = model;
  let embeddedNow = 0;

  for (;;) {
    const pending = await RepoChunk.find({ repoId, embedding: null })
      .select('_id path startLine endLine text')
      .limit(LIMITS.RAG_EMBED_BATCH)
      .lean();
    if (!pending.length) break;

    const inputs = pending.map((c) => `File: ${c.path} (lines ${c.startLine}-${c.endLine})\n${c.text}`);
    const result = await embedDocuments(inputs, { model: usedModel, dims });
    usedModel = result.model;

    const gotDims = result.vectors[0]?.length || 0;
    if (!gotDims) throw new GeminiError('Gemini returned empty embeddings.', 502);
    if (gotDims !== dims) {
      // Example: the API ignored outputDimensionality and returned its default size.
      dims = gotDims;
      repo.ragDims = dims;
    }

    const ops = [];
    for (let i = 0; i < pending.length; i += 1) {
      const vector = result.vectors[i];
      if (!vector || vector.length !== dims) {
        throw new GeminiError('Gemini returned embeddings of an unexpected size.', 502);
      }
      ops.push({
        updateOne: { filter: { _id: pending[i]._id }, update: { $set: { embedding: toBuffer(vector) } } },
      });
    }
    await RepoChunk.bulkWrite(ops, { ordered: false });

    embeddedNow += pending.length;
    console.log(`[rag] embedded ${embeddedNow}/${total} chunks for ${repoId}`);
  }

  repo.ragBuilt = true;
  repo.ragModel = usedModel;
  repo.ragDims = dims;
  await repo.save();
  return { chunks: total, model: usedModel, dims };
}

const inFlight = new Map();

/** Builds the vector index once. Concurrent callers share the same job. */
export function ensureIndex(repoId) {
  const key = String(repoId);
  if (!inFlight.has(key)) {
    const job = buildIndex(key).finally(() => inFlight.delete(key));
    inFlight.set(key, job);
  }
  return inFlight.get(key);
}

const SYSTEM_PROMPT = [
  'You explain a codebase to a new developer.',
  'Use ONLY the numbered code excerpts provided. Do not use outside knowledge about the project.',
  'Cite the excerpt number for every claim, like [1] or [2][3].',
  'File paths are relative to the repository root.',
  'If the excerpts do not contain the answer, say that clearly and name what is missing. Do not guess.',
  'Answer in the same language as the question.',
  'Be short and concrete: a few sentences or a short list.',
].join('\n');

/** Finds matching chunks, asks Gemini for an answer, and returns the answer with its sources. */
export async function answerRepoQuestion(repoId, question) {
  const repo = await Repository.findById(repoId).select('fullName status').lean();
  if (!repo) throw new GeminiError('Repository not found.', 404);
  if (repo.status !== 'ready') throw new GeminiError('Repository is not ready yet.', 409);

  await ensureIndex(repoId);

  const state = await Repository.findById(repoId).select('ragDims').lean();
  const model = currentEmbedModel();
  const dims = state?.ragDims || LIMITS.RAG_EMBED_DIMS;

  const chunks = await RepoChunk.find({ repoId }).select('path startLine endLine text embedding').lean();
  if (!chunks.length) throw new GeminiError('This repository has no indexed files to search.', 422);

  const { vector: queryVec } = await embedQuery(question, { model, dims });

  const first = chunks.find((chunk) => chunk.embedding);
  if (!first) throw new GeminiError('The Q&A index for this repository is empty. Try again.', 502);
  if (fromBuffer(first.embedding).length !== queryVec.length) {
    throw new GeminiError('The Q&A index size does not match the current embedding model. Re-analyze the repository.', 502);
  }

  const scored = chunks
    .filter((chunk) => chunk.embedding)
    .map((chunk) => ({
      path: chunk.path,
      startLine: chunk.startLine,
      endLine: chunk.endLine,
      text: chunk.text,
      score: cosine(queryVec, chunk.embedding),
    }))
    .sort((a, b) => b.score - a.score);

  // Best chunks first, at most two per file, within the context budget.
  const picked = [];
  const perFile = new Map();
  let usedChars = 0;
  for (const item of scored) {
    if (picked.length >= LIMITS.RAG_TOP_K) break;
    const count = perFile.get(item.path) || 0;
    if (count >= 2) continue;
    if (picked.length && usedChars + item.text.length > LIMITS.RAG_MAX_CONTEXT_CHARS) continue;
    picked.push(item);
    perFile.set(item.path, count + 1);
    usedChars += item.text.length;
  }

  const context = picked
    .map((item, index) => `[${index + 1}] ${item.path} (lines ${item.startLine}-${item.endLine})\n${item.text}`)
    .join('\n\n');
  const user = `Repository: ${repo.fullName}\n\nQuestion: ${question}\n\nCode excerpts:\n\n${context}`;

  const answer = await generateAnswer({ system: SYSTEM_PROMPT, user });

  return {
    answer,
    sources: picked.map((item, index) => ({
      index: index + 1,
      path: item.path,
      startLine: item.startLine,
      endLine: item.endLine,
      score: Number(item.score.toFixed(3)),
    })),
  };
}
