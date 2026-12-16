const express = require('express');
const cors = require('cors');

const citizenAuthRoutes = require('./routes/citizenAuthRoutes');
const officialAuthRoutes = require('./routes/officialAuthRoutes');
const metaRoutes = require('./routes/metaRoutes');
const categoryRoutes = require('./routes/categoryRoutes');
const complaintRoutes = require('./routes/complaintRoutes');
const { UPLOADS_ROOT } = require('./middleware/upload');

const app = express();

app.use(
  cors({
    origin: process.env.CORS_ORIGIN || '*',
  })
);
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));

// Serve locally stored media uploads during development.
app.use('/uploads', express.static(UPLOADS_ROOT));

app.get('/health', (_req, res) => {
  res.status(200).json({
    status: 'ok',
    service: 'citysense-backend',
  });
});

app.use('/api/auth/citizen', citizenAuthRoutes);
app.use('/api/auth/official', officialAuthRoutes);
app.use('/api/meta', metaRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/complaints', complaintRoutes);

app.use((_req, res) => {
  res.status(404).json({ message: 'Route not found.' });
});

app.use((err, _req, res, _next) => {
  if (err.name === 'ValidationError') {
    return res.status(400).json({ message: err.message });
  }
  if (err.code === 11000) {
    return res.status(409).json({ message: 'Duplicate record error.' });
  }
  if (process.env.NODE_ENV !== 'test') {
    console.error('[API Error]', err);
  }
  return res.status(err.status || 500).json({
    message: err.message || 'Internal server error.',
  });
});

module.exports = app;
