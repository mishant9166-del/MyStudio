require('dotenv').config();
const dns = require('dns');
dns.setDefaultResultOrder('ipv4first');
const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const mongoose = require('mongoose');
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');

const License = require('./models/License');
const Device = require('./models/Device');
const Transaction = require('./models/Transaction');
const Plan = require('./models/Plan');
const Activity = require('./models/Activity');
const ContactSettings = require('./models/ContactSettings');
const Message = require('./models/Message');

const User = require('./models/User');
const BusinessClient = require('./models/BusinessClient');
const BusinessEmployee = require('./models/BusinessEmployee');
const BusinessPlan = require('./models/BusinessPlan');
const CustomerSubscription = require('./models/CustomerSubscription');
const BillingRequest = require('./models/BillingRequest');
const Invoice = require('./models/Invoice');
const BillingSettings = require('./models/BillingSettings');
const Counter = require('./models/Counter');
const HelpArticle = require('./models/HelpArticle');
const Ticket = require('./models/Ticket');
const AiSettings = require('./models/AiSettings');
const AiUsage = require('./models/AiUsage');
const AiAuditLog = require('./models/AiAuditLog');
const { attachWebSocketServer } = require('./utils/wsServer');
const {
    getOrInitAiSettings,
    getAiQuotaStatus,
    recordAiUsageAndAudit,
    callAiProvider,
    callServerAssistProvider,
    validateFixAction,
    redactText,
    redactValue,
} = require('./utils/aiHelpService');
const bcrypt = require('bcryptjs');

const session = require('express-session');
const passport = require('passport');
const GoogleStrategy = require('passport-google-oauth20').Strategy;
const FacebookStrategy = require('passport-facebook').Strategy;
const TwitterStrategy = require('passport-twitter').Strategy;
const YoutubeStrategy = require('passport-youtube-v3').Strategy;
const TwitchStrategy = require('passport-twitch-new').Strategy;

const app = express();
app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS || 0));

const ALLOWED_CORS_ORIGINS = (
    process.env.CORS_ORIGINS ||
    'http://localhost:5173,http://localhost:5174,http://localhost:5175,http://localhost:3000'
).split(',').map((s) => s.trim()).filter(Boolean);

app.use(cors({
    origin(origin, callback) {
        if (!origin) return callback(null, true);
        if (ALLOWED_CORS_ORIGINS.includes(origin)) return callback(null, true);
        return callback(new Error('Not allowed by CORS'));
    },
    credentials: true,
}));
app.use(cookieParser());
app.use(express.json({ limit: '4mb' }));

const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: Number(process.env.AUTH_RATE_LIMIT_MAX || 25),
    skipSuccessfulRequests: true,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many authentication attempts. Please try again later.' }
});

const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: Number(process.env.API_RATE_LIMIT_MAX || 1000),
    keyGenerator: (req) => {
        const raw =
            req.headers['x-user-token'] ||
            req.headers['x-admin-token'] ||
            req.headers['x-business-token'] ||
            (req.headers.authorization || '').replace(/^Bearer\s+/i, '') ||
            req.cookies?.[ADMIN_COOKIE_NAME] ||
            req.cookies?.[BUSINESS_COOKIE_NAME];
        const decoded = verifyAuthToken(raw);
        if (decoded && decoded.scope) {
            const id = decoded.user_id || decoded.employee_id || decoded.business_id || decoded.email || 'unknown';
            return `verified:${decoded.scope}:${id}`;
        }
        return ipKeyGenerator(req.ip || '127.0.0.1');
    },
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests. Please slow down.' }
});

const publicMessageLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: Number(process.env.MESSAGE_RATE_LIMIT_MAX || 10),
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many messages submitted. Please try again later.' }
});

app.use('/api/', apiLimiter);
app.use('/v1/', apiLimiter);
const SESSION_SECRET = process.env.SESSION_SECRET || (() => {
    if (process.env.NODE_ENV === 'production') {
        throw new Error('SESSION_SECRET must be set in production.');
    }
    return crypto.randomBytes(32).toString('hex');
})();
app.use(session({
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: true
}));
app.use(passport.initialize());
app.use(passport.session());

passport.serializeUser((user, done) => done(null, user));
passport.deserializeUser((user, done) => done(null, user));

const generateId = () => Math.random().toString(36).substring(2, 10);

async function handleOAuthLogin(profile, email, done) {
    try {
        if (!email) email = `${profile.id}@oauth.mystudio.com`;
        if (mongoose.connection.readyState !== 1) {
            return done(null, {
                name: profile.displayName || profile.username || 'OAuth User',
                email: email,
                user_id: `OAUTH-${profile.id}`
            });
        }
        let user = await User.findOne({ email });
        if (!user) {
            user = new User({
                name: profile.displayName || profile.username || 'OAuth User',
                email: email,
                user_id: generateId(),
                password: await bcrypt.hash(generateId(), 10)
            });
            await user.save();
        }
        if (user.status === 'Inactive') return done(null, false, { message: "Account blocked" });
        return done(null, user);
    } catch (err) {
        return done(err);
    }
}

const PORT = process.env.PORT || 3001;
const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL || `http://localhost:${PORT}`).replace(/\/+$/, '');
const TOKEN_SECRET = SESSION_SECRET;
const OFFLINE_GRACE_MS = 72 * 60 * 60 * 1000;

function loadOrCreateEd25519Keys() {
    if (process.env.LICENSE_ED25519_PRIVATE_KEY) {
        const priv = crypto.createPrivateKey(process.env.LICENSE_ED25519_PRIVATE_KEY.replace(/\\n/g, '\n'));
        const pubPem = crypto.createPublicKey(priv).export({ type: 'spki', format: 'pem' }).toString();
        return { privateKey: priv, publicKeyPem: pubPem };
    }
    const keyDir = process.env.LICENSE_KEY_DIR || path.join(os.homedir(), '.mystudio-keys');
    const keyPath = path.join(keyDir, 'ed25519-private.pem');
    let privPem = '';
    if (fs.existsSync(keyPath)) {
        privPem = fs.readFileSync(keyPath, 'utf8');
    } else {
        fs.mkdirSync(keyDir, { recursive: true });
        const { privateKey } = crypto.generateKeyPairSync('ed25519');
        privPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
        fs.writeFileSync(keyPath, privPem, { mode: 0o600 });
    }
    const priv = crypto.createPrivateKey(privPem);
    const pubPem = crypto.createPublicKey(priv).export({ type: 'spki', format: 'pem' }).toString();
    return { privateKey: priv, publicKeyPem: pubPem };
}

const { privateKey: ED25519_PRIVATE_KEY, publicKeyPem: ED25519_PUBLIC_KEY_PEM } = loadOrCreateEd25519Keys();

function signOfflineLicenseToken(payload) {
    const now = Date.now();
    let graceUntil = now + OFFLINE_GRACE_MS;
    if (payload.expiry_date) {
        const exp = new Date(payload.expiry_date);
        if (!Number.isNaN(exp.getTime())) {
            exp.setUTCHours(23, 59, 59, 999);
            graceUntil = Math.min(graceUntil, exp.getTime());
        }
    }
    const fullPayload = {
        ...payload,
        issued_at: now,
        grace_until: graceUntil,
    };
    const data = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
    const sig = crypto.sign(null, Buffer.from(data), ED25519_PRIVATE_KEY).toString('base64url');
    return `${data}.${sig}`;
}

function signAuthToken(payload) {
    const exp = Date.now() + 7 * 24 * 60 * 60 * 1000;
    const data = Buffer.from(JSON.stringify({ ...payload, exp })).toString('base64url');
    const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(data).digest('base64url');
    return `${data}.${sig}`;
}

function verifyAuthToken(token) {
    if (!token || typeof token !== 'string' || !token.includes('.')) return null;
    const [data, sig] = token.split('.');
    const expected = crypto.createHmac('sha256', TOKEN_SECRET).update(data).digest('base64url');
    if (sig.length !== expected.length) return null;
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
    try {
        const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
        if (!parsed.exp || Date.now() > parsed.exp) return null;
        return parsed;
    } catch {
        return null;
    }
}

const ADMIN_COOKIE_NAME = 'mystudio_admin_session';
const BUSINESS_COOKIE_NAME = 'mystudio_business_session';
const CSRF_COOKIE_NAME = 'mystudio_csrf';
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function setSessionCookies(res, cookieName, token, maxAgeMs = null) {
    const isProd = process.env.NODE_ENV === 'production';
    const baseOpts = {
        sameSite: 'lax',
        secure: isProd,
        path: '/',
        ...(maxAgeMs ? { maxAge: maxAgeMs } : {}),
    };
    const csrfToken = crypto.randomBytes(24).toString('base64url');
    res.cookie(cookieName, token, { ...baseOpts, httpOnly: true });
    res.cookie(CSRF_COOKIE_NAME, csrfToken, { ...baseOpts, httpOnly: false });
    return csrfToken;
}

function clearSessionCookies(res, cookieName) {
    const isProd = process.env.NODE_ENV === 'production';
    res.clearCookie(cookieName, { path: '/', sameSite: 'lax', secure: isProd });
}

function verifyCsrfIfCookieAuth(req, res) {
    if (!MUTATING_METHODS.has(req.method)) return true;
    const cookieCsrf = req.cookies?.[CSRF_COOKIE_NAME];
    const headerCsrf = req.headers['x-csrf-token'];
    if (!cookieCsrf || !headerCsrf || typeof headerCsrf !== 'string') {
        res.status(403).json({ error: 'CSRF token missing.' });
        return false;
    }
    const a = Buffer.from(cookieCsrf);
    const b = Buffer.from(headerCsrf);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        res.status(403).json({ error: 'CSRF token invalid.' });
        return false;
    }
    return true;
}

