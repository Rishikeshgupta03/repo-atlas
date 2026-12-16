// Hard caps that keep free-tier containers and the M0 database alive.
export const LIMITS = {
  MAX_FILES: 800, // stop after this many kept files
  MAX_TOTAL_BYTES: 50 * 1024 * 1024, // 50 MB of source text
  MAX_FILE_BYTES: 200 * 1024, // skip single files larger than 200 KB
  FETCH_CONCURRENCY: 8, // parallel raw.githubusercontent.com downloads
  INSERT_BATCH: 100, // Mongo insertMany batch size

  // Phase 3 RAG: keeps the free Gemini quota and the 512 MB container small.
  RAG_CHUNK_LINES: 60, // lines per chunk
  RAG_CHUNK_OVERLAP: 10, // shared lines between two chunks
  RAG_MAX_CHUNK_CHARS: 5000, // a chunk stops here even with fewer lines
  RAG_MAX_CHUNKS: 1200, // max embedded chunks per repository
  RAG_EMBED_BATCH: 100, // texts per batchEmbedContents request
  RAG_EMBED_DIMS: 768, // vector size (fewer dims = less storage)
  RAG_TOP_K: 8, // chunks sent to the model as context
  RAG_MAX_CONTEXT_CHARS: 24000, // cap for the total context text

  // Architecture overview: one Gemini call per repo, saved in the Repository document.
  OVERVIEW_MAX_MODULES: 10, // main modules listed in the prompt and the answer
  OVERVIEW_MAX_FILES_PER_MODULE: 8, // file names shown per module in the prompt
  OVERVIEW_MAX_FILES_EXCERPT: 10, // code heads sent to the model
  OVERVIEW_HEAD_LINES: 22, // first lines of each excerpt file
  OVERVIEW_MAX_PROMPT_CHARS: 16000, // cap for all code heads together

  // File explanation: one Gemini call per file, saved on the RepoFile document.
  EXPLAIN_MAX_CHARS: 12000, // file text sent to the model
  EXPLAIN_MAX_ANSWER_CHARS: 1500, // saved explanation text
};
