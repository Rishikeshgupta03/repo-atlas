// Minimal fetch client for the free Gemini API (embeddings + chat). No SDK dependency.
const DEFAULT_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const EMBED_MODEL_FALLBACK = 'gemini-embedding-001';
const CHAT_MODEL_FALLBACK = 'gemini-3.8-flash';

let resolvedEmbedModel = '';
let resolvedChatModel = '';
let dimsRejected = false;

export class GeminiError extends Error {
  constructor(message, status = 502, upstream = 0) {
    super(message);
    this.name = 'GeminiError';
    this.status = status;
    this.upstream = upstream;
  }
}

export function isGeminiConfigured() {
  return Boolean(process.env.GEMINI_API_KEY);
}

export function currentEmbedModel() {
  return process.env.GEMINI_EMBED_MODEL || resolvedEmbedModel || EMBED_MODEL_FALLBACK;
}

function friendly(status, raw) {
  if (status === 400) return `Gemini rejected the request: ${raw}`;
  if (401 === status || 403 === status) {
    return 'Gemini rejected the API key. Check that GEMINI_API_KEY is a valid key from Google AI Studio.';
  }
  if (status === 429) return 'The free Gemini limit is reached for now. Wait a minute, then try again.';
  if (status === 503) return 'Gemini is busy right now. Try again in a moment.';
  return `Gemini API error: ${raw}`;
}

async function request(path, { method = 'GET', body } = {}) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    throw new GeminiError('Q&A is not set up. Add a free GEMINI_API_KEY on the server to turn it on.', 503);
  }
  const base = (process.env.GEMINI_API_BASE || DEFAULT_BASE).replace(/\/+$/, '');
  let res;
  try {
    res = await fetch(`${base}/${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(90000),
    });
  } catch (err) {
    throw new GeminiError(`Could not reach the Gemini API (${err.message}).`, 502);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const raw = data?.error?.message || `HTTP ${res.status}`;
    const status = res.status === 429 || res.status === 503 ? res.status : 502;
    throw new GeminiError(friendly(res.status, raw), status, res.status);
  }
  return data;
}

// Model names change over time. On a 404 we list the models and pick a current one.
async function discoverModel(kind) {
  const data = await request('models?pageSize=1000');
  const models = (data.models || []).map((m) => ({
    name: String(m.name || '').replace(/^models\//, ''),
    methods: m.supportedGenerationMethods || [],
  }));
  if (kind === 'embed') {
    const list = models.filter((m) => m.methods.some((x) => /embed/i.test(x)));
    return (
      list.find((m) => m.name === 'gemini-embedding-001') ||
      list.find((m) => /embedding/.test(m.name)) ||
      list[0]
    )?.name || '';
  }
  const skip = /preview|image|tts|live|audio|transcribe|native|thinking|embedding|learn|omni/i;
  const chat = models.filter((m) => m.methods.includes('generateContent') && !skip.test(m.name));
  const flash = chat.filter((m) => /flash/.test(m.name));
  const pick = flash[0] || chat.find((m) => /gemini/.test(m.name)) || chat[0] ||
    models.find((m) => m.methods.includes('generateContent'));
  return pick?.name || '';
}

async function embedCall({ model, dims, text, taskType, batch }) {
  let useModel = model;
  let useDims = dims && !dimsRejected ? dims : 0;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const task = taskType && !/embedding-2/.test(useModel) ? { taskType } : {};
    try {
      if (batch) {
        const data = await request(`models/${useModel}:batchEmbedContents`, {
          method: 'POST',
          body: {
            requests: batch.map((item) => ({
              model: `models/${useModel}`,
              content: { parts: [{ text: item }] },
              ...task,
              ...(useDims ? { outputDimensionality: useDims } : {}),
            })),
          },
        });
        const vectors = (data.embeddings || []).map((e) => e.values || []);
        if (vectors.length !== batch.length) {
          throw new GeminiError('Gemini returned an unexpected number of embeddings.', 502);
        }
        return { vectors, model: useModel };
      }
      const data = await request(`models/${useModel}:embedContent`, {
        method: 'POST',
        body: {
          content: { parts: [{ text }] },
          ...task,
          ...(useDims ? { outputDimensionality: useDims } : {}),
        },
      });
      const values = data.embedding?.values || [];
      if (!values.length) throw new GeminiError('Gemini returned an empty embedding.', 502);
      return { vectors: [values], model: useModel };
    } catch (err) {
      if (!(err instanceof GeminiError)) throw err;
      if (err.upstream === 404 && attempt < 2) {
        const found = await discoverModel('embed');
        if (!found || found === useModel) throw err;
        resolvedEmbedModel = found;
        useModel = found;
        continue;
      }
      if (
        err.upstream === 400 && useDims && !dimsRejected &&
        /outputDimensionality|output_dimensionality/i.test(err.message)
      ) {
        // Older or newer API builds may not take the size field: use the default size.
        dimsRejected = true;
        useDims = 0;
        continue;
      }
      throw err;
    }
  }
  throw new GeminiError('Gemini embedding request failed.', 502);
}

/** Embeds a batch of chunk texts. Returns { vectors, dims, model }. */
export async function embedDocuments(texts, { model, dims } = {}) {
  const useModel = model || currentEmbedModel();
  const { vectors, model: used } = await embedCall({
    model: useModel,
    dims,
    taskType: 'RETRIEVAL_DOCUMENT',
    batch: texts,
  });
  return { vectors, dims: vectors[0]?.length || 0, model: used };
}

/** Embeds one search question. Returns { vector, model }. */
export async function embedQuery(text, { model, dims } = {}) {
  const useModel = model || currentEmbedModel();
  const { vectors, model: used } = await embedCall({
    model: useModel,
    dims,
    taskType: 'RETRIEVAL_QUERY',
    text,
  });
  return { vector: vectors[0], model: used };
}

/** Sends a system + user prompt to a chat model. Returns the answer text. */
export async function generateAnswer({ system, user }) {
  let useModel = process.env.GEMINI_CHAT_MODEL || resolvedChatModel || CHAT_MODEL_FALLBACK;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const data = await request(`models/${useModel}:generateContent`, {
        method: 'POST',
        body: {
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: user }] }],
          generationConfig: { temperature: 0.2, maxOutputTokens: 1500 },
        },
      });
      const text = (data.candidates?.[0]?.content?.parts || [])
        .map((part) => part.text || '')
        .join('')
        .trim();
      if (!text) {
        const reason = data.promptFeedback?.blockReason || data.candidates?.[0]?.finishReason;
        throw new GeminiError(
          reason ? `Gemini gave no answer (${reason}). Try a different question.` : 'Gemini returned an empty answer. Try again.',
          502
        );
      }
      resolvedChatModel = useModel;
      return text;
    } catch (err) {
      if (!(err instanceof GeminiError)) throw err;
      if (err.upstream === 404 && attempt === 0) {
        const found = await discoverModel('chat');
        if (!found || found === useModel) throw err;
        useModel = found;
        continue;
      }
      throw err;
    }
  }
  throw new GeminiError('Gemini chat request failed.', 502);
}
