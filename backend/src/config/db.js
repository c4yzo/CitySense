const mongoose = require('mongoose');

const DEFAULT_MONGO_URI = 'mongodb://127.0.0.1:27017/citysense';

/**
 * Resolve the MongoDB connection URI from environment or explicit override.
 */
function getMongoUri(uriOverride) {
  return uriOverride || process.env.MONGO_URI || process.env.MONGODB_URI || DEFAULT_MONGO_URI;
}

/**
 * Connect to MongoDB using Mongoose.
 */
async function connectDB(uriOverride) {
  const mongoUri = getMongoUri(uriOverride);
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  const conn = await mongoose.connect(mongoUri);
  if (process.env.NODE_ENV !== 'test') {
    console.log(`[DB] Connected to MongoDB: ${conn.connection.host}/${conn.connection.name}`);
  }
  return conn.connection;
}

/**
 * Gracefully close the active MongoDB connection.
 */
async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

module.exports = {
  connectDB,
  disconnectDB,
  getMongoUri,
};
