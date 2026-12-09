import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import mongoose from 'mongoose';

import {
  classifyDatabaseError,
  connectDB,
  getMissingEnv,
  loadBackendEnv,
  logDatabaseFailure,
} from './utils/db.js';
import authRoutes from './routes/authRoutes.js';
import userRoutes from './routes/userRoutes.js';
import siteRoutes from './routes/siteRoutes.js';
import requestRoutes from './routes/requestRoutes.js';
import activityRoutes from './routes/activityRoutes.js';
import inventoryRoutes from './routes/inventoryRoutes.js';
import dashboardRoutes from './routes/dashboardRoutes.js';
import auditLogRoutes from './routes/auditLogRoutes.js';
import siteFinanceRoutes from './routes/siteFinanceRoutes.js';

loadBackendEnv();

const app = express();
app.set('trust proxy', 1);
const PORT = process.env.PORT || 5000;

const requiredEnvironment = ['MONGODB_URI', 'JWT_SECRET', 'JWT_REFRESH_SECRET'];
const missingEnvironment = getMissingEnv(requiredEnvironment);

const ensureDatabaseReady = async () => {
  if (missingEnvironment.length) {
    const error = new Error('Required backend environment is missing');
    error.code = 'MISSING_CONFIGURATION';
    throw error;
  }
  return connectDB();
};

// Security Middlewares
app.use(helmet({ crossOriginResourcePolicy: false }));
app.use(
  cors({
    origin: true,
    credentials: true,
  })
);

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Healthcheck & Root Endpoints
app.get('/', (req, res) => {
  res.json({ message: '🚀 SiteMaster Pro Backend API is running live!', status: 'ok', timestamp: new Date() });
});

app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'SiteMaster Pro API', timestamp: new Date() });
});

app.get('/ready', async (req, res) => {
  try {
    await ensureDatabaseReady();
    await mongoose.connection.db.command({ ping: 1 });
    return res.json({ status: 'ready', database: mongoose.connection.name });
  } catch (error) {
    logDatabaseFailure(error, missingEnvironment);
    return res.status(503).json({
      status: 'unavailable',
      reason: classifyDatabaseError(error).category,
    });
  }
});

app.use(async (req, res, next) => {
  try {
    await ensureDatabaseReady();
  } catch (error) {
    logDatabaseFailure(error, missingEnvironment);
    return res.status(503).json({ message: 'Database temporarily unavailable' });
  }

  next();
});

// API Routes
app.use('/auth', authRoutes);
app.use('/users', userRoutes);
app.use('/sites', siteRoutes);
app.use('/requests', requestRoutes);
app.use('/activity', activityRoutes);
app.use('/inventory', inventoryRoutes);
app.use('/dashboard', dashboardRoutes);
app.use('/audit-log', auditLogRoutes);
app.use('/site-finance', siteFinanceRoutes);

// Global 404 Handler
app.use((req, res) => {
  res.status(404).json({ message: `Cannot ${req.method} ${req.originalUrl}` });
});

// Global Error Handler
app.use((err, req, res, next) => {
  console.error('Unhandled Backend Error:', err);
  res.status(err.status || 500).json({
    message: err.message || 'Internal Server Error',
    error: process.env.NODE_ENV === 'development' ? err : undefined,
  });
});

// Start the HTTP listener independently of the database so liveness stays available.
if (!process.env.VERCEL) {
  const server = app.listen(PORT, () => {
    console.log('SiteMaster Pro API listening on port ' + PORT);
    ensureDatabaseReady()
      .then((conn) => {
        console.log('MongoDB connected (db: ' + conn.name + ')');
      })
      .catch((error) => {
        logDatabaseFailure(error, missingEnvironment);
      });
  });
  server.on('error', error => {
    console.error('HTTP listener could not start:', error.code ?? error.name);
    process.exitCode = 1;
  });
}

export default app;