function requireAdmin(req, res, next) {
    const headerToken = req.headers['x-admin-token'] || (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const cookieToken = req.cookies?.[ADMIN_COOKIE_NAME];
    const token = headerToken || cookieToken;
    const decoded = verifyAuthToken(token);
    if (!decoded || decoded.scope !== 'admin') {
        return res.status(401).json({ error: 'Admin authentication required.' });
    }
    if (!headerToken && cookieToken && !verifyCsrfIfCookieAuth(req, res)) {
        return;
    }
    req.adminUser = decoded;
    next();
}

async function requireUser(req, res, next) {
    const token = req.headers['x-user-token'] || (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const decoded = verifyAuthToken(token);
    if (!decoded || decoded.scope !== 'user' || !decoded.user_id) {
        return res.status(401).json({ error: 'User authentication required.' });
    }
    try {
        if (mongoose.connection.readyState === 1) {
            const user = await User.findOne({ user_id: decoded.user_id }, 'token_version status must_change_password business_id').lean();
            if (!user || (decoded.tv || 1) !== (user.token_version || 1)) {
                return res.status(401).json({ error: 'Session expired or invalidated. Please sign in again.' });
            }
            if (user.status === 'Inactive') {
                return res.status(403).json({ error: 'Your account is blocked.' });
            }
            if (user.must_change_password && req.path !== '/v1/auth/password') {
                return res.status(403).json({ error: 'Password change required before continuing.', code: 'MUST_CHANGE_PASSWORD' });
            }
        }
        req.authUser = decoded;
        next();
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
}

function isBusinessExpired(owner) {
    if (!owner || !owner.expiry_date) return false;
    const exp = new Date(owner.expiry_date);
    exp.setUTCHours(23, 59, 59, 999);
    return new Date() > exp;
}

async function requireBusiness(req, res, next) {
    const headerToken = req.headers['x-business-token'] || (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const cookieToken = req.cookies?.[BUSINESS_COOKIE_NAME];
    const token = headerToken || cookieToken;
    const decoded = verifyAuthToken(token);
    if (!decoded || decoded.scope !== 'business') {
        return res.status(401).json({ error: 'Business authentication required.' });
    }
    if (!headerToken && cookieToken && !verifyCsrfIfCookieAuth(req, res)) {
        return;
    }
    try {
        const bizId = decoded.business_id || decoded.owner_client_id;
        let mustChange = Boolean(decoded.must_change_password);
        let ownerDoc = null;
        if (mongoose.connection.readyState === 1) {
            ownerDoc = await BusinessClient.findOne({ client_id: bizId }).lean();
            if (!ownerDoc || ownerDoc.status === 'Suspended' || ownerDoc.status === 'Inactive') {
                return res.status(403).json({ error: 'Business account is suspended.' });
            }
            if (decoded.role === 'owner') {
                if ((decoded.tv || 1) !== (ownerDoc.token_version || 1)) {
                    return res.status(401).json({ error: 'Session expired or invalidated. Please sign in again.' });
                }
                mustChange = Boolean(ownerDoc.must_change_password);
            } else if (decoded.role === 'employee') {
                const emp = await BusinessEmployee.findOne(
                    { employee_id: decoded.employee_id, $or: [{ business_id: bizId }, { owner_client_id: bizId }] },
                    'token_version status must_change_password'
                ).lean();
                if (!emp || (decoded.tv || 1) !== (emp.token_version || 1)) {
                    return res.status(401).json({ error: 'Session expired or invalidated. Please sign in again.' });
                }
                if (emp.status === 'Suspended') {
                    return res.status(403).json({ error: 'Employee account is suspended.' });
                }
                mustChange = Boolean(emp.must_change_password);
            }
        }
        const allowedDuringPwReset = new Set(['/api/business/me', '/api/business/logout', '/api/business/change-password']);
        if (mustChange && !allowedDuringPwReset.has(req.path)) {
            return res.status(403).json({
                error: 'Password change required before accessing this resource.',
                code: 'MUST_CHANGE_PASSWORD',
            });
        }
        req.businessUser = { ...decoded, must_change_password: mustChange };
        req.businessPlan = {
            plan: ownerDoc?.plan || 'Trial',
            seats: Number(ownerDoc?.seats) || 5,
            employee_limit: Number(ownerDoc?.employee_limit) || 10,
            devices_per_seat: Number(ownerDoc?.devices_per_seat) || 2,
            features: Array.isArray(ownerDoc?.features) ? ownerDoc.features : [],
            price: Number(ownerDoc?.price) || 0,
            start_date: ownerDoc?.start_date || null,
            expiry_date: ownerDoc?.expiry_date || null,
            expired: isBusinessExpired(ownerDoc),
        };
        next();
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
}

function requireBusinessOwner(req, res, next) {
    requireBusiness(req, res, () => {
        if (req.businessUser.role !== 'owner') {
            return res.status(403).json({ error: 'Restricted: only the Business Owner can perform this action.' });
        }
        next();
    });
}

function requireCustomerManager(req, res, next) {
    requireBusiness(req, res, () => {
        if (req.businessUser.role === 'owner' || req.businessUser.restrictions?.canManageCustomers === true) {
            return next();
        }
        return res.status(403).json({ error: 'Restricted: you do not have permission to manage customers.' });
    });
}

if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) {
    passport.use(new GoogleStrategy({
        clientID: process.env.GOOGLE_CLIENT_ID,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        callbackURL: `${PUBLIC_BASE_URL}/v1/auth/google/callback`
      },
      async (accessToken, refreshToken, profile, done) => {
        const email = profile.emails && profile.emails[0] ? profile.emails[0].value : null;
        return handleOAuthLogin(profile, email, done);
      }
    ));
}

if (process.env.FACEBOOK_APP_ID && process.env.FACEBOOK_APP_SECRET) {
    passport.use(new FacebookStrategy({
        clientID: process.env.FACEBOOK_APP_ID,
        clientSecret: process.env.FACEBOOK_APP_SECRET,
        callbackURL: `${PUBLIC_BASE_URL}/v1/auth/facebook/callback`,
        profileFields: ['id', 'displayName', 'emails']
      },
      async (accessToken, refreshToken, profile, done) => {
        const email = profile.emails && profile.emails[0] ? profile.emails[0].value : null;
        return handleOAuthLogin(profile, email, done);
      }
    ));
}

if (process.env.TWITTER_CONSUMER_KEY && process.env.TWITTER_CONSUMER_SECRET) {
    passport.use(new TwitterStrategy({
        consumerKey: process.env.TWITTER_CONSUMER_KEY,
        consumerSecret: process.env.TWITTER_CONSUMER_SECRET,
        callbackURL: `${PUBLIC_BASE_URL}/v1/auth/twitter/callback`,
        includeEmail: true
      },
      async (token, tokenSecret, profile, done) => {
        const email = profile.emails && profile.emails[0] ? profile.emails[0].value : null;
        return handleOAuthLogin(profile, email, done);
      }
    ));
}

if (process.env.YOUTUBE_CLIENT_ID && process.env.YOUTUBE_CLIENT_SECRET) {
    passport.use(new YoutubeStrategy({
        clientID: process.env.YOUTUBE_CLIENT_ID,
        clientSecret: process.env.YOUTUBE_CLIENT_SECRET,
        callbackURL: `${PUBLIC_BASE_URL}/v1/auth/youtube/callback`,
        scope: ['https://www.googleapis.com/auth/youtube.readonly']
      },
      async (accessToken, refreshToken, profile, done) => {
        return handleOAuthLogin(profile, null, done);
      }
    ));
}

if (process.env.TWITCH_CLIENT_ID && process.env.TWITCH_CLIENT_SECRET) {
    passport.use(new TwitchStrategy({
        clientID: process.env.TWITCH_CLIENT_ID,
        clientSecret: process.env.TWITCH_CLIENT_SECRET,
        callbackURL: `${PUBLIC_BASE_URL}/v1/auth/twitch/callback`,
        scope: ['user_read']
      },
      async (accessToken, refreshToken, profile, done) => {
        return handleOAuthLogin(profile, profile.email || null, done);
      }
    ));
}

// Connect to MongoDB (with public DNS fallback for macOS/router SRV lookup failures)
const mongoUri = process.env.MONGODB_URI || 'mongodb://localhost:27017/mystudio';
mongoose.connect(mongoUri)
  .then(() => console.log('Connected to MongoDB'))
  .catch(async (err) => {
    console.warn('MongoDB initial connect failed, retrying with public DNS...', err.code || err.message);
    try {
      dns.setServers(['8.8.8.8', '1.1.1.1']);
      await mongoose.connect(mongoUri);
      console.log('Connected to MongoDB (via fallback DNS)');
    } catch (retryErr) {
      console.error('Could not connect to MongoDB (OAuth will continue in fallback mode):', retryErr.message);
    }
  });

async function logActivity(title, description, type = 'primary') {
    try {
        const activity = new Activity({ title, description, type });
        await activity.save();
    } catch (err) {
        console.error("Failed to log activity:", err);
    }
}

// ==========================================
// CLIENT API (For MyStudio Software)
// ==========================================

// --- Authentication ---
// Pending browser OAuth sessions for desktop polling
const pendingOAuthSessions = new Map();
const OAUTH_SESSION_TTL_MS = 10 * 60 * 1000;

function cleanupExpiredOAuthSessions() {
    const cutoff = Date.now() - OAUTH_SESSION_TTL_MS;
    for (const [id, entry] of pendingOAuthSessions.entries()) {
        if (entry.createdAt < cutoff) {
            pendingOAuthSessions.delete(id);
        }
    }
}

function escapeHtml(value) {
    return String(value || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function getOAuthSessionId(req) {
    const stateId = typeof req.query.state === 'string' ? req.query.state.trim() : '';
    const sessionId = typeof req.session?.oauthSessionId === 'string' ? req.session.oauthSessionId : '';
    return stateId || sessionId || '';
}

function resolveOAuthSessionId(req, explicitSessionId = '') {
    const direct = explicitSessionId || getOAuthSessionId(req);
    if (direct) return direct;

    // Fallback: match the most recent active pending browser OAuth session
    let latestId = '';
    let latestTime = 0;
    for (const [id, entry] of pendingOAuthSessions.entries()) {
        if (entry.status === 'pending' && entry.createdAt >= latestTime) {
            latestTime = entry.createdAt;
            latestId = id;
        }
    }
    return latestId;
}

function startOAuth(provider, authOptions = {}) {
    return (req, res, next) => {
        const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId.trim() : '';
        const options = sessionId && provider !== 'twitter'
            ? { ...authOptions, state: sessionId }
            : authOptions;

        if (sessionId) {
            cleanupExpiredOAuthSessions();
            pendingOAuthSessions.set(sessionId, { status: 'pending', createdAt: Date.now() });
            console.log(`[OAuth] Started ${provider} session: ${sessionId}`);
            if (req.session) {
                req.session.oauthSessionId = sessionId;
                return req.session.save(() => {
                    passport.authenticate(provider, options)(req, res, next);
                });
            }
        }
        passport.authenticate(provider, options)(req, res, next);
    };
}

function handleOAuthCallback(provider) {
    return (req, res, next) => {
        const savedSessionId = getOAuthSessionId(req);
        passport.authenticate(provider, (err, user, info) => {
            const activeSessionId = resolveOAuthSessionId(req, savedSessionId);
            if (err || !user) {
                const errMsg = err?.message || info?.message || 'Authentication failed';
                return renderAuthFailure(req, res, errMsg, activeSessionId);
            }
            req.logIn(user, { keepSessionInfo: true }, (loginErr) => {
                if (loginErr) {
                    return renderAuthFailure(req, res, loginErr.message || 'Authentication failed', activeSessionId);
                }
                return renderAuthSuccess(req, res, activeSessionId);
            });
        })(req, res, next);
    };
}

// Health Check
app.get('/health', (req, res) => {
    res.json({ status: 'ok', service: 'mystudio-unified-backend' });
});

// OAuth Routes
app.get('/v1/auth/google', startOAuth('google', { scope: ['profile', 'email'] }));
app.get('/v1/auth/google/callback', handleOAuthCallback('google'));

app.get('/v1/auth/facebook', startOAuth('facebook', { scope: ['email'] }));
app.get('/v1/auth/facebook/callback', handleOAuthCallback('facebook'));

app.get('/v1/auth/twitter', startOAuth('twitter'));
app.get('/v1/auth/twitter/callback', handleOAuthCallback('twitter'));

app.get('/v1/auth/youtube', startOAuth('youtube'));
app.get('/v1/auth/youtube/callback', handleOAuthCallback('youtube'));

app.get('/v1/auth/twitch', startOAuth('twitch'));
app.get('/v1/auth/twitch/callback', handleOAuthCallback('twitch'));

app.get('/v1/auth/status', (req, res) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    cleanupExpiredOAuthSessions();
    const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId.trim() : '';
    if (!sessionId) {
        return res.status(400).json({ status: 'error', error: 'Missing sessionId' });
    }
    const entry = pendingOAuthSessions.get(sessionId);
    if (!entry) {
        return res.json({ status: 'pending' });
    }
    if (entry.status === 'success') {
        pendingOAuthSessions.delete(sessionId);
        return res.json({ status: 'success', user: entry.user });
    }
    if (entry.status === 'error') {
        pendingOAuthSessions.delete(sessionId);
        return res.json({ status: 'error', error: entry.error || 'Authentication failed' });
    }
    return res.json({ status: 'pending' });
});

app.get('/v1/auth/fail', (req, res) => renderAuthFailure(req, res, 'Authentication failed'));

function renderAuthCallbackPage({ isSuccess, title, userData = null, errorMsg = '' }) {
    const safeTitle = escapeHtml(title);
    const safeName = userData && userData.name ? escapeHtml(userData.name) : 'Studio Creator';
    const rawEmail = userData && userData.email ? String(userData.email).trim() : '';
    const showEmail = Boolean(rawEmail && !rawEmail.toLowerCase().endsWith('@oauth.mystudio.com'));
    const safeEmail = showEmail ? escapeHtml(rawEmail) : '';
    const safeError = errorMsg ? escapeHtml(errorMsg) : 'Unable to complete authentication.';

    const openerScript = isSuccess
        ? `if (window.opener) {
      window.opener.postMessage({ type: "AUTH_SUCCESS", user: ${JSON.stringify(userData).replace(/</g, '\\u003c')} }, "*");
      window.close();
    }`
        : `if (window.opener) {
      window.opener.postMessage({ type: "AUTH_ERROR", error: ${JSON.stringify(errorMsg).replace(/</g, '\\u003c')} }, "*");
      window.close();
    }`;

    const statusIcon = isSuccess
        ? `<div class="icon-circle icon-success">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="20 6 9 17 4 12"></polyline>
            </svg>
          </div>`
        : `<div class="icon-circle icon-error">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </div>`;

    const messageHtml = isSuccess
        ? `<p class="desc">Signed in as <strong>${safeName}</strong>${safeEmail ? ` <span class="email">(${safeEmail})</span>` : ''}.</p>
           <p class="subdesc">You can close this tab and return to MyStudio.</p>`
        : `<p class="desc">${safeError}</p>
           <p class="subdesc">Close this tab and try signing in again in MyStudio.</p>`;

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeTitle} — MyStudio</title>
  <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='16' fill='%232563EB'/%3E%3Cpath d='M17.5 9.2C13.6 6.9 8.8 9.7 8.8 14.3V49.7C8.8 54.3 13.6 57.1 17.5 54.8L51.4 37.1C55.7 34.9 55.7 29.1 51.4 26.9L17.5 9.2Z' stroke='%23fff' stroke-width='3.8' fill='none'/%3E%3Ccircle cx='27.5' cy='32' r='10' stroke='%23fff' stroke-width='2.6' fill='none'/%3E%3C/svg%3E" />
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Inter, sans-serif;
      color: #0F172A;
      background:
        radial-gradient(ellipse 80% 50% at 50% 0%, rgba(37, 99, 235, 0.08), transparent),
        #F8FAFC;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 24px;
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 9px;
      margin-bottom: 20px;
      user-select: none;
    }
    .brand-mark {
      width: 30px;
      height: 30px;
      border-radius: 9px;
      background: linear-gradient(135deg, #2563EB, #4F46E5);
      display: flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 4px 12px rgba(37, 99, 235, 0.25);
    }
    .brand-text {
      font-size: 18px;
      font-weight: 700;
      letter-spacing: -0.02em;
      color: #0F172A;
    }
    .brand-text span {
      color: #2563EB;
    }
    .card {
      width: 100%;
      max-width: 400px;
      background: #FFFFFF;
      border: 1px solid #E2E8F0;
      border-radius: 18px;
      padding: 36px 30px 34px;
      text-align: center;
      box-shadow: 0 12px 32px rgba(15, 23, 42, 0.06);
      animation: fadeUp 0.28s ease-out both;
    }
    .icon-circle {
      width: 52px;
      height: 52px;
      border-radius: 9999px;
      margin: 0 auto 18px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .icon-success {
      background: #ECFDF5;
      color: #10B981;
    }
    .icon-error {
      background: #FFF1F2;
      color: #E11D48;
    }
    h1 {
      margin: 0 0 10px;
      font-size: 20px;
      font-weight: 700;
      letter-spacing: -0.015em;
      color: #0F172A;
    }
    .desc {
      margin: 0 0 6px;
      font-size: 14px;
      line-height: 1.5;
      color: #334155;
    }
    .email {
      color: #64748B;
    }
    .subdesc {
      margin: 0;
      font-size: 13.5px;
      line-height: 1.5;
      color: #64748B;
    }
    @keyframes fadeUp {
      from { opacity: 0; transform: translateY(8px); }
      to { opacity: 1; transform: translateY(0); }
    }
  </style>
</head>
<body>
  <div class="brand">
    <div class="brand-mark">
      <svg width="17" height="17" viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <path d="M17.5 9.2C13.6 6.9 8.8 9.7 8.8 14.3V49.7C8.8 54.3 13.6 57.1 17.5 54.8L51.4 37.1C55.7 34.9 55.7 29.1 51.4 26.9L17.5 9.2Z" stroke="#FFFFFF" stroke-width="4.4" stroke-linejoin="round" />
        <circle cx="27.5" cy="32" r="11" stroke="#FFFFFF" stroke-width="2.8" />
        <path d="M27.5 21L32.5 29.8M37 26.4L27 26.4M37 37.6L32 28.8M27.5 43L22.5 34.2M18 37.6L28 37.6M18 26.4L23 35.2" stroke="#FFFFFF" stroke-width="2.2" stroke-linecap="round" />
      </svg>
    </div>
    <div class="brand-text">My<span>Studio</span></div>
  </div>

  <main class="card">
    ${statusIcon}
    <h1>${safeTitle}</h1>
    ${messageHtml}
  </main>

  <script>
    ${openerScript}
  </script>
</body>
</html>`;
}

function renderAuthFailure(req, res, errorMsg = 'Authentication failed', explicitSessionId = '') {
    const sessionId = resolveOAuthSessionId(req, explicitSessionId);
    if (sessionId) {
        console.log(`[OAuth] Failed session ${sessionId}: ${errorMsg}`);
        pendingOAuthSessions.set(sessionId, {
            status: 'error',
            error: errorMsg,
            createdAt: Date.now()
        });
        if (req.session) delete req.session.oauthSessionId;
    }

    res.send(renderAuthCallbackPage({
        isSuccess: false,
        title: 'Sign-in Failed',
        errorMsg
    }));
}

function renderAuthSuccess(req, res, explicitSessionId = '') {
    const userData = {
        name: req.user.name,
        email: req.user.email,
        phone: req.user.phone,
        user_id: req.user.user_id,
        token: signAuthToken({ scope: 'user', user_id: req.user.user_id, email: req.user.email })
    };
    const sessionId = resolveOAuthSessionId(req, explicitSessionId);
    if (sessionId) {
        console.log(`[OAuth] Success session ${sessionId} for ${userData.name}`);
        pendingOAuthSessions.set(sessionId, {
            status: 'success',
            user: userData,
            createdAt: Date.now()
        });
        if (req.session) delete req.session.oauthSessionId;
    } else {
        console.warn(`[OAuth] Success callback for ${userData.name} had no matching sessionId`);
    }

    res.send(renderAuthCallbackPage({
        isSuccess: true,
        title: 'Sign-in Successful',
        userData
    }));
}

function normalizeEmail(raw) {
    return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

function buildCaseInsensitiveEmailFilter(email) {
    const normalized = normalizeEmail(email);
    if (!normalized) return null;
    const escaped = normalized.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return { $regex: new RegExp(`^${escaped}$`, 'i') };
}

// Local Auth Routes
app.post('/v1/auth/register', authLimiter, async (req, res) => {
    try {
        const { email, phone, password, name } = req.body;
        const normalizedEmail = normalizeEmail(email);
        const normalizedPhone = typeof phone === 'string' ? phone.trim() : '';

        if ((!normalizedEmail && !normalizedPhone) || !password) return res.status(400).json({ error: "Email/Phone and password required" });
        
        if (normalizedEmail && !normalizedEmail.includes('@')) {
            return res.status(400).json({ error: "Invalid Email Address" });
        }
        if (normalizedPhone && !/^\d{10}$/.test(normalizedPhone)) {
            return res.status(400).json({ error: "Phone number must be 10 digits" });
        }
        
        const query = [];
        if (normalizedEmail) query.push({ email: buildCaseInsensitiveEmailFilter(normalizedEmail) });
        if (normalizedPhone) query.push({ phone: normalizedPhone });
        
        const existing = await User.findOne({ $or: query });
        if (existing) return res.status(400).json({ error: "User already exists" });

        const hashedPassword = await bcrypt.hash(password, 10);
        const user_id = `TR-U${Math.random().toString(36).substring(2, 8).toUpperCase()}`;

        const newUser = new User({ 
            password: hashedPassword, 
            name, 
            phone: normalizedPhone || undefined,
            user_id 
        });
        
        if (normalizedEmail) newUser.email = normalizedEmail;
        
        await newUser.save();

        const token = signAuthToken({ scope: 'user', user_id, email: newUser.email, tv: newUser.token_version || 1 });
        res.json({ success: true, user_id, name, phone: newUser.phone, email: newUser.email, token });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/v1/auth/login', authLimiter, async (req, res) => {
    try {
        const { email_or_phone, password } = req.body;
        const identifier = typeof email_or_phone === 'string' ? email_or_phone.trim() : '';
        if (!identifier || !password) return res.status(400).json({ error: "User ID / Email / Phone and password required" });

        const isPhone = /^\d{10}$/.test(identifier);
        const query = isPhone
            ? { phone: identifier }
            : { $or: [{ user_id: identifier }, { email: buildCaseInsensitiveEmailFilter(identifier) }] };
        
        const user = await User.findOne(query);
        if (!user) return res.status(400).json({ error: "Invalid credentials" });

        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) return res.status(400).json({ error: "Invalid credentials" });

        if (user.status === 'Inactive') return res.status(403).json({ error: "Your account is blocked." });

        const token = signAuthToken({ scope: 'user', user_id: user.user_id, email: user.email, tv: user.token_version || 1 });
        res.json({
            success: true,
            user_id: user.user_id,
            name: user.name,
            phone: user.phone,
            email: user.email,
            must_change_password: Boolean(user.must_change_password),
            token
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/v1/auth/password', requireUser, authLimiter, async (req, res) => {
    try {
        const { current_password, new_password } = req.body;
        if (!current_password || !new_password) {
            return res.status(400).json({ error: "Current password and new password are required" });
        }
        const user = await User.findOne({ user_id: req.authUser.user_id });
        if (!user) return res.status(404).json({ error: "User not found" });

        const isMatch = await bcrypt.compare(current_password, user.password);
        if (!isMatch) return res.status(400).json({ error: "Incorrect current password" });

        user.password = await bcrypt.hash(new_password, 10);
        user.must_change_password = false;
        user.token_version = (user.token_version || 1) + 1;
        await user.save();

        const token = signAuthToken({ scope: 'user', user_id: user.user_id, email: user.email, tv: user.token_version });
        res.json({ success: true, message: "Password updated successfully", token });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/v1/auth/phone', requireUser, async (req, res) => {
    try {
        const { phone } = req.body;
        if (!phone || !/^\d{10}$/.test(phone)) return res.status(400).json({ error: "Invalid phone number" });

        const user = await User.findOne({ user_id: req.authUser.user_id });
        if (!user) return res.status(404).json({ error: "User not found" });

        user.phone = phone;
        await user.save();

        res.json({ success: true, message: "Phone number updated successfully" });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/v1/auth/email', requireUser, async (req, res) => {
    try {
        const { new_email } = req.body;
        const normalizedNewEmail = normalizeEmail(new_email);
        if (!normalizedNewEmail || !normalizedNewEmail.includes('@')) return res.status(400).json({ error: "Invalid email address" });

        const user = await User.findOne({ user_id: req.authUser.user_id });
        if (!user) return res.status(404).json({ error: "User not found" });

        // Check if new email is already used by someone else
        const existing = await User.findOne({ email: buildCaseInsensitiveEmailFilter(normalizedNewEmail) });
        if (existing && existing._id.toString() !== user._id.toString()) {
            return res.status(400).json({ error: "Email already in use" });
        }

        user.email = normalizedNewEmail;
        await user.save();

        res.json({ success: true, message: "Email updated successfully" });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/v1/licenses/buy', requireAdmin, async (req, res) => {
    try {
        const { user_id, plan } = req.body;
        const user = await User.findOne({ user_id });
        if (!user) return res.status(400).json({ error: "User not found" });

        const nextYear = new Date();
        nextYear.setFullYear(nextYear.getFullYear() + 1);
        
        const newLicense = new License({
            license_key: `TR-${Math.random().toString(36).substring(2, 10).toUpperCase()}`,
            user_name: user.name || user.email,
            user_email: user.email,
            user_id: user.user_id,
            plan: plan || 'Pro Monthly',
            status: 'Active',
            expiry_date: nextYear
        });
        await newLicense.save();

        res.json({ success: true, license: newLicense });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/v1/licenses/status/:user_id', requireUser, async (req, res) => {
    try {
        if (req.params.user_id !== req.authUser.user_id) {
            return res.status(403).json({ error: 'Forbidden: user_id mismatch.' });
        }
        const license = await License.findOne({ user_id: req.params.user_id }).sort({ createdAt: -1 });
        if (!license) return res.json({ status: 'No License', plan: 'No Active Plan' });
        
        let currentStatus = license.status;
        if (license.expiry_date) {
            const expiry = new Date(license.expiry_date);
            expiry.setUTCHours(23, 59, 59, 999);
            if (new Date() > expiry && currentStatus === 'Active') {
                currentStatus = 'Expired';
            }
        }
        res.json({ status: currentStatus, plan: license.plan, expiry_date: license.expiry_date });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/v1/license-public-key', (req, res) => {
    res.json({ algorithm: 'Ed25519', public_key: ED25519_PUBLIC_KEY_PEM });
});

app.post('/v1/verify-license', requireUser, async (req, res) => {
    try {
        const { device_id, software_version } = req.body;
        if (req.body.user_id && req.body.user_id !== req.authUser.user_id) {
            return res.status(403).json({ error: 'Forbidden: user_id mismatch.' });
        }
        const user_id = req.authUser.user_id;

        if (!device_id) {
            return res.status(400).json({ error: "device_id is required" });
        }

        const replySigned = (payload) => {
            const offline_token = signOfflineLicenseToken({ user_id, device_id, ...payload });
            return res.json({
                ...payload,
                server_time_ms: Date.now(),
                offline_token,
                public_key: ED25519_PUBLIC_KEY_PEM,
            });
        };

        if (mongoose.connection.readyState !== 1) {
            return replySigned({ status: 'No License', account_status: 'Active', plan: 'No Active Plan', plan_status: 'No License', expiry_date: '' });
        }

        const user = await User.findOne({ user_id: user_id });
        let accountStatus = (user && user.status === 'Inactive') ? 'Blocked' : 'Active';
        const userMeta = user ? { user_name: user.name, user_email: user.email, user_phone: user.phone } : {};

        let bizDoc = null;
        if (user && user.business_id) {
            bizDoc = await BusinessClient.findOne({ client_id: user.business_id }).lean();
            if (!bizDoc || bizDoc.status === 'Suspended' || bizDoc.status === 'Inactive') {
                return replySigned({ status: 'BLOCKED_BY_ADMIN', account_status: 'Blocked', plan: bizDoc?.plan || '', plan_status: 'Suspended', expiry_date: bizDoc?.expiry_date || '', ...userMeta });
            }
            if (isBusinessExpired(bizDoc)) {
                return replySigned({ status: 'Expired', account_status: 'Active', plan: bizDoc.plan || '', plan_status: 'Expired', expiry_date: bizDoc.expiry_date, ...userMeta });
            }
        }

        // Fetch ALL licenses for the user
        const licenses = await License.find({ user_id: user_id }).sort({ createdAt: -1 });
        
        let totalDevicesAllowed = 0;
        let furthestExpiry = null;
        let hasActiveLicense = false;
        let activePlan = '';
        const latestPlan = licenses.length > 0 ? (licenses[0].plan || '') : '';

        // Process all active licenses to find total devices allowed and furthest expiry
        licenses.forEach(license => {
            let currentStatus = license.status;
            if (license.expiry_date) {
                const expiry = new Date(license.expiry_date);
                expiry.setUTCHours(23, 59, 59, 999);
                if (new Date() > expiry && currentStatus === 'Active') {
                    currentStatus = 'EXPIRED';
                }
            }

            if (currentStatus === 'Active') {
                hasActiveLicense = true;
                if (!activePlan && license.plan) activePlan = license.plan;
                totalDevicesAllowed += (license.devices_allowed || 1);
                
                if (license.expiry_date) {
                    const exp = new Date(license.expiry_date);
                    if (furthestExpiry !== 'Lifetime') {
                        if (!furthestExpiry || exp > furthestExpiry) {
                            furthestExpiry = exp;
                        }
                    }
                } else {
                    furthestExpiry = 'Lifetime'; // Lifetime license overrides
                }
            }
        });

        // Business customers derive active license & devices_per_seat from their CustomerSubscription (if assigned) or business plan
        if (bizDoc && user.role === 'customer') {
            const sub = await CustomerSubscription.findOne({
                business_id: user.business_id,
                customer_user_id: user.user_id,
            }).sort({ createdAt: -1 });

            if (sub) {
                if (sub.status === 'Paused' || sub.status === 'Cancelled') {
                    return replySigned({
                        status: 'Inactive',
                        account_status: 'Active',
                        plan: sub.plan_name,
                        plan_status: sub.status,
                        expiry_date: sub.expiry_date,
                        ...userMeta,
                    });
                }
                const subExp = new Date(sub.expiry_date);
                subExp.setUTCHours(23, 59, 59, 999);
                if (new Date() > subExp || sub.status === 'Expired') {
                    return replySigned({
                        status: 'Expired',
                        account_status: 'Active',
                        plan: sub.plan_name,
                        plan_status: 'Expired',
                        expiry_date: sub.expiry_date,
                        ...userMeta,
                    });
                }
                hasActiveLicense = true;
                activePlan = sub.plan_name;
                totalDevicesAllowed = Math.min(Number(sub.device_limit) || 1, Number(bizDoc.devices_per_seat) || 2);
                furthestExpiry = new Date(sub.expiry_date);
            } else {
                hasActiveLicense = true;
                activePlan = bizDoc.plan || 'Trial';
                totalDevicesAllowed = Number(bizDoc.devices_per_seat) || 2;
                furthestExpiry = bizDoc.expiry_date ? new Date(bizDoc.expiry_date) : 'Lifetime';
            }
        }

        const basePlanInfo = hasActiveLicense
            ? { plan: activePlan, plan_status: 'Active', expiry_date: furthestExpiry === 'Lifetime' ? null : furthestExpiry }
            : licenses.length === 0
                ? { plan: 'No Active Plan', plan_status: 'No License', expiry_date: '' }
                : { plan: latestPlan, plan_status: 'Inactive', expiry_date: '' };

        if (accountStatus === 'Blocked') {
            console.log(`[VERIFY] Device ${device_id} - Status: BLOCKED_BY_ADMIN`);
            return replySigned({ status: 'BLOCKED_BY_ADMIN', account_status: 'Blocked', ...basePlanInfo, ...userMeta });
        }

        if (hasActiveLicense) {
            const connectedDevicesCount = await Device.countDocuments({ user_id: user_id });
            let device = await Device.findOne({ device_id: device_id });

            if (!device || device.user_id !== user_id) {
                if (connectedDevicesCount >= totalDevicesAllowed) {
                    console.log(`[VERIFY] Device ${device_id} - Status: DEVICE_LIMIT_REACHED (Limit: ${totalDevicesAllowed})`);
                    return replySigned({ status: 'DEVICE_LIMIT_REACHED', account_status: 'Active', ...basePlanInfo, ...userMeta });
                }
                
                const realName = user ? user.name : 'AutoRegisteredUser';
                if (device) {
                    device.user_id = user_id;
                    device.business_id = user?.business_id || null;
                    device.user_name = realName;
                    device.obs_version = software_version || device.obs_version;
                    device.last_seen = new Date();
                    await device.save();
                } else {
                    device = new Device({
                        device_id: device_id,
                        user_name: realName,
                        user_id: user_id,
                        business_id: user?.business_id || null,
                        status: 'Online',
                        obs_version: software_version || 'Unknown'
                    });
                    await device.save();
                }
                console.log(`[REGISTER] Device ${device_id} registered for ${realName}. Total allowed: ${totalDevicesAllowed}`);
            } else {
                device.last_seen = new Date();
                device.status = 'Online';
                await device.save();
            }

            console.log(`[VERIFY] Device ${device_id} - Status: Active`);
            return replySigned({ status: 'Active', account_status: 'Active', ...basePlanInfo, ...userMeta });
        } else if (licenses.length === 0) {
            return replySigned({ status: 'No License', account_status: 'Active', ...basePlanInfo, ...userMeta });
        } else {
            console.log(`[VERIFY] Device ${device_id} - Status: Inactive (No active licenses)`);
            return replySigned({ status: 'Inactive', account_status: 'Active', ...basePlanInfo, ...userMeta });
        }
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Internal server error" });
    }
});

// ==========================================
// ADMIN DASHBOARD API
// ==========================================

// Users
app.get('/api/users', requireAdmin, async (req, res) => {
    try {
        const businessClients = await BusinessClient.find({}, 'client_id').lean();
        const businessClientIds = businessClients.map(c => c.client_id);
        
        const users = await User.find({ user_id: { $nin: businessClientIds } }).sort({ createdAt: -1 }).lean();
        const licenses = await License.find().sort({ createdAt: -1 }).lean();
        const allDevices = await Device.find().lean();
        
        const usersWithPlan = users.map(user => {
            const userLicenses = licenses.filter(l => l.user_id === user.user_id);
            const license = userLicenses.length > 0 ? userLicenses[0] : null;
            let displayPlan = '-';
            let computedLicenseStatus = 'Active';
            
            const devicesConnected = allDevices.filter(d => d.user_id === user.user_id).length;
            
            let totalDevicesAllowed = 0;
            const computedUserLicenses = userLicenses.map(ul => {
                let status = ul.status || 'Active';
                if (user.status === 'Inactive') {
                    status = 'Blocked';
                } else if (ul.expiry_date) {
                    const expiry = new Date(ul.expiry_date);
                    expiry.setUTCHours(23, 59, 59, 999);
                    if (expiry < new Date()) {
                        status = 'Expired';
                    }
                }
                
                if (status === 'Active') {
                    totalDevicesAllowed += (ul.devices_allowed || 1);
                }
                
                return { ...ul, computedStatus: status };
            });

            if (license) {
                if (user.status === 'Inactive') {
                    computedLicenseStatus = 'Blocked';
                } else {
                    computedLicenseStatus = license.status || 'Active';
                }

                if (license.expiry_date) {
                    const expiry = new Date(license.expiry_date);
                    expiry.setUTCHours(23, 59, 59, 999);
                    if (expiry < new Date()) {
                        displayPlan = 'Expired';
                        computedLicenseStatus = 'Expired';
                    } else {
                        displayPlan = license.plan;
                    }
                } else {
                    displayPlan = license.plan;
                }
            }
            
            return {
                ...user,
                plan: displayPlan,
                status: user.status || 'Active',
                subscription: license ? { ...license, status: computedLicenseStatus } : null,
                allSubscriptions: computedUserLicenses,
                devices_connected: devicesConnected,
                total_devices_allowed: totalDevicesAllowed
            };
        });
        res.json(usersWithPlan);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Licenses
app.get('/api/licenses', requireAdmin, async (req, res) => {
    try {
        const licenses = await License.find().sort({ createdAt: -1 }).lean();
        const users = await User.find().lean();
        const allDevices = await Device.find().lean();
        
        const userMap = {};
        users.forEach(u => {
            userMap[u.user_id] = u;
        });
        
        // Group licenses by user to calculate total allowed across their active licenses
        const userTotalAllowed = {};
        licenses.forEach(license => {
            const user = userMap[license.user_id];
            let status = 'Active';
            if (user && user.status === 'Inactive') {
                status = 'Blocked';
            } else if (license.expiry_date) {
                const expiry = new Date(license.expiry_date);
                expiry.setUTCHours(23, 59, 59, 999);
                if (expiry < new Date()) {
                    status = 'Expired';
                }
            }
            if (status === 'Active') {
                if (!userTotalAllowed[license.user_id]) userTotalAllowed[license.user_id] = 0;
                userTotalAllowed[license.user_id] += (license.devices_allowed || 1);
            }
        });

        const userConnected = {};
        allDevices.forEach(d => {
            if (!userConnected[d.user_id]) userConnected[d.user_id] = 0;
            userConnected[d.user_id]++;
        });
        
        const licensesWithStatus = licenses.map(license => {
            const user = userMap[license.user_id];
            let calculatedStatus = 'Active';
            
            if (user && user.status === 'Inactive') {
                calculatedStatus = 'Blocked';
            } else if (license.expiry_date) {
                const expiry = new Date(license.expiry_date);
                expiry.setUTCHours(23, 59, 59, 999);
                if (expiry < new Date()) {
                    calculatedStatus = 'Expired';
                } else {
                    calculatedStatus = 'Active';
                }
            } else {
                calculatedStatus = 'Active';
            }
            
            return {
                ...license,
                status: calculatedStatus,
                devices_connected: userConnected[license.user_id] || 0,
                total_devices_allowed: userTotalAllowed[license.user_id] || 0
            };
        });
        
        res.json(licensesWithStatus);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/licenses/:id', requireAdmin, async (req, res) => {
    try {
        const license = await License.findById(req.params.id);
        if (!license) return res.status(404).json({ error: 'License not found' });
        
        await License.findByIdAndDelete(req.params.id);
        
        await logActivity(
            "License deleted",
            `License Key: ${license.license_key}`,
            "danger"
        );
        
        res.json({ success: true, message: "License deleted successfully" });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/users/:id/status', requireAdmin, async (req, res) => {
    try {
        const user = await User.findById(req.params.id);
        if (!user) return res.status(404).json({ error: 'User not found' });
        
        user.status = req.body.status;
        await user.save();
        
        await logActivity(
            user.status === 'Active' ? "User unblocked" : "User blocked",
            `User ID: ${user.user_id}`,
            user.status === 'Active' ? "success" : "danger"
        );
        
        res.json(user);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/users/:id', requireAdmin, async (req, res) => {
    try {
        const user = await User.findById(req.params.id);
        if (!user) return res.status(404).json({ error: 'User not found' });
        
        // Delete associated licenses
        await License.deleteMany({ user_id: user.user_id });
        
        // Delete associated devices
        await Device.deleteMany({ user_id: user.user_id });
        
        // Delete the user
        await User.findByIdAndDelete(req.params.id);
        
        await logActivity(
            "User deleted",
            `User ID: ${user.user_id}`,
            "danger"
        );
        
        res.json({ success: true, message: "User deleted successfully" });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Business Clients
app.get('/api/business-clients', requireAdmin, async (req, res) => {
    try {
        const clients = await BusinessClient.find().select('-password').sort({ createdAt: -1 }).lean();
        const licenses = await License.find().lean();
        const allDevices = await Device.find().lean();
        const allEmployees = await BusinessEmployee.find({}, 'business_id owner_client_id').lean();
        
        const clientsWithSubscriptions = clients.map(client => {
            const clientLicenses = licenses.filter(l => l.user_id === client.client_id || l.business_id === client.client_id);
            const devicesConnected = allDevices.filter(d => d.user_id === client.client_id || d.business_id === client.client_id).length;
            const employeesCount = allEmployees.filter(e => (e.business_id || e.owner_client_id) === client.client_id).length;
            
            let totalDevicesAllowed = 0;
            const computedLicenses = clientLicenses.map(ul => {
                let status = ul.status || 'Active';
                if (client.status === 'Inactive' || client.status === 'Suspended') {
                    status = 'Blocked';
                } else if (ul.expiry_date) {
                    const expiry = new Date(ul.expiry_date);
                    expiry.setUTCHours(23, 59, 59, 999);
                    if (expiry < new Date()) {
                        status = 'Expired';
                    }
                }
                
                if (status === 'Active') {
                    totalDevicesAllowed += (ul.devices_allowed || 1);
                }
                
                return { ...ul, computedStatus: status };
            });
            return {
                ...client,
                expired: isBusinessExpired(client),
                seats_used: 0,
                employees_count: employeesCount,
                employee_limit: Number(client.employee_limit) || 10,
                allSubscriptions: computedLicenses,
                devices_connected: devicesConnected,
                total_devices_allowed: totalDevicesAllowed || ((Number(client.seats) || 5) * (Number(client.devices_per_seat) || 2))
            };
        });
        
        res.json(clientsWithSubscriptions);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/business-clients', requireAdmin, async (req, res) => {
    try {
        const {
            company_name,
            contact_name,
            email,
            phone,
            address,
            gst_number,
            password,
            plan,
            seats,
            employee_limit,
            devices_per_seat,
            features,
            price,
            start_date,
            expiry_date,
            client_id
        } = req.body || {};

        const cleanEmail = String(email || '').trim().toLowerCase();
        if (!company_name || !cleanEmail) {
            return res.status(400).json({ error: 'Company name and owner email are required.' });
        }
        const existingClient = await BusinessClient.findOne({ email: cleanEmail });
        if (existingClient) return res.status(400).json({ error: 'Business email already exists.' });

        const generated_client_id = client_id || `BC-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
        const tempPassword = String(password || '').trim() || crypto.randomBytes(9).toString('base64url');
        const hashedPassword = await bcrypt.hash(tempPassword, 10);

        const planDoc = plan ? await Plan.findOne({ name: plan }) : null;
        const resolvedSeats = Number(seats) > 0 ? Number(seats) : (planDoc?.seats || 5);
        const resolvedEmployeeLimit = Number(employee_limit) > 0 ? Number(employee_limit) : (planDoc?.employee_limit || 10);
        const resolvedDevicesPerSeat = Number(devices_per_seat) > 0 ? Number(devices_per_seat) : (planDoc?.devices_per_seat || 2);
        const resolvedFeatures = Array.isArray(features)
            ? features
            : typeof features === 'string'
                ? features.split(',').map(s => s.trim()).filter(Boolean)
                : (planDoc?.features || []);
        const resolvedPrice = price !== undefined && price !== '' ? Number(price) : (planDoc?.price || 0);
        const resolvedStart = start_date ? new Date(start_date) : new Date();
        let resolvedExpiry = expiry_date ? new Date(expiry_date) : null;
        if (!resolvedExpiry && plan && plan !== 'Trial') {
            resolvedExpiry = new Date(resolvedStart);
            const daysToAdd = (planDoc && planDoc.duration_days) ? planDoc.duration_days - 1 : 29;
            resolvedExpiry.setDate(resolvedExpiry.getDate() + daysToAdd);
        }

        if (plan) {
            const license = new License({
                license_key: `TR-${Math.random().toString(36).substring(2, 10).toUpperCase()}`,
                user_name: contact_name || company_name,
                user_email: cleanEmail,
                user_id: generated_client_id,
                business_id: generated_client_id,
                plan: plan,
                status: 'Active',
                start_date: resolvedStart,
                expiry_date: resolvedExpiry,
                devices_allowed: resolvedSeats * resolvedDevicesPerSeat
            });
            await license.save();
        }

        const newClient = new BusinessClient({
            client_id: generated_client_id,
            company_name: String(company_name).trim(),
            contact_name: String(contact_name || company_name).trim(),
            email: cleanEmail,
            phone: phone ? String(phone).trim() : undefined,
            address: address ? String(address).trim() : '',
            gst_number: gst_number ? String(gst_number).trim() : '',
            password: hashedPassword,
            must_change_password: true,
            plan: plan || 'Trial',
            seats: resolvedSeats,
            employee_limit: resolvedEmployeeLimit,
            devices_per_seat: resolvedDevicesPerSeat,
            features: resolvedFeatures,
            price: resolvedPrice,
            start_date: resolvedStart,
            expiry_date: resolvedExpiry,
            status: 'Active'
        });
        await newClient.save();

        await logActivity("New Business Client Added", `Company: ${company_name}`, "success");
        const safeObj = newClient.toObject();
        delete safeObj.password;
        res.json({ ...safeObj, temp_password: tempPassword });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.patch('/api/business-clients/:id', requireAdmin, async (req, res) => {
    try {
        const client = await BusinessClient.findById(req.params.id);
        if (!client) return res.status(404).json({ error: 'Client not found' });

        const {
            company_name, contact_name, phone, address, gst_number,
            plan, seats, employee_limit, devices_per_seat, features, price, start_date, expiry_date
        } = req.body || {};

        if (company_name !== undefined) client.company_name = String(company_name).trim();
        if (contact_name !== undefined) client.contact_name = String(contact_name).trim();
        if (phone !== undefined) client.phone = phone ? String(phone).trim() : undefined;
        if (address !== undefined) client.address = String(address).trim();
        if (gst_number !== undefined) client.gst_number = String(gst_number).trim();
        if (plan !== undefined) client.plan = plan;
        if (seats !== undefined && Number(seats) > 0) client.seats = Number(seats);
        if (employee_limit !== undefined && Number(employee_limit) > 0) client.employee_limit = Number(employee_limit);
        if (devices_per_seat !== undefined && Number(devices_per_seat) > 0) client.devices_per_seat = Number(devices_per_seat);
        if (features !== undefined) {
            client.features = Array.isArray(features)
                ? features
                : String(features).split(',').map(s => s.trim()).filter(Boolean);
        }
        if (price !== undefined && price !== '') client.price = Number(price);
        if (start_date !== undefined) client.start_date = start_date ? new Date(start_date) : null;
        if (expiry_date !== undefined) client.expiry_date = expiry_date ? new Date(expiry_date) : null;

        await client.save();

        // Sync active license if one exists
        const lic = await License.findOne({ $or: [{ business_id: client.client_id }, { user_id: client.client_id }] }).sort({ createdAt: -1 });
        if (lic) {
            lic.plan = client.plan;
            lic.devices_allowed = (client.seats || 5) * (client.devices_per_seat || 2);
            if (client.start_date) lic.start_date = client.start_date;
            if (client.expiry_date !== undefined) lic.expiry_date = client.expiry_date;
            await lic.save();
        }

        const safeObj = client.toObject();
        delete safeObj.password;
        res.json(safeObj);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/business-clients/:id/status', requireAdmin, async (req, res) => {
    try {
        const client = await BusinessClient.findById(req.params.id);
        if (!client) return res.status(404).json({ error: 'Client not found' });
        const nextStatus = req.body.status;
        client.status = nextStatus;
        if (nextStatus === 'Suspended' || nextStatus === 'Inactive') {
            client.token_version = (client.token_version || 1) + 1;
            await BusinessEmployee.updateMany(
                { $or: [{ business_id: client.client_id }, { owner_client_id: client.client_id }] },
                { $inc: { token_version: 1 } }
            );
            await User.updateMany(
                { business_id: client.client_id },
                { $inc: { token_version: 1 } }
            );
        }
        await client.save();
        const safeObj = client.toObject();
        delete safeObj.password;
        res.json(safeObj);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/business-clients/:id/reset-password', requireAdmin, async (req, res) => {
    try {
        const client = await BusinessClient.findById(req.params.id);
        if (!client) return res.status(404).json({ error: 'Client not found' });

        const tempPassword = crypto.randomBytes(9).toString('base64url');
        client.password = await bcrypt.hash(tempPassword, 10);
        client.must_change_password = true;
        client.token_version = (client.token_version || 1) + 1;
        await client.save();

        await logActivity("Owner Password Reset", `Business: ${client.company_name} (${client.client_id})`, "warning");
        res.json({
            success: true,
            company_name: client.company_name,
            email: client.email,
            temp_password: tempPassword,
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/business-clients/:id', requireAdmin, async (req, res) => {
    try {
        const client = await BusinessClient.findById(req.params.id);
        if (!client) return res.status(404).json({ error: 'Client not found' });
        
        // Delete associated user, employees, licenses, and devices
        await User.deleteMany({ $or: [{ user_id: client.client_id }, { business_id: client.client_id }] });
        await BusinessEmployee.deleteMany({ $or: [{ business_id: client.client_id }, { owner_client_id: client.client_id }] });
        await License.deleteMany({ $or: [{ business_id: client.client_id }, { user_id: client.client_id }] });
        await Device.deleteMany({ $or: [{ business_id: client.client_id }, { user_id: client.client_id }] });
        
        // Delete the business client
        await BusinessClient.findByIdAndDelete(req.params.id);
        
        await logActivity("Business Client deleted", `Client ID: ${client.client_id}`, "danger");
        
        res.json({ success: true, message: "Client deleted successfully" });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/licenses', requireAdmin, async (req, res) => {
    try {
        const { password, ...licenseData } = req.body;
        
        // If password is provided, try to create the user if they don't exist
        if (password && licenseData.user_email) {
            let user = await User.findOne({ email: licenseData.user_email });
            if (user) {
                return res.status(400).json({ error: 'This Email ID already exists.' });
            }
            if (licenseData.phone) {
                let userByPhone = await User.findOne({ phone: licenseData.phone });
                if (userByPhone) {
                    return res.status(400).json({ error: 'This Phone Number already exists.' });
                }
            }
            const hashedPassword = await bcrypt.hash(password, 10);
            user = new User({
                email: licenseData.user_email,
                name: licenseData.user_name,
                password: hashedPassword,
                user_id: licenseData.user_id,
                phone: licenseData.phone,
                status: 'Active'
            });
            await user.save();
        }

        const newLicense = new License(licenseData);
        await newLicense.save();
        
        await logActivity("New license activated", `User ID: ${newLicense.user_id} (${newLicense.plan})`, "success");
        
        res.json(newLicense);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/licenses/:id/status', requireAdmin, async (req, res) => {
    try {
        const { status } = req.body;
        const license = await License.findByIdAndUpdate(req.params.id, { status }, { new: true });
        res.json(license);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Devices
app.get('/api/devices', requireAdmin, async (req, res) => {
    try {
        const devices = await Device.find().sort({ createdAt: -1 });
        res.json(devices);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Transactions
app.get('/api/transactions', requireAdmin, async (req, res) => {
    try {
        const transactions = await Transaction.find().sort({ createdAt: -1 });
        res.json(transactions);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Plans
app.get('/api/plans', async (req, res) => {
    try {
        const plans = await Plan.find().sort({ createdAt: 1 });
        res.json(plans);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/plans', requireAdmin, async (req, res) => {
    try {
        const newPlan = new Plan(req.body);
        await newPlan.save();
        res.json(newPlan);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/plans/:id', requireAdmin, async (req, res) => {
    try {
        const updated = await Plan.findByIdAndUpdate(req.params.id, req.body, { new: true });
        res.json(updated);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Purchases
app.post('/api/purchase', requireAdmin, async (req, res) => {
    try {
        const { user_id, plan_name, duration_days, name, email } = req.body;
        
        // Find existing user and make Active, or create new user
        let user = await User.findOne({ user_id });
        if (!user) {
            user = new User({ user_id, name, email, status: 'Active' });
        } else {
            user.status = 'Active';
            if (name) user.name = name;
            if (email) user.email = email;
        }
        await user.save();
        
        // Calculate expiry date
        const expiryDate = new Date();
        const daysToAdd = duration_days ? duration_days - 1 : 29;
        expiryDate.setDate(expiryDate.getDate() + daysToAdd);

        // Create or update license
        let license = await License.findOne({ user_id });
        const expiryDateString = expiryDate.toISOString().split('T')[0]; // YYYY-MM-DD
        if (license) {
            license.plan = plan_name;
            license.status = 'Active';
            license.expiry_date = expiryDateString;
            await license.save();
            await logActivity("License renewed", `User ${user.email} renewed ${plan_name}`, "primary");
        } else {
            license = new License({
                license_key: `TR-${Math.random().toString(36).substring(2, 10).toUpperCase()}`,
                user_name: user.name || user.email || 'Unknown',
                user_email: user.email || 'Unknown',
                user_id: user.user_id,
                plan: plan_name,
                status: 'Active',
                expiry_date: expiryDateString
            });
            await license.save();
            await logActivity("New license purchased", `User ${user.email} purchased ${plan_name}`, "success");
        }

        res.json({ success: true, license });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/plans/:id', requireAdmin, async (req, res) => {
    try {
        await Plan.findByIdAndDelete(req.params.id);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Activities
app.get('/api/activities', requireAdmin, async (req, res) => {
    try {
        const activities = await Activity.find().sort({ createdAt: -1 }).limit(50);
        res.json(activities);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Contact Settings
app.get('/api/contact-settings', async (req, res) => {
    try {
        let settings = await ContactSettings.findOne();
        if (!settings) {
            settings = new ContactSettings();
            await settings.save();
        }
        res.json(settings);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/contact-settings', requireAdmin, async (req, res) => {
    try {
        const { emails, phones, locations } = req.body;
        let settings = await ContactSettings.findOne();
        if (!settings) {
            settings = new ContactSettings();
        }
        if (emails !== undefined) settings.emails = emails;
        if (phones !== undefined) settings.phones = phones;
        if (locations !== undefined) settings.locations = locations;
        
        settings.updatedAt = Date.now();
        await settings.save();
        
        await logActivity("Contact Settings Updated", `Admin updated contact information`, "primary");
        
        res.json(settings);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Messages (Contact Form)
app.get('/api/messages', requireAdmin, async (req, res) => {
    try {
        const messages = await Message.find().sort({ createdAt: -1 });
        res.json(messages);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/messages', publicMessageLimiter, async (req, res) => {
    try {
        const newMessage = new Message(req.body);
        await newMessage.save();
        await logActivity("New Message Received", `Message from ${newMessage.email}`, "primary");
        res.json(newMessage);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/messages/:id/status', requireAdmin, async (req, res) => {
    try {
        const { status } = req.body;
        const message = await Message.findByIdAndUpdate(req.params.id, { status }, { new: true });
        res.json(message);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/messages/pending/count', requireAdmin, async (req, res) => {
    try {
        const count = await Message.countDocuments({ status: 'Unread' });
        res.json({ count });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Analytics Summary
app.get('/api/analytics/summary', requireAdmin, async (req, res) => {
    try {
        const totalSubscribers = await User.countDocuments({ status: { $ne: 'Inactive' } });
        const allLicenses = await License.find().lean();
        const allUsers = await User.find().lean();
        
        const userMap = {};
        allUsers.forEach(u => {
            userMap[u.user_id] = u;
        });
        
        let activeLicensesCount = 0;
        
        for (const license of allLicenses) {
            const user = userMap[license.user_id];
            let isActive = false;
            
            if (user && user.status === 'Inactive') {
                // Blocked
            } else if (license.expiry_date) {
                const expiry = new Date(license.expiry_date);
                expiry.setUTCHours(23, 59, 59, 999);
                if (expiry >= new Date()) {
                    isActive = true;
                }
            } else {
                isActive = true; // No expiry date means active
            }
            
            if (isActive) {
                activeLicensesCount++;
            }
        }
        
        const activeLicenses = activeLicensesCount;
        
        // Message Stats
        const totalMessages = await Message.countDocuments();
        const pendingMessages = await Message.countDocuments({ status: 'Unread' });

        const period = req.query.period || 'month'; // 'month', 'year'
        const chartData = [];

        if (period === 'year') {
            // "This Year" - Current calendar year from Jan to current month
            const today = new Date();
            const currentMonth = today.getMonth(); // 0 to 11
            
            for (let i = 0; i <= currentMonth; i++) {
                const d = new Date(today.getFullYear(), i, 1);
                
                const nextMonth = new Date(today.getFullYear(), i + 1, 1);
                
                const count = await License.countDocuments({
                    createdAt: { $gte: d, $lt: nextMonth }
                });
                
                chartData.push({
                    name: d.toLocaleDateString('en-US', { month: 'short' }),
                    value: count
                });
            }
        } else {
            // "This Month" - Current calendar month from 1st to today
            const today = new Date();
            const currentDay = today.getDate(); // 1 to 31
            
            for (let i = 1; i <= currentDay; i++) {
                const d = new Date();
                d.setDate(i);
                d.setHours(0,0,0,0);
                
                const nextDay = new Date(d);
                nextDay.setDate(nextDay.getDate() + 1);
                
                const count = await License.countDocuments({
                    createdAt: { $gte: d, $lt: nextDay }
                });
                
                chartData.push({
                    name: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
                    value: count
                });
            }
        }

        res.json({
            totalSubscribers,
            activeLicenses,
            totalMessages,
            pendingMessages,
            chartData
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});


// ============================================================================
// Admin Security Auth Routes
// ============================================================================
app.post('/api/admin/login', authLimiter, async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const expectedEmail = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    const expectedPassword = String(process.env.ADMIN_PASSWORD || '');
    if (!expectedEmail || !expectedPassword) {
        return res.status(503).json({ error: 'Admin authentication is not configured.' });
    }
    if (email !== expectedEmail || password !== expectedPassword) {
        return res.status(401).json({ error: 'Invalid admin email or password.' });
    }
    const token = signAuthToken({ scope: 'admin', email, name: 'Super Admin' });
    const csrfToken = setSessionCookies(res, ADMIN_COOKIE_NAME, token, 7 * 24 * 60 * 60 * 1000);
    res.json({ token, csrfToken, admin: { email, name: 'Super Admin' } });
});

app.post('/api/admin/logout', (req, res) => {
    clearSessionCookies(res, ADMIN_COOKIE_NAME);
    res.json({ success: true });
});

app.get('/api/admin/me', requireAdmin, (req, res) => {
    res.json({ admin: { email: req.adminUser.email, name: req.adminUser.name } });
});

// ============================================================================
// Business Owner & Employee Portal Auth + Role-Restricted Routes
// ============================================================================
app.post('/api/business/register', requireAdmin, authLimiter, async (req, res) => {
    try {
        const { company_name, contact_name, email, password, phone } = req.body || {};
        const cleanEmail = String(email || '').trim().toLowerCase();
        if (!company_name || !cleanEmail || !password) {
            return res.status(400).json({ error: 'Company name, email, and password are required.' });
        }
        const existingClient = await BusinessClient.findOne({ email: cleanEmail });
        if (existingClient) return res.status(400).json({ error: 'Business email already registered.' });

        const client_id = `BC-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
        const hashedPassword = await bcrypt.hash(String(password), 10);
        const created = new BusinessClient({
            client_id,
            company_name: String(company_name).trim(),
            contact_name: String(contact_name || company_name).trim(),
            email: cleanEmail,
            phone: phone ? String(phone).trim() : undefined,
            password: hashedPassword,
            plan: 'Trial',
            status: 'Active',
        });
        await created.save();

        const token = signAuthToken({
            scope: 'business',
            role: 'owner',
            business_id: created.client_id,
            owner_client_id: created.client_id,
            email: created.email,
            name: created.contact_name || created.company_name,
            company_name: created.company_name,
            must_change_password: false,
        });
        res.json({
            token,
            account: {
                role: 'owner',
                business_id: created.client_id,
                owner_client_id: created.client_id,
                company_name: created.company_name,
                name: created.contact_name || created.company_name,
                email: created.email,
                must_change_password: false,
                restrictions: {
                    canManageBilling: true,
                    canManageEmployees: true,
                    canManageLicenses: true,
                    canViewAnalytics: true,
                },
            },
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/business/login', authLimiter, async (req, res) => {
    try {
        const rawIdentifier = String(req.body?.email || req.body?.userId || '').trim();
        const cleanEmail = rawIdentifier.toLowerCase();
        const password = String(req.body?.password || '');
        const keepSignedIn = Boolean(req.body?.keepSignedIn);
        const cookieMaxAge = keepSignedIn ? 30 * 24 * 60 * 60 * 1000 : null;
        if (!cleanEmail || !password) {
            return res.status(400).json({ error: 'User ID / Email and password are required.' });
        }

        // 1. Try Business Owner login (by email or client_id)
        const owner = await BusinessClient.findOne({
            $or: [{ email: cleanEmail }, { client_id: rawIdentifier }],
        });
        if (owner) {
            if (owner.status === 'Suspended' || owner.status === 'Inactive') {
                return res.status(403).json({ error: 'Business account is suspended. Contact Admin.' });
            }
            let valid = false;
            if (owner.password) {
                valid = await bcrypt.compare(password, owner.password);
            } else {
                const linkedUser = await User.findOne({ email: cleanEmail });
                if (linkedUser?.password) valid = await bcrypt.compare(password, linkedUser.password);
            }
            if (!valid) return res.status(401).json({ error: 'Invalid email or password.' });

            const account = {
                role: 'owner',
                business_id: owner.client_id,
                owner_client_id: owner.client_id,
                company_name: owner.company_name,
                name: owner.contact_name || owner.company_name,
                email: owner.email,
                must_change_password: Boolean(owner.must_change_password),
                restrictions: {
                    canManageBilling: true,
                    canManageEmployees: true,
                    canManageLicenses: true,
                    canViewAnalytics: true,
                },
            };
            const token = signAuthToken({ scope: 'business', tv: owner.token_version || 1, ...account });
            const csrfToken = setSessionCookies(res, BUSINESS_COOKIE_NAME, token, cookieMaxAge);
            return res.json({ token, csrfToken, account });
        }

        // 2. Try Business Employee login (by email or employee_id)
        const emp = await BusinessEmployee.findOne({
            $or: [{ email: cleanEmail }, { employee_id: rawIdentifier }],
        });
        if (!emp) return res.status(401).json({ error: 'Invalid User ID / Email or password.' });
        if (emp.status === 'Suspended') {
            return res.status(403).json({ error: 'Employee account is suspended by Business Owner.' });
        }
        const ok = await bcrypt.compare(password, emp.password);
        if (!ok) return res.status(401).json({ error: 'Invalid email or password.' });

        const bizId = emp.business_id || emp.owner_client_id;
        const parentCompany = await BusinessClient.findOne({ client_id: bizId });
        const account = {
            role: 'employee',
            employee_id: emp.employee_id,
            business_id: bizId,
            owner_client_id: emp.owner_client_id,
            company_name: parentCompany?.company_name || 'Company',
            name: emp.name,
            email: emp.email,
            department: emp.department,
            must_change_password: Boolean(emp.must_change_password),
            restrictions: emp.restrictions,
        };
        const token = signAuthToken({ scope: 'business', tv: emp.token_version || 1, ...account });
        const csrfToken = setSessionCookies(res, BUSINESS_COOKIE_NAME, token, cookieMaxAge);
        return res.json({ token, csrfToken, account });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/business/logout', (req, res) => {
    clearSessionCookies(res, BUSINESS_COOKIE_NAME);
    res.json({ success: true });
});

app.post('/api/business/change-password', requireBusiness, authLimiter, async (req, res) => {
    try {
        const currentPassword = String(req.body?.current_password || '');
        const newPassword = String(req.body?.new_password || '');
        if (!currentPassword || newPassword.length < 8) {
            return res.status(400).json({ error: 'Current password and a new password (min 8 chars) are required.' });
        }
        const bizId = req.businessUser.business_id || req.businessUser.owner_client_id;
        let nextTv = 1;
        if (req.businessUser.role === 'owner') {
            const owner = await BusinessClient.findOne({ client_id: bizId });
            if (!owner) return res.status(404).json({ error: 'Business owner not found.' });
            const ok = owner.password ? await bcrypt.compare(currentPassword, owner.password) : false;
            if (!ok) return res.status(400).json({ error: 'Current password is incorrect.' });
            owner.password = await bcrypt.hash(newPassword, 10);
            owner.must_change_password = false;
            owner.token_version = (owner.token_version || 1) + 1;
            nextTv = owner.token_version;
            await owner.save();
        } else {
            const emp = await BusinessEmployee.findOne({
                employee_id: req.businessUser.employee_id,
                $or: [{ business_id: bizId }, { owner_client_id: bizId }],
            });
            if (!emp) return res.status(404).json({ error: 'Employee not found.' });
            const ok = await bcrypt.compare(currentPassword, emp.password);
            if (!ok) return res.status(400).json({ error: 'Current password is incorrect.' });
            emp.password = await bcrypt.hash(newPassword, 10);
            emp.must_change_password = false;
            emp.token_version = (emp.token_version || 1) + 1;
            nextTv = emp.token_version;
            await emp.save();
        }
        const updatedAccount = { ...req.businessUser, must_change_password: false };
        delete updatedAccount.exp;
        delete updatedAccount.scope;
        delete updatedAccount.tv;
        const token = signAuthToken({ scope: 'business', tv: nextTv, ...updatedAccount });
        if (req.cookies?.[BUSINESS_COOKIE_NAME]) {
            setSessionCookies(res, BUSINESS_COOKIE_NAME, token, null);
        }
        res.json({ success: true, token, account: updatedAccount });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/business/me', requireBusiness, (req, res) => {
    res.json({ account: req.businessUser });
});

app.get('/api/business/dashboard', requireBusiness, async (req, res) => {
    try {
        const bizId = req.businessUser.business_id || req.businessUser.owner_client_id;
        const owner = await BusinessClient.findOne({ client_id: bizId });
        const licenses = await License.find({
            $or: [{ business_id: bizId }, { user_id: bizId }, ...(owner?.email ? [{ user_email: owner.email }] : [])],
        });
        const devices = await Device.find({
            $or: [{ business_id: bizId }, { user_id: bizId }],
        });
        const employees = req.businessUser.role === 'owner'
            ? await BusinessEmployee.find({ $or: [{ business_id: bizId }, { owner_client_id: bizId }] }).select('-password')
            : [];
        const seatsUsed = await User.countDocuments({ role: 'customer', business_id: bizId });
        res.json({
            company: owner ? {
                company_name: owner.company_name,
                plan: owner.plan,
                status: owner.status,
                seats: owner.seats || 5,
                seats_used: seatsUsed,
                employee_limit: owner.employee_limit || 10,
                devices_per_seat: owner.devices_per_seat || 2,
                features: owner.features || [],
                price: owner.price || 0,
                start_date: owner.start_date || null,
                expiry_date: owner.expiry_date || null,
                expired: req.businessPlan?.expired || false,
            } : null,
            licenses,
            devices,
            employees,
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/business/employees', requireBusinessOwner, async (req, res) => {
    try {
        const bizId = req.businessUser.business_id || req.businessUser.owner_client_id;
        const employees = await BusinessEmployee.find({
            $or: [{ business_id: bizId }, { owner_client_id: bizId }],
        }).select('-password').sort({ createdAt: -1 });
        res.json(employees);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/business/employees', requireBusinessOwner, async (req, res) => {
    try {
        if (req.businessPlan?.expired) {
            return res.status(403).json({ error: 'Business plan has expired. Contact Admin to renew.', code: 'PLAN_EXPIRED' });
        }
        const { name, email, password, department, restrictions, must_change_password } = req.body || {};
        const cleanEmail = String(email || '').trim().toLowerCase();
        if (!name || !cleanEmail || !password) {
            return res.status(400).json({ error: 'Name, email, and password are required.' });
        }
        const bizId = req.businessUser.business_id || req.businessUser.owner_client_id;
        const currentEmployees = await BusinessEmployee.countDocuments({
            $or: [{ business_id: bizId }, { owner_client_id: bizId }],
        });
        if (currentEmployees >= (req.businessPlan?.employee_limit || 10)) {
            return res.status(403).json({ error: 'Employee limit reached for your current plan.', code: 'EMPLOYEE_LIMIT_REACHED' });
        }
        const exists = await BusinessEmployee.findOne({ email: cleanEmail });
        if (exists) return res.status(400).json({ error: 'Employee email already exists.' });
        const hashedPassword = await bcrypt.hash(String(password), 10);
        const emp = new BusinessEmployee({
            employee_id: `EMP-${Math.random().toString(36).substring(2, 8).toUpperCase()}`,
            owner_client_id: bizId,
            business_id: bizId,
            name: String(name).trim(),
            email: cleanEmail,
            password: hashedPassword,
            must_change_password: Boolean(must_change_password),
            department: String(department || 'Studio').trim(),
            restrictions: {
                canManageBilling: false,
                canManageEmployees: false,
                canManageLicenses: Boolean(restrictions?.canManageLicenses),
                canManageCustomers: Boolean(restrictions?.canManageCustomers),
                canViewAnalytics: restrictions?.canViewAnalytics !== false,
            },
        });
        await emp.save();
        const safe = emp.toObject();
        delete safe.password;
        res.json(safe);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.patch('/api/business/employees/:id', requireBusinessOwner, async (req, res) => {
    try {
        const { status, department, restrictions } = req.body || {};
        const update = {};
        if (status) update.status = status;
        if (department !== undefined) update.department = department;
        if (restrictions) update.restrictions = restrictions;
        const bizId = req.businessUser.business_id || req.businessUser.owner_client_id;
        const updated = await BusinessEmployee.findOneAndUpdate(
            { employee_id: req.params.id, $or: [{ business_id: bizId }, { owner_client_id: bizId }] },
            update,
            { new: true }
        ).select('-password');
        if (!updated) return res.status(404).json({ error: 'Employee not found.' });
        res.json(updated);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/business/employees/:id', requireBusinessOwner, async (req, res) => {
    try {
        const bizId = req.businessUser.business_id || req.businessUser.owner_client_id;
        const deleted = await BusinessEmployee.findOneAndDelete({
            employee_id: req.params.id,
            $or: [{ business_id: bizId }, { owner_client_id: bizId }],
        });
        if (!deleted) return res.status(404).json({ error: 'Employee not found.' });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ============================================================================
// Business Portal Customers (Owner + Employees with canManageCustomers)
// ============================================================================
app.get('/api/business/customers', requireCustomerManager, async (req, res) => {
    try {
        const bizId = req.businessUser.business_id || req.businessUser.owner_client_id;
        const search = String(req.query.search || '').trim();
        const statusFilter = String(req.query.status || 'All');
        const page = Math.max(1, Number(req.query.page) || 1);
        const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 10));

        const filter = { role: 'customer', business_id: bizId };
        if (statusFilter === 'Active') filter.status = 'Active';
        if (statusFilter === 'Blocked' || statusFilter === 'Inactive') filter.status = 'Inactive';
        if (search) {
            const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const rx = new RegExp(escaped, 'i');
            filter.$or = [{ name: rx }, { email: rx }, { phone: rx }, { user_id: rx }];
        }

        const [customers, total, seatsUsed] = await Promise.all([
            User.find(filter).select('-password').sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
            User.countDocuments(filter),
            User.countDocuments({ role: 'customer', business_id: bizId }),
        ]);

        res.json({
            customers,
            total,
            page,
            limit,
            totalPages: Math.max(1, Math.ceil(total / limit)),
            seatsUsed,
            seatLimit: req.businessPlan?.seats || 5,
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/business/customers', requireCustomerManager, async (req, res) => {
    try {
        if (req.businessPlan?.expired) {
            return res.status(403).json({ error: 'Business plan has expired. Contact Admin to renew.', code: 'PLAN_EXPIRED' });
        }
        const bizId = req.businessUser.business_id || req.businessUser.owner_client_id;
        const seatsUsed = await User.countDocuments({ role: 'customer', business_id: bizId });
        const seatLimit = req.businessPlan?.seats || 5;
        if (seatsUsed >= seatLimit) {
            return res.status(403).json({ error: 'Customer seat limit reached for your current plan.', code: 'SEAT_LIMIT_REACHED' });
        }

        const name = String(req.body?.name || '').trim();
        const email = normalizeEmail(req.body?.email || '');
        const phone = String(req.body?.phone || '').trim();
        if (!name || !email) {
            return res.status(400).json({ error: 'Customer name and email are required.' });
        }
        if (!email.includes('@')) {
            return res.status(400).json({ error: 'Invalid email address.' });
        }
        if (phone && !/^\d{10}$/.test(phone)) {
            return res.status(400).json({ error: 'Phone number must be 10 digits.' });
        }

        const dupQuery = [{ email: buildCaseInsensitiveEmailFilter(email) }];
        if (phone) dupQuery.push({ phone });
        const existing = await User.findOne({ $or: dupQuery }).lean();
        if (existing) {
            return res.status(400).json({ error: 'Email or phone already in use by another account.' });
        }

        const user_id = `CUST-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
        const tempPassword = crypto.randomBytes(9).toString('base64url');
        const hashedPassword = await bcrypt.hash(tempPassword, 10);

        const customer = new User({
            user_id,
            name,
            email,
            phone: phone || undefined,
            password: hashedPassword,
            role: 'customer',
            business_id: bizId,
            must_change_password: true,
            token_version: 1,
            created_by: req.businessUser.email || req.businessUser.employee_id || bizId,
            status: 'Active',
        });
        await customer.save();

        const safe = customer.toObject();
        delete safe.password;
        res.json({
            customer: safe,
            temp_password: tempPassword,
            seatsUsed: seatsUsed + 1,
            seatLimit,
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.patch('/api/business/customers/:id', requireCustomerManager, async (req, res) => {
    try {
        const bizId = req.businessUser.business_id || req.businessUser.owner_client_id;
        const customer = await User.findOne({ _id: req.params.id, role: 'customer', business_id: bizId });
        if (!customer) return res.status(404).json({ error: 'Customer not found.' });

        const { name, email, phone } = req.body || {};
        if (name !== undefined) customer.name = String(name).trim();
        if (email !== undefined) {
            const cleanEmail = normalizeEmail(email);
            if (!cleanEmail || !cleanEmail.includes('@')) return res.status(400).json({ error: 'Invalid email address.' });
            const dup = await User.findOne({ email: buildCaseInsensitiveEmailFilter(cleanEmail), _id: { $ne: customer._id } }).lean();
            if (dup) return res.status(400).json({ error: 'Email already in use.' });
            customer.email = cleanEmail;
        }
        if (phone !== undefined) {
            const cleanPhone = String(phone).trim();
            if (cleanPhone && !/^\d{10}$/.test(cleanPhone)) return res.status(400).json({ error: 'Phone number must be 10 digits.' });
            if (cleanPhone) {
                const dupP = await User.findOne({ phone: cleanPhone, _id: { $ne: customer._id } }).lean();
                if (dupP) return res.status(400).json({ error: 'Phone already in use.' });
                customer.phone = cleanPhone;
            } else {
                customer.phone = undefined;
            }
        }
        await customer.save();
        const safe = customer.toObject();
        delete safe.password;
        res.json(safe);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/business/customers/:id/status', requireCustomerManager, async (req, res) => {
    try {
        const bizId = req.businessUser.business_id || req.businessUser.owner_client_id;
        const customer = await User.findOne({ _id: req.params.id, role: 'customer', business_id: bizId });
        if (!customer) return res.status(404).json({ error: 'Customer not found.' });

        const nextStatus = req.body?.status === 'Inactive' || req.body?.status === 'Blocked' ? 'Inactive' : 'Active';
        customer.status = nextStatus;
        if (nextStatus === 'Inactive') {
            customer.token_version = (customer.token_version || 1) + 1;
        }
        await customer.save();
        const safe = customer.toObject();
        delete safe.password;
        res.json(safe);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/business/customers/:id/reset-password', requireCustomerManager, async (req, res) => {
    try {
        const bizId = req.businessUser.business_id || req.businessUser.owner_client_id;
        const customer = await User.findOne({ _id: req.params.id, role: 'customer', business_id: bizId });
        if (!customer) return res.status(404).json({ error: 'Customer not found.' });

        const tempPassword = crypto.randomBytes(9).toString('base64url');
        customer.password = await bcrypt.hash(tempPassword, 10);
        customer.must_change_password = true;
        customer.token_version = (customer.token_version || 1) + 1;
        await customer.save();

        res.json({
            success: true,
            user_id: customer.user_id,
            name: customer.name,
            email: customer.email,
            temp_password: tempPassword,
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/business/customers/:id', requireCustomerManager, async (req, res) => {
    try {
        const bizId = req.businessUser.business_id || req.businessUser.owner_client_id;
        const customer = await User.findOneAndDelete({ _id: req.params.id, role: 'customer', business_id: bizId });
        if (!customer) return res.status(404).json({ error: 'Customer not found.' });
        await Device.deleteMany({ user_id: customer.user_id });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/business/customers/:id/devices', requireCustomerManager, async (req, res) => {
    try {
        const bizId = req.businessUser.business_id || req.businessUser.owner_client_id;
        const customer = await User.findOne({ _id: req.params.id, role: 'customer', business_id: bizId }).lean();
        if (!customer) return res.status(404).json({ error: 'Customer not found.' });
        const devices = await Device.find({ user_id: customer.user_id }).sort({ last_seen: -1 }).lean();
        res.json({ customer: { _id: customer._id, user_id: customer.user_id, name: customer.name }, devices });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/business/devices/:deviceId', requireCustomerManager, async (req, res) => {
    try {
        const bizId = req.businessUser.business_id || req.businessUser.owner_client_id;
        const device = await Device.findOne({ device_id: req.params.deviceId });
        if (!device) return res.status(404).json({ error: 'Device not found.' });

        const ownerUser = await User.findOne({ user_id: device.user_id, business_id: bizId }).lean();
        if (device.business_id !== bizId && !ownerUser) {
            return res.status(404).json({ error: 'Device not found.' });
        }
        await Device.deleteOne({ _id: device._id });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ============================================================================
// Phase 5: Business Plans, Customer Subscriptions, Billing, Invoices, Downloads
// ============================================================================
async function generateSequentialInvoiceNumber() {
    const counter = await Counter.findOneAndUpdate(
        { _id: 'invoice_seq' },
        { $inc: { seq: 1 } },
        { upsert: true, new: true }
    );
    const year = new Date().getUTCFullYear();
    return `INV-${year}-${String(counter.seq).padStart(4, '0')}`;
}

async function createInvoiceForBusiness({ business, description, amount, payment_method = 'Manual', payment_reference = '', status = 'Paid' }) {
    const settings = (await BillingSettings.findOne().lean()) || {};
    const subtotal = Math.max(0, Number(amount) || 0);
    const hasTax = Boolean(settings.gst_number && Number(settings.tax_rate_percent) > 0);
    const taxRate = hasTax ? Number(settings.tax_rate_percent) : 0;
    const taxAmount = hasTax ? Math.round(subtotal * (taxRate / 100) * 100) / 100 : 0;
    const total = Math.round((subtotal + taxAmount) * 100) / 100;
    const invoice_number = await generateSequentialInvoiceNumber();

    const invoice = new Invoice({
        invoice_number,
        business_id: business.client_id,
        seller_name: settings.company_name || '',
        seller_address: settings.address || '',
        seller_email: settings.email || '',
        seller_phone: settings.phone || '',
        seller_gst: settings.gst_number || '',
        company_name: business.company_name,
        buyer_email: business.email || '',
        buyer_address: business.address || '',
        buyer_gst: business.gst_number || '',
        description,
        subtotal,
        tax_rate_percent: taxRate,
        tax_amount: taxAmount,
        total,
        payment_method,
        payment_reference,
        paid_at: status === 'Paid' ? new Date() : null,
        status,
    });
    await invoice.save();
    return invoice;
}

// Owner Plans
app.get('/api/business/plans', requireCustomerManager, async (req, res) => {
    try {
        const bizId = req.businessUser.business_id || req.businessUser.owner_client_id;
        const plans = await BusinessPlan.find({ business_id: bizId }).sort({ createdAt: -1 }).lean();
        res.json(plans);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/business/plans', requireBusinessOwner, async (req, res) => {
    try {
        if (req.businessPlan?.expired) {
            return res.status(403).json({ error: 'Business plan has expired.', code: 'PLAN_EXPIRED' });
        }
        const bizId = req.businessUser.business_id || req.businessUser.owner_client_id;
        const name = String(req.body?.name || '').trim();
        const duration_days = Number(req.body?.duration_days);
        const price = Number(req.body?.price);
        const device_limit = Number(req.body?.device_limit);
        const rawFeatures = Array.isArray(req.body?.features)
            ? req.body.features
            : String(req.body?.features || '').split(',').map(s => s.trim()).filter(Boolean);

        if (!name || !Number.isFinite(duration_days) || duration_days < 1 || !Number.isFinite(price) || price < 0 || !Number.isFinite(device_limit) || device_limit < 1) {
            return res.status(400).json({ error: 'Valid name, duration_days, price, and device_limit are required.' });
        }
        const maxDevicesPerSeat = req.businessPlan?.devices_per_seat || 2;
        if (device_limit > maxDevicesPerSeat) {
            return res.status(403).json({
                error: `Device limit (${device_limit}) exceeds your business plan limit (${maxDevicesPerSeat} devices per seat).`,
                code: 'DEVICE_LIMIT_EXCEEDS_PLAN',
            });
        }
        const allowedFeatures = req.businessPlan?.features || [];
        if (allowedFeatures.length > 0 && rawFeatures.some((f) => !allowedFeatures.includes(f))) {
            return res.status(403).json({
                error: `Requested features exceed your business plan features (${allowedFeatures.join(', ')}).`,
                code: 'FEATURE_NOT_ALLOWED',
            });
        }

        const created = new BusinessPlan({
            business_id: bizId,
            name,
            duration_days,
            price,
            device_limit,
            features: rawFeatures,
            created_by: req.businessUser.email || bizId,
        });
        await created.save();
        res.json(created);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/business/plans/:id', requireBusinessOwner, async (req, res) => {
    try {
        const bizId = req.businessUser.business_id || req.businessUser.owner_client_id;
        const deleted = await BusinessPlan.findOneAndDelete({ _id: req.params.id, business_id: bizId });
        if (!deleted) return res.status(404).json({ error: 'Plan not found.' });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Customer Subscriptions
app.get('/api/business/subscriptions', requireCustomerManager, async (req, res) => {
    try {
        const bizId = req.businessUser.business_id || req.businessUser.owner_client_id;
        const subs = await CustomerSubscription.find({ business_id: bizId }).sort({ createdAt: -1 }).lean();
        const now = new Date();
        const sevenDays = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
        const reminders = subs
            .filter((s) => s.status === 'Active' && s.expiry_date && new Date(s.expiry_date) <= sevenDays)
            .map((s) => ({
                _id: s._id,
                customer_user_id: s.customer_user_id,
                plan_name: s.plan_name,
                expiry_date: s.expiry_date,
                expired: new Date(s.expiry_date) < now,
            }));
        res.json({ subscriptions: subs, reminders });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/business/subscriptions', requireCustomerManager, async (req, res) => {
    try {
        if (req.businessPlan?.expired) {
            return res.status(403).json({ error: 'Business plan has expired.', code: 'PLAN_EXPIRED' });
        }
        const bizId = req.businessUser.business_id || req.businessUser.owner_client_id;
        const { customer_id, plan_id } = req.body || {};
        const [customer, plan] = await Promise.all([
            User.findOne({ _id: customer_id, role: 'customer', business_id: bizId }).lean(),
            BusinessPlan.findOne({ _id: plan_id, business_id: bizId }).lean(),
        ]);
        if (!customer) return res.status(404).json({ error: 'Customer not found.' });
        if (!plan) return res.status(404).json({ error: 'Plan not found.' });

        await CustomerSubscription.updateMany(
            { business_id: bizId, customer_user_id: customer.user_id, status: { $in: ['Active', 'Paused'] } },
            { status: 'Cancelled' }
        );

        const start = new Date();
        const expiry = new Date(start);
        expiry.setDate(expiry.getDate() + plan.duration_days);

        const sub = new CustomerSubscription({
            business_id: bizId,
            customer_id: customer._id,
            customer_user_id: customer.user_id,
            plan_id: plan._id,
            plan_name: plan.name,
            price: plan.price,
            device_limit: plan.device_limit,
            features: plan.features,
            status: 'Active',
            start_date: start,
            expiry_date: expiry,
        });
        await sub.save();
        res.json(sub);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/business/subscriptions/:id/renew', requireCustomerManager, async (req, res) => {
    try {
        const bizId = req.businessUser.business_id || req.businessUser.owner_client_id;
        const sub = await CustomerSubscription.findOne({ _id: req.params.id, business_id: bizId });
        if (!sub) return res.status(404).json({ error: 'Subscription not found.' });
        const plan = sub.plan_id ? await BusinessPlan.findOne({ _id: sub.plan_id, business_id: bizId }).lean() : null;
        const days = Number(req.body?.duration_days) > 0 ? Number(req.body.duration_days) : (plan?.duration_days || 30);
        const base = sub.expiry_date && new Date(sub.expiry_date) > new Date() ? new Date(sub.expiry_date) : new Date();
        base.setDate(base.getDate() + days);
        sub.expiry_date = base;
        sub.status = 'Active';
        await sub.save();
        res.json(sub);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/business/subscriptions/:id/status', requireCustomerManager, async (req, res) => {
    try {
        const bizId = req.businessUser.business_id || req.businessUser.owner_client_id;
        const sub = await CustomerSubscription.findOne({ _id: req.params.id, business_id: bizId });
        if (!sub) return res.status(404).json({ error: 'Subscription not found.' });
        const nextStatus = req.body?.status;
        if (!['Active', 'Paused', 'Cancelled'].includes(nextStatus)) {
            return res.status(400).json({ error: 'Invalid subscription status.' });
        }
        sub.status = nextStatus;
        await sub.save();
        res.json(sub);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Business Billing, Requests & Invoices
app.get('/api/business/billing', requireBusinessOwner, async (req, res) => {
    try {
        const bizId = req.businessUser.business_id || req.businessUser.owner_client_id;
        const [owner, requests, invoices, billingSettings] = await Promise.all([
            BusinessClient.findOne({ client_id: bizId }).select('-password').lean(),
            BillingRequest.find({ business_id: bizId }).sort({ createdAt: -1 }).lean(),
            Invoice.find({ business_id: bizId }).sort({ createdAt: -1 }).lean(),
            BillingSettings.findOne().lean(),
        ]);
        res.json({
            business: owner,
            requests,
            invoices,
            billingSettings: billingSettings || { company_name: '', address: '', email: '', phone: '', gst_number: '', tax_rate_percent: 0 },
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/business/billing-requests', requireBusinessOwner, async (req, res) => {
    try {
        const bizId = req.businessUser.business_id || req.businessUser.owner_client_id;
        const owner = await BusinessClient.findOne({ client_id: bizId }).lean();
        const { type, requested_plan, requested_seats, notes } = req.body || {};
        if (!['upgrade', 'extra_seats'].includes(type)) {
            return res.status(400).json({ error: 'Request type must be upgrade or extra_seats.' });
        }
        const created = new BillingRequest({
            business_id: bizId,
            company_name: owner?.company_name || '',
            requested_by: req.businessUser.email || '',
            type,
            requested_plan: String(requested_plan || '').trim(),
            requested_seats: Number(requested_seats) || 0,
            notes: String(notes || '').trim(),
            status: 'Pending',
        });
        await created.save();
        res.json(created);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Downloads (only real installers existing on disk)
app.get('/api/business/downloads', requireBusiness, (req, res) => {
    try {
        const pkgPath = path.join(__dirname, '../desktop/package.json');
        const pkg = fs.existsSync(pkgPath) ? JSON.parse(fs.readFileSync(pkgPath, 'utf8')) : { version: '0.0.0' };
        const distDir = process.env.DOWNLOADS_DIR || path.join(__dirname, '../desktop/dist');
        const installers = [];

        if (fs.existsSync(distDir)) {
            const entries = fs.readdirSync(distDir, { withFileTypes: true });
            for (const ent of entries) {
                if (ent.isFile() && /\.(dmg|exe|AppImage|zip)$/i.test(ent.name)) {
                    const stat = fs.statSync(path.join(distDir, ent.name));
                    installers.push({
                        filename: ent.name,
                        platform: /\.exe$/i.test(ent.name) ? 'Windows' : /\.dmg$/i.test(ent.name) ? 'macOS' : 'Desktop',
                        sizeBytes: stat.size,
                        downloadable: true,
                        signed: false,
                        signingNote: 'Unsigned local build',
                    });
                }
            }
            const macApp = path.join(distDir, 'mac-arm64', 'My Studio.app');
            if (fs.existsSync(macApp)) {
                installers.push({
                    filename: 'mac-arm64/My Studio.app',
                    platform: 'macOS (arm64 unpackaged .app)',
                    sizeBytes: null,
                    downloadable: false,
                    signed: false,
                    signingNote: 'Unsigned local app bundle (run electron-builder to create .dmg/.exe installer)',
                });
            }
        }

        res.json({
            version: pkg.version || '0.0.0',
            releaseNotes: [
              'User ID & Email sign-in with forced first-login password change',
              '60-second license check with 72-hour Ed25519 offline grace',
              'Safe recording/stream stop on account lock without deleting local files',
            ],
            installers,
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/business/downloads/file/:filename', requireBusiness, (req, res) => {
    const filename = path.basename(String(req.params.filename || ''));
    if (!/\.(dmg|exe|AppImage|zip)$/i.test(filename)) {
        return res.status(400).json({ error: 'Invalid installer file.' });
    }
    const distDir = process.env.DOWNLOADS_DIR || path.join(__dirname, '../desktop/dist');
    const fullPath = path.join(distDir, filename);
    if (!fs.existsSync(fullPath)) {
        return res.status(404).json({ error: 'Installer not found on server.' });
    }
    res.download(fullPath, filename);
});

// Admin Billing Settings, Requests & Hand-Recorded Payments/Invoices
app.get('/api/admin/billing-settings', requireAdmin, async (req, res) => {
    try {
        const settings = await BillingSettings.findOne().lean();
        res.json(settings || { company_name: '', address: '', email: '', phone: '', gst_number: '', tax_rate_percent: 0 });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/admin/billing-settings', requireAdmin, async (req, res) => {
    try {
        let settings = await BillingSettings.findOne();
        if (!settings) settings = new BillingSettings();
        const { company_name, address, email, phone, gst_number, tax_rate_percent } = req.body || {};
        if (company_name !== undefined) settings.company_name = String(company_name).trim();
        if (address !== undefined) settings.address = String(address).trim();
        if (email !== undefined) settings.email = String(email).trim();
        if (phone !== undefined) settings.phone = String(phone).trim();
        if (gst_number !== undefined) settings.gst_number = String(gst_number).trim();
        if (tax_rate_percent !== undefined) settings.tax_rate_percent = Math.max(0, Number(tax_rate_percent) || 0);
        await settings.save();
        res.json(settings);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/admin/billing-requests', requireAdmin, async (req, res) => {
    try {
        const list = await BillingRequest.find().sort({ createdAt: -1 }).lean();
        res.json(list);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/admin/billing-requests/:id/approve', requireAdmin, async (req, res) => {
    try {
        const requestDoc = await BillingRequest.findById(req.params.id);
        if (!requestDoc) return res.status(404).json({ error: 'Billing request not found.' });
        if (requestDoc.status !== 'Pending') return res.status(400).json({ error: 'Request already reviewed.' });

        const business = await BusinessClient.findOne({ client_id: requestDoc.business_id });
        if (!business) return res.status(404).json({ error: 'Business not found.' });

        if (requestDoc.type === 'upgrade' && requestDoc.requested_plan) {
            business.plan = requestDoc.requested_plan;
            const planDoc = await Plan.findOne({ name: requestDoc.requested_plan }).lean();
            if (planDoc) {
                business.seats = planDoc.seats || business.seats;
                business.devices_per_seat = planDoc.devices_per_seat || business.devices_per_seat;
                business.employee_limit = planDoc.employee_limit || business.employee_limit;
                business.features = planDoc.features?.length ? planDoc.features : business.features;
                business.price = planDoc.price ?? business.price;
            }
        }
        if (requestDoc.type === 'extra_seats' && requestDoc.requested_seats > 0) {
            business.seats = (Number(business.seats) || 5) + Number(requestDoc.requested_seats);
        }
        if (req.body?.new_seats > 0) business.seats = Number(req.body.new_seats);
        await business.save();

        requestDoc.status = 'Approved';
        requestDoc.admin_notes = String(req.body?.admin_notes || '').trim();
        requestDoc.reviewed_at = new Date();
        await requestDoc.save();

        let invoice = null;
        if (Number(req.body?.amount) >= 0 && req.body?.record_invoice !== false) {
            invoice = await createInvoiceForBusiness({
                business,
                description: req.body?.description || `Approved ${requestDoc.type}: ${requestDoc.requested_plan || `+${requestDoc.requested_seats} seats`}`,
                amount: Number(req.body?.amount) || 0,
                payment_method: req.body?.payment_method || 'Manual',
                payment_reference: req.body?.payment_reference || '',
                status: 'Paid',
            });
        }
        res.json({ request: requestDoc, business, invoice });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/admin/billing-requests/:id/reject', requireAdmin, async (req, res) => {
    try {
        const requestDoc = await BillingRequest.findById(req.params.id);
        if (!requestDoc) return res.status(404).json({ error: 'Billing request not found.' });
        requestDoc.status = 'Rejected';
        requestDoc.admin_notes = String(req.body?.admin_notes || '').trim();
        requestDoc.reviewed_at = new Date();
        await requestDoc.save();
        res.json(requestDoc);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/admin/invoices', requireAdmin, async (req, res) => {
    try {
        const invoices = await Invoice.find().sort({ createdAt: -1 }).lean();
        res.json(invoices);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/admin/invoices', requireAdmin, async (req, res) => {
    try {
        const { business_id, description, amount, payment_method, payment_reference, status } = req.body || {};
        const business = await BusinessClient.findOne({ client_id: business_id }).lean();
        if (!business) return res.status(404).json({ error: 'Business not found.' });
        if (!description || Number(amount) < 0) {
            return res.status(400).json({ error: 'Description and non-negative amount are required.' });
        }
        const invoice = await createInvoiceForBusiness({
            business,
            description: String(description).trim(),
            amount: Number(amount),
            payment_method: String(payment_method || 'Manual').trim(),
            payment_reference: String(payment_reference || '').trim(),
            status: status === 'Pending' ? 'Pending' : 'Paid',
        });
        res.json(invoice);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ============================================================================
// Phase 6: Help Center Articles & Business-Private Support Tickets
// ============================================================================
const ALLOWED_SCREENSHOT_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_SCREENSHOT_BYTES = 2 * 1024 * 1024; // 2 MB

function validateScreenshotAttachment(raw) {
    if (!raw || !raw.data_url) return { ok: true, attachment: undefined };
    const dataUrl = String(raw.data_url);
    const match = dataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
    if (!match) {
        return { ok: false, error: 'Only PNG, JPEG, or WebP image screenshots are allowed.' };
    }
    const mime_type = match[1];
    if (!ALLOWED_SCREENSHOT_MIMES.has(mime_type)) {
        return { ok: false, error: 'Unsupported screenshot MIME type.' };
    }
    const buf = Buffer.from(match[2], 'base64');
    if (buf.length > MAX_SCREENSHOT_BYTES) {
        return { ok: false, error: 'Screenshot exceeds the 2 MB size limit.' };
    }
    return {
        ok: true,
        attachment: {
            filename: String(raw.filename || 'screenshot.png').slice(0, 120),
            mime_type,
            size_bytes: buf.length,
            data_url: dataUrl,
        },
    };
}

app.get('/api/help-articles', async (req, res) => {
    try {
        const search = String(req.query.search || '').trim();
        const category = String(req.query.category || '').trim();
        const filter = { published: true };
        if (category && category !== 'All') filter.category = category;
        if (search) {
            const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const rx = new RegExp(escaped, 'i');
            filter.$or = [{ title: rx }, { content: rx }, { category: rx }];
        }
        const articles = await HelpArticle.find(filter).sort({ updatedAt: -1 }).lean();
        res.json(articles);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/admin/help-articles', requireAdmin, async (req, res) => {
    try {
        const articles = await HelpArticle.find().sort({ updatedAt: -1 }).lean();
        res.json(articles);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/admin/help-articles', requireAdmin, async (req, res) => {
    try {
        const { title, category, content, published } = req.body || {};
        if (!title || !content) return res.status(400).json({ error: 'Title and content are required.' });
        const article = new HelpArticle({
            title: String(title).trim(),
            category: String(category || 'General').trim(),
            content: String(content),
            published: published !== false,
        });
        await article.save();
        res.json(article);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/admin/help-articles/:id', requireAdmin, async (req, res) => {
    try {
        const { title, category, content, published } = req.body || {};
        const update = {};
        if (title !== undefined) update.title = String(title).trim();
        if (category !== undefined) update.category = String(category).trim();
        if (content !== undefined) update.content = String(content);
        if (published !== undefined) update.published = Boolean(published);
        const updated = await HelpArticle.findByIdAndUpdate(req.params.id, update, { new: true });
        if (!updated) return res.status(404).json({ error: 'Article not found.' });
        res.json(updated);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/admin/help-articles/:id', requireAdmin, async (req, res) => {
    try {
        const deleted = await HelpArticle.findByIdAndDelete(req.params.id);
        if (!deleted) return res.status(404).json({ error: 'Article not found.' });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/business/tickets', requireBusiness, async (req, res) => {
    try {
        const bizId = req.businessUser.business_id || req.businessUser.owner_client_id;
        const tickets = await Ticket.find({ business_id: bizId }).sort({ updatedAt: -1 }).lean();
        res.json(tickets);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/business/tickets', requireBusiness, async (req, res) => {
    try {
        const bizId = req.businessUser.business_id || req.businessUser.owner_client_id;
        const { subject, category, body, talk_to_person, attachment } = req.body || {};
        if (!subject || !body) {
            return res.status(400).json({ error: 'Subject and message are required.' });
        }
        const checked = validateScreenshotAttachment(attachment);
        if (!checked.ok) return res.status(400).json({ error: checked.error });

        const owner = await BusinessClient.findOne({ client_id: bizId }).lean();
        const ticket = new Ticket({
            business_id: bizId,
            company_name: owner?.company_name || req.businessUser.company_name || '',
            created_by_id: req.businessUser.employee_id || bizId,
            created_by_name: req.businessUser.name || '',
            created_by_role: req.businessUser.role || 'owner',
            subject: String(subject).trim(),
            category: String(category || 'General').trim(),
            status: 'Open',
            talk_to_person: Boolean(talk_to_person),
            messages: [{
                sender_role: req.businessUser.role === 'employee' ? 'employee' : 'owner',
                sender_name: req.businessUser.name || 'Business User',
                body: String(body),
                ...(checked.attachment ? { attachment: checked.attachment } : {}),
            }],
        });
        await ticket.save();
        res.json(ticket);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/business/tickets/:id/reply', requireBusiness, async (req, res) => {
    try {
        const bizId = req.businessUser.business_id || req.businessUser.owner_client_id;
        const ticket = await Ticket.findOne({ _id: req.params.id, business_id: bizId });
        if (!ticket) return res.status(404).json({ error: 'Ticket not found.' });
        const { body, attachment, talk_to_person } = req.body || {};
        if (!body) return res.status(400).json({ error: 'Reply message is required.' });
        const checked = validateScreenshotAttachment(attachment);
        if (!checked.ok) return res.status(400).json({ error: checked.error });

        if (talk_to_person) ticket.talk_to_person = true;
        ticket.messages.push({
            sender_role: req.businessUser.role === 'employee' ? 'employee' : 'owner',
            sender_name: req.businessUser.name || 'Business User',
            body: String(body),
            ...(checked.attachment ? { attachment: checked.attachment } : {}),
        });
        if (ticket.status === 'Resolved' || ticket.status === 'Closed') ticket.status = 'Open';
        await ticket.save();
        res.json(ticket);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/admin/tickets', requireAdmin, async (req, res) => {
    try {
        const filter = {};
        if (req.query.status && req.query.status !== 'All') filter.status = req.query.status;
        if (req.query.talk_to_person === 'true') filter.talk_to_person = true;
        const tickets = await Ticket.find(filter).sort({ updatedAt: -1 }).lean();
        res.json(tickets);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/admin/tickets/:id/reply', requireAdmin, async (req, res) => {
    try {
        const ticket = await Ticket.findById(req.params.id);
        if (!ticket) return res.status(404).json({ error: 'Ticket not found.' });
        const { body, status, attachment } = req.body || {};
        if (!body) return res.status(400).json({ error: 'Reply message is required.' });
        const checked = validateScreenshotAttachment(attachment);
        if (!checked.ok) return res.status(400).json({ error: checked.error });

        ticket.messages.push({
            sender_role: 'admin',
            sender_name: req.adminUser?.name || 'Support Admin',
            body: String(body),
            ...(checked.attachment ? { attachment: checked.attachment } : {}),
        });
        if (status && ['Open', 'In Progress', 'Resolved', 'Closed'].includes(status)) {
            ticket.status = status;
        } else if (ticket.status === 'Open') {
            ticket.status = 'In Progress';
        }
        await ticket.save();
        res.json(ticket);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.patch('/api/admin/tickets/:id/status', requireAdmin, async (req, res) => {
    try {
        const { status } = req.body || {};
        if (!['Open', 'In Progress', 'Resolved', 'Closed'].includes(status)) {
            return res.status(400).json({ error: 'Invalid status.' });
        }
        const ticket = await Ticket.findByIdAndUpdate(req.params.id, { status }, { new: true });
        if (!ticket) return res.status(404).json({ error: 'Ticket not found.' });
        res.json(ticket);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Phase 7A: Admin AI Settings & Audit Logs
app.get('/api/admin/ai-settings', requireAdmin, async (req, res) => {
    try {
        const settings = await getOrInitAiSettings();
        res.json(settings);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/admin/ai-settings', requireAdmin, async (req, res) => {
    try {
        const settings = await getOrInitAiSettings();
        const {
            monthly_budget_usd,
            kill_switch,
            default_model,
            input_cost_per_1m_usd,
            output_cost_per_1m_usd,
            self_signup_ai_enabled,
            self_signup_ai_limits,
        } = req.body || {};
        if (monthly_budget_usd !== undefined) settings.monthly_budget_usd = Math.max(0, Number(monthly_budget_usd));
        if (kill_switch !== undefined) settings.kill_switch = Boolean(kill_switch);
        if (default_model !== undefined && String(default_model).trim()) settings.default_model = String(default_model).trim();
        if (input_cost_per_1m_usd !== undefined) settings.input_cost_per_1m_usd = Math.max(0, Number(input_cost_per_1m_usd));
        if (output_cost_per_1m_usd !== undefined) settings.output_cost_per_1m_usd = Math.max(0, Number(output_cost_per_1m_usd));
        if (self_signup_ai_enabled !== undefined) settings.self_signup_ai_enabled = Boolean(self_signup_ai_enabled);
        if (self_signup_ai_limits && typeof self_signup_ai_limits === 'object') {
            settings.self_signup_ai_limits = {
                daily_requests: Math.max(0, Number(self_signup_ai_limits.daily_requests ?? settings.self_signup_ai_limits?.daily_requests ?? 3)),
                weekly_requests: Math.max(0, Number(self_signup_ai_limits.weekly_requests ?? settings.self_signup_ai_limits?.weekly_requests ?? 10)),
                monthly_requests: Math.max(0, Number(self_signup_ai_limits.monthly_requests ?? settings.self_signup_ai_limits?.monthly_requests ?? 20)),
                daily_tokens: Math.max(0, Number(self_signup_ai_limits.daily_tokens ?? settings.self_signup_ai_limits?.daily_tokens ?? 5000)),
                weekly_tokens: Math.max(0, Number(self_signup_ai_limits.weekly_tokens ?? settings.self_signup_ai_limits?.weekly_tokens ?? 15000)),
                monthly_tokens: Math.max(0, Number(self_signup_ai_limits.monthly_tokens ?? settings.self_signup_ai_limits?.monthly_tokens ?? 30000)),
            };
        }
        settings.updatedAt = new Date();
        await settings.save();
        res.json(settings);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/admin/ai-audit-logs', requireAdmin, async (req, res) => {
    try {
        const limit = Math.min(200, Math.max(1, Number(req.query.limit || 50)));
        const logs = await AiAuditLog.find().sort({ createdAt: -1 }).limit(limit).lean();
        res.json(logs);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Phase 7A: Desktop AI Quota & Status
app.get('/api/v1/ai/usage', requireUser, async (req, res) => {
    try {
        const user = await User.findOne({ user_id: req.authUser.user_id }).lean();
        if (!user) return res.status(404).json({ error: 'User not found.' });
        const status = await getAiQuotaStatus(user);
        res.json(status);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Phase 7A: Server-side AI Assistant proxy for users without their own key (returns functionCalls to run locally with confirmations)
app.post('/api/v1/ai/assist', requireUser, async (req, res) => {
    try {
        const user = await User.findOne({ user_id: req.authUser.user_id }).lean();
        if (!user) return res.status(404).json({ error: 'User not found.' });
        const quota = await getAiQuotaStatus(user);
        if (!quota.allowed) {
            return res.status(429).json({
                success: false,
                errorCode: quota.code || 'QUOTA_EXCEEDED',
                error: quota.reason || 'AI limit reached.',
                quota,
            });
        }
        const { text, systemInstruction, tools } = req.body || {};
        if (!text || !String(text).trim()) {
            return res.status(400).json({ success: false, error: 'Prompt text is required.' });
        }
        const redactedText = redactText(text);
        const aiRes = await callServerAssistProvider({
            model: quota.model,
            text: redactedText,
            systemInstruction: systemInstruction ? redactText(systemInstruction) : '',
            tools: Array.isArray(tools) ? tools : [],
        });
        await recordAiUsageAndAudit({
            user: { ...user, ai_tier: quota.ai_tier },
            sessionId: 'assist-http',
            eventType: 'chat',
            consentGiven: true,
            model: quota.model,
            promptTokens: aiRes.promptTokens,
            completionTokens: aiRes.completionTokens,
            redactedSummary: redactedText,
        });
        const updatedQuota = await getAiQuotaStatus(user);
        res.json({
            success: true,
            outputText: aiRes.outputText,
            functionCalls: aiRes.functionCalls,
            usage: {
                prompt_tokens: aiRes.promptTokens,
                completion_tokens: aiRes.completionTokens,
                total_tokens: aiRes.promptTokens + aiRes.completionTokens,
            },
            quota: updatedQuota,
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

const server = app.listen(PORT, () => {
    console.log(`MyStudio Unified Backend running on http://localhost:${PORT}`);
});
server.on('error', (err) => {
    console.error(`Admin Server failed on port ${PORT}:`, err.message);
});

// Phase 7A: Secure WebSocket for AI Help Chat & Live Voice Call (server-side Gemini key + plan limits + kill switch)
attachWebSocketServer(server, {
    routes: {
        '/ws/ai-help': async (ws, req, urlObj) => {
        const headerToken = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
        const queryToken = urlObj.searchParams.get('token') || '';
        const token = headerToken || queryToken;
        const decoded = verifyAuthToken(token);
        if (!decoded || decoded.scope !== 'user' || !decoded.user_id) {
            ws.sendJson({ type: 'error', code: 'UNAUTHORIZED', error: 'User authentication required.' });
            ws.close(4001, 'Unauthorized');
            return;
        }
        const user = await User.findOne({ user_id: decoded.user_id }).lean();
        if (!user || (decoded.tv || 1) !== (user.token_version || 1) || user.status === 'Inactive' || user.must_change_password) {
            ws.sendJson({ type: 'error', code: 'UNAUTHORIZED', error: 'Session invalid or account blocked.' });
            ws.close(4001, 'Unauthorized');
            return;
        }

        const sessionId = crypto.randomUUID();
        const sessionStartedAt = Date.now();
        const SESSION_MAX_MS = Number(process.env.AI_SESSION_MAX_MS || 15 * 60 * 1000);
        let consentAccepted = false;
        const initialQuota = await getAiQuotaStatus(user);

        ws.sendJson({
            type: 'welcome',
            session_id: sessionId,
            session_max_ms: SESSION_MAX_MS,
            diagnostics_disclosure: initialQuota.diagnostics_disclosure,
            write_actions_enabled: initialQuota.ai_tier !== 'none' && initialQuota.allowed,
            quota: initialQuota,
        });

        ws.onMessage = async (raw) => {
            if (Date.now() - sessionStartedAt > SESSION_MAX_MS) {
                await recordAiUsageAndAudit({
                    user: { ...user, ai_tier: initialQuota.ai_tier },
                    sessionId,
                    eventType: 'session_timeout',
                    consentGiven: consentAccepted,
                    model: initialQuota.model,
                    redactedSummary: '15-minute AI help session limit reached.',
                });
                ws.sendJson({
                    type: 'error',
                    code: 'SESSION_TIME_LIMIT',
                    error: '15-minute AI help session limit reached. Please start a new session.',
                });
                ws.close(4002, 'Session time limit');
                return;
            }

            let msg;
            try {
                msg = JSON.parse(raw);
            } catch {
                ws.sendJson({ type: 'error', code: 'INVALID_JSON', error: 'Message must be valid JSON.' });
                return;
            }

            if (msg.type === 'consent') {
                consentAccepted = Boolean(msg.accepted);
                if (consentAccepted) {
                    await recordAiUsageAndAudit({
                        user: { ...user, ai_tier: initialQuota.ai_tier },
                        sessionId,
                        eventType: 'consent_accepted',
                        consentGiven: true,
                        model: initialQuota.model,
                        redactedSummary: 'User accepted AI diagnostics disclosure & safe fixes.',
                    });
                    ws.sendJson({ type: 'consent_ack', accepted: true });
                } else {
                    ws.sendJson({ type: 'consent_ack', accepted: false });
                }
                return;
            }

            if (msg.type === 'fix_audit') {
                if (!consentAccepted) {
                    ws.sendJson({ type: 'error', code: 'CONSENT_REQUIRED', error: 'Consent required.' });
                    return;
                }
                const quota = await getAiQuotaStatus(user);
                if (quota.code === 'AI_KILL_SWITCH_ACTIVE') {
                    ws.sendJson({ type: 'error', code: quota.code, error: quota.reason, quota });
                    return;
                }
                const allowedEvents = ['fix_confirmed', 'fix_applied', 'fix_undone', 'fix_rejected'];
                const evt = allowedEvents.includes(msg.event) ? msg.event : 'fix_rejected';
                const check = validateFixAction({ type: msg.action_type, params: msg.params }, quota.ai_tier);
                if (!check.ok && evt !== 'fix_rejected') {
                    await recordAiUsageAndAudit({
                        user: { ...user, ai_tier: quota.ai_tier },
                        sessionId,
                        eventType: 'fix_rejected',
                        consentGiven: consentAccepted,
                        model: quota.model,
                        actionId: String(msg.action_id || ''),
                        actionType: String(msg.action_type || ''),
                        redactedSummary: check.error,
                    });
                    ws.sendJson({ type: 'error', code: check.code, error: check.error });
                    return;
                }
                await recordAiUsageAndAudit({
                    user: { ...user, ai_tier: quota.ai_tier },
                    sessionId,
                    eventType: evt,
                    consentGiven: consentAccepted,
                    model: quota.model,
                    actionId: String(msg.action_id || ''),
                    actionType: String(msg.action_type || ''),
                    riskLevel: check.ok ? check.action.risk : '',
                    redactedSummary: redactText(msg.summary || evt),
                });
                ws.sendJson({ type: 'fix_audit_ack', event: evt, action_id: String(msg.action_id || '') });
                return;
            }

            if (msg.type !== 'chat' && msg.type !== 'diagnostics') {
                ws.sendJson({ type: 'error', code: 'UNSUPPORTED_TYPE', error: 'Unsupported message type.' });
                return;
            }

            if (!consentAccepted) {
                ws.sendJson({
                    type: 'error',
                    code: 'CONSENT_REQUIRED',
                    error: 'You must accept the diagnostics disclosure before sending AI help messages.',
                });
                return;
            }

            const quota = await getAiQuotaStatus(user);
            if (!quota.allowed) {
                const evt = quota.code === 'AI_KILL_SWITCH_ACTIVE'
                    ? 'blocked_kill_switch'
                    : quota.code === 'AI_MONTHLY_BUDGET_EXCEEDED'
                        ? 'blocked_budget'
                        : 'blocked_quota';
                await recordAiUsageAndAudit({
                    user: { ...user, ai_tier: quota.ai_tier },
                    sessionId,
                    eventType: evt,
                    consentGiven: consentAccepted,
                    model: quota.model,
                    redactedSummary: quota.reason,
                });
                ws.sendJson({ type: 'error', code: quota.code, error: quota.reason, quota });
                return;
            }

            const redactedMsg = redactText(msg.message || (msg.type === 'diagnostics' ? 'Analyze read-only diagnostics.' : ''));
            const redactedDiag = msg.diagnostics ? redactValue(msg.diagnostics) : null;

            try {
                const aiRes = await callAiProvider({
                    model: quota.model,
                    message: redactedMsg,
                    diagnostics: redactedDiag,
                });
                await recordAiUsageAndAudit({
                    user: { ...user, ai_tier: quota.ai_tier },
                    sessionId,
                    eventType: msg.type === 'diagnostics' ? 'diagnostics' : 'chat',
                    consentGiven: consentAccepted,
                    model: quota.model,
                    promptTokens: aiRes.promptTokens,
                    completionTokens: aiRes.completionTokens,
                    redactedSummary: `${redactedMsg}${redactedDiag ? ' | diag=' + JSON.stringify(redactedDiag) : ''}`,
                });
                const updatedQuota = await getAiQuotaStatus(user);

                // Validate any proposed fix action against plan tier & allowlist
                let rawProposed = aiRes.proposedFix || null;
                if (!rawProposed && typeof aiRes.reply === 'string') {
                    const m = aiRes.reply.match(/\{\s*"proposed_fix"\s*:\s*(\{[\s\S]*?\})\s*\}/);
                    if (m) {
                        try { rawProposed = JSON.parse(m[1]); } catch {}
                    }
                }
                let proposedFixPayload = null;
                let fixPolicyError = null;
                if (rawProposed) {
                    const check = validateFixAction(rawProposed, updatedQuota.ai_tier);
                    const actionId = crypto.randomUUID();
                    if (check.ok) {
                        proposedFixPayload = { action_id: actionId, ...check.action };
                        await recordAiUsageAndAudit({
                            user: { ...user, ai_tier: updatedQuota.ai_tier },
                            sessionId,
                            eventType: 'fix_proposed',
                            consentGiven: consentAccepted,
                            model: quota.model,
                            actionId,
                            actionType: check.action.type,
                            riskLevel: check.action.risk,
                            redactedSummary: `Proposed ${check.action.type} (${check.action.risk})`,
                        });
                    } else {
                        fixPolicyError = check.error;
                        await recordAiUsageAndAudit({
                            user: { ...user, ai_tier: updatedQuota.ai_tier },
                            sessionId,
                            eventType: 'fix_rejected',
                            consentGiven: consentAccepted,
                            model: quota.model,
                            actionId,
                            actionType: String(rawProposed.type || ''),
                            redactedSummary: check.error,
                        });
                    }
                }

                ws.sendJson({
                    type: 'reply',
                    reply: aiRes.reply,
                    proposed_fix: proposedFixPayload,
                    fix_policy_error: fixPolicyError,
                    usage: {
                        prompt_tokens: aiRes.promptTokens,
                        completion_tokens: aiRes.completionTokens,
                        total_tokens: aiRes.promptTokens + aiRes.completionTokens,
                    },
                    quota: updatedQuota,
                    write_actions_enabled: updatedQuota.ai_tier !== 'none' && updatedQuota.allowed,
                });
            } catch (err) {
                await recordAiUsageAndAudit({
                    user: { ...user, ai_tier: quota.ai_tier },
                    sessionId,
                    eventType: 'error',
                    consentGiven: consentAccepted,
                    model: quota.model,
                    redactedSummary: err.message,
                });
                ws.sendJson({ type: 'error', code: 'AI_PROVIDER_ERROR', error: err.message });
            }
        };
    },
    '/ws/ai-live-call': async (ws, req, urlObj) => {
        const headerToken = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
        const queryToken = urlObj.searchParams.get('token') || '';
        const token = headerToken || queryToken;
        const decoded = verifyAuthToken(token);
        if (!decoded || decoded.scope !== 'user' || !decoded.user_id) {
            ws.sendJson({ type: 'error', code: 'UNAUTHORIZED', error: 'User authentication required.' });
            ws.close(4001, 'Unauthorized');
            return;
        }
        const user = await User.findOne({ user_id: decoded.user_id }).lean();
        if (!user || (decoded.tv || 1) !== (user.token_version || 1) || user.status === 'Inactive' || user.must_change_password) {
            ws.sendJson({ type: 'error', code: 'UNAUTHORIZED', error: 'Session invalid or account blocked.' });
            ws.close(4001, 'Unauthorized');
            return;
        }

        const initialQuota = await getAiQuotaStatus(user);
        if (!initialQuota.allowed) {
            ws.sendJson({
                type: 'error',
                code: initialQuota.code || 'QUOTA_EXCEEDED',
                error: initialQuota.reason || 'AI limit reached or disabled by administrator.',
                quota: initialQuota,
            });
            ws.close(4029, 'Quota or kill switch');
            return;
        }

        const apiKey = (process.env.GEMINI_API_KEY || process.env.AI_PROVIDER_API_KEY || '').trim();
        if (!apiKey) {
            ws.sendJson({ type: 'error', code: 'SERVER_KEY_MISSING', error: 'Server Gemini key is not configured.' });
            ws.close(4500, 'Server key missing');
            return;
        }

        const sessionId = crypto.randomUUID();
        let upstream = null;
        let setupSent = false;
        let guardTimer = null;

        const closeUpstream = () => {
            if (guardTimer) {
                clearInterval(guardTimer);
                guardTimer = null;
            }
            if (upstream) {
                try { upstream.close(); } catch {}
                upstream = null;
            }
        };

        ws.onClose = closeUpstream;

        // Enforce kill_switch and plan limits even while a call is already running
        guardTimer = setInterval(async () => {
            try {
                const latestQuota = await getAiQuotaStatus(user);
                if (!latestQuota.allowed) {
                    ws.sendJson({
                        type: 'error',
                        code: latestQuota.code || 'QUOTA_EXCEEDED',
                        error: latestQuota.reason || 'AI limit reached or disabled by administrator.',
                    });
                    closeUpstream();
                    ws.close(4029, 'Quota or kill switch');
                }
            } catch {}
        }, 1500);

        ws.onMessage = async (raw) => {
            let msg;
            try { msg = JSON.parse(raw); } catch { return; }
            if (!msg || typeof msg !== 'object') return;

            if (msg.type === 'start' && !setupSent) {
                setupSent = true;
                const liveUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(apiKey)}`;
                upstream = new WebSocket(liveUrl);

                upstream.onopen = () => {
                    const setupMsg = {
                        setup: {
                            model: 'models/gemini-live-1',
                            generationConfig: {
                                responseModalities: ['AUDIO'],
                                speechConfig: {
                                    voiceConfig: {
                                        prebuiltVoiceConfig: {
                                            voiceName: String(msg.voice || 'Fola').trim(),
                                        },
                                    },
                                },
                            },
                            inputAudioTranscription: {},
                            outputAudioTranscription: {},
                            systemInstruction: {
                                parts: [{ text: String(msg.systemInstruction || 'You are MyStudio AI on a live voice call.') }],
                            },
                            ...(Array.isArray(msg.tools) && msg.tools.length > 0
                                ? {
                                      tools: [
                                          {
                                              functionDeclarations: msg.tools.map((t) => ({
                                                  name: t.name,
                                                  description: t.description,
                                                  parameters: t.parameters,
                                              })),
                                          },
                                      ],
                                  }
                                : {}),
                        },
                    };
                    upstream.send(JSON.stringify(setupMsg));
                };

                upstream.onmessage = async (ev) => {
                    try {
                        const textData = typeof ev.data === 'string'
                            ? ev.data
                            : Buffer.from(await ev.data.arrayBuffer()).toString('utf8');
                        const data = JSON.parse(textData);
                        if (data.setupComplete) {
                            ws.sendJson({ type: 'ready', quota: initialQuota });
                            return;
                        }
                        if (data.toolCall?.functionCalls?.length) {
                            ws.sendJson({ type: 'tool-call', functionCalls: data.toolCall.functionCalls });
                        }
                        const sc = data.serverContent;
                        if (sc) {
                            for (const part of sc.modelTurn?.parts ?? []) {
                                if (part?.inlineData?.data) {
                                    ws.sendJson({
                                        type: 'audio',
                                        data: part.inlineData.data,
                                        mimeType: part.inlineData.mimeType || 'audio/pcm;rate=24000',
                                    });
                                }
                            }
                            if (sc.inputTranscription?.text) {
                                ws.sendJson({ type: 'input-transcript', text: sc.inputTranscription.text });
                            }
                            if (sc.outputTranscription?.text) {
                                ws.sendJson({ type: 'output-transcript', text: sc.outputTranscription.text });
                            }
                            if (sc.interrupted) {
                                ws.sendJson({ type: 'interrupted' });
                            }
                            if (sc.turnComplete) {
                                ws.sendJson({ type: 'turn-complete' });
                                const latestQuota = await getAiQuotaStatus(user);
                                await recordAiUsageAndAudit({
                                    user: { ...user, ai_tier: latestQuota.ai_tier },
                                    sessionId,
                                    eventType: 'live_call',
                                    consentGiven: true,
                                    model: 'gemini-live-1',
                                    promptTokens: data.usageMetadata?.promptTokenCount || 0,
                                    completionTokens: data.usageMetadata?.responseTokenCount || 0,
                                    redactedSummary: 'Live voice call turn',
                                });
                                if (!latestQuota.allowed) {
                                    ws.sendJson({
                                        type: 'error',
                                        code: latestQuota.code || 'QUOTA_EXCEEDED',
                                        error: latestQuota.reason || 'AI limit reached or disabled.',
                                    });
                                    closeUpstream();
                                    ws.close(4029, 'Quota or kill switch');
                                }
                            }
                        }
                    } catch {}
                };

                upstream.onerror = () => {
                    ws.sendJson({ type: 'error', code: 'UPSTREAM_ERROR', error: 'Live voice call upstream error.' });
                };

                upstream.onclose = () => {
                    ws.sendJson({ type: 'closed' });
                };
            } else if (msg.type === 'audio-chunk' && upstream && upstream.readyState === 1 && msg.data) {
                upstream.send(JSON.stringify({
                    realtimeInput: {
                        mediaChunks: [{ mimeType: 'audio/pcm;rate=16000', data: msg.data }],
                    },
                }));
            } else if (msg.type === 'tool-response' && upstream && upstream.readyState === 1) {
                upstream.send(JSON.stringify({
                    toolResponse: {
                        functionResponses: msg.functionResponses || [],
                    },
                }));
            }
        };
    },
    },
});
