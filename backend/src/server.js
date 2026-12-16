require('dotenv').config();

const os = require('os');
const app = require('./app');
const { connectDB, disconnectDB } = require('./config/db');
const { verifyMailerConfig } = require('./utils/mailer');

const PORT = Number(process.env.PORT || 5000);
const HOST = process.env.HOST || '0.0.0.0';

function getLanIpv4Addresses() {
  const interfaces = os.networkInterfaces();
  const addresses = [];
  for (const entries of Object.values(interfaces)) {
    for (const entry of entries || []) {
      if (entry.family === 'IPv4' && !entry.internal) {
        addresses.push(entry.address);
      }
    }
  }
  return addresses;
}

async function startServer() {
  await connectDB();
  await verifyMailerConfig();

  const server = app.listen(PORT, HOST, () => {
    console.log(`[Server] CitySense backend listening on http://${HOST}:${PORT}`);
    for (const ip of getLanIpv4Addresses()) {
      console.log(`[Server] LAN access: http://${ip}:${PORT}`);
    }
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
