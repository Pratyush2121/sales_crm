import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ENV_PATH = path.resolve(__dirname, '..', '.env');

let envLoaded = false;
let connecting;
let supportsTransactions;
let loggedStandaloneNotice = false;
let listenersBound = false;

export function loadBackendEnv() {
  if (envLoaded) return;
  dotenv.config({ path: ENV_PATH });
  envLoaded = true;
}

export function getMissingEnv(keys) {
  return keys.filter((key) => !process.env[key]?.trim());
}

function bindConnectionListeners() {
  if (listenersBound) return;
  listenersBound = true;

  mongoose.connection.on('disconnected', () => {
    supportsTransactions = undefined;
  });

  mongoose.connection.on('error', (err) => {
    if (mongoose.connection.readyState !== 1) return;
    console.error('MongoDB runtime error:', err?.name || 'Error', err?.code ?? '');
  });
}

export function classifyDatabaseError(error) {
  if (!error) {
    return { category: 'UNKNOWN', hint: 'Unknown database error.' };
  }

  if (error.code === 'MISSING_CONFIGURATION') {
    return {
      category: 'MISSING_CONFIGURATION',
      hint: 'Check backend/.env (or hosting environment variables) for MONGODB_URI, JWT_SECRET, and JWT_REFRESH_SECRET.',
    };
  }

  const message = String(error.message || '');
  const code = error.code;

  if (code === 8000 || /bad auth|authentication failed/i.test(message)) {
    return {
      category: 'AUTH_FAILED',
      hint: 'MongoDB username/password in MONGODB_URI was rejected by Atlas. Verify the DB user password and URL-encode special characters (e.g. # -> %23, @ -> %40).',
    };
  }

  if (/ENOTFOUND|ESERVFAIL|querySrv|queryTxt/i.test(message) || code === 'ENOTFOUND') {
    return {
      category: 'DNS_FAILURE',
      hint: 'Could not resolve MongoDB SRV host. Check internet/DNS or switch to a standard mongodb:// connection string.',
    };
  }

  if (code === 'ECONNREFUSED' && /127\.0\.0\.1|localhost/i.test(message)) {
    return {
      category: 'LOCAL_DB_UNREACHABLE',
      hint: 'Local MongoDB is not running on 127.0.0.1:27017. Start the MongoDB service or use an Atlas MONGODB_URI.',
    };
  }

  if (
    error.name === 'MongooseServerSelectionError' ||
    /whitelist|timed out|ETIMEDOUT|ECONNREFUSED|SSL|TLS/i.test(message)
  ) {
    return {
      category: 'NETWORK_OR_IP_BLOCKED',
      hint: 'Could not reach MongoDB server. If using Atlas, check Network Access IP whitelist (local IPv4 or 0.0.0.0/0 for cloud hosts like Vercel) and firewall.',
    };
  }

  return {
    category: 'CONNECTION_ERROR',
    hint: error.name || 'Database connection failed.',
  };
}

export function logDatabaseFailure(error, missingKeys = []) {
  if (error?.code === 'MISSING_CONFIGURATION') {
    console.error('Missing backend environment variables:', missingKeys.join(', '));
    return;
  }
  const { category, hint } = classifyDatabaseError(error);
  console.error(`MongoDB unavailable [${category}]: ${error?.name || 'Error'}${error?.code ? ` (${error.code})` : ''} - ${hint}`);
}

export async function connectDB() {
  loadBackendEnv();
  const missing = getMissingEnv(['MONGODB_URI']);
  if (missing.length) {
    const error = new Error('Required backend environment is missing');
    error.code = 'MISSING_CONFIGURATION';
    throw error;
  }

  bindConnectionListeners();

  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  if (mongoose.connection.readyState === 2 && !connecting) {
    await mongoose.connection.asPromise();
    return mongoose.connection;
  }

  if (!connecting) {
    const uri = process.env.MONGODB_URI.trim();
    connecting = mongoose
      .connect(uri, {
        serverSelectionTimeoutMS: 10000,
        connectTimeoutMS: 10000,
        socketTimeoutMS: 45000,
        maxPoolSize: 10,
        family: 4,
      })
      .finally(() => {
        connecting = undefined;
      });
  }

  await connecting;
  return mongoose.connection;
}

function isStandaloneTransactionError(error) {
  const msg = String(error?.message || '');
  return (
    error?.code === 20 ||
    error?.codeName === 'IllegalOperation' ||
    /Transaction numbers are only allowed on a replica set member or mongos/i.test(msg)
  );
}

async function detectTransactionSupport() {
  if (supportsTransactions !== undefined) {
    return supportsTransactions;
  }

  try {
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    supportsTransactions = Boolean(hello?.setName) || hello?.msg === 'isdbgrid';
  } catch {
    // If hello is restricted, assume replica set support and fall back only on IllegalOperation (code 20).
    supportsTransactions = true;
  }

  return supportsTransactions;
}

export async function runTransaction(work) {
  const canUseTransactions = await detectTransactionSupport();
  if (!canUseTransactions) {
    if (!loggedStandaloneNotice) {
      loggedStandaloneNotice = true;
      console.warn('Standalone MongoDB detected (no replica set): running multi-step write without transaction.');
    }
    return work(undefined);
  }

  try {
    return await mongoose.connection.transaction(work);
  } catch (error) {
    if (isStandaloneTransactionError(error)) {
      supportsTransactions = false;
      if (!loggedStandaloneNotice) {
        loggedStandaloneNotice = true;
        console.warn('Standalone MongoDB detected (no replica set): running multi-step write without transaction.');
      }
      return work(undefined);
    }
    throw error;
  }
}
