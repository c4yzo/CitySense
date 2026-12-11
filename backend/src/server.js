require('dotenv').config();

const app = require('./app');
const { connectDB, disconnectDB } = require('./config/db');
const { verifyMailerConfig } = require('./utils/mailer');

const PORT = Number(process.env.PORT || 5000);

async function startServer() {
  await connectDB();
  await verifyMailerConfig();

  const server = app.listen(PORT, () => {
    console.log(`[Server] CitySense backend listening on port ${PORT}`);
  });

  const shutdown = async () => {
    console.log('[Server] Shutting down...');
    server.close(async () => {
      await disconnectDB();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startServer().catch((err) => {
  console.error('[Server] Failed to start:', err);
  process.exit(1);
});
