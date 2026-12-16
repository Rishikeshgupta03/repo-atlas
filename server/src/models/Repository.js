import mongoose from 'mongoose';

const progressSchema = new mongoose.Schema(
  {
    stage: {
      type: String,
      enum: ['queued', 'fetching', 'filtering', 'storing', 'ready', 'failed'],
      default: 'queued',
    },
    message: { type: String, default: '' },
    filesFound: { type: Number, default: 0 },
    filesKept: { type: Number, default: 0 },
    filesSkipped: { type: Number, default: 0 },
    filesFetched: { type: Number, default: 0 },
    bytesFetched: { type: Number, default: 0 },
    updatedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const repositorySchema = new mongoose.Schema(
  {
    sourceUrl: { type: String, required: true },
    owner: { type: String, required: true },
    repo: { type: String, required: true },
    // lowercase owner/repo - used as the cache key
    fullNameLower: { type: String, required: true, unique: true, index: true },
    fullName: { type: String, required: true },
    description: { type: String, default: '' },
    defaultBranch: { type: String, default: 'main' },
    stars: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ['queued', 'running', 'ready', 'failed'],
      default: 'queued',
      index: true,
    },
    progress: { type: progressSchema, default: () => ({}) },
    // limits were hit during ingestion
    capped: { type: Boolean, default: false },
    // file pick order version used for this analysis
    pickVersion: { type: Number, default: 0 },
    // import edges were extracted for this repo
    graphBuilt: { type: Boolean, default: false },
    // Phase 3: chunk embeddings for Q&A are stored in RepoChunk
    ragBuilt: { type: Boolean, default: false },
    ragModel: { type: String, default: '' },
    ragDims: { type: Number, default: 0 },
    // Phase 4: cached architecture overview from one Gemini call
    overview: {
      type: new mongoose.Schema(
        {
          summary: { type: String, default: '' },
          modules: [{ _id: false, path: { type: String, default: '' }, summary: { type: String, default: '' } }],
          generatedAt: { type: Date, default: Date.now },
        },
        { _id: false }
      ),
      default: null,
    },
    treeTruncated: { type: Boolean, default: false },
    techStack: { type: [String], default: [] },
    entryPoints: { type: [String], default: [] },
    stats: {
      totalFiles: { type: Number, default: 0 },
      totalBytes: { type: Number, default: 0 },
      totalLines: { type: Number, default: 0 },
      byExtension: [{ ext: String, count: Number }],
    },
    error: { type: String, default: '' },
  },
  { timestamps: true }
);

export const Repository = mongoose.model('Repository', repositorySchema);
