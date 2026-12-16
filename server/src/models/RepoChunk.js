import mongoose from 'mongoose';

// One slice of a stored file, plus its embedding vector for Q&A search.
const repoChunkSchema = new mongoose.Schema(
  {
    repoId: { type: mongoose.Schema.Types.ObjectId, ref: 'Repository', required: true, index: true },
    path: { type: String, required: true },
    startLine: { type: Number, required: true },
    endLine: { type: Number, required: true },
    text: { type: String, required: true },
    // Float32 vector as raw bytes. Null until the chunk is embedded.
    embedding: { type: Buffer, default: null },
  },
  { timestamps: false }
);

repoChunkSchema.index({ repoId: 1, path: 1, startLine: 1 });

export const RepoChunk = mongoose.model('RepoChunk', repoChunkSchema);
