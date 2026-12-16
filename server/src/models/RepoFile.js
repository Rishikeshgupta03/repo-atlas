import mongoose from 'mongoose';

const repoFileSchema = new mongoose.Schema(
  {
    repoId: { type: mongoose.Schema.Types.ObjectId, ref: 'Repository', required: true, index: true },
    path: { type: String, required: true },
    sha: { type: String, default: '' },
    ext: { type: String, default: '' },
    size: { type: Number, default: 0 },
    lines: { type: Number, default: 0 },
    content: { type: String, required: true },
    // repo-relative paths this file imports, resolved from its AST
    deps: { type: [String], default: [] },
    // cached "Explain this file" answer from one Gemini call
    explanation: {
      type: new mongoose.Schema(
        {
          text: { type: String, default: '' },
          generatedAt: { type: Date, default: Date.now },
        },
        { _id: false }
      ),
      default: null,
    },
  },
  { timestamps: true }
);

repoFileSchema.index({ repoId: 1, path: 1 }, { unique: true });

export const RepoFile = mongoose.model('RepoFile', repoFileSchema);
