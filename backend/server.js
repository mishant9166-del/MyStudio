require('dotenv').config();
const dns = require('dns');
dns.setDefaultResultOrder('ipv4first');
const express = require('express');
const cors = require('cors');
const crypto = require('crypto');
const mongoose = require('mongoose');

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
const bcrypt = require('bcryptjs');

const session = require('express-session');
const passport = require('passport');
const GoogleStrategy = require('passport-google-oauth20').Strategy;
const FacebookStrategy = require('passport-facebook').Strategy;
const TwitterStrategy = require('passport-twitter').Strategy;
const YoutubeStrategy = require('passport-youtube-v3').Strategy;
const TwitchStrategy = require('passport-twitch-new').Strategy;

const app = express();
app.use(cors());
app.use(express.json());
app.use(session({
    secret: process.env.SESSION_SECRET || 'mystudio_secret',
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
const TOKEN_SECRET = process.env.SESSION_SECRET || 'mystudio_secret';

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

function requireAdmin(req, res, next) {
    const token = req.headers['x-admin-token'] || (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const decoded = verifyAuthToken(token);
    if (!decoded || decoded.scope !== 'admin') {
        return res.status(401).json({ error: 'Admin authentication required.' });
    }
    req.adminUser = decoded;
    next();
}

function requireBusiness(req, res, next) {
    const token = req.headers['x-business-token'] || (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const decoded = verifyAuthToken(token);
    if (!decoded || decoded.scope !== 'business') {
        return res.status(401).json({ error: 'Business authentication required.' });
    }
    req.businessUser = decoded;
    next();
}

function requireBusinessOwner(req, res, next) {
    requireBusiness(req, res, () => {
        if (req.businessUser.role !== 'owner') {
            return res.status(403).json({ error: 'Restricted: only the Business Owner can perform this action.' });
        }
        next();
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
        user_id: req.user.user_id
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
app.post('/v1/auth/register', async (req, res) => {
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

        res.json({ success: true, user_id, name, phone: newUser.phone, email: newUser.email });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/v1/auth/login', async (req, res) => {
    try {
        const { email_or_phone, password } = req.body;
        const identifier = typeof email_or_phone === 'string' ? email_or_phone.trim() : '';
        if (!identifier || !password) return res.status(400).json({ error: "Email/Phone and password required" });

        const isPhone = /^\d{10}$/.test(identifier);
        const query = isPhone ? { phone: identifier } : { email: buildCaseInsensitiveEmailFilter(identifier) };
        
        const user = await User.findOne(query);
        if (!user) return res.status(400).json({ error: "Invalid credentials" });

        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) return res.status(400).json({ error: "Invalid credentials" });

        if (user.status === 'Inactive') return res.status(403).json({ error: "Your account is blocked by the MyStudio admin." });

        res.json({ success: true, user_id: user.user_id, name: user.name, phone: user.phone, email: user.email });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/v1/auth/password', async (req, res) => {
    try {
        const { email, current_password, new_password } = req.body;
        const emailFilter = buildCaseInsensitiveEmailFilter(email);
        if (!emailFilter) return res.status(400).json({ error: "User not found" });
        const user = await User.findOne({ email: emailFilter });
        if (!user) return res.status(400).json({ error: "User not found" });

        const isMatch = await bcrypt.compare(current_password, user.password);
        if (!isMatch) return res.status(400).json({ error: "Incorrect current password" });

        user.password = await bcrypt.hash(new_password, 10);
        await user.save();

        res.json({ success: true, message: "Password updated successfully" });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/v1/auth/phone', async (req, res) => {
    try {
        const { email, phone, user_id } = req.body;
        if (!phone || !/^\d{10}$/.test(phone)) return res.status(400).json({ error: "Invalid phone number" });
        
        const query = user_id ? { user_id } : { email: buildCaseInsensitiveEmailFilter(email) };
        const user = await User.findOne(query);
        if (!user) return res.status(400).json({ error: "User not found" });

        user.phone = phone;
        await user.save();

        res.json({ success: true, message: "Phone number updated successfully" });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/v1/auth/email', async (req, res) => {
    try {
        const { user_id, email, new_email } = req.body;
        const normalizedNewEmail = normalizeEmail(new_email);
        if (!normalizedNewEmail || !normalizedNewEmail.includes('@')) return res.status(400).json({ error: "Invalid email address" });
        
        const query = user_id ? { user_id } : { email: buildCaseInsensitiveEmailFilter(email) };
        const user = await User.findOne(query);
        if (!user) return res.status(400).json({ error: "User not found" });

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

app.post('/v1/licenses/buy', async (req, res) => {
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

app.get('/v1/licenses/status/:user_id', async (req, res) => {
    try {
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

app.post('/v1/verify-license', async (req, res) => {
    try {
        const { user_id, device_id, software_version } = req.body;

        if (!device_id) {
            return res.status(400).json({ error: "device_id is required" });
        }

        if (mongoose.connection.readyState !== 1) {
            return res.json({ status: 'No License', account_status: 'Active', plan: 'No Active Plan', plan_status: 'No License', expiry_date: '' });
        }

        const user = await User.findOne({ user_id: user_id });
        const accountStatus = (user && user.status === 'Inactive') ? 'Blocked' : 'Active';
        const userMeta = user ? { user_name: user.name, user_email: user.email, user_phone: user.phone } : {};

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

        const basePlanInfo = hasActiveLicense
            ? { plan: activePlan, plan_status: 'Active', expiry_date: furthestExpiry === 'Lifetime' ? null : furthestExpiry }
            : licenses.length === 0
                ? { plan: 'No Active Plan', plan_status: 'No License', expiry_date: '' }
                : { plan: latestPlan, plan_status: 'Inactive', expiry_date: '' };

        if (accountStatus === 'Blocked') {
            console.log(`[VERIFY] Device ${device_id} - Status: BLOCKED_BY_ADMIN`);
            return res.json({ status: 'BLOCKED_BY_ADMIN', account_status: 'Blocked', ...basePlanInfo, ...userMeta });
        }

        if (hasActiveLicense) {
            // Count currently registered devices
            const connectedDevicesCount = await Device.countDocuments({ user_id: user_id });
            
            // See if this device is already registered to ANY user
            let device = await Device.findOne({ device_id: device_id });

            if (!device || device.user_id !== user_id) {
                // Check limit for this user
                if (connectedDevicesCount >= totalDevicesAllowed) {
                    console.log(`[VERIFY] Device ${device_id} - Status: DEVICE_LIMIT_REACHED (Limit: ${totalDevicesAllowed})`);
                    return res.json({ status: 'DEVICE_LIMIT_REACHED', account_status: 'Active', ...basePlanInfo, ...userMeta });
                }
                
                // Auto-Register since it's under the limit
                const realName = user ? user.name : 'AutoRegisteredUser';
                if (device) {
                    // Update existing device to new user
                    device.user_id = user_id;
                    device.user_name = realName;
                    device.obs_version = software_version || device.obs_version;
                    await device.save();
                } else {
                    // Create new device
                    device = new Device({
                        device_id: device_id,
                        user_name: realName,
                        user_id: user_id,
                        status: 'Online',
                        obs_version: software_version || 'Unknown'
                    });
                    await device.save();
                }
                console.log(`[REGISTER] Device ${device_id} registered for ${realName}. Total allowed: ${totalDevicesAllowed}`);
            }

            console.log(`[VERIFY] Device ${device_id} - Status: Active`);
            return res.json({ status: 'Active', account_status: 'Active', ...basePlanInfo, ...userMeta });
        } else if (licenses.length === 0) {
            return res.json({ status: 'No License', account_status: 'Active', ...basePlanInfo, ...userMeta });
        } else {
            console.log(`[VERIFY] Device ${device_id} - Status: Inactive (No active licenses)`);
            return res.json({ status: 'Inactive', account_status: 'Active', ...basePlanInfo, ...userMeta });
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
app.get('/api/users', async (req, res) => {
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
app.get('/api/licenses', async (req, res) => {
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

app.delete('/api/licenses/:id', async (req, res) => {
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

app.post('/api/users/:id/status', async (req, res) => {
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

app.delete('/api/users/:id', async (req, res) => {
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
app.get('/api/business-clients', async (req, res) => {
    try {
        const clients = await BusinessClient.find().sort({ createdAt: -1 }).lean();
        const licenses = await License.find().lean();
        const allDevices = await Device.find().lean();
        
        const clientsWithSubscriptions = clients.map(client => {
            const clientLicenses = licenses.filter(l => l.user_id === client.client_id);
            const devicesConnected = allDevices.filter(d => d.user_id === client.client_id).length;
            
            let totalDevicesAllowed = 0;
            const computedLicenses = clientLicenses.map(ul => {
                let status = ul.status || 'Active';
                if (client.status === 'Inactive') {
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
                allSubscriptions: computedLicenses,
                devices_connected: devicesConnected,
                total_devices_allowed: totalDevicesAllowed
            };
        });
        
        res.json(clientsWithSubscriptions);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/business-clients', async (req, res) => {
    try {
        const { company_name, contact_name, email, phone, password, plan, client_id } = req.body;
        const generated_client_id = client_id || `BC-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;

        if (password && email) {
            let user = await User.findOne({ email });
            if (user) return res.status(400).json({ error: 'Email already exists.' });
            if (phone) {
                let userByPhone = await User.findOne({ phone });
                if (userByPhone) return res.status(400).json({ error: 'Phone number already exists.' });
            }
            const hashedPassword = await bcrypt.hash(password, 10);
            user = new User({
                email,
                name: contact_name || company_name,
                password: hashedPassword,
                user_id: generated_client_id,
                phone,
                status: 'Active'
            });
            await user.save();
        }

        if (plan) {
            const planDoc = await Plan.findOne({ name: plan });
            const expiryDate = new Date();
            const daysToAdd = (planDoc && planDoc.duration_days) ? planDoc.duration_days - 1 : 29;
            expiryDate.setDate(expiryDate.getDate() + daysToAdd);
            
            const license = new License({
                license_key: `TR-${Math.random().toString(36).substring(2, 10).toUpperCase()}`,
                user_name: contact_name || company_name,
                user_email: email,
                user_id: generated_client_id,
                plan: plan,
                status: 'Active',
                expiry_date: expiryDate,
                devices_allowed: planDoc ? planDoc.no_of_devices : 1
            });
            await license.save();
        }

        const newClient = new BusinessClient({
            client_id: generated_client_id,
            company_name,
            contact_name,
            email,
            phone,
            password: password ? await bcrypt.hash(password, 10) : '',
            plan
        });
        await newClient.save();
        
        await logActivity("New Business Client Added", `Company: ${company_name}`, "success");
        res.json(newClient);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/business-clients/:id/status', async (req, res) => {
    try {
        const client = await BusinessClient.findById(req.params.id);
        if (!client) return res.status(404).json({ error: 'Client not found' });
        client.status = req.body.status;
        await client.save();
        res.json(client);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/business-clients/:id', async (req, res) => {
    try {
        const client = await BusinessClient.findById(req.params.id);
        if (!client) return res.status(404).json({ error: 'Client not found' });
        
        // Delete associated user
        await User.findOneAndDelete({ user_id: client.client_id });
        
        // Delete associated licenses
        await License.deleteMany({ user_id: client.client_id });
        
        // Delete associated devices
        await Device.deleteMany({ user_id: client.client_id });
        
        // Delete the business client
        await BusinessClient.findByIdAndDelete(req.params.id);
        
        await logActivity("Business Client deleted", `Client ID: ${client.client_id}`, "danger");
        
        res.json({ success: true, message: "Client deleted successfully" });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/licenses', async (req, res) => {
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

app.post('/api/licenses/:id/status', async (req, res) => {
    try {
        const { status } = req.body;
        const license = await License.findByIdAndUpdate(req.params.id, { status }, { new: true });
        res.json(license);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Devices
app.get('/api/devices', async (req, res) => {
    try {
        const devices = await Device.find().sort({ createdAt: -1 });
        res.json(devices);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Transactions
app.get('/api/transactions', async (req, res) => {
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

app.post('/api/plans', async (req, res) => {
    try {
        const newPlan = new Plan(req.body);
        await newPlan.save();
        res.json(newPlan);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/plans/:id', async (req, res) => {
    try {
        const updated = await Plan.findByIdAndUpdate(req.params.id, req.body, { new: true });
        res.json(updated);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Purchases
app.post('/api/purchase', async (req, res) => {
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

app.delete('/api/plans/:id', async (req, res) => {
    try {
        await Plan.findByIdAndDelete(req.params.id);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Activities
app.get('/api/activities', async (req, res) => {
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

app.put('/api/contact-settings', async (req, res) => {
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
app.get('/api/messages', async (req, res) => {
    try {
        const messages = await Message.find().sort({ createdAt: -1 });
        res.json(messages);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/messages', async (req, res) => {
    try {
        const newMessage = new Message(req.body);
        await newMessage.save();
        await logActivity("New Message Received", `Message from ${newMessage.email}`, "primary");
        res.json(newMessage);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/messages/:id/status', async (req, res) => {
    try {
        const { status } = req.body;
        const message = await Message.findByIdAndUpdate(req.params.id, { status }, { new: true });
        res.json(message);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/messages/pending/count', async (req, res) => {
    try {
        const count = await Message.countDocuments({ status: 'Unread' });
        res.json({ count });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Analytics Summary
app.get('/api/analytics/summary', async (req, res) => {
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
app.post('/api/admin/login', async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const expectedEmail = String(process.env.ADMIN_EMAIL || 'admin@mystudio.com').trim().toLowerCase();
    const expectedPassword = String(process.env.ADMIN_PASSWORD || 'Admin@123');
    if (email !== expectedEmail || password !== expectedPassword) {
        return res.status(401).json({ error: 'Invalid admin email or password.' });
    }
    const token = signAuthToken({ scope: 'admin', email, name: 'Super Admin' });
    res.json({ token, admin: { email, name: 'Super Admin' } });
});

app.get('/api/admin/me', requireAdmin, (req, res) => {
    res.json({ admin: { email: req.adminUser.email, name: req.adminUser.name } });
});

// ============================================================================
// Business Owner & Employee Portal Auth + Role-Restricted Routes
// ============================================================================
app.post('/api/business/register', async (req, res) => {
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
            owner_client_id: created.client_id,
            email: created.email,
            name: created.contact_name || created.company_name,
            company_name: created.company_name,
        });
        res.json({
            token,
            account: {
                role: 'owner',
                owner_client_id: created.client_id,
                company_name: created.company_name,
                name: created.contact_name || created.company_name,
                email: created.email,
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

app.post('/api/business/login', async (req, res) => {
    try {
        const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
        const password = String(req.body?.password || '');
        if (!cleanEmail || !password) {
            return res.status(400).json({ error: 'Email and password are required.' });
        }

        // 1. Try Business Owner login
        const owner = await BusinessClient.findOne({ email: cleanEmail });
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

            const token = signAuthToken({
                scope: 'business',
                role: 'owner',
                owner_client_id: owner.client_id,
                email: owner.email,
                name: owner.contact_name || owner.company_name,
                company_name: owner.company_name,
            });
            return res.json({
                token,
                account: {
                    role: 'owner',
                    owner_client_id: owner.client_id,
                    company_name: owner.company_name,
                    name: owner.contact_name || owner.company_name,
                    email: owner.email,
                    restrictions: {
                        canManageBilling: true,
                        canManageEmployees: true,
                        canManageLicenses: true,
                        canViewAnalytics: true,
                    },
                },
            });
        }

        // 2. Try Business Employee login
        const emp = await BusinessEmployee.findOne({ email: cleanEmail });
        if (!emp) return res.status(401).json({ error: 'Invalid email or password.' });
        if (emp.status === 'Suspended') {
            return res.status(403).json({ error: 'Employee account is suspended by Business Owner.' });
        }
        const ok = await bcrypt.compare(password, emp.password);
        if (!ok) return res.status(401).json({ error: 'Invalid email or password.' });

        const parentCompany = await BusinessClient.findOne({ client_id: emp.owner_client_id });
        const token = signAuthToken({
            scope: 'business',
            role: 'employee',
            employee_id: emp.employee_id,
            owner_client_id: emp.owner_client_id,
            email: emp.email,
            name: emp.name,
            company_name: parentCompany?.company_name || 'Company',
            restrictions: emp.restrictions,
        });
        return res.json({
            token,
            account: {
                role: 'employee',
                employee_id: emp.employee_id,
                owner_client_id: emp.owner_client_id,
                company_name: parentCompany?.company_name || 'Company',
                name: emp.name,
                email: emp.email,
                department: emp.department,
                restrictions: emp.restrictions,
            },
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/business/me', requireBusiness, (req, res) => {
    res.json({ account: req.businessUser });
});

app.get('/api/business/dashboard', requireBusiness, async (req, res) => {
    try {
        const ownerId = req.businessUser.owner_client_id;
        const owner = await BusinessClient.findOne({ client_id: ownerId });
        const licenses = await License.find({
            $or: [{ user_id: ownerId }, ...(owner?.email ? [{ user_email: owner.email }] : [])],
        });
        const licenseKeys = licenses.map((l) => l.license_key);
        const devices = await Device.find({ license_key: { $in: licenseKeys } });
        const employees = req.businessUser.role === 'owner'
            ? await BusinessEmployee.find({ owner_client_id: ownerId }).select('-password')
            : [];
        res.json({
            company: owner ? { company_name: owner.company_name, plan: owner.plan, status: owner.status } : null,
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
        const employees = await BusinessEmployee.find({
            owner_client_id: req.businessUser.owner_client_id,
        }).select('-password').sort({ createdAt: -1 });
        res.json(employees);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/business/employees', requireBusinessOwner, async (req, res) => {
    try {
        const { name, email, password, department, restrictions } = req.body || {};
        const cleanEmail = String(email || '').trim().toLowerCase();
        if (!name || !cleanEmail || !password) {
            return res.status(400).json({ error: 'Name, email, and password are required.' });
        }
        const exists = await BusinessEmployee.findOne({ email: cleanEmail });
        if (exists) return res.status(400).json({ error: 'Employee email already exists.' });

        const hashedPassword = await bcrypt.hash(String(password), 10);
        const emp = new BusinessEmployee({
            employee_id: `EMP-${Math.random().toString(36).substring(2, 8).toUpperCase()}`,
            owner_client_id: req.businessUser.owner_client_id,
            name: String(name).trim(),
            email: cleanEmail,
            password: hashedPassword,
            department: String(department || 'Studio').trim(),
            restrictions: {
                canManageBilling: false,
                canManageEmployees: false,
                canManageLicenses: Boolean(restrictions?.canManageLicenses),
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
        const updated = await BusinessEmployee.findOneAndUpdate(
            { employee_id: req.params.id, owner_client_id: req.businessUser.owner_client_id },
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
        await BusinessEmployee.findOneAndDelete({
            employee_id: req.params.id,
            owner_client_id: req.businessUser.owner_client_id,
        });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

const server = app.listen(PORT, () => {
    console.log(`MyStudio Unified Backend running on http://localhost:${PORT}`);
});
server.on('error', (err) => {
    console.error(`Admin Server failed on port ${PORT}:`, err.message);
});
