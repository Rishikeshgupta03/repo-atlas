import mongoose from 'mongoose';

let connected = false;

export function isDbConnected() {
  return connected;
}

export async function connectDb() {
  const uri = process.env.MONGO_URI;
  if (!uri) {
    console.warn('[db] MONGO_URI is not set. API will answer 503 until it is configured.');
    return false;
  }
  mongoose.connection.on('disconnected', () => {
    connected = false;
  });
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
  connected = true;
  console.log('[db] connected to MongoDB');
  return true;
}
