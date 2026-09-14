import express from 'express';
import dotenv from 'dotenv';
import cors from 'cors';
import helmet from 'helmet';
import mongoose from 'mongoose';

import authRoutes from './routes/authRoutes.js';
import userRoutes from './routes/userRoutes.js';
import siteRoutes from './routes/siteRoutes.js';
import requestRoutes from './routes/requestRoutes.js';
import activityRoutes from './routes/activityRoutes.js';
import inventoryRoutes from './routes/inventoryRoutes.js';
import dashboardRoutes from './routes/dashboardRoutes.js';
import auditLogRoutes from './routes/auditLogRoutes.js';
import siteFinanceRoutes from './routes/siteFinanceRoutes.js';
import { seedDatabase } from './seed.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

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

// Healthcheck Endpoint
app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'SiteMaster Pro API', timestamp: new Date() });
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

// Database Connection & Server Listener
import { MongoMemoryServer } from 'mongodb-memory-server';

const connectDB = async () => {
  const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/sitemaster_pro';

  if (MONGODB_URI.includes('YOUR_PASSWORD_HERE') || MONGODB_URI.includes('<db_password>') || MONGODB_URI.includes('<PASSWORD>')) {
    console.warn('⚠️  ALERT: MongoDB URI standard password placeholder detected in backend/.env!');
    console.warn('⚠️  Please replace YOUR_PASSWORD_HERE with your actual MongoDB database password in backend/.env to connect to your live Atlas database.');
  }

  try {
    console.log('Attempting MongoDB connection to Atlas/Real Database...');
    await mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
    console.log('✅ Connected successfully to Live MongoDB Atlas Database!');
  } catch (err) {
    console.error('❌ Live MongoDB Connection Error:', err.message);
    if (err.message.includes('IP that isn\'t whitelisted') || err.name === 'MongooseServerSelectionError' || err.message.includes('authentication failed')) {
      console.warn('⚠️  ALERT: MongoDB Atlas connection failed. Reasons can be:');
      console.warn('   1. Invalid password in backend/.env');
      console.warn('   2. Your IP address is not whitelisted in MongoDB Atlas Network Access (allow 0.0.0.0/0)');
    }
    console.warn('⚠️ Initializing MongoMemoryServer fallback instance...');
    const mongoServer = await MongoMemoryServer.create();
    const mongoUri = mongoServer.getUri();
    await mongoose.connect(mongoUri);
    console.log('✅ Connected to In-Memory Fallback MongoDB Database:', mongoUri);
  }

  await seedDatabase();
  app.listen(PORT, () => {
    console.log(`🚀 SiteMaster Pro Backend Server listening on port ${PORT}`);
  });
};

connectDB().catch((err) => {
  console.error('❌ Database Initialization Failed:', err);
  process.exit(1);
});

